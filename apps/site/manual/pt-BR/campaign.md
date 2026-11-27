# Agendar e retomar uma campanha de 15 vídeos

Dois destinos por vídeo produzem 30 agendamentos. Use duas contas de simulação para ensaiar.

![Revisão do lote](../media/campaign.webp)

## Preparar o manifesto

Obtenha `projectId` em `projects_list` e os dois IDs em `accounts_list`. Coloque `video-01.mp4` até `video-15.mp4` na pasta da campanha. Defina as três variáveis abaixo com os IDs retornados. Execute uma vez para criar `campaign.json` e guarde o arquivo. As datas são futuras em UTC com o fuso de exibição explícito. Para um vídeo já pronto no mesmo projeto, use `{"mediaId":"ID"}` em `source`.

```sh
export PROJECT_ID='PROJECT_ID' ACCOUNT_A='ACCOUNT_ID_A' ACCOUNT_B='ACCOUNT_ID_B'
node --input-type=module <<'JS'
import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
const { PROJECT_ID: projectId, ACCOUNT_A, ACCOUNT_B } = process.env
const start = Date.now() + 3600000
const items = Array.from({length: 15}, (_, index) => {
  const itemId = 'video-' + String(index + 1).padStart(2, '0')
  const at = new Date(start + index * 60000).toISOString()
  return { itemId, source: {file: itemId + '.mp4'}, caption: itemId,
    targets: [ACCOUNT_A, ACCOUNT_B].map(accountId => ({account: {accountId}, at})) }
})
writeFileSync('campaign.json', JSON.stringify({version: 1, batchId: randomUUID(), projectId,
  timezone: 'America/Sao_Paulo', items}, null, 2), {flag: 'wx'})
JS
```

Para YouTube acrescente `options` no destino com `title`, `visibility` e `madeForKids`. Para TikTok confira o diagnóstico e as opções de privacidade permitidas e encaminhe cada confirmação ao titular. O instalador inclui FFprobe para validar arquivos locais.

## Pelo CLI

```sh
opensocial batch plan campaign.json --dry-run --json
opensocial batch apply campaign.json --jsonl
opensocial batch status BATCH_UUID --json
```

Confirme `canApply` e as 30 entradas antes de aplicar. Após uma interrupção, consulte o status e repita o mesmo `apply` com o mesmo arquivo. Cada linha de destino identifica mídia, conta, publicação e horário. O resumo retorna `scheduled` e `pendingApproval`. Saídas do CLI: 0 concluído, 1 falha de execução, 2 entrada ou lote inválido, 3 lote parcial ou pendente.

## Pelo MCP e pela API

1. No MCP local, `batches_plan_file` com `{"path":"campaign.json"}` resolve os arquivos e devolve `manifest` e `plan`. No REST ou MCP HTTP, use o manifesto com `mediaId` ou descritores `source.upload` com nome, SHA-256 e metadados do vídeo. Caminhos locais ficam no cliente. Envie `{"manifest": ...}` a `batches_plan`.

2. Se o plano for válido, envie o mesmo manifesto a `batches_register`. Para cada arquivo local, chame `batches_upload_file` com `batchId`, `itemId` e `path`. Em HTTP use `batches_upload` com `batchId` e `itemId` e envie os bytes à `uploadUrl` quando retornada. O estado `ready` permite reaproveitar a mídia.

3. Para cada par vídeo–conta, chame `batches_apply` com `batchId`, `itemId` e `accountId`. Use chaves de idempotência nas gravações. Consulte `batches_status` com `batchId`. Preserve os IDs em um novo login e retome apenas os pendentes. Em `awaiting_owner`, devolva o link de revisão. Em `unknown`, verifique o resultado remoto antes de reenviar.
