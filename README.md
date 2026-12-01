# OpenSocial

**Agende vídeos em lote no TikTok, no Instagram e no YouTube com a IA que você já usa.** O OpenSocial é o estúdio da **Seele 7th** para quem cria conteúdo e cuida de várias contas. Ele reúne os vídeos, o calendário e os resultados no seu computador ou servidor.

## Como distribuir milhares de vídeos sem preparar cada postagem à mão?

Uma equipe com 1.000 vídeos para distribuir em três redes tem 3.000 publicações para preparar. Para cada conta, alguém precisa adaptar a legenda, escolher hashtags que façam sentido para o público, encontrar um horário livre e conferir se o vídeo foi ao ar.

No OpenSocial, você importa cada vídeo uma vez e organiza a campanha em lotes de até **50 vídeos**, com até **20 contas de destino por vídeo**. No exemplo acima, são 20 lotes. Você pode agendar um lançamento para o mesmo horário nas três redes ou escolher horários diferentes por conta. No TikTok, o titular confirma cada vídeo. Em **Publicações**, acompanhe quais envios cada rede confirmou e quais precisam de atenção.

## Coloque sua IA para trabalhar na campanha

Conecte o ChatGPT no estúdio ou use um agente como Codex ou Claude via MCP. O *harness* do OpenSocial é o conjunto de ferramentas que permite à sua IA consultar a biblioteca, o calendário e as métricas das contas autorizadas, preparar legendas e hashtags por rede e agendar as publicações que você revisar.

> “Prepare o vídeo da trilha para Instagram, TikTok e YouTube. No Instagram, destaque o lugar. No TikTok, abra com uma pergunta. No YouTube, sugira um título que alguém usaria para procurar essa trilha. Escolha hashtags relevantes e me mostre a legenda e o melhor horário sugerido para cada conta antes de agendar.”

Para sugerir horários, o estúdio consulta a agenda e as preferências de cada conta. No Instagram e no TikTok, também considera o histórico de visualizações quando há dados suficientes. Depois de publicar, use as métricas disponíveis para descobrir quais vídeos atraíram seu público e orientar a próxima campanha.

