# Produto e critério de sucesso

Criadores e equipes organizam vídeos prontos e operam várias contas em um workspace. Cada conta recebe um texto, um horário e um resultado próprios.

## Primeiro percurso

1. O proprietário conecta sua IA em Configurações. O chat abre uma conversa em branco com seleção dos modelos disponíveis.
2. O usuário escolhe um vídeo da biblioteca e pede ao chat uma legenda e hashtags. A IA prepara a proposta e o usuário confere vídeo, texto, destino e horário.
3. O operador ou agente escolhe contas, texto, hashtags, dados específicos da rede, horário e fuso. Confere a prévia por destino.
4. Um worker envia cada destino e consulta a confirmação oficial. O usuário pode reabrir o painel ou iniciar outra sessão do agente e obter os mesmos IDs, tentativas e métricas.
5. Se um destino exige reconexão, os outros conservam o agendamento e os resultados já obtidos.

## Produto entregue

O painel, a API REST e o MCP compartilham o catálogo de operações. O primeiro cliente é o Codex local via stdio. Clientes remotos usam HTTP com OAuth e PKCE ou um token delegado. O administrador define o alcance e a validade de cada delegação. O OpenSocial executa as operações sem serviço de inferência próprio.

O aplicativo inclui biblioteca, composição de posts, calendário, histórico de entrega, métricas, CSV, membros e auditoria. O desktop e o CLI acessam o perfil local ou servidor próprio. O modo simulado permite verificar o percurso completo antes da homologação dos adaptadores de YouTube, Instagram e TikTok em contas reais.

## Navegação da documentação

Consulte a [viabilidade das redes](02-api-feasibility.md), a [arquitetura e o catálogo](03-system-architecture.md), o [schema](04-database-design.md), os [adaptadores](05-integrations-design.md), os [estados](06-publication-lifecycle.md), as [métricas](07-analytics-design.md), a [experiência do painel](08-ui-ux-design.md), a [instalação segura](09-security-deployment.md), os [testes](10-testing-strategy.md), o [roteiro](11-implementation-roadmap.md) e as [decisões e pendências](12-decisions-and-risks.md).
