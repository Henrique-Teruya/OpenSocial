import { buildManual } from './manual-site.mjs'
import { landing } from './home.mjs'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const hosted = process.argv.includes('--hosted')
const out = resolve(here, hosted ? 'dist' : '../web/public/comercial')
const base = hosted ? '/' : '/comercial/'
const home = hosted ? '/' : '/conhecer'
const mail = 'seele7thys@gmail.com'
const app = hosted ? process.env.STUDIO_PUBLIC_URL || '' : '/estudio'
if (hosted && app && new URL(app).protocol !== 'https:')
  throw Error('Use HTTPS no endereço do estúdio.')
const policy = {
  termos: 'Termos de uso',
  privacidade: 'Privacidade',
  'exclusao-de-dados': 'Exclusão de dados',
  contato: 'Contato',
}
const pages = Object.entries(policy)
const pageLink = (key) => '/' + key + (hosted ? '/' : '')
const logo =
  '<img alt="" width="34" height="34" src="' +
  base +
  'assets/opensocial.png"><span>Open<b>Social</b></span>'
const header =
  '<header><div class="bound nav"><a class="brand" href="' +
  home +
  '" aria-label="OpenSocial, início">' +
  logo +
  '</a><nav aria-label="Principal"><a href="' +
  home +
  '#estudio">Recursos</a><a href="' +
  home +
  '#agentes">Agentes</a><a href="/docs/pt-BR/index.html">Manual</a><a class="nav-action" href="' +
  (app || home + '#instalacao') +
  '">' +
  (app ? 'Entrar no estúdio' : 'Baixar') +
  '</a></nav></div></header>'
const footer =
  '<footer><div class="bound foot"><div><a class="brand" href="' +
  home +
  '">' +
  logo +
  '</a><span>Um produto da Seele 7th</span></div><nav aria-label="Institucional">' +
  pages.map(([k, v]) => '<a href="' + pageLink(k) + '">' + v + '</a>').join('') +
  '</nav></div></footer>'
