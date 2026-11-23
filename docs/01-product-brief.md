# Produto e critério de sucesso

Criadores, estúdios e equipes editam mídias em conversa e operam várias contas a partir de um workspace. Um projeto agrupa os arquivos e as campanhas. O arquivo pode ser reutilizado. Cada conta recebe uma publicação independente e conserva seu próprio resultado.

## Primeiro percurso

1. O proprietário conecta sua IA em Configurações. O chat abre uma conversa em branco com seleção dos modelos disponíveis.
2. O usuário anexa mídias, seleciona documentos Markdown e envia o pedido. O agente devolve a edição ao chat. A conversa admite revisões e mantém os arquivos anteriores.
3. O operador ou agente escolhe contas, texto, hashtags, dados específicos da rede, horário e fuso. Confere a prévia por destino.
4. Um worker envia cada destino e consulta a confirmação oficial. O usuário pode reabrir o painel ou iniciar outra sessão do agente e obter os mesmos IDs, tentativas e métricas.
5. Se um destino exige reconexão, os outros conservam o agendamento e os resultados já obtidos.

## Produto entregue

O painel, a API REST e o MCP compartilham o catálogo de operações. O primeiro cliente é o Codex local via stdio. Clientes remotos usam HTTP com OAuth e PKCE ou um token delegado. O administrador define o alcance e a validade de cada delegação. O OpenSocial executa as operações sem serviço de inferência próprio.

A versão inclui biblioteca, composer, calendário, filtros, histórico, painel de métricas, CSV, membros, auditoria e Docker. YouTube e Instagram têm adaptadores oficiais cuja homologação depende de contas reais. A simulação local é identificada como tal. TikTok oferece conexão de perfil via Login Kit. Direct Post e X permanecem no roteiro. O chat admite edição criativa, dublagem e instruções personalizadas.

## Navegação da documentação

Consulte a [viabilidade das redes](02-api-feasibility.md), a [arquitetura e o catálogo](03-system-architecture.md), o [schema](04-database-design.md), os [adaptadores](05-integrations-design.md), os [estados](06-publication-lifecycle.md), as [métricas](07-analytics-design.md), a [experiência do painel](08-ui-ux-design.md), a [instalação segura](09-security-deployment.md), os [testes](10-testing-strategy.md), o [roteiro](11-implementation-roadmap.md) e as [decisões e pendências](12-decisions-and-risks.md).
