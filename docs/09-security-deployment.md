# Instalação, segurança e recuperação

## Operação local e rede

O [README](../README.md) traz o caminho de instalação e da primeira delegação. Em Docker, expor o painel a partir de um proxy HTTPS e configurar PUBLIC_URL com a origem externa exata. Publicar apenas a porta do frontend. Banco, Redis e S3 permanecem na rede interna. O endpoint de saúde verifica a conexão do serviço com o banco.

O middleware de domínio considera workspace, papel atual, escopo, lista de contas, validade e revogação. O Better Auth mantém sessões em cookies protegidos e usa cookies Secure quando PUBLIC_URL está em HTTPS. O acesso do agente usa segredo delegado com digest no banco ou troca de código com PKCE S256. Consentimento social e consentimento do cliente MCP são fluxos separados. Apenas o titular conclui a autorização social.

Os tokens sociais e as sessões de upload remoto persistidas usam AES-256-GCM. APP_SECRET deve acompanhar o backup em cofre separado. A rotação requer recriptografia controlada dos dados existentes ou reconexão das contas. O serviço não aceita URLs arbitrárias para importar vídeos; o conector resolve caminhos reais dentro da pasta permitida. O upload é limitado por tamanho, passa por FFprobe com timeout e lista de protocolos restrita, e recebe chave de objeto gerada pelo servidor. URLs de reprodução e transferência expiram. Evitar registrar strings de consulta, cookies, tokens e cabeçalhos de autorização no proxy reverso.

## Configurar as redes

| Rede | Configuração do operador |
|---|---|
| YouTube | Habilitar Data API v3 e YouTube Analytics API no projeto Google, configurar consentimento e usuário de teste, criar cliente OAuth do tipo web. Registrar `PUBLIC_URL/api/social/youtube/callback`. Salvar ID e segredo em Configurações → Aplicativos das redes sociais → YouTube ou definir YOUTUBE_CLIENT_ID e YOUTUBE_CLIENT_SECRET na instalação. Validar canal, visibilidade, consentimento, processamento e métricas. |
| Instagram | Configurar Instagram Login para uma conta profissional elegível e permissões de publicação/insights. Registrar `PUBLIC_URL/api/social/instagram/callback`. Salvar as chaves em Configurações → Aplicativos das redes sociais → Instagram ou usar as variáveis da instalação. META_VERSION seleciona a versão da Graph API. A rede precisa buscar uma URL de vídeo por HTTPS. Advanced Access é necessário conforme o público atendido. |
| TikTok | Configurar Login Kit Web e registrar o retorno HTTPS `PUBLIC_URL/api/social/tiktok/callback`. Guardar Client key e segredo em Configurações → Aplicativos das redes sociais → TikTok. O perfil aparece em Contas após consentimento. |
| Simulação | Habilitar ENABLE_SIMULATED=true para expor a conexão de teste. O identificador confirmado é local e as métricas sociais são indisponíveis. |

## Backup e restauração

1. Registrar versão da aplicação e parar temporariamente API e worker para fazer uma cópia consistente. Fazer dump do PostgreSQL com `docker compose exec -T db pg_dump -U opensocial -Fc opensocial > opensocial.dump`.
2. Copiar os objetos do bucket privado por um cliente S3 autenticado ou usar snapshot consistente do volume de armazenamento. Guardar .env e APP_SECRET de forma cifrada. O agendamento durável fica no PostgreSQL.
3. Em uma instalação isolada com as mesmas versões, restaurar o dump em um banco vazio com `docker compose exec -T db pg_restore -U opensocial -d opensocial < opensocial.dump`. Restaurar os objetos com as mesmas chaves e a configuração de criptografia.
4. Conferir integridade das mídias, estados, IDs e agendamentos vencidos antes de religar o worker com acesso à internet. Validar primeiro em um ambiente com credenciais de ensaio. Registrar data, duração e resultado do exercício.

## Privacidade e remoção

O operador identifica a finalidade, o titular e o prazo aplicável por conjunto de dados. A desconexão remove a credencial armazenada e os snapshots locais da conta. O titular também pode revogar o acesso na própria rede. Política de revogação externa, verificação periódica, remoção de dados derivados e expurgo de backups devem fazer parte da homologação daquela instalação. O operador deve documentar atendimento a exclusão integral e controlar acesso aos arquivos e backups. [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) · [Políticas de dados do YouTube](https://developers.google.com/youtube/terms/developer-policies)


Convites de equipe usam um link de uso único, validade de 48 horas e a identidade do destinatário já cadastrado. O proprietário compartilha esse link por um canal conhecido. A remoção de um membro revoga suas delegações. Para estatísticas do YouTube, a manutenção tenta verificar a autorização e a existência do vídeo a partir do 27º dia. A perda de acesso ou exclusão do vídeo remove os snapshots. Dados vencidos sem verificação bem-sucedida são expurgados ao atingir o limite de 30 dias.

## Ponte de edição

O processo no computador escuta em 127.0.0.1:41731 e aceita somente a origem configurada. Configurações emite um pedido de pareamento de uso único para o proprietário autenticado. A ponte comprova que pertence à instalação e recebe uma credencial limitada ao workspace e ao provedor. A execução recebe uma concessão renovável de 90 segundos. O navegador pode cancelar a edição e dispensar resultados tardios.

O renderizador recebe os insumos da conversa por montagem de leitura e uma pasta de saída vazia. O processo executa sem rede, com sistema de arquivos da imagem somente leitura, usuário sem privilégios, limites de CPU, memória, duração e tamanho por arquivo. O login da IA permanece no computador que executa a ponte. Faça backup de `tools/` junto ao banco e às mídias.