const emailLink = '<a href="mailto:' + mail + '">' + mail + '</a>'
const privacy = '<a href="' + pageLink('privacidade') + '">Política de privacidade</a>'
const legal = {
  termos: [
    [
      'O serviço',
      'O OpenSocial permite organizar vídeos prontos, agendar publicações e consultar resultados na sua instalação. Os recursos de cada rede dependem das permissões concedidas por você e da disponibilidade do provedor.',
    ],
    [
      'Instalação e licença',
      'O aplicativo desktop, o CLI e o servidor próprio estão disponíveis sob a licença GNU AGPL versão 3. A hospedagem gerenciada está em planejamento.',
    ],
    [
      'Conteúdo e autorizações',
      'Você mantém os direitos sobre os seus materiais e deve ter autorização para publicar os vídeos, as imagens e a música incluídos nos seus materiais. Escolha os canais, revise o conteúdo e conceda aos membros e agentes apenas as permissões necessárias. Ao usar a integração com o YouTube, você concorda também com os <a href="https://www.youtube.com/t/terms">Termos de Serviço do YouTube</a>.',
    ],
    [
      'Atendimento',
      'Dúvidas sobre instalação, uso do estúdio ou tratamento de dados podem ser enviadas a ' +
        emailLink +
        '. Consulte a ' +
        privacy +
        '.',
    ],
  ],
  privacidade: [
    [
      'Quem trata os dados',
      'A Seele 7th mantém o OpenSocial e opera a autorização oficial quando disponível. O titular administra os dados da instalação local ou em servidor próprio. Para consultar, corrigir ou pedir a exclusão de dados, escreva para ' +
        emailLink +
        '.',
    ],
    [
      'Conta e trabalho editorial',
      'Usamos nome, e-mail, identificadores de sessão e permissões para autenticar você e limitar o acesso ao estúdio. Armazenamos os arquivos, conversas, instruções, projetos e registros de operações necessários para executar seus pedidos. Cookies mantêm a sessão. O navegador guarda preferências de tema e de estúdio.',
    ],
    [
      'YouTube',
      'O OpenSocial usa os serviços de API do YouTube. Com a sua autorização, recebe identificador e nome do canal, permissões, credenciais de acesso, dados dos vídeos gerenciados e métricas autorizadas. Usamos esses dados para identificar o destino, enviar conteúdo solicitado e mostrar resultados a membros autorizados. Os tokens ficam criptografados. Os dados de cada estúdio são separados pelo controle de acesso. Consulte a <a href="https://policies.google.com/privacy">Política de Privacidade do Google</a>.',
    ],
    [
      'Instagram',
      'Ao autorizar uma conta profissional, você permite ao estúdio identificar o perfil, enviar os Reels confirmados e consultar as métricas disponíveis conforme as permissões concedidas à integração.',
    ],
    [
      'TikTok',
      'Ao conectar o TikTok, você permite que o OpenSocial receba o identificador do perfil, nome, avatar, permissões e credenciais de acesso. Se você autorizar publicação, consultamos as opções da sua conta e enviamos ao TikTok o vídeo e os dados da publicação que você confirmou. Consultamos o processamento e o resultado para exibir o estado no estúdio. As credenciais ficam criptografadas e são removidas do estúdio quando você desconecta a conta. Você também pode revogar a permissão nas configurações do TikTok.',
    ],
    [
      'IA e conexões',
      'A instalação guarda a biblioteca, o calendário e as métricas. O provedor de IA recebe os pedidos e o contexto que a conversa exige. Clientes externos como Codex, Claude Code e Antigravity usam a autorização concedida ao agente no estúdio. O titular pode restringir as contas e ações permitidas nas configurações de integrações. Ao escolher a autorização oficial de uma rede, o serviço de autorização do OpenSocial processa as credenciais para permitir a conexão e a renovação do acesso. Os arquivos de vídeo são enviados pela instalação escolhida.',
    ],
    [
      'Retenção e controle',
      'Mantemos os dados editoriais para disponibilizá-los no estúdio e os registros necessários para suporte e obrigações aplicáveis. Ao desconectar uma rede em Contas, o OpenSocial remove a credencial local e as métricas armazenadas dessa conta. Você também pode revogar o acesso nas <a href="https://myaccount.google.com/connections">conexões da Conta Google</a>. Para excluir outros dados, siga as <a href="' +
        pageLink('exclusao-de-dados') +
        '">instruções de exclusão</a>.',
    ],
  ],
  'exclusao-de-dados': [
    [
      'Desconectar uma rede',
      'No estúdio, abra Contas, localize a conta conectada e escolha Desconectar. Isso remove a credencial local e as métricas armazenadas dessa conta. Vídeos já publicados continuam na rede e podem ser gerenciados diretamente lá.',
    ],
    [
      'Excluir dados ou o estúdio',
      'Para dados em uma instalação própria, procure o titular dessa instalação. Para dados tratados pelo serviço oficial, envie seu pedido do e-mail cadastrado para ' +
        emailLink +
        ' com o assunto “Exclusão de dados”. Indique o estúdio, a rede ou os dados que deseja excluir. A equipe verificará a titularidade, informará o andamento e confirmará a conclusão pelo mesmo canal. Preserve suas senhas e chaves de acesso.',
    ],
    [
      'Gerenciar o acesso no provedor',
      'Para o YouTube, você também pode remover o acesso do OpenSocial nas <a href="https://myaccount.google.com/connections">conexões da Conta Google</a>. Para Instagram e TikTok, gerencie o acesso nas configurações de aplicativos autorizados da respectiva rede.',
    ],
  ],
  contato: [
    [
      'Fale com a Seele 7th',
      'A equipe do OpenSocial atende criadores, estúdios e parceiros pelo e-mail ' +
        emailLink +
        '.',
    ],
    [
      'Instalação e suporte',
      'Encontre os <a href="' +
        home +
        '#instalacao">instaladores de teste</a> e o <a href="/docs/pt-BR/start.html">guia de primeiros passos</a>. Ao escrever sobre uma falha, informe a versão, o sistema, a etapa em que ocorreu e a mensagem exibida.',
    ],
    [
      'Suporte e privacidade',
      'Informe qual recurso ou rede precisa de atenção. Em questões de conta, escreva a partir do endereço cadastrado. Para pedidos de remoção, consulte <a href="' +
        pageLink('exclusao-de-dados') +
        '">Exclusão de dados</a>.',
    ],
  ],
}
await rm(resolve(out, 'assets'), { recursive: true, force: true })
await mkdir(resolve(out, 'assets'), { recursive: true })
for (const file of [
  'body.woff2',
  'bold.woff2',
  'entre-picos-capa.webp',
  'entre-picos.mp4',
  'opensocial.png',
  'github.svg',
  'LICENSE-Barlow.txt',
  'LICENSE-DM-Sans.txt',
  'motion.js',
  'LICENSE-Motion.txt',
]) {
  await cp(resolve(here, 'assets', file), resolve(out, 'assets', file))
}
await cp(resolve(here, 'views.js'), resolve(out, 'assets/views.js'))
await cp(resolve(here, 'landing-motion.js'), resolve(out, 'assets/landing-motion.js'))
await cp(resolve(here, 'site.css'), resolve(out, 'assets/site.css'))
await cp(resolve(here, 'design-tokens.css'), resolve(out, 'assets/design-tokens.css'))
if (hosted) await cp(resolve(here, 'verification'), out, { recursive: true })
function layout(title, desc, body) {
  return (
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#f4f5f7"><title>' +
    title +
    '</title><meta name="description" content="' +
    desc +
    '"><meta property="og:title" content="' +
    title +
    '"><meta property="og:description" content="' +
    desc +
    '"><link rel="icon" href="' +
    base +
    'assets/opensocial.png"><link rel="stylesheet" href="' +
    base +
    'assets/site.css"></head><body><a class="skip" href="#conteudo">Ir para o conteúdo</a>' +
    header +
    body +
    footer +
    '</body></html>'
  )
}
await writeFile(
  resolve(out, 'index.html'),
  layout(
    'OpenSocial Desktop · Agendamento de vídeos com IA',
    'Baixe o OpenSocial para macOS ou Linux. Organize vídeos prontos, agende com sua IA e acompanhe resultados no aplicativo ou pelo terminal.',
    landing(base),
  ),
)
for (const [key, title] of pages) {
  const dir = resolve(out, key)
  await mkdir(dir, { recursive: true })
  const content =
    '<main class="legal bound" id="conteudo"><p class="kicker">OpenSocial / Seele 7th</p><h1>' +
    title +
    '</h1>' +
    legal[key].map(([h, p]) => '<section><h2>' + h + '</h2><p>' + p + '</p></section>').join('') +
    '</main>'
  await writeFile(
    resolve(dir, 'index.html'),
    layout(title + ' · OpenSocial', title + ' do estúdio OpenSocial da Seele 7th.', content),
  )
}

await buildManual(hosted ? out : resolve(out, '..'), !hosted)