[Experimente com o vídeo de exemplo](#executar-o-projeto-localmente) · [Conecte sua IA](#chat-e-agentes) · [Prepare uma campanha em lote](#agendar-lotes-de-vídeo)

## Executar o projeto localmente

Instale Git, Node.js 24 com npm e FFmpeg com FFprobe. Confira no terminal se `node --version`, `npm --version`, `ffmpeg -version` e `ffprobe -version` mostram as versões instaladas. Em seguida, execute no PowerShell, macOS ou Linux:

```sh
git clone https://github.com/Seele-7th/OpenSocial.git
cd OpenSocial
npm ci
npm run dev
```

Abra [o estúdio local](http://localhost:3000/estudio) e selecione **Criar uma conta**. Em uma cópia recém-clonada, o modo de desenvolvimento já habilita a simulação. Você pode fazer o exemplo abaixo sem Docker, chaves de API ou contas em redes sociais. Mantenha o terminal aberto enquanto usa o estúdio. Para encerrar, pressione `Ctrl+C`. Para retomar, execute `npm run dev` na mesma pasta. A biblioteca, o banco local e a chave da instalação ficam em `.data/` por padrão.

### Exemplo: agendar o vídeo da trilha

1. Em **Contas → Simulação**, digite `Equipe de trilha` em **Nome do destino de teste** e clique em **Adicionar**.
2. Em **Biblioteca → Enviar mídia**, selecione o vídeo de oito segundos incluído no projeto. Ele está em [apps/site/assets/entre-picos.mp4](apps/site/assets/entre-picos.mp4). Aguarde o vídeo aparecer na biblioteca.
3. Em **Publicações → Nova publicação**, escolha `entre-picos.mp4`, marque **Equipe de trilha** e escreva a legenda “O sol nasceu entre os picos. Quem vem na próxima trilha?”.
4. Em **Entrega**, selecione **Escolher data e hora**. Escolha amanhã às 18h e informe o fuso `America/Sao_Paulo`. Clique em **Prévia**, confira a legenda e o destino e clique em **Agendar**.
5. Abra **Calendário** no dia escolhido e clique na publicação. Confira a conta, o horário no fuso selecionado e o estado **Agendada**. O destino de simulação processa o envio localmente.

Para repetir o percurso com uma conta real, consulte a [configuração das redes sociais](#contas-sociais). A publicação depende das permissões concedidas pela plataforma e pelo titular da conta.

## Instalação

A [pré-release 0.1.1](https://github.com/Henrique-Teruya/OpenSocial-Downloads/releases/tag/v0.1.1-test.1) oferece instaladores de teste para macOS Apple Silicon e Intel, Windows x64 e Debian/Ubuntu x86-64. O [guia do desktop](desktop/README.md) descreve a compilação e o empacotamento. Os instaladores, o código correspondente e os arquivos de verificação ficam na [distribuição pública](https://github.com/Henrique-Teruya/OpenSocial-Downloads/releases). O instalador inclui o CLI, o runtime local, o serviço de publicação, o manual offline e oito skills de TikTok.

No desktop 0.1.1, abra o aplicativo ou execute a CLI diretamente. O primeiro acesso cria um estúdio privado para o usuário do sistema, sem pedir nome, e-mail ou senha. Ao atualizar de uma versão que tinha cadastro, abra o aplicativo e confirme a conta existente uma vez. Para usar um servidor próprio ou Cloud, escolha a origem HTTPS em **Instalação e serviço** e entre com a conta daquele servidor. A biblioteca e os agendamentos pertencem ao perfil em que foram criados. Fechar a janela mantém o serviço local em segundo plano. Uma máquina desligada, suspensa ou sem internet pode perder a janela de envio. Atrasos acima de cinco minutos em publicações ainda não iniciadas exigem revisão. No modo servidor, o servidor precisa ter recebido o arquivo e estar ligado na hora agendada.

```sh
opensocial profile show
opensocial doctor --json
opensocial accounts list --json
opensocial skills list
opensocial docs read agents
```

## Chat e agentes

Conecte o ChatGPT, o Claude Code ou o Antigravity em **Configurações → Inteligências artificiais** e conclua o consentimento da sua conta no navegador. Para os dois últimos, instale e mantenha atualizado o cliente oficial no computador. Peça, por exemplo, “Quais vídeos tiveram mais visualizações nesta semana?” ou “Prepare a legenda e sugira um horário para este vídeo”. Confira o arquivo, o destino, a legenda e a data antes de confirmar. O TikTok tem revisão individual de privacidade e consentimento.

Para usar um cliente externo, instale o próprio cliente e escolha um dos comandos abaixo. O configurador registra o MCP e instala as skills no diretório do cliente. Reinicie a sessão do agente e consulte `agents_connection`. Para autorizar a leitura de arquivos locais, configure `OPENSOCIAL_MEDIA_ROOT` no ambiente do conector.

```sh
opensocial agents setup codex
opensocial agents setup claude
opensocial agents setup antigravity
```

No modo manual do cliente MCP, use o comando `opensocial` e o argumento `mcp`. Para um servidor remoto, a rota `/mcp` também oferece OAuth com PKCE. O desktop fornece delegações locais independentes para CLI e MCP. O painel de integrações permite limitar ou revogar o acesso. Com um perfil remoto, use `opensocial login` para autorizar as ferramentas no navegador e guardar a delegação no cofre do sistema. Na edição de desenvolvimento para Linux, esse cofre usa Secret Service e `secret-tool`.

## Contas sociais

Em **Contas**, selecione a rede e abra a autorização. Quando houver um código na tela, digite-o no navegador, autorize a conta e volte para **Concluí a autorização**. Em uma instalação com autorização gerenciada, o cadastro de desenvolvedor pertence ao OpenSocial. A opção avançada em Configurações aceita credenciais próprias por workspace.

A conexão gerenciada depende da rede habilitada pelo operador. O instalador inclui os adaptadores. A distribuição de teste, por si só, não assegura acesso público. A pessoa que usa o OpenSocial autoriza a **conta social** no navegador. O administrador só precisa de um **aplicativo de desenvolvedor** para a modalidade de credenciais próprias. Um fork independente pode registrar seu próprio aplicativo. O acesso gerenciado segue o produto e o uso aprovados pela plataforma.

| Rede | Configuração de um operador com credenciais próprias |
| --- | --- |
| YouTube | Ative YouTube Data API v3 e YouTube Analytics API. Cadastre um cliente OAuth web e o retorno `PUBLIC_URL/api/social/youtube/callback`. Autorize upload, leitura do canal e analytics para os recursos correspondentes. |
| Instagram | Use uma conta Business ou Creator. Para Login Unificado, cadastre o ID e o segredo Meta, o ID da configuração e o retorno HTTPS `PUBLIC_URL/api/social/instagram/callback`. A configuração precisa incluir publicação e insights para oferecer as duas funções. |
| TikTok | Cadastre Login Kit Web e o retorno HTTPS `PUBLIC_URL/api/social/tiktok/callback`. Direct Post usa `video.publish`. Os escopos opcionais `video.list` e `user.info.stats` habilitam leitura de vídeos públicos e seguidores. A revisão de privacidade e consentimento ocorre por vídeo. |

Configure as credenciais em **Configurações → Aplicativos das redes sociais** ou use as variáveis de `.env.example`. No fluxo local de credenciais próprias, Instagram e TikTok precisam do retorno HTTPS exibido no painel. No TikTok, habilite apenas capacidades concedidas à sua integração. A ativação de uma variável local não concede permissão no provedor. [Configuração por rede e callback local](docs/09-security-deployment.md#configurar-as-redes)

**Operadores do serviço de autorização** podem configurar uma instalação de homologação com os passos abaixo. Antes de oferecer o serviço a terceiros, valide o modelo de instalação e distribuição com cada plataforma. A implementação atual entrega um token de acesso da rede à instalação que o usuário autorizou.


1. No servidor HTTPS do operador, configure `PUBLIC_URL`, um `APP_SECRET` persistente e exclusivo, as credenciais oficiais das redes e `OPENSOCIAL_AUTH_SERVER=true`. Registre no provedor o retorno `https://SEU-DOMINIO/api/broker/callback/youtube`, `/instagram` ou `/tiktok`, substituindo o último segmento para cada rede.
2. Nas instalações e nos pacotes de distribuição, defina `OPENSOCIAL_AUTH_URL` com a origem HTTPS do operador e `OPENSOCIAL_AUTH_NETWORKS` com as redes liberadas, separadas por vírgulas. Os clientes recebem esses dois parâmetros públicos. As chaves de desenvolvedor ficam no servidor de autorização.
3. Homologue conexão, renovação, publicação e métricas em contas autorizadas. Para TikTok, configure também o modo `TIKTOK_POSTING` e os escopos de leitura aprovados no serviço de autorização e na instalação. Para Instagram local, use Login Unificado com upload direto. Instalações que usam a integração antiga de Reels precisam de um endereço público HTTPS para o arquivo.

## Executar pelo código-fonte

Para desenvolver a partir do GitHub, siga os passos em [Executar o projeto localmente](#executar-o-projeto-localmente). Para reproduzir a versão distribuída com os instaladores, use o pacote abaixo.

Baixe `OpenSocial-0.1.1-source.tar.gz` e `SHA256SUMS.txt` na mesma pasta. Os comandos abaixo usam um shell de macOS ou Linux. [Arquivos da pré-release](https://github.com/Henrique-Teruya/OpenSocial-Downloads/releases/tag/v0.1.1-test.1)

```sh
arquivo=OpenSocial-0.1.1-source.tar.gz
awk -v f="$arquivo" '$2 == f' SHA256SUMS.txt | shasum -a 256 -c - &&
  tar -xzf "$arquivo" && cd OpenSocial-0.1.1
```

Em Linux com GNU coreutils, use `sha256sum -c -` no lugar de `shasum -a 256 -c -`.

O pacote 0.1.1 gerado com `npm run package:source` inclui os guias, os testes e o contexto completo do Docker. A CI extrai e exercita esse mesmo arquivo antes de entregá-lo como artefato.

### No computador, sem Docker

Na pasta extraída, execute `npm ci` e `npm run dev`. O comando inicia a interface, a API com o publicador e a ponte de IA. Abra [o estúdio local](http://localhost:3000/estudio).

Em outro terminal, na mesma pasta, autorize o CLI. O login abre o navegador e salva a delegação no cofre do sistema. No Linux, disponibilize o Secret Service e o utilitário `secret-tool` no computador em que o CLI roda.

```sh
npm run cli -- login --url http://localhost:3000
npm run cli -- accounts list --json
npm run cli -- skills list
OPENSOCIAL_CLI_PATH="$PWD/scripts/opensocial.mjs" npm run cli -- agents setup codex
```

Abra uma nova sessão do Codex e consulte `agents_connection`. O caminho absoluto aponta para esta cópia do fonte. No desktop instalado, use diretamente `opensocial agents setup codex`. A conexão de uma rede real pelo titular e a autorização do provedor de IA são etapas independentes do login no estúdio.

### Em um servidor próprio com HTTPS

Use um host que permaneça ligado, Docker Engine com Compose v2 e Node.js 24 com npm para gerar o arquivo de configuração. Na raiz do projeto, execute `npm run setup`. Ele cria um `.env` privado com chaves aleatórias na primeira execução. Guarde esse arquivo com o backup.

Para testar apenas no próprio host, mantenha `PUBLIC_URL=http://localhost:3000` e rode `docker compose up -d --build`. Para acesso externo com o Caddy fornecido, aponte o DNS do domínio para o servidor, disponibilize as portas 80 e 443 e **acrescente ou atualize** estes valores no `.env`. Preserve as chaves que o setup gerou.

```dotenv
STUDIO_HOST=social.exemplo.com
PUBLIC_URL=https://social.exemplo.com
BILLING_MODE=local
```

Substitua o domínio e use os mesmos dois arquivos Compose nas operações desse servidor.

```sh
docker compose -f compose.yaml -f compose.hosted.yaml config -q
docker compose -f compose.yaml -f compose.hosted.yaml up -d --build
docker compose -f compose.yaml -f compose.hosted.yaml ps
curl -fsS https://social.exemplo.com/health
```

Abra `https://social.exemplo.com/estudio` e crie a conta na instalação. O banco PostgreSQL, o Redis e o armazenamento S3 usam volumes do servidor. O publicador roda no serviço `worker`. Em caso de atraso, consulte `docker compose -f compose.yaml -f compose.hosted.yaml logs --tail=80 api worker`. No desktop do usuário, selecione o perfil do servidor para que CLI, MCP e painel consultem a mesma biblioteca.

```sh
opensocial profile use https://social.exemplo.com
opensocial login
opensocial doctor --json
opensocial delivery health --json
```

Se usar o CLI pelo fonte no seu computador, indique a mesma origem nas chamadas. Para um cliente MCP que inicia processos fora desse terminal, configure o executável absoluto `scripts/opensocial.mjs` com os argumentos `mcp --url https://social.exemplo.com` no cliente.

```sh
export OPENSOCIAL_URL=https://social.exemplo.com
npm run cli -- login --url "$OPENSOCIAL_URL"
npm run cli -- delivery health --json
```

Para atualizar, faça uma cópia consistente do PostgreSQL e das mídias, preserve o `.env` com o mesmo `APP_SECRET`, obtenha a versão desejada e reaplique o mesmo comando `up -d --build` no mesmo projeto Compose. Verifique `/health`, a biblioteca e os destinos pendentes após o reinício. O guia de operação detalha a restauração em volumes separados e o tratamento de trabalhos vencidos. [Backup e restauração](docs/09-security-deployment.md#backup-e-restauração)

### Autenticação e organizações do Better Auth

Em servidores, na Cloud e no ambiente de desenvolvimento web, o login usa Better Auth com e-mail e senha. O plugin `organization` usa os workspaces e membros existentes: a migração mantém os IDs, contas conectadas, projetos, configurações e convites anteriores. A seleção do estúdio fica na sessão e no perfil do usuário no banco, para retomar o mesmo workspace após sair e entrar novamente, inclusive em outro navegador. As funções continuam sendo `owner`, `editor` e `viewer`.

Mantenha o mesmo banco (`DATABASE_URL` ou `DATA_DIR`, padrão `.data`) e o mesmo `APP_SECRET` entre reinícios. Essa chave também protege as credenciais das redes conectadas. O cadastro pertence à instalação em que foi criado. `PUBLIC_URL` deve corresponder à origem usada no navegador; o frontend encaminha `/api/auth` para a API na mesma origem.

Para conectar o Better Auth Infrastructure a um servidor, configure `BETTER_AUTH_API_KEY` no arquivo privado `.env` e recrie a API com `docker compose up -d --build api`. No projeto do Better Auth, cadastre a URL HTTPS do servidor. O painel consulta os usuários dessa instalação.

O plugin `dash` é ativado quando essa chave está configurada; login e organizações funcionam sem ela. Em desenvolvimento, `npm run dev` carrega o `.env`. Para executar a API isoladamente com esse arquivo, use `node --env-file=.env --import tsx apps/api/main.ts`.

Valide a migração e a persistência com `node --import tsx --test tests/auth.test.ts`. Com o frontend em execução, `npm run test:auth:browser` verifica cadastro, logout e retorno ao estúdio usando um banco temporário. Use `BROWSER_CHANNEL=chrome` para executar com o Chrome instalado, ou instale o Chromium com `npx playwright install chromium`. `OPENSOCIAL_AUTH_BROWSER_URL` permite indicar outra origem local do frontend.

Para iniciar o túnel automaticamente com `npm run dev`, instale o agente ngrok e configure sua conta nele. Defina `BETTER_AUTH_TUNNEL_URL=https://SEU-DOMINIO.ngrok-free.dev` no `.env`, usando a mesma **Base URL** cadastrada no Better Auth. O campo **Base Path** usa `/api/auth`. O comando aguarda a API responder, inicia o túnel para a porta de `PORT` e encerra o agente ao parar o OpenSocial. A política em `scripts/ngrok-better-auth.yml` encaminha somente as rotas protegidas do painel e a inspeção de requisições fica desativada.

O executável é procurado em `.data/bin/ngrok` (`ngrok.exe` no Windows) e depois no `PATH`. `BETTER_AUTH_NGROK_BIN` permite indicar outro caminho. A configuração privada `.data/ngrok.yml` é usada quando existe; `BETTER_AUTH_NGROK_CONFIG` permite indicar outro arquivo. Sem arquivo específico, o agente usa sua configuração padrão. Mantenha os tokens apenas nesses arquivos privados. Deixe `BETTER_AUTH_TUNNEL_URL` vazio para desativar o início automático.

O túnel precisa permanecer em execução para o dashboard consultar os usuários do banco local. Se o agente falhar, o OpenSocial continua funcionando localmente e informa o erro no terminal. Ao mudar a porta, basta reiniciar `npm run dev`; o túnel acompanha a configuração. Se a URL pública mudar, atualize também a **Base URL** do projeto. Um túnel offline pode aparecer como **Connection Failed** junto de **Dash Plugin Not Enabled**, mesmo quando o plugin está habilitado na API.

## Agendar lotes de vídeo

Crie um manifesto JSON com `version: 1`, um UUID novo para `batchId` e o ID do projeto. Use os IDs retornados por `accounts list` ou, para redes sociais, a combinação de plataforma e @. Informe o fuso IANA e use datas futuras com deslocamento explícito ou `Z`. Troque datas e IDs do exemplo pelos valores da campanha.

```json
{
  "version": 1,
  "batchId": "054e5c3a-10e1-4d52-a8b1-9bc19d93aae7",
  "projectId": "id-do-projeto",
  "timezone": "America/Sao_Paulo",
  "items": [
    {
      "itemId": "video-01",
      "source": { "file": "video-01.mp4" },
      "caption": "Legenda da campanha",
      "targets": [
        {
          "account": { "platform": "youtube", "handle": "@teruyadev" },
          "at": "2027-07-01T18:00:00-03:00",
          "options": { "title": "Vídeo 01", "visibility": "public", "madeForKids": false }
        },
        {
          "account": { "accountId": "id-da-conta-instagram" },
          "at": "2027-07-01T19:00:00-03:00"
        }
      ]
    }
  ]
}
```

Para vídeos que já estão prontos na biblioteca do projeto, use `"source": { "mediaId": "id-do-video" }`. O instalador já inclui a inspeção de mídia. Em desenvolvimento, disponibilize FFmpeg e FFprobe no PATH. O caminho é relativo ao manifesto. Por padrão, o CLI permite vídeos sob a pasta do manifesto. Para usar outra pasta autorizada, configure `OPENSOCIAL_MEDIA_ROOT` ou use `--media-root`. O CLI aceita um manifesto de até 50 vídeos, com até 20 destinos por vídeo.

```sh
opensocial batch plan campanha.json --dry-run --json
opensocial batch apply campanha.json --jsonl
opensocial batch status 054e5c3a-10e1-4d52-a8b1-9bc19d93aae7 --json
```

A pré-validação confere mídia, datas, contas, visibilidade e permissões antes de reservar ou enviar vídeos. Confira o nome, o @ e o estado de cada destino. A aplicação retorna uma linha JSON por destino e uma linha final com o resumo. Códigos de saída:

| Código | Resultado                                                                                                                   |
| ------ | --------------------------------------------------------------------------------------------------------------------------- |
| 0      | Comando concluído. No agendamento, todos os destinos foram agendados ou avançaram para envio, processamento ou confirmação. |
| 1      | Falha de conexão, credencial ou execução.                                                                                   |
| 2      | Entrada inválida ou lote bloqueado na validação inicial.                                                                    |
| 3      | Lote parcial ou com destinos que precisam de ação.                                                                          |

Em caso de interrupção, repita a aplicação com o mesmo manifesto e o mesmo UUID. O estúdio retoma os destinos pendentes e preserva IDs e resultados mesmo após um novo login. Use o status para distinguir agendado de confirmado pela rede. Um resultado incerto pede conferência antes de reenviar. Se alterar o conteúdo da campanha, use um novo UUID e consulte o lote anterior para evitar repetir o que já foi agendado.

Se a delegação vencer antes da data de um destino, o link de aprovação abre o lote em **Revisão de agendamentos**. O titular confere vídeo, conta, legenda e horário antes de aprovar os destinos pendentes. Os envios ao TikTok têm confirmação separada por vídeo e seguem a elegibilidade da conta.

Pela API ou pelo MCP, o fluxo usa `batches_plan`, `batches_register`, `batches_upload`, `batches_apply` e `batches_status`. Envie um `mediaId` ou um descritor de upload com nome, metadados e SHA-256 no manifesto da API. No MCP local, `batches_plan_file` produz esse manifesto e `batches_upload_file` envia o arquivo da pasta autorizada depois do registro.

## Integrações e operação

| Destino   | Implementação                                                                                                                     |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| YouTube   | OAuth de canal, upload retomável, título e visibilidade explícitos, verificação de processamento e consulta ao YouTube Analytics. |
| Instagram | Login Unificado, upload direto de Reels, confirmação e insights conforme as permissões da conta.                                  |
| Simulação | Fluxo editorial local, inclusive recuperação pelo worker, sem contato com redes sociais.                                          |
| TikTok    | Login Kit Web, identificação do perfil e Direct Post conforme a configuração e a elegibilidade.                                   |
| X         | Viabilidade documentada, com ativação posterior.                                                                                  |

Os adaptadores reais precisam ser homologados nas contas do operador. A [matriz de APIs](docs/02-api-feasibility.md) registra escopos, quotas, revisão e fontes.

O contrato OpenAPI está em [GET /api/v1/openapi.json](http://localhost:3000/api/v1/openapi.json). A API aceita cookie de sessão ou delegação Bearer. No painel, o catálogo em Configurações permite inspecionar os esquemas. Para uma gravação REST, forneça o cabeçalho `Idempotency-Key`. MCP usa `requestKey`. Listas paginadas usam `limit` e `offset`. Resultados de upload, processamento e confirmação são estados diferentes.

## Manual do estúdio

Abra **Documentação** no estúdio ou consulte o [manual público em português](https://opensocial-two.vercel.app/docs/pt-BR/index.html) e a [edição em inglês](https://opensocial-two.vercel.app/docs/en/index.html). Cada instalação também serve os guias em Markdown e um índice em `/llms.txt`. O CLI inclui o manual para consulta offline. Use `opensocial docs list`, `opensocial docs read agents` ou `opensocial docs path campaign --lang en`. No MCP, consulte os recursos `opensocial://docs/{lang}/{id}` ou as ferramentas `docs_search` e `docs_read`.

Os artigos ficam em `apps/site/manual/{pt-BR,en}`. Após mudar uma operação, atualize os exemplos em `scripts/manual-reference.ts`, execute `npm run docs:reference` e valide com `npm run docs:check`. A referência verifica seus exemplos contra os esquemas em uso. Para regravar as demonstrações, execute `npm run build` e `BROWSER_CHANNEL=chrome node --import tsx scripts/manual-capture.mts` com Chrome, FFmpeg e FFprobe instalados e as portas de teste livres. A gravação usa dados temporários de demonstração.

## Verificação

```sh
npm run lint
npm run docs:check
npm test
npm run build
npm run test:browser
```

O teste de navegador inicia serviços temporários. Use Chromium do Playwright ou configure `BROWSER_CHANNEL=chrome` para usar Google Chrome.

## Licença

O aplicativo desktop e o servidor self-hosted usam a [GNU AGPL-3.0](LICENSE). O código de terceiros conserva as respectivas licenças.
