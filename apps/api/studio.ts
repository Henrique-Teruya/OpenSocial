import type { FastifyInstance, FastifyRequest } from 'fastify'
import { Readable } from 'node:stream'
import { z } from 'zod'
import { grant } from '../../packages/core/ops/workspace.ts'
import { pairing, modelList, proofValid } from '../../packages/core/studio-link.ts'
import { principal, type Auth } from './auth.ts'
import { allow, Fault, hash, one, token, uid, type Actor } from '../../packages/core/config.ts'
import { transcript } from '../../packages/core/ops/chats.ts'
import { provider } from '../../packages/core/edit-tools.ts'
import type { Database, Sql } from '../../packages/database/index.ts'
import { ingest, openMedia, deleteObject } from '../../packages/storage/index.ts'

import { billingMode, requireSubscription } from '../../packages/core/subscriptions.ts'
const ownerPresent = `EXISTS (SELECT 1 FROM members m WHERE m.workspace_id=r.workspace_id
 AND m.user_id=r.user_id AND m.role IN ('owner','editor')) AND
 (r.grant_id IS NULL OR EXISTS (SELECT 1 FROM grants g WHERE g.id=r.grant_id AND NOT g.revoked AND g.expires_at>now() AND 'media'=ANY(g.scopes)))`
const leaseShape = z.object({ id: z.string().uuid(), lease: z.string().min(32).max(100) })
async function assigned(q: Sql, actor: Actor, id: string, lease: string) {
  return one(
    q,
    `SELECT r.id,r.chat_id,r.workspace_id,c.project_id FROM edit_runs r JOIN chats c ON c.id=r.chat_id
    WHERE r.workspace_id=$1 AND r.id=$2 AND r.runner_id=$3 AND r.lease=$4 AND r.status='running' AND r.lease_until>now()
    AND ${ownerPresent} AND EXISTS(SELECT 1 FROM grants g JOIN members m ON m.workspace_id=g.workspace_id AND m.user_id=g.user_id
       WHERE g.id=r.runner_id AND NOT g.revoked AND g.expires_at>now() AND m.role='owner') FOR UPDATE OF r`,
    [actor.workspaceId, id, actor.grantId, hash(lease)],
  )
}
export function addStudio(app: FastifyInstance, db: Database, auth: Auth) {
  async function bridge(req: FastifyRequest) {
    const a = await principal(db, auth, req)
    await requireSubscription(db, a.workspaceId)
    allow(a, 'render')
    if (!a.grantId || a.role !== 'owner')
      throw new Fault(
        'forbidden',
        'A ponte precisa de uma credencial de renderização do proprietário.',
        403,
      )
    return a
  }
  // A hosted bridge verifies a short-lived owner-issued ticket with the service.
  // Only the service ever needs the installation encryption key.
  app.post('/api/studio/pair-preview', async (req, reply) => {
    if (billingMode() === 'local')
      throw new Fault('unavailable', 'Use a ponte da instalação local.', 404)
    const { ticket } = z.object({ ticket: z.string().max(4000) }).parse(req.body)
    const p = pairing(ticket)
    await one(db, 'SELECT 1 FROM studio_pairings WHERE digest=$1 AND expires_at>now()', [
      hash(ticket),
    ])
    await requireSubscription(db, p.workspace)
    reply.header('Cache-Control', 'no-store')
    return { workspace: p.workspace, provider: p.provider, nonce: p.nonce }
  })
  app.post('/api/studio/link', async (req) => {
    const { ticket, proof, models } = z
      .object({
        ticket: z.string().max(4000),
        proof: z.string().max(64).optional(),
        models: modelList,
      })
      .parse(req.body)
    if (billingMode() === 'local' && !proofValid(ticket, proof || ''))
      throw new Fault('forbidden', 'A ponte pertence a outra instalação.', 403)
    const p = pairing(ticket)
    await requireSubscription(db, p.workspace)
    return db.tx(async (q) => {
      await one(
        q,
        'DELETE FROM studio_pairings WHERE digest=$1 AND expires_at>now() RETURNING digest',
        [hash(ticket)],
      )
      await one(
        q,
        "SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2 AND role='owner' FOR UPDATE",
        [p.workspace, p.user],
      )
      await q.query(
        'UPDATE grants SET revoked=true WHERE id IN (SELECT grant_id FROM studio_links WHERE workspace_id=$1 AND provider=$2)',
        [p.workspace, p.provider],
      )
      const g = await grant(
        q,
        {
          userId: p.user,
          workspaceId: p.workspace,
          role: 'owner',
          scopes: ['render'],
          accounts: [],
        },
        { name: 'Edição · ' + p.provider, scopes: ['render'], accounts: [], days: 30 },
      )
      await q.query(
        'INSERT INTO studio_links VALUES($1,$2,$3,$4) ON CONFLICT(workspace_id,provider) DO UPDATE SET grant_id=excluded.grant_id,models=excluded.models',
        [p.workspace, p.provider, g.id, JSON.stringify(models)],
      )
      return { credential: g.credential }
    })
  })
  app.post('/api/studio/poll', async (req) => {
    const a = await bridge(req),
      { providers, active } = z
        .object({ providers: z.array(provider).max(3), active: leaseShape.optional() })
        .parse(req.body)
    return db.tx(async (q) => {
      const [binding] = await q.query('SELECT provider FROM studio_links WHERE grant_id=$1', [
        a.grantId,
      ])
      if (binding && providers.some((p) => p !== binding.provider))
        throw new Fault('forbidden', 'Provedor fora da conexão autorizada.', 403)
      await q.query(
        'INSERT INTO studio_presence VALUES($1,$2,now()) ON CONFLICT(grant_id) DO UPDATE SET providers=excluded.providers,seen_at=now()',
        [a.grantId, providers],
      )
      if (active) {
        await assigned(q, a, active.id, active.lease)
        await q.query("UPDATE edit_runs SET lease_until=now()+interval '90 seconds' WHERE id=$1", [
          active.id,
        ])
        return { active: true }
      }
      await q.query(
        `UPDATE edit_runs r SET status='failed',reply='O acesso de quem enviou o pedido expirou.' WHERE workspace_id=$1 AND status='queued' AND NOT (${ownerPresent})`,
        [a.workspaceId],
      )
      const [run] = await q.query(
        `SELECT id,chat_id,provider,model FROM edit_runs WHERE workspace_id=$1 AND provider=ANY($2) AND (model IS NULL OR EXISTS (SELECT 1 FROM studio_links l WHERE l.grant_id=$3 AND l.provider=edit_runs.provider AND l.models @> jsonb_build_array(jsonb_build_object('id',edit_runs.model)))) AND status='queued' ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [a.workspaceId, providers, a.grantId],
      )
      if (!run) return { run: null }
      const lease = token()
      await q.query(
        "UPDATE edit_runs SET status='running',lease=$2,runner_id=$3,lease_until=now()+interval '90 seconds' WHERE id=$1",
        [run.id, hash(lease), a.grantId],
      )
      return { run: { ...run, lease, history: await transcript(q, a.workspaceId, run.chat_id) } }
    })
  })
  function leaseOf(req: FastifyRequest) {
    return leaseShape.parse({
      id: (req.params as { id: string }).id,
      lease: req.headers['x-studio-lease'],
    })
  }
  app.get('/api/studio/:id/input/:media', async (req, reply) => {
    const a = await bridge(req),
      { id, lease } = leaseOf(req),
      media = (req.params as { media: string }).media
    const file = await db.tx(async (q) => {
      const run = await assigned(q, a, id, lease)
      return one(
        q,
        `SELECT m.object_key,m.metadata FROM media m JOIN edit_assets e ON e.media_id=m.id JOIN edit_runs r ON r.id=e.run_id
        WHERE r.chat_id=$1 AND e.workspace_id=$2 AND m.id=$3 AND m.status='ready' LIMIT 1`,
        [run.chat_id, a.workspaceId, media],
      )
    })
    const data = await openMedia(file.object_key)
    return reply
      .type(file.metadata?.mime || 'video/mp4')
      .header('Content-Length', data.size)
      .send(data.stream)
  })
  app.put('/api/studio/:id/output', async (req) => {
    const a = await bridge(req),
      { id, lease } = leaseOf(req),
      { name } = z.object({ name: z.string().trim().min(1).max(140) }).parse(req.query)
    if (!(req.body instanceof Readable))
      throw new Fault('content_type', 'Envie a mídia binária.', 415)
    await db.tx((q) => assigned(q, a, id, lease))
    const key = uid(),
      media = uid()
    try {
      const metadata = await ingest(req.body, key, name)
      return await db.tx(async (q) => {
        const run = await assigned(q, a, id, lease)
        return one(
          q,
          `INSERT INTO media(id,workspace_id,project_id,name,object_key,status,ticket,expires_at,metadata,upload_grant)
         VALUES($1,$2,$3,$4,$5,'studio_staged',$6,now()+interval '1 day',$7,$8) RETURNING id`,
          [
            media,
            a.workspaceId,
            run.project_id,
            name,
            key,
            hash(lease),
            JSON.stringify(metadata),
            a.grantId,
          ],
        )
      })
    } catch (e) {
      await deleteObject(key).catch(() => {})
      throw e
    }
  })
  app.post('/api/studio/:id/finish', async (req) => {
    const a = await bridge(req),
      { id, lease } = leaseOf(req)
    const data = z
      .object({
        status: z.enum(['completed', 'clarification', 'failed', 'answered']),
        reply: z.string().trim().min(1).max(16000),
        outputs: z.array(z.string().uuid()).max(8).default([]),
      })
      .parse(req.body)
    if ((data.status === 'completed') !== Boolean(data.outputs.length))
      throw new Fault('missing_output', 'Uma edição concluída exige um arquivo de resultado.')
    return db.tx(async (q) => {
      const run = await assigned(q, a, id, lease)
      for (const [index, media] of data.outputs.entries()) {
        await one(
          q,
          "UPDATE media SET status='ready',ticket=NULL,expires_at=NULL WHERE id=$1 AND workspace_id=$2 AND upload_grant=$3 AND ticket=$4 AND status='studio_staged' AND expires_at>now() RETURNING id",
          [media, a.workspaceId, a.grantId, hash(lease)],
        )
        await q.query("INSERT INTO edit_assets VALUES($1,$2,$3,'output',$4)", [
          a.workspaceId,
          id,
          media,
          index,
        ])
      }
      await q.query('UPDATE chats SET updated_at=now() WHERE id=$1', [run.chat_id])
      return one(
        q,
        'UPDATE edit_runs SET status=$2,reply=$3,lease=NULL WHERE id=$1 RETURNING id,status',
        [id, data.status, data.reply],
      )
    })
  })
}
