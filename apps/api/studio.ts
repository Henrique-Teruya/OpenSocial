import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { grant } from '../../packages/core/ops/workspace.ts'
import { pairing, modelList, proofValid } from '../../packages/core/studio-link.ts'
import { principal, type Auth } from './auth.ts'
import { allow, Fault, hash, one, token, uid, type Actor } from '../../packages/core/config.ts'
import { transcript } from '../../packages/core/ops/chats.ts'
import { proposal } from '../../packages/core/chat-proposal.ts'
import { operations } from '../../packages/core/operations.ts'
import { scopes, origin } from '../../packages/core/config.ts'
import type { Database, Sql } from '../../packages/database/index.ts'

import { requireSubscription } from '../../packages/core/subscriptions.ts'
const queries = new Set([
  'accounts_list',
  'projects_list',
  'media_list',
  'publications_list',
  'publications_get',
  'publications_summary',
  'analytics_list',
  'analytics_overview',
  'publications_suggest_time',
  'docs_read',
  'docs_search',
])
const leaseShape = z.object({ id: z.string().uuid(), lease: z.string().min(32).max(100) })
async function assigned(q: Sql, actor: Actor, id: string, lease: string) {
  return one(
    q,
    `SELECT r.id,r.chat_id,r.workspace_id,r.user_id,m.role,c.project_id FROM chat_runs r
    JOIN chats c ON c.id=r.chat_id AND c.workspace_id=r.workspace_id AND c.user_id=r.user_id
    JOIN members m ON m.workspace_id=r.workspace_id AND m.user_id=r.user_id
    JOIN studio_links l ON l.workspace_id=r.workspace_id AND l.user_id=r.user_id AND l.provider=r.provider
    JOIN effective_grants g ON g.id=l.grant_id AND g.active
    WHERE r.workspace_id=$1 AND r.id=$2 AND r.runner_id=$3 AND r.lease=$4 AND r.user_id=$5
    AND r.status='running' AND r.lease_until>now() AND r.runner_id=l.grant_id FOR UPDATE OF r`,
    [actor.workspaceId, id, actor.grantId, hash(lease), actor.userId],
  )
}
export function addStudio(app: FastifyInstance, db: Database, auth: Auth) {
  async function bridge(req: FastifyRequest) {
    const a = await principal(db, auth, req)
    await requireSubscription(db, a.workspaceId)
    if (!a.grantId) throw new Fault('forbidden', 'Conecte a IA neste computador.', 403)
    await one(
      db,
      'SELECT 1 FROM studio_links WHERE workspace_id=$1 AND user_id=$2 AND grant_id=$3',
      [a.workspaceId, a.userId, a.grantId],
    )
    return a
  }
  // A hosted bridge verifies a short-lived user-issued ticket with the service.
  // Only the service ever needs the installation encryption key.
  app.post('/api/studio/pair-preview', async (req, reply) => {
    const { ticket } = z.object({ ticket: z.string().max(4000) }).parse(req.body)
    const p = pairing(ticket)
    await one(db, 'SELECT 1 FROM studio_pairings WHERE digest=$1 AND expires_at>now()', [
      hash(ticket),
    ])
    await requireSubscription(db, p.workspace)
    reply.header('Cache-Control', 'no-store')
    return { workspace: p.workspace, provider: p.provider, nonce: p.nonce, user: p.user }
  })
  app.post('/api/studio/link', async (req) => {
    const { ticket, proof, models, accountLabel } = z
      .object({
        ticket: z.string().max(4000),
        proof: z.string().max(64).optional(),
        models: modelList,
        accountLabel: z.string().max(320).optional(),
      })
      .parse(req.body)
    if (
      ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin()).hostname) &&
      !proofValid(ticket, proof || '')
    )
      throw new Fault('forbidden', 'A ponte pertence a outra instalação.', 403)
    const p = pairing(ticket)
    await requireSubscription(db, p.workspace)
    return db.tx(async (q) => {
      await one(
        q,
        'DELETE FROM studio_pairings WHERE digest=$1 AND expires_at>now() RETURNING digest',
        [hash(ticket)],
      )
      const member = await one(
        q,
        'SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2 FOR UPDATE',
        [p.workspace, p.user],
      )
      await q.query(
        'UPDATE grants SET revoked=true WHERE id IN (SELECT grant_id FROM studio_links WHERE workspace_id=$1 AND provider=$2 AND user_id=$3)',
        [p.workspace, p.provider, p.user],
      )
      const g = await grant(
        q,
        {
          userId: p.user,
          workspaceId: p.workspace,
          role: member.role,
          scopes: [],
          accounts: [],
        },
        { name: 'Chat · ' + p.provider, scopes: [], accounts: [], days: null },
      )
      await q.query(
        'INSERT INTO studio_links(workspace_id,provider,grant_id,models,user_id,account_label) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(workspace_id,user_id,provider) DO UPDATE SET grant_id=excluded.grant_id,models=excluded.models,account_label=excluded.account_label',
        [p.workspace, p.provider, g.id, JSON.stringify(models), p.user, accountLabel || null],
      )
      return { credential: g.credential }
    })
  })
  app.post('/api/studio/poll', async (req) => {
    const a = await bridge(req),
      { providers, active } = z
        .object({ providers: z.array(z.string()).length(1), active: leaseShape.optional() })
        .parse(req.body)
    return db.tx(async (q) => {
      const [binding] = await q.query('SELECT provider FROM studio_links WHERE grant_id=$1', [
        a.grantId,
      ])
      if (!binding || providers.some((p) => p !== binding.provider))
        throw new Fault('forbidden', 'Provedor fora da conexão autorizada.', 403)
      await q.query(
        'INSERT INTO studio_presence VALUES($1,$2,now()) ON CONFLICT(grant_id) DO UPDATE SET providers=excluded.providers,seen_at=now()',
        [a.grantId, providers],
      )
      if (active) {
        await assigned(q, a, active.id, active.lease)
        await q.query("UPDATE chat_runs SET lease_until=now()+interval '90 seconds' WHERE id=$1", [
          active.id,
        ])
        return { active: true }
      }
      const [run] = await q.query(
        `SELECT id,chat_id,provider,model FROM chat_runs WHERE workspace_id=$1 AND user_id=$4 AND provider=ANY($2) AND (model IS NULL OR EXISTS (SELECT 1 FROM studio_links l WHERE l.grant_id=$3 AND l.provider=chat_runs.provider AND l.models @> jsonb_build_array(jsonb_build_object('id',chat_runs.model)))) AND status='queued' ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [a.workspaceId, providers, a.grantId, a.userId],
      )
      if (!run) return { run: null }
      const lease = token()
      await q.query(
        "UPDATE chat_runs SET status='running',lease=$2,runner_id=$3,lease_until=now()+interval '90 seconds' WHERE id=$1",
        [run.id, hash(lease), a.grantId],
      )
      const catalog = Array.from(queries)
        .filter((name) => operations[name] && !operations[name].write)
        .map((name) => ({
          name,
          description: operations[name].description,
          input: z.toJSONSchema(operations[name].schema),
        }))
      return {
        run: { ...run, lease, catalog, history: await transcript(q, a.workspaceId, run.chat_id) },
      }
    })
  })
  function leaseOf(req: FastifyRequest) {
    return leaseShape.parse({
      id: (req.params as { id: string }).id,
      lease: req.headers['x-studio-lease'],
    })
  }
  app.post('/api/studio/:id/query', async (req) => {
    const actor = await bridge(req),
      { id, lease } = leaseOf(req)
    const { name, args } = z
      .object({ name: z.string(), args: z.record(z.string(), z.unknown()) })
      .parse(req.body)
    if (!queries.has(name) || !operations[name] || operations[name].write)
      throw new Fault('forbidden', 'Esta consulta não está disponível no chat.', 403)
    return db.tx(async (q) => {
      const run = await assigned(q, actor, id, lease)
      const a: Actor = {
        userId: run.user_id,
        workspaceId: run.workspace_id,
        role: run.role,
        scopes,
        accounts: null,
      }
      const op = operations[name]
      allow(a, op.scope)
      const input = op.schema.parse(args)
      if (typeof input.limit === 'number') input.limit = Math.min(input.limit, 50)
      const result = await op.run({ q, w: run.workspace_id, a }, input)
      // Signed preview links are intended for the UI. Models only need media identifiers.
      return JSON.parse(
        JSON.stringify(result, (key, value) =>
          ['thumbnail', 'url', 'remote_url'].includes(key) ? undefined : value,
        ),
      )
    })
  })
  app.post('/api/studio/:id/finish', async (req) => {
    const actor = await bridge(req),
      { id, lease } = leaseOf(req)
    const data = z
      .strictObject({
        status: z.enum(['answered', 'failed']),
        reply: z.string().trim().min(1).max(16000),
        proposals: z.array(proposal).max(50).default([]),
      })
      .parse(req.body)
    return db.tx(async (q) => {
      const run = await assigned(q, actor, id, lease)
      if (data.proposals.length) {
        allow({ ...actor, role: run.role, scopes }, 'publish')
        for (const p of data.proposals) {
          await one(
            q,
            "SELECT id FROM media WHERE workspace_id=$1 AND id=$2 AND status='ready' AND coalesce(metadata->>'kind','video')='video'",
            [actor.workspaceId, p.mediaId],
          )
          for (const t of p.targets)
            await one(q, 'SELECT id FROM social_accounts WHERE workspace_id=$1 AND id=$2', [
              actor.workspaceId,
              t.accountId,
            ])
        }
      }
      await q.query('UPDATE chats SET updated_at=now() WHERE id=$1', [run.chat_id])
      return one(
        q,
        'UPDATE chat_runs SET status=$2,reply=$3,proposals=$4,lease=NULL WHERE id=$1 RETURNING id,status',
        [id, data.status, data.reply, JSON.stringify(data.proposals)],
      )
    })
  })
}
