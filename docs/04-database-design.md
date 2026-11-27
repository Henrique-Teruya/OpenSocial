# Persistência e evolução

As migrações numeradas em `packages/database` rodam sob lock transacional e registram sua versão em `schema_versions`. O modo local e o PostgreSQL do Compose usam as mesmas instruções SQL. Datas persistidas incluem o instante em UTC, e cada agendamento armazena o fuso IANA solicitado.

| Conjunto | Relações e responsabilidade |
|---|---|
| Identidade | Tabelas de usuário, sessão, conta de autenticação e verificação do Better Auth. Um usuário participa de vários workspaces por `members`, com papel owner, editor ou viewer. |
| Delegação | `grants` contém workspace, concedente, escopos, lista de contas, expiração, revogação e digest do segredo. Uma lista vazia concede zero contas. Uma lista nula abrange todas, inclusive futuras conexões. Escopos de biblioteca e projeto são concedidos para o workspace. |
| Integração | `social_accounts` é única por workspace, plataforma e identificador remoto. `credentials` separa o material criptografado. `oauth_flows`, clientes e códigos de curta duração representam etapas de consentimento. |
| Conteúdo | `projects` e `media` pertencem ao workspace. Cada arquivo tem chave interna, estado de ingestão e metadados. O grupo guarda a intenção editorial, a mídia e o projeto. A publicação por conta guarda o conteúdo final e a visibilidade. |
| Entrega | `publications` relaciona grupo e conta, com unicidade do par. Campos de versão, ator, concessão, horários e checkpoint permitem rastrear uma tentativa. `attempts` é a linha do tempo. `jobs` registra o trabalho durável, instante de execução, lease e tentativas. |
| Medição | `metrics` versiona nome e unidade por plataforma. `snapshots` é único por destino, janela de coleta e métrica. Valor nulo exige estado de disponibilidade. |
| Auditoria | `audit` registra quem realizou qual operação, seu objeto e horário. `requests` retém a impressão do pedido e o resultado cifrado para repetir uma intenção sem duplicá-la. |

Referências compostas ligam projeto, mídia, conta e grupo ao mesmo workspace. Consultas de destino também aplicam as contas da delegação. Índices de agenda e vencimento atendem calendário e worker. A mídia vinculada a publicações tem exclusão bloqueada; arquivos avulsos excluídos e uploads abandonados passam por limpeza. O procedimento de restauração deve incluir banco, mídia e a chave que abre as credenciais.

## Conversas e conexões

`chats` organiza as conversas por usuário, projeto e workspace. A tabela `chat_runs` guarda pedido, modelo, resposta, estado e propostas de publicação por turno. `studio_links` vincula o provedor autorizado ao usuário. `social_apps` permite ao titular de uma instalação independente manter sua configuração de OAuth cifrada.
