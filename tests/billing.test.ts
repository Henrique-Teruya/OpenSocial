import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomBytes } from 'node:crypto'
import Stripe from 'stripe'
import { api } from '../apps/api/server.ts'
import { database } from '../packages/database/index.ts'
import { initSecret } from '../packages/core/config.ts'
import { billingMode } from '../packages/core/subscriptions.ts'

test('o checkout isola estúdios, valida o preço e concilia notificações repetidas e cancelamentos', async () => {
  process.env.APP_SECRET = randomBytes(32).toString('hex')
  process.env.PUBLIC_URL = 'https://opensocial.example.test'
  process.env.BILLING_MODE = 'local'
  assert.equal(billingMode(), 'preview')
  process.env.BILLING_MODE = 'test'
  process.env.STRIPE_SECRET_KEY = 'sk_test_fixture'
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_fixture'
  process.env.STRIPE_PRICE_ID = 'price_fixture'
  await initSecret()
  const db = await database(),
    app = api(db),
    stripe = new Stripe('sk_test_fixture')
  const original = globalThis.fetch
  try {
    const signup = async (name: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/sign-up/email',
        headers: { origin: process.env.PUBLIC_URL },
        payload: { name, email: name + '@example.test', password: 'uma-senha-ficticia-123' },
      })
      assert.equal(res.statusCode, 200, res.body)
      return {
        cookie: res.cookies.map((c) => c.name + '=' + c.value).join('; '),
        user: res.json().user.id,
      }
    }
    const ana = await signup('ana'),
      bia = await signup('bia')
    const send = (
      url: string,
      cookie: string,
      body: Record<string, unknown> = {},
      workspace?: string,
    ) =>
      app.inject({
        method: 'POST',
        url,
        headers: {
          cookie,
          origin: process.env.PUBLIC_URL!,
          ...(workspace ? { 'x-workspace-id': workspace } : {}),
        },
        payload: body,
      })
    const op = '/api/v1/operations/workspace_get'
    assert.equal((await send(op, ana.cookie)).statusCode, 402)
    assert.equal((await send(op, bia.cookie)).statusCode, 402)
    await db.query("INSERT INTO members VALUES($1,$2,'editor')", [ana.user, bia.user])
    const checkout = '/api/billing/checkout',
      terms = { acceptTerms: '2026-11-23' }
    assert.equal((await send(checkout, ana.cookie)).statusCode, 400)
    assert.equal((await send(checkout, bia.cookie, terms, ana.user)).statusCode, 403)
    const price = {
      id: 'price_fixture',
      active: true,
      currency: 'brl',
      unit_amount: 9999,
      recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
    }
    let subscriptions: any[] = []
    let checkouts = 0
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      assert.equal(url.host, 'api.stripe.com')
      if (url.pathname === '/v1/prices/price_fixture') return Response.json(price)
      if (url.pathname === '/v1/customers') return Response.json({ id: 'cus_fixture' })
      if (url.pathname === '/v1/subscriptions')
        return Response.json({ data: subscriptions, has_more: false })
      if (url.pathname === '/v1/checkout/sessions') {
        assert.match(String(init?.body), /mode=subscription/)
        checkouts++
        return Response.json({ id: 'cs_fixture', url: 'https://checkout.stripe.com/example' })
      }
      if (url.pathname === '/v1/checkout/sessions/cs_fixture')
        return Response.json({
          id: 'cs_fixture',
          url: 'https://checkout.stripe.com/example',
          status: 'open',
        })
      throw Error('Rota Stripe inesperada ' + url.pathname)
    }
    assert.equal((await send(checkout, ana.cookie, terms)).statusCode, 503)
    price.unit_amount = 10000
    for (let i = 0; i < 2; i++) {
      const res = await send(checkout, ana.cookie, terms)
      assert.equal(res.statusCode, 200, res.body)
    }
    assert.equal(checkouts, 1)
    assert.equal((await send(op, ana.cookie)).statusCode, 402)
    const notify = (signed: boolean) => {
      const payload = JSON.stringify({
        id: 'evt_fixture',
        object: 'event',
        type: 'invoice.paid',
        livemode: false,
        data: { object: { customer: 'cus_fixture' } },
      })
      const signature = stripe.webhooks.generateTestHeaderString({
        payload,
        secret: signed ? 'whsec_fixture' : 'wrong',
      })
      return app.inject({
        method: 'POST',
        url: '/api/billing/stripe/webhook',
        headers: { 'content-type': 'application/json', 'stripe-signature': signature },
        payload,
      })
    }
    assert.equal((await notify(false)).statusCode, 400)
    subscriptions = [
      {
        id: 'sub_fixture',
        metadata: { opensocial_workspace: ana.user },
        status: 'active',
        latest_invoice: { status: 'open' },
        items: {
          data: [{ quantity: 1, price, current_period_end: Math.floor(Date.now() / 1000) + 3600 }],
        },
      },
    ]
    assert.equal((await notify(true)).statusCode, 200)
    assert.equal((await send(op, ana.cookie)).statusCode, 402)
    subscriptions[0].latest_invoice.status = 'paid'
    for (let i = 0; i < 2; i++) assert.equal((await notify(true)).statusCode, 200)
    assert.equal((await send(op, ana.cookie)).json().managed, true)
    assert.equal((await send(op, bia.cookie)).statusCode, 402)
    assert.equal((await send(op, bia.cookie, {}, ana.user)).statusCode, 200)
    assert.equal((await send(checkout, ana.cookie, terms)).statusCode, 409)
    subscriptions[0].status = 'canceled'
    assert.equal((await notify(true)).statusCode, 200)
    assert.equal((await send(op, ana.cookie)).statusCode, 402)
  } finally {
    globalThis.fetch = original
    await app.close()
    await db.close()
  }
})
