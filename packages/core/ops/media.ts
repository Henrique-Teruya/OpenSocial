import { z } from 'zod'
import { define, id, name, page } from '../catalog.ts'
import { one, uid, token, hash, origin, Fault, previewUrl, thumbUrl } from '../config.ts'
const publicMedia = 'id,project_id,name,status,metadata,created_at'
define(
  'media_begin',
  'Preparar envio de mídia e devolver URL temporária para PUT binário.',
  'media',
  true,
  { projectId: id, name },
  async ({ q, w, a }, i) => {
    await one(q, 'SELECT id FROM projects WHERE workspace_id=$1 AND id=$2', [w, i.projectId])
    const id = uid(),
      t = token()
    await q.query(
      "INSERT INTO media(id,workspace_id,project_id,name,object_key,status,ticket,expires_at,uploaded_by,upload_grant) VALUES($1,$2,$3,$4,$5,'upload_pending',$6,now()+interval '1 hour',$7,$8)",
      [id, w, i.projectId, i.name, uid(), hash(t), a.userId, a.grantId ?? null],
    )
    return { id, uploadUrl: origin() + '/api/media/' + id + '/upload?ticket=' + t }
  },
)
define(
  'media_list',
  'Pesquisar mídias e metadados.',
  'read',
  false,
  { projectId: id.optional(), search: z.string().max(150).default(''), ...page },
  async ({ q, w }, i) =>
    (
      await q.query(
        'SELECT ' +
          publicMedia +
          " FROM media WHERE workspace_id=$1 AND status NOT IN ('deleted','studio_staged') AND ($2::text IS NULL OR project_id=$2) AND name ILIKE $3 ORDER BY created_at DESC,id LIMIT $4 OFFSET $5",
        [w, i.projectId ?? null, '%' + i.search + '%', i.limit, i.offset],
      )
    ).map((r) => ({ ...r, thumbnail: r.metadata?.thumbnail ? thumbUrl(r.id) : null })),
)
define(
  'media_preview',
  'Obter metadados e URL temporária de reprodução.',
  'read',
  false,
  { id },
  async ({ q, w }, i) => ({
    ...(await one(
      q,
      'SELECT ' + publicMedia + " FROM media WHERE workspace_id=$1 AND id=$2 AND status='ready'",
      [w, i.id],
    )),
    url: previewUrl(i.id),
  }),
)
define(
  'media_update',
  'Renomear ou mover mídia para outro projeto.',
  'media',
  true,
  { id, name, projectId: id },
  async ({ q, w }, i) => {
    await one(q, 'SELECT id FROM projects WHERE workspace_id=$1 AND id=$2', [w, i.projectId])
    return one(
      q,
      "UPDATE media SET name=$3,project_id=$4 WHERE workspace_id=$1 AND id=$2 AND status='ready' RETURNING id,name,project_id",
      [w, i.id, i.name, i.projectId],
    )
  },
)
define(
  'media_delete',
  'Excluir mídia sem publicações vinculadas.',
  'media',
  true,
  { id },
  async ({ q, w }, i) => {
    await one(q, 'SELECT id FROM media WHERE workspace_id=$1 AND id=$2 FOR UPDATE', [w, i.id])
    if (
      (await q.query('SELECT id FROM publication_groups WHERE media_id=$1 LIMIT 1', [i.id])).length
    )
      throw new Fault('in_use', 'O vídeo está vinculado a uma publicação.', 409)
    if ((await q.query('SELECT 1 FROM edit_assets WHERE media_id=$1 LIMIT 1', [i.id])).length)
      throw new Fault('in_use', 'Esta mídia faz parte do histórico de uma conversa.', 409)
    return one(
      q,
      "UPDATE media SET status='deleted',ticket=null WHERE workspace_id=$1 AND id=$2 RETURNING id,status",
      [w, i.id],
    )
  },
)
