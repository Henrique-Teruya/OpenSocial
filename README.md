# OpenSocial

Serviço por assinatura da Seele 7th para editar vídeo, áudio e imagem em conversa com sua IA. Solte os arquivos no chat, escolha o modelo e inclua instruções com `@`. As versões ficam na conversa e na biblioteca. O calendário, as publicações e as métricas continuam disponíveis na navegação lateral.

## Instalação de desenvolvimento

Requisitos: Docker Desktop ou Docker Engine com Compose e Node.js 22.18+ para o assistente de configuração. A aplicação usa Node 24 na imagem.

```sh
npm run setup
docker compose up -d --build
```

Abra [o estúdio local](http://localhost:3000) e crie sua conta. A instalação usa PostgreSQL, Redis/BullMQ, SeaweedFS, API, worker e painel. O assistente gera segredos distintos no arquivo privado `.env`. Também é possível copiar `.env.example` e preencher as chaves manualmente. Para abrir o produto a outras máquinas, configure uma origem HTTPS, proxy e limites de upload adequados. [Instalação, OAuth e recuperação](docs/09-security-deployment.md)

## Conectar a IA e editar

1. No computador onde estão as contas de IA, instale as dependências com `npm ci`. Com o Docker ativo e a imagem do OpenSocial construída, execute `npm run studio` na pasta do projeto. O modo `npm run dev` já inicia a ponte. Use a mesma origem PUBLIC_URL no navegador e na ponte.
2. Em **Configurações → Inteligências artificiais**, clique em **Conectar** no cartão ChatGPT (Codex), Claude ou Antigravity. O provedor utiliza seu login local. O Codex precisa estar no PATH, o Claude usa Claude Code e o Antigravity usa `agy`. O navegador pode solicitar acesso à rede local. A autorização do workspace vale 30 dias e pode ser renovada ou encerrada no cartão.
3. Abra **Nova conversa**. O seletor reúne os modelos das contas conectadas. A instalação antiga do Antigravity oferece o modelo padrão se seu CLI ainda não tiver seleção individual. Escreva o pedido, adicione arquivos ou selecione a biblioteca e escolha **Ferramentas**. Pressione Enter para enviar e Shift+Enter para inserir uma linha.
4. Experimente “Anime a palavra ESTÚDIO no centro deste vídeo” com **Kinetic Typography**. Na resposta, reproduza o resultado e peça outra versão. **Criar publicação** abre o formulário com o vídeo selecionado.
5. Para dublar, prepare o renderizador de voz com `npm run studio:voice`, depois clique em **Atualizar modelos** no cartão de IA para reiniciar sua ponte. A imagem contém Whisper, Kokoro e OpenVoice V2 para português brasileiro e inglês. O processamento de mídia usa CPU local. O agente recebe o pedido, os documentos, os metadados e os resultados das análises necessárias, incluindo transcrições. [Ferramentas de edição](tools)

Adicione um arquivo UTF-8 `.md` à pasta `tools/`. A primeira linha de título dá nome à ferramenta. O corpo inteiro entra no prompt na ordem da seleção. Em Compose, a pasta é montada na API, e a lista se atualiza sem reconstruir a imagem.

## Conectar as redes sociais

Em **Contas**, escolha **Conectar com Google** para o YouTube ou **Conectar com Instagram/TikTok** no cartão correspondente. Faça login na própria rede e autorize o OpenSocial. Você volta à lista com a conta conectada.

O operador registra o OpenSocial uma vez por provedor. Para habilitar o login em todos os workspaces, use as credenciais da instalação em `.env` e reaplique o Compose. O proprietário também pode ativar uma rede só para seu workspace em **Configurações → Aplicativos das redes sociais**. Esse painel tem os links em ordem, o endereço exato de retorno e os campos privados de ID e segredo. As chaves do workspace ficam cifradas. Em Contas, uma rede pendente exibe o estado **Aguardando ativação pelo administrador**.

| Rede | Preparação única |
|---|---|
| YouTube | Ative YouTube Data API v3 e YouTube Analytics API. Crie um cliente OAuth web, registre o retorno e entre com o Google que administra o canal. Em modo de teste, inclua o usuário no consentimento. [Google OAuth](https://developers.google.com/youtube/v3/guides/auth/server-side-web-apps) |
| Instagram | Configure Instagram Login no aplicativo da Meta, com o ID e segredo Instagram, e registre o retorno HTTPS. Use uma conta Criador ou Empresa. O nível de acesso depende de quem administra a conta. [Business Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login) |
| TikTok | Cadastre um app com Login Kit Web, retorno HTTPS e escopo `user.info.basic`. A implementação conecta o perfil. Publicação direta depende de um adaptador adicional, da permissão `video.publish` e da auditoria para visibilidade pública. [Login Kit](https://developers.tiktok.com/doc/login-kit-web/) · [Direct Post](https://developers.tiktok.com/doc/content-posting-api-get-started/) |

## Experimentar sem conta social

Com Node.js 24 e FFmpeg/FFprobe no PATH:

```sh
npm ci
ENABLE_SIMULATED=true npm run dev
```

O modo local guarda banco e vídeos em `.data/`. No Compose, habilite `ENABLE_SIMULATED=true` em `.env` e reaplique `docker compose up -d`. Em **Contas**, adicione um destino de simulação. Na **Biblioteca**, envie um MP4. Em **Nova publicação**, escolha o vídeo e a conta, confira a prévia e selecione publicar ou agendar. A simulação produz um ID local e identifica as métricas sociais como indisponíveis.

## Conectar o Codex local

1. Com as dependências instaladas por `npm ci`, abra **Configurações → Agentes e permissões** no painel. Escolha a conta e os escopos necessários. Para o fluxo do vídeo, use leitura, mídia, publicação e analytics. Copie a credencial para a variável de ambiente `OPENSOCIAL_TOKEN` no processo que iniciará o Codex.
2. Configure o servidor MCP abaixo no arquivo de configuração do Codex. Substitua os dois caminhos absolutos. A pasta de vídeos é o limite de leitura do conector; links simbólicos são resolvidos antes da verificação.
3. Em uma nova sessão, peça ao Codex para listar os projetos e contas do OpenSocial. Depois peça: *Envie lançamento.mp4 da pasta autorizada, valide a legenda para o Canal local, agende para amanhã às 18h no fuso America/Sao_Paulo e me devolva o ID.* Outra sessão pode chamar `publications_get` com esse ID.

```toml
[mcp_servers.opensocial]
command = "node"
args = ["/caminho/absoluto/OpenSocial/scripts/opensocial-mcp.mjs"]
env_vars = ["OPENSOCIAL_TOKEN"]

[mcp_servers.opensocial.env]
OPENSOCIAL_URL = "http://localhost:3000"
OPENSOCIAL_MEDIA_ROOT = "/caminho/absoluto/Videos"
```

Use a mesma origem configurada em PUBLIC_URL. Para clientes remotos, o servidor HTTP está em `/mcp`. Ele oferece descoberta OAuth, registro de cliente público e Authorization Code com PKCE S256. As permissões e contas são aprovadas pelo proprietário no navegador. A autorização remota dura até 24h; depois o cliente inicia nova autorização. O token delegado emitido no painel também funciona como Bearer.

## Integrações e operação

| Destino | Implementação |
|---|---|
| YouTube | OAuth de canal, upload retomável, título e visibilidade explícitos, verificação de processamento e consulta ao YouTube Analytics. |
| Instagram | Instagram Login profissional, Reel por contêiner, URL assinada para a Meta, confirmação e insights. Requer HTTPS externamente acessível. |
| Simulação | Fluxo editorial local, inclusive recuperação pelo worker, sem contato com redes sociais. |
| TikTok | Login Kit Web e identificação do perfil. Direct Post e métricas seguem no roteiro. |
| X | Viabilidade documentada, com ativação posterior. |

Os adaptadores reais precisam ser homologados nas contas do operador. A [matriz de APIs](docs/02-api-feasibility.md) registra escopos, quotas, revisão e fontes.

O contrato OpenAPI está em [GET /api/v1/openapi.json](http://localhost:3000/api/v1/openapi.json). A API aceita cookie de sessão ou delegação Bearer. No painel, o catálogo em Configurações permite inspecionar os esquemas. Para uma gravação REST, forneça o cabeçalho `Idempotency-Key`. MCP usa `requestKey`. Listas paginadas usam `limit` e `offset`. Resultados de upload, processamento e confirmação são estados diferentes.

## Verificar

```sh
npm run lint
npm test
npm run build
```

O teste de navegador sobe uma instalação isolada nas portas 43991 e 4100. Ele gera um MP4 temporário, opera o conector local via stdio, consulta via MCP HTTP e confere o mesmo resultado no painel. Use Chromium do Playwright ou o Google Chrome instalado.

```sh
npx playwright install chromium
npm run test:browser
# Com Google Chrome instalado:
BROWSER_CHANNEL=chrome npm run test:browser
```

Consulte o [guia do produto e índice técnico](docs/01-product-brief.md), o [roteiro](docs/11-implementation-roadmap.md) e as [decisões de lançamento](docs/12-decisions-and-risks.md). Consulte a [licença desta edição](LICENSE) e a [operação comercial](docs/assinaturas.md).
