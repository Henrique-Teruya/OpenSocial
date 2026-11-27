# Arquitetura e contrato para agentes

O repositório separa `apps/web` (Next.js), `apps/api` (Fastify), `apps/worker` (processo de publicação) e `apps/connector` (MCP local). Os pacotes de domínio, banco, integrações e armazenamento são compartilhados. O serviço Fastify pode atender o Codex independentemente da renderização web. O worker tem controle próprio de concorrência e ciclo de vida.

```mermaid
flowchart LR
  B[Ponte no computador] --> REST
  B --> C1[IA autorizada pelo usuário]
  CLI[CLI distribuído com o desktop] --> REST
  UI[Chat e painel] --> REST[REST v1]
  A[Agente remoto] --> MCP[MCP HTTP]
  C[Codex local] --> L[Conector stdio]
  L --> REST
  REST --> D[Catálogo e autorização]
  MCP --> D
  D --> DB[(PostgreSQL)]
  W[Worker] --> DB
  R[Redis e BullMQ] --> W
  W --> S[Storage privado]
  W --> P[APIs oficiais]
```

## Interface pública

O catálogo executável em `packages/core/operations.ts` gera `GET /api/v1/catalog`, a especificação `GET /api/v1/openapi.json` e as ferramentas MCP. REST chama `POST /api/v1/operations/{nome}`. Cada operação descreve entrada, descrição, escopo e natureza da ação. Uma mutação REST recebe `Idempotency-Key`; o MCP solicita `requestKey`. O resultado repetido fica vinculado a workspace, ator e conteúdo do pedido. Versões protegem edição, agendamento e cancelamento concorrentes.

| Jornada manual | Ferramentas compartilhadas |
|---|---|
| Workspace, projetos e membros | `workspace_*`, `projects_*`, `members_*` |
| Escolher modelos, instruções, conversar e retomar | `studio_connections`, `studio_pair_start`, `studio_disconnect` e `chats_*` |
| Delegar e revogar | `agents_list`, `agents_create`, `agents_revoke` |
| Conectar conta e acompanhar o retorno humano | `accounts_connect`, `accounts_connection_status`, `accounts_list`, `accounts_disconnect` |
| Enviar, organizar, reproduzir e excluir arquivo | `media_begin`, PUT binário temporário, `media_list`, `media_preview`, `media_update`, `media_delete` |
| Compor e programar | `publications_suggest_time`, `publications_preview`, `publications_draft`, `publications_edit`, `publications_schedule`, `publications_cancel` |
| Calendário, detalhe e suporte | `publications_list`, `publications_get`, `publications_reconcile`, `audit_list` |
| Consultar e exportar | `analytics_overview`, `analytics_publication_counts`, `analytics_list`, `analytics_csv` |

Navegação, tema e abertura de janelas são preferências de apresentação. O agente pode consultar os dados subjacentes. O conector local acrescenta `media_upload_file` para ler um arquivo na pasta explicitamente autorizada e transmiti-lo em streaming. O painel usa a mesma autorização de upload. O gateway limita e inspeciona o arquivo antes de persistir a mídia no armazenamento privado.

## Implantação

O instalador desktop usa Tauri e inicia o serviço local com banco PGlite e biblioteca em disco. O perfil de servidor próprio encaminha as operações para a origem HTTPS escolhida. Em Docker, PostgreSQL é a fonte de verdade, Redis/BullMQ dispara ciclos de trabalho, e SeaweedFS fornece o endpoint S3. Drizzle integra a autenticação. As operações editoriais usam SQL parametrizado para controlar locks, índices e transações de modo explícito. O desenvolvimento local usa PostgreSQL embutido via PGlite, diretório privado de arquivos e worker no processo da API. Essa configuração permite executar os testes sem uma conta social. O fluxo de produção e a matriz de evidências estão no [guia de testes](10-testing-strategy.md).


Pedidos administrativos que exigem o titular criam um registro persistente. O agente recebe `action_required`, ID e link para Configurações e consulta `handoffs_get` depois. O proprietário aceita ou recusa em `handoffs_resolve`. Quando a operação gera uma chave, somente a pessoa que a aprovou recebe esse resultado. A lista de ferramentas é gerada dos módulos em `packages/core/ops`; a autorização e a transação são aplicadas por `execute`.
