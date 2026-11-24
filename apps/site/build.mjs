import { landing } from './home.mjs'
import { cp, mkdir, writeFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const hosted = process.argv.includes('--hosted')
const out = resolve(here, hosted ? 'dist' : '../web/public/comercial')
const base = hosted ? '/' : '/comercial/'
const home = hosted ? '/' : '/conhecer'
const mail = 'seele7thys@gmail.com'
const interest = 'mailto:' + mail + '?subject=Tenho%20interesse%20no%20OpenSocial'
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
  '#assinatura">Assinatura</a><a class="nav-action" href="' +
  (app || pageLink('contato')) +
  '">' +
  (app ? 'Entrar no estúdio' : 'Fale com a equipe') +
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
      'O OpenSocial é um estúdio editorial operado pela Seele 7th. Cada assinatura dá acesso a um espaço de trabalho para organizar mídias, preparar edições e acompanhar publicações. Os recursos de cada rede dependem das permissões concedidas por você e da disponibilidade do provedor.',
    ],
    [
      'Assinatura e cancelamento',
      'O plano custa R$ 100,00 por estúdio por mês, com renovação mensal. O pagamento ocorre na Stripe. Confira o valor antes de confirmar. O titular pode gerenciar o pagamento e solicitar o cancelamento em Assinatura. O portal informa a data de encerramento. Pedidos de reembolso ou arrependimento podem ser enviados por e-mail. Os direitos previstos na legislação aplicável são preservados.',
    ],
    [
      'Conteúdo e autorizações',
      'Você mantém os direitos sobre os seus materiais e deve ter autorização para editar e publicar imagens, música e voz. Escolha os canais, revise o conteúdo e conceda aos membros e agentes apenas as permissões necessárias. Ao usar a integração com o YouTube, você concorda também com os <a href="https://www.youtube.com/t/terms">Termos de Serviço do YouTube</a>.',
    ],
    [
      'Atendimento',
      'Dúvidas sobre cobrança, uso do estúdio ou tratamento de dados podem ser enviadas a ' +
        emailLink +
        '. Consulte a ' +
        privacy +
        '.',
    ],
  ],
  privacidade: [
    [
      'Quem trata os dados',
      'A Seele 7th opera o OpenSocial. Para consultar, corrigir ou pedir a exclusão de dados, escreva para ' +
        emailLink +
        '.',
    ],
    [
      'Conta e trabalho editorial',
      'Usamos nome, e-mail, identificadores de sessão e permissões para autenticar você e limitar o acesso ao estúdio. Armazenamos os arquivos, conversas, instruções, projetos e registros de operações necessários para executar seus pedidos. Cookies mantêm a sessão. O navegador guarda preferências de tema e de estúdio.',
    ],
    [
      'Redes sociais',
      'O OpenSocial usa os serviços de API do YouTube. Com a sua autorização, recebe identificador e nome do canal, permissões, credenciais de acesso, dados dos vídeos gerenciados e métricas autorizadas. Usamos esses dados para identificar o destino, enviar conteúdo solicitado e mostrar resultados a membros autorizados. Os tokens ficam criptografados. Os dados de cada estúdio são separados pelo controle de acesso. Consulte a <a href="https://policies.google.com/privacy">Política de Privacidade do Google</a>.',
    ],
    [
      'TikTok',
      'Ao conectar o TikTok, você permite que o OpenSocial receba o identificador do perfil, nome, avatar, permissões e credenciais de acesso. Se você autorizar publicação, consultamos as opções da sua conta e enviamos ao TikTok o vídeo e os dados da publicação que você confirmou. Consultamos o processamento e o resultado para exibir o estado no estúdio. As credenciais ficam criptografadas e são removidas do estúdio quando você desconecta a conta. Você também pode revogar a permissão nas configurações do TikTok.',
    ],
    [
      'IA, cobrança e prestadores',
      'Os materiais e as instruções necessários à edição são processados pela ponte e pelo provedor de IA que você selecionar. As redes recebem o conteúdo que você decide publicar. A Stripe processa o pagamento e os dados de cartão em seu próprio checkout. O OpenSocial usa identificadores de cliente e assinatura, situação da cobrança e vigência para liberar o estúdio. Prestadores de hospedagem processam os dados necessários ao funcionamento do serviço.',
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
      'Envie seu pedido do e-mail cadastrado para ' +
        emailLink +
        ' com o assunto “Exclusão de dados”. Indique o estúdio, a rede ou os dados que deseja excluir. A equipe verificará a titularidade, informará o andamento e confirmará a conclusão pelo mesmo canal. Nunca envie sua senha nem dados de cartão.',
    ],
    [
      'Gerenciar o acesso no provedor',
      'Para o YouTube, você também pode remover o acesso do OpenSocial nas <a href="https://myaccount.google.com/connections">conexões da Conta Google</a>. Para questões de cobrança ou registros sujeitos a guarda obrigatória, a equipe explica o que se aplica ao seu pedido.',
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
      'Acesso e assinatura',
      'Para conhecer o plano mensal ou solicitar acesso durante o lançamento, <a href="' +
        interest +
        '">envie uma mensagem de interesse</a>. Informe o nome do seu estúdio. O envio da mensagem é gratuito.',
    ],
    [
      'Suporte e privacidade',
      'Informe qual recurso ou rede precisa de atenção. Em questões de conta, escreva a partir do endereço cadastrado. Para pedidos de remoção, consulte <a href="' +
        pageLink('exclusao-de-dados') +
        '">Exclusão de dados</a>.',
    ],
  ],
}
await mkdir(resolve(out, 'assets'), { recursive: true })
await cp(resolve(here, 'assets'), resolve(out, 'assets'), { recursive: true })
await cp(resolve(here, 'site.css'), resolve(out, 'assets/site.css'))
if (hosted) await cp(resolve(here, 'verification'), out, { recursive: true })
function layout(title, desc, body) {
  return (
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#17243a"><title>' +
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
    'OpenSocial · Estúdio de criação com IA',
    'Edite vídeos com sua IA, planeje suas postagens e acompanhe os insights em um só estúdio. Conheça o OpenSocial da Seele 7th.',
    landing({ base, app, interest }),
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
