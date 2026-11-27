# OpenSocial Desktop

Agende vídeos prontos no TikTok, Instagram e YouTube, consulte o calendário e acompanhe resultados. Use a interface desktop, o comando `opensocial` ou seu agente via MCP. O aplicativo desktop e o servidor self-hosted usam a [GNU AGPL-3.0](LICENSE). O código de terceiros conserva as respectivas licenças.

## Instalação

A [página de downloads](https://opensocial-two.vercel.app/#instalacao) oferece a versão de teste 0.1.0 para macOS Apple Silicon, macOS Intel e Debian/Ubuntu x86-64. O instalador para Windows está em preparação. O [guia do desktop](desktop/README.md) descreve a compilação e o empacotamento. Os instaladores, o código correspondente e os arquivos de verificação ficam na [distribuição pública](https://github.com/Henrique-Teruya/OpenSocial-Downloads/releases). O instalador inclui o CLI, o runtime local, o serviço de publicação, o manual offline e oito skills de TikTok. A publicação real em cada rede depende da liberação do app de desenvolvedor correspondente.

Abra OpenSocial e escolha **meu computador** ou indique a origem HTTPS de uma instalação própria. Crie sua conta naquela instalação. A biblioteca e os agendamentos pertencem ao perfil em que foram criados. Fechar a janela mantém o serviço local em segundo plano. Uma máquina desligada, suspensa ou sem internet pode perder a janela de envio. Atrasos acima de cinco minutos em publicações ainda não iniciadas exigem revisão. No modo servidor, o servidor precisa ter recebido o arquivo e estar ligado na hora agendada.

```sh
opensocial profile show
opensocial login
opensocial accounts list --json
opensocial skills list
opensocial docs read agents
```

## Chat e agentes

Conecte o ChatGPT em **Configurações → Inteligências artificiais** e conclua o consentimento da sua conta no navegador. Peça, por exemplo, “Quais vídeos tiveram mais visualizações nesta semana?” ou “Prepare a legenda e sugira um horário para este vídeo”. Confira o arquivo, o destino, a legenda e a data antes de confirmar. O TikTok tem revisão individual de privacidade e consentimento.

Para usar um cliente externo, instale o próprio cliente e escolha um dos comandos abaixo. O configurador registra o MCP e instala as skills no diretório do cliente. Reinicie a sessão do agente e consulte `agents_connection`. Para autorizar a leitura de arquivos locais, configure `OPENSOCIAL_MEDIA_ROOT` no ambiente do conector.

```sh
opensocial agents setup codex
opensocial agents setup claude
opensocial agents setup antigravity
```

No modo manual do cliente MCP, use o comando `opensocial` e o argumento `mcp`. Para um servidor remoto, a rota `/mcp` também oferece OAuth com PKCE. O CLI lê a delegação do cofre do sistema. Na edição de desenvolvimento para Linux, esse cofre usa Secret Service e `secret-tool`.

## Contas sociais

Em **Contas**, selecione a rede e abra a autorização. Quando houver um código na tela, digite-o no navegador, autorize a conta e volte para **Concluí a autorização**. Em uma instalação com autorização gerenciada, o cadastro de desenvolvedor pertence ao OpenSocial. A opção avançada em Configurações aceita credenciais próprias por workspace.

Para habilitar a autorização gerenciada após a aprovação dos provedores:

1. No servidor HTTPS do operador, configure `PUBLIC_URL`, um `APP_SECRET` persistente e exclusivo, as credenciais oficiais das redes e `OPENSOCIAL_AUTH_SERVER=true`. Registre no provedor o retorno `https://SEU-DOMINIO/api/broker/callback/youtube`, `/instagram` ou `/tiktok`, substituindo o último segmento para cada rede.
2. Nas instalações e nos pacotes de distribuição, defina `OPENSOCIAL_AUTH_URL` com a origem HTTPS do operador e `OPENSOCIAL_AUTH_NETWORKS` com as redes liberadas, separadas por vírgulas. Os clientes recebem esses dois parâmetros públicos. As chaves de desenvolvedor ficam no servidor de autorização.
3. Homologue conexão, renovação, publicação e métricas em contas autorizadas. Para TikTok, configure também o modo `TIKTOK_POSTING` e os escopos de leitura aprovados no serviço de autorização e na instalação. Para Instagram local, use Login Unificado com upload direto. Instalações que usam a integração antiga de Reels precisam de um endereço público HTTPS para o arquivo.

## Desenvolvimento e servidor próprio

```sh
npm ci
ENABLE_SIMULATED=true npm run dev
```

O desenvolvimento usa Node 24, FFmpeg e FFprobe, banco embutido em `.data/` e interface em `http://localhost:3000/estudio`. Em **Contas** adicione um destino de simulação. Envie um vídeo na biblioteca, revise a prévia e acompanhe o envio pelo calendário.

Para um servidor próprio, execute `npm run setup` e `docker compose up -d --build`. Configure HTTPS e `PUBLIC_URL` para acesso externo. O modo padrão libera o workspace local ou self-hosted sem assinatura do OpenSocial. O serviço de hospedagem gerenciada é futuro. A atualização de uma instalação existente usa o mesmo armazenamento e aplica as migrações ao banco. Faça backup do banco, da chave da instalação e dos vídeos antes de atualizar.

### Painel de usuários do Better Auth

Para conectar o Better Auth Infrastructure a um servidor, configure `BETTER_AUTH_API_KEY` no arquivo privado `.env` e recrie a API com `docker compose up -d --build api`. No projeto do Better Auth, cadastre a URL HTTPS do servidor. O painel consulta os usuários dessa instalação.

Para validar a instalação local na porta 3000, vincule o agente à sua conta ngrok. Execute `npx ngrok http 3000 --traffic-policy-file scripts/ngrok-better-auth.yml --inspect=false` e use a URL HTTPS exibida como **Base URL** no Better Auth. Se a configuração do ngrok estiver em um arquivo privado do projeto, acrescente `--config .data/ngrok.yml`. O campo **Base Path** usa `/api/auth`. A política encaminha somente as rotas do painel.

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
