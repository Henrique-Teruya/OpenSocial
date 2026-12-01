# Instalação, segurança e recuperação

## Operação local e rede

O [README](../README.md) traz o caminho de instalação e da primeira delegação. Em Docker, expor o painel a partir de um proxy HTTPS e configurar PUBLIC_URL com a origem externa exata. Publicar apenas a porta do frontend. Banco, Redis e S3 permanecem na rede interna. O endpoint de saúde verifica a conexão do serviço com o banco.

O middleware de domínio considera workspace, papel atual, escopo, lista de contas, validade e revogação. O Better Auth mantém sessões em cookies protegidos e usa cookies Secure quando PUBLIC_URL está em HTTPS. O acesso do agente usa segredo delegado com digest no banco ou troca de código com PKCE S256. Consentimento social e consentimento do cliente MCP são fluxos separados. Apenas o titular conclui a autorização social.

Os tokens sociais e as sessões de upload remoto persistidas usam AES-256-GCM. APP_SECRET deve acompanhar o backup em cofre separado. A rotação requer recriptografia controlada dos dados existentes ou reconexão das contas. O serviço não aceita URLs arbitrárias para importar vídeos; o conector resolve caminhos reais dentro da pasta permitida. O upload é limitado por tamanho, passa por FFprobe com timeout e lista de protocolos restrita, e recebe chave de objeto gerada pelo servidor. URLs de reprodução e transferência expiram. Evitar registrar strings de consulta, cookies, tokens e cabeçalhos de autorização no proxy reverso.

## Configurar as redes

Para hospedar a autorização do YouTube no Coolify, use `compose.broker.yaml`. Configure a rota HTTPS com o caminho `/api/broker` na porta interna 4100 e preserve o prefixo ao encaminhar ao contêiner. O volume `authorization` guarda o banco embutido. Configure `PUBLIC_URL` com a origem HTTPS e as credenciais OAuth como variáveis de runtime. O Coolify gera uma chave interna persistente quando `APP_SECRET` fica vazio. Em outros ambientes Compose, defina uma chave exclusiva e persistente em `APP_SECRET`. Cadastre no Google o retorno exato `PUBLIC_URL/api/broker/callback/youtube`.

O workflow de distribuição ativa o YouTube por padrão. Ele verifica `/api/broker/health` por HTTPS antes de gerar os instaladores e exige `youtubeConfigured: true`. Essa resposta confirma que o serviço recebeu as credenciais. Valide também o login e o retorno com um canal real e confirme a aprovação dos escopos do Google antes de distribuir a versão ao público.

| Rede | Configuração do operador |
|---|---|
| YouTube | Habilitar Data API v3 e YouTube Analytics API no projeto Google, configurar consentimento e usuário de teste, criar cliente OAuth do tipo web. Registrar `PUBLIC_URL/api/social/youtube/callback`. Salvar ID e segredo em Configurações → Aplicativos das redes sociais → YouTube ou definir YOUTUBE_CLIENT_ID e YOUTUBE_CLIENT_SECRET na instalação. Validar canal, visibilidade, consentimento, processamento e métricas. |
| Instagram | Criar na Meta uma configuração de Login Unificado para contas profissionais com `instagram_basic` e `instagram_content_publish`. Registrar `PUBLIC_URL/api/social/instagram/callback` ou o retorno HTTPS exibido no painel local. Salvar o ID e o segredo do app Meta e o ID da configuração em Configurações → Aplicativos das redes sociais → Instagram, ou usar `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET` e `INSTAGRAM_CONFIG_ID`. O estúdio envia o Reel diretamente à Meta. Se o token expirar, reconectar a conta. Advanced Access é necessário conforme o público atendido. |
| TikTok | Configurar Login Kit Web e registrar o retorno HTTPS `PUBLIC_URL/api/social/tiktok/callback`. Guardar Client key e segredo em Configurações → Aplicativos das redes sociais → TikTok. O perfil aparece em Contas após consentimento. |
| Simulação | Habilitar ENABLE_SIMULATED=true para expor a conexão de teste. O identificador confirmado é local e as métricas sociais são indisponíveis. |

