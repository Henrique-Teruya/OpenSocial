import Stripe from 'stripe'
import { z } from 'zod'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { Fault, origin, one } from '../../packages/core/config.ts'
import { billingMode } from '../../packages/core/subscriptions.ts'
import type { Database, Row, Sql } from '../../packages/database/index.ts'
import { principal, type Auth } from './auth.ts'

const termsVersion = '2026-11-23'
const returnUrl = () => origin() + '/estudio?assinatura=retorno'
const unavailable = () =>
  new Fault(
    'billing_unavailable',
    'A venda online ainda está em preparação. Fale com a Seele 7th.',
    503,
  )
function configured() {
  const mode = billingMode()
  return (
    ['live', 'test'].includes(mode) &&
    Boolean(
      new RegExp('^(sk|rk)_' + mode + '_').test(process.env.STRIPE_SECRET_KEY || '') &&
      process.env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_') &&
      process.env.STRIPE_PRICE_ID?.startsWith('price_'),
    )
  )
}
function stripeClient() {
  if (!configured()) throw unavailable()
  return new Stripe(process.env.STRIPE_SECRET_KEY!, {
    timeout: 12000,
    maxNetworkRetries: 1,
    httpClient: Stripe.createFetchHttpClient(),
  })
}
export function monthlyStudioPrice(price: Stripe.Price) {
  return (
    price.id === process.env.STRIPE_PRICE_ID &&
    price.currency === 'brl' &&
    price.unit_amount === 10000 &&
    price.recurring?.interval === 'month' &&
    price.recurring.interval_count === 1 &&
    price.recurring.usage_type === 'licensed'
  )
}
async function locked(q: Sql, ws: string) {
  return one(q, 'SELECT * FROM studio_billing WHERE workspace_id=$1 AND mode=$2 FOR UPDATE', [
    ws,
    billingMode(),
  ])
}
// Read canonical Stripe state under the workspace lock. Replayed or reordered events cannot
// overwrite a newer subscription with the contents of an older notification.
async function reconcile(q: Sql, stripe: Stripe, row: Row) {
  if (!row.customer_id) return row
  const subscriptions = await stripe.subscriptions.list({
    customer: row.customer_id,
    status: 'all',
    limit: 100,
    expand: ['data.latest_invoice'],
  })
  const matches = subscriptions.data.filter(
    (sub) =>
      sub.metadata.opensocial_workspace === row.workspace_id &&
      sub.items.data.length === 1 &&
      sub.items.data[0].quantity === 1 &&
      monthlyStudioPrice(sub.items.data[0].price),
  )
  const paid = matches.find(
    (sub) =>
      sub.status === 'active' &&
      typeof sub.latest_invoice === 'object' &&
      sub.latest_invoice?.status === 'paid',
  )
  const pending = matches.find((sub) => !['canceled', 'incomplete_expired'].includes(sub.status))
  const sub = paid || pending || matches[0]
  return one(
    q,
    'UPDATE studio_billing SET subscription_id=$3,status=$4,paid_until=$5 WHERE workspace_id=$1 AND mode=$2 RETURNING *',
    [
      row.workspace_id,
      row.mode,
      sub?.id || null,
      paid ? 'active' : pending?.status === 'active' ? 'pending' : sub?.status || 'inactive',
      paid ? new Date(paid.items.data[0].current_period_end * 1000) : null,
    ],
  )
}
export function addBilling(app: FastifyInstance, db: Database, auth: Auth) {
  async function member(req: FastifyRequest, owner = false) {
    if (req.headers.authorization)
      throw new Fault('forbidden', 'Entre com sua conta para gerenciar a assinatura.', 403)
    const actor = await principal(db, auth, req)
    if (owner && actor.role !== 'owner')
      throw new Fault('forbidden', 'Apenas o titular pode gerenciar a assinatura.', 403)
    return actor
  }
  app.get('/api/billing/status', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    const a = await member(req)
    const [row] = await db.query(
      'SELECT status,paid_until,customer_id FROM studio_billing WHERE workspace_id=$1 AND mode=$2',
      [a.workspaceId, billingMode()],
    )
    return {
      mode: billingMode(),
      ready: configured(),
      owner: a.role === 'owner',
      active: row?.status === 'active' && +new Date(row.paid_until) > Date.now(),
      status: row?.status || 'inactive',
      paidUntil: row?.paid_until || null,
      canManage: Boolean(row?.customer_id) && a.role === 'owner',
      termsVersion,
    }
  })
  app.post('/api/billing/checkout', async (req) => {
    const a = await member(req, true)
    z.object({ acceptTerms: z.literal(termsVersion) }).parse(req.body)
    const stripe = stripeClient()
    const price = await stripe.prices.retrieve(process.env.STRIPE_PRICE_ID!)
    if (!price.active || !monthlyStudioPrice(price)) throw unavailable()
    const mode = billingMode()
    // Persist the customer separately so Stripe and the database converge after timeouts.
    await db.tx(async (q) => {
      await q.query(
        'INSERT INTO studio_billing(workspace_id,mode) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [a.workspaceId, mode],
      )
      const row = await locked(q, a.workspaceId)
      if (!row.customer_id) {
        const customer = await stripe.customers.create(
          { metadata: { opensocial_workspace: a.workspaceId } },
          { idempotencyKey: 'opensocial-customer-' + mode + '-' + a.workspaceId },
        )
        await q.query(
          'UPDATE studio_billing SET customer_id=$3 WHERE workspace_id=$1 AND mode=$2',
          [a.workspaceId, mode, customer.id],
        )
      }
    })
    return db.tx(async (q) => {
      let row = await locked(q, a.workspaceId)
      row = await reconcile(q, stripe, row)
      if (!['canceled', 'incomplete_expired', 'inactive'].includes(row.status))
        throw new Fault(
          'existing_subscription',
          'Este estúdio já tem uma assinatura. Abra Gerenciar na Stripe.',
          409,
        )
      if (row.checkout_id) {
        const previous = await stripe.checkout.sessions.retrieve(row.checkout_id)
        if (previous.status === 'open' && previous.url) return { url: previous.url }
        row = await one(
          q,
          'UPDATE studio_billing SET checkout_generation=checkout_generation+1,checkout_id=NULL WHERE workspace_id=$1 AND mode=$2 RETURNING *',
          [a.workspaceId, mode],
        )
      }
      const session = await stripe.checkout.sessions.create(
        {
          mode: 'subscription',
          customer: row.customer_id,
          client_reference_id: a.workspaceId,
          line_items: [{ price: price.id, quantity: 1 }],
          subscription_data: { metadata: { opensocial_workspace: a.workspaceId } },
          success_url: returnUrl(),
          cancel_url: origin() + '/estudio?assinatura=cancelado',
        },
        {
          idempotencyKey: 'opensocial-checkout-' + row.customer_id + '-' + row.checkout_generation,
        },
      )
      if (!session.url) throw unavailable()
      await q.query(
        'UPDATE studio_billing SET checkout_id=$3,terms_version=$4,accepted_by=$5,accepted_at=now() WHERE workspace_id=$1 AND mode=$2',
        [a.workspaceId, mode, session.id, termsVersion, a.userId],
      )
      return { url: session.url }
    })
  })
  app.post('/api/billing/portal', async (req) => {
    const a = await member(req, true),
      stripe = stripeClient()
    const row = await one(
      db,
      'SELECT customer_id FROM studio_billing WHERE workspace_id=$1 AND mode=$2 AND customer_id IS NOT NULL',
      [a.workspaceId, billingMode()],
    )
    const portal = await stripe.billingPortal.sessions.create({
      customer: row.customer_id,
      return_url: returnUrl(),
    })
    return { url: portal.url }
  })
  app.post('/api/billing/refresh', async (req) => {
    const a = await member(req, true),
      stripe = stripeClient()
    await db.tx(async (q) => reconcile(q, stripe, await locked(q, a.workspaceId)))
    return { ok: true }
  })
  app.register(async (hook) => {
    hook.removeContentTypeParser('application/json')
    hook.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) =>
      done(null, body),
    )
    hook.post('/api/billing/stripe/webhook', async (req) => {
      const stripe = stripeClient()
      let event: Stripe.Event
      try {
        event = stripe.webhooks.constructEvent(
          req.body as Buffer,
          req.headers['stripe-signature'] || '',
          process.env.STRIPE_WEBHOOK_SECRET!,
        )
      } catch {
        throw new Fault('invalid_signature', 'Assinatura da notificação inválida.', 400)
      }
      if (event.livemode !== (billingMode() === 'live'))
        throw new Fault('invalid_mode', 'Ambiente de cobrança incorreto.', 400)
      if (
        ![
          'checkout.session.completed',
          'invoice.paid',
          'invoice.payment_failed',
          'customer.subscription.created',
          'customer.subscription.updated',
          'customer.subscription.deleted',
        ].includes(event.type)
      )
        return { received: true }
      const customer = (event.data.object as { customer?: string }).customer
      if (typeof customer === 'string')
        await db.tx(async (q) => {
          const [row] = await q.query(
            'SELECT * FROM studio_billing WHERE customer_id=$1 AND mode=$2 FOR UPDATE',
            [customer, billingMode()],
          )
          if (row) await reconcile(q, stripe, row)
        })
      return { received: true }
    })
  })
}