Para publicar pelo TikTok, adicione Content Posting API com Direct Post, habilite `video.publish` no aplicativo e use a opção **Autorizar publicação** em Contas. Configure `TIKTOK_POSTING=private` com credenciais do ambiente de teste e uma conta privada. O modo de teste permite a opção **Somente eu** e funciona no estúdio local ou em uma instalação HTTPS para a demonstração. Para operar com o app de produção auditado, configure `TIKTOK_POSTING=production` e use as credenciais de produção. Para mídia no dispositivo, o worker usa upload direto. No servidor com credenciais próprias, o TikTok busca a mídia por URL temporária em um domínio ou prefixo verificado, como `PUBLIC_URL/api/media/`. O worker atual também escolhe upload direto quando o broker está habilitado. Para oferecer Direct Post gerenciado com mídia já armazenada em um servidor, é preciso adequar esse caminho à exigência de `PULL_FROM_URL` e homologá-lo com o TikTok. Agentes podem preparar rascunhos. Um membro com acesso de publicação deve revisar o vídeo e autorizar o envio no estúdio. [Diretrizes do TikTok](https://developers.tiktok.com/docs/en/content-sharing-guidelines)

Para testar o login do Instagram e do TikTok no estúdio local, configure `LOCAL_SOCIAL_CALLBACK_ORIGIN` com a origem HTTPS do projeto de retorno. Publique dois redirecionamentos temporários de `/oauth/retorno/instagram` e `/oauth/retorno/tiktok` para as rotas locais `/api/social/instagram/callback` e `/api/social/tiktok/callback` na origem exata de `PUBLIC_URL`. Preserve a query string, envie `Cache-Control: no-store` e `Referrer-Policy: no-referrer`, e cadastre nos provedores as URLs HTTPS exibidas nas Configurações. Faça a autorização no navegador da mesma máquina que executa o estúdio. Instalações que usam o Instagram Login anterior podem manter sua configuração com `INSTAGRAM_CONFIG_ID` vazio e publicar por uma URL HTTPS acessível à Meta.

## Backup e restauração

1. Registrar versão da aplicação e parar temporariamente API e worker para fazer uma cópia consistente. Fazer dump do PostgreSQL com `docker compose exec -T db pg_dump -U opensocial -Fc opensocial > opensocial.dump`.
2. Copiar os objetos do bucket privado por um cliente S3 autenticado ou usar snapshot consistente do volume de armazenamento. Guardar .env e APP_SECRET de forma cifrada. O agendamento durável fica no PostgreSQL.
3. Em uma instalação isolada com as mesmas versões, restaurar o dump em um banco vazio com `docker compose exec -T db pg_restore -U opensocial -d opensocial < opensocial.dump`. Restaurar os objetos com as mesmas chaves e a configuração de criptografia.
4. Conferir integridade das mídias, estados, IDs e agendamentos vencidos antes de religar o worker com acesso à internet. Validar primeiro em um ambiente com credenciais de ensaio. Registrar data, duração e resultado do exercício.

## Privacidade e remoção

O operador identifica a finalidade, o titular e o prazo aplicável por conjunto de dados. A desconexão remove a credencial armazenada e os snapshots locais da conta. O titular também pode revogar o acesso na própria rede. Política de revogação externa, verificação periódica, remoção de dados derivados e expurgo de backups devem fazer parte da homologação daquela instalação. O operador deve documentar atendimento a exclusão integral e controlar acesso aos arquivos e backups. [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) · [Políticas de dados do YouTube](https://developers.google.com/youtube/terms/developer-policies)


Convites de equipe usam um link de uso único, validade de 48 horas e a identidade do destinatário já cadastrado. O proprietário compartilha esse link por um canal conhecido. A remoção de um membro revoga suas delegações. Para estatísticas do YouTube, a manutenção tenta verificar a autorização e a existência do vídeo a partir do 27º dia. A perda de acesso ou exclusão do vídeo remove os snapshots. Dados vencidos sem verificação bem-sucedida são expurgados ao atingir o limite de 30 dias.

## Chat e credenciais

A sessão da IA pertence ao usuário que autorizou o provedor no computador. As operações do OpenSocial aplicam as permissões do workspace e os limites de cada delegação. O chat apresenta os destinos, os dados do post e os horários para revisão antes de enviá-los à fila.

No modo de autorização oficial, o serviço HTTPS mantém os segredos dos aplicativos sociais. A instalação selecionada guarda biblioteca, agenda e relatórios. Um operador de servidor próprio pode configurar um aplicativo próprio em cada rede.

## Homologação da entrega contínua

Use uma instalação de ensaio em uma máquina que permanece ligada, com volumes próprios e sem credenciais de redes reais. Para validar o comportamento do publicador em Linux com zero custo adicional em uma máquina já disponível, execute na cópia de trabalho `npm ci` e `npm test`. O ensaio de recuperação restaura uma cópia independente do banco e confere os destinos e seus identificadores. O teste de lote usa a API, o MCP e o CLI com arquivos temporários.

Na instalação dedicada, use `compose.yaml` com banco, armazenamento, Redis, API e worker. O perfil `compose.hosted.yaml` acrescenta HTTPS e requer um domínio configurado. Habilite simulação somente na instância isolada. Faça um lote de ensaio em duas contas, agende um destino avulso e consulte `opensocial publications summary --json`. Desconecte o cliente. Interrompa e reinicie apenas o worker de ensaio. Consulte `opensocial delivery health --json` e os detalhes das publicações depois de reconectar. Confira a restauração de um backup em volumes novos, a mesma quantidade de IDs distintos e a ausência de envios repetidos antes de transferir a operação. A hospedagem estática da página pública precisa de um serviço de entrega ativo para esse teste.

Publicações que chegam mais de cinco minutos atrasadas ao primeiro envio passam para revisão, inclusive em lotes. O histórico mantém o horário original. O worker recupera tentativas já iniciadas pelo respectivo checkpoint. A consulta de vídeos externos do TikTok depende do escopo video.list concedido à instalação e à conta.

Com a imagem local do OpenSocial disponível, execute `sh scripts/test-hosted-delivery.sh` no host de ensaio. O roteiro cria um projeto Docker temporário em rede interna com PostgreSQL, Redis, armazenamento e publicador independentes. O cliente agenda e sai, o publicador confirma o primeiro destino, o ensaio interrompe o serviço, agenda o próximo destino enquanto ele está parado e verifica a recuperação e os dois IDs ao religá-lo. Somente os volumes e contêineres desse projeto temporário são removidos ao final. A variável `OPENSOCIAL_TEST_IMAGE` seleciona uma imagem local compatível.
