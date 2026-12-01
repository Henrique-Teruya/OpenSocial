import { installers, release } from './downloads.mjs'

const doc = (id) => '/docs/pt-BR/' + id + '.html'
const views = [
  {
    id: 'library',
    name: 'Biblioteca',
    title: 'Escolha o vídeo e seus destinos.',
    text: 'Importe um arquivo pronto, organize por projeto e selecione as contas. Revise a legenda, as hashtags e as opções específicas de cada rede.',
    alt: 'Biblioteca do OpenSocial com os arquivos de vídeo do projeto',
    guide: 'Usar a biblioteca',
  },
  {
    id: 'calendar',
    name: 'Calendário',
    title: 'Reserve um horário para cada conta.',
    text: 'O agendamento sugere o melhor horário por padrão. Confira a origem da sugestão e o fuso, escolha outra data ou publique na hora. Acompanhe o envio em cada destino.',
    alt: 'Calendário do estúdio com as publicações distribuídas por dia',
    guide: 'Consultar o calendário',
  },
  {
    id: 'analytics',
    name: 'Analytics',
    title: 'Veja quais vídeos trouxeram resultado.',
    text: 'Compare visualizações, curtidas e comentários por rede, conta e período. Acompanhe a evolução dos seguidores ou inscritos desde a primeira coleta autorizada e exporte as medições em CSV.',
    alt: 'Painel de analytics com a evolução dos vídeos e a comparação por rede',
    guide: 'Ler as métricas',
  },
]
function downloads() {
  return installers
    .map(
      ({ platform, chip, file, support }) => `<article class="package">
    <div><p class="platform">${platform}</p><h3>${chip}</h3></div><p>${support}</p>
    <a class="file-link" href="${release}/${file}" aria-label="Baixar para ${platform} ${chip}">Baixar .${file.split('.').at(-1)} <span>↓</span></a>
  </article>`,
    )
    .join('')
}
export function landing(base) {
  return `<script>document.documentElement.classList.add('motion-pending')</script><main id="conteudo">
    <section class="hero bound" aria-labelledby="headline">
      <div class="intro" data-reveal="stagger"><p class="kicker">OpenSocial Desktop</p>
        <h1 id="headline">Seus vídeos no <em>calendário.</em></h1>
        <p>Escolha um vídeo pronto. Sua IA prepara a legenda, encontra um horário para cada conta e mostra como o post se saiu.</p>
        <div class="actions">
          <a class="cta" href="#instalacao">Baixar o aplicativo <span aria-hidden="true">↓</span></a>
          <a class="repo-link" href="https://github.com/Seele-7th/OpenSocial" aria-label="Ver no GitHub o repositório do OpenSocial"><img src="${base}assets/github.svg" width="20" height="20" alt="">Ver no GitHub</a>
          <a class="text-link" href="#estudio">Explorar recursos</a>
        </div>
        <p class="availability">Versão de teste 0.1.1 para macOS, Windows e Linux</p>
      </div>
      <figure class="post-example" data-reveal>
        <div class="example-top"><span>Prévia de publicação</span><span>Exemplo</span></div>
        <video width="960" height="540" controls playsinline preload="none" aria-label="Reproduzir o vídeo de exemplo Entre Picos" poster="${base}assets/entre-picos-capa.webp"><source src="${base}assets/entre-picos.mp4" type="video/mp4"></video>
        <figcaption><div><span class="file-name">Entre Picos</span><span>Reel do Instagram</span></div><div class="slot"><span class="slot-dot"></span><strong>Agendado</strong><span>Sex · 18h</span></div></figcaption>
      </figure>
    </section>
    <section class="workflow" id="estudio"><div class="bound section-space">
      <div class="section-heading" data-reveal><h2>Da biblioteca ao resultado.</h2><p>Explore as telas do estúdio.</p></div>
      <div class="view-nav" aria-label="Telas do estúdio" data-reveal>${views.map((v) => `<a href="#view-${v.id}">${v.name}</a>`).join('')}</div>
      ${views.map((v) => `<article class="product-view" id="view-${v.id}" data-reveal><div><h3>${v.title}</h3><p>${v.text}</p><a class="text-link" href="${doc(v.id)}">${v.guide} <span aria-hidden="true">↗</span></a></div><a class="screen" href="${doc(v.id)}" aria-label="${v.guide}"><img width="1280" height="800" loading="lazy" src="/docs/media/${v.id}.webp" alt="${v.alt}"></a></article>`).join('')}
    </div></section>
    <section class="assist bound section-space" id="agentes"><div class="section-heading" data-reveal><p class="kicker">Chat e agentes</p><h2>Peça no chat.<br>Revise no estúdio.</h2><p>Conecte sua conta ChatGPT para conversar no aplicativo. Peça dados de um período ou uma proposta com vídeo, conta, texto e horário para revisar.</p><a class="text-link" href="${doc('chat')}">Conhecer o chat <span aria-hidden="true">↗</span></a></div>
      <div class="agent-guides" data-reveal="stagger">
        <article><h3>Oito skills de TikTok incluídas</h3><p>Sua IA pode consultar guias de legendas e hashtags, planejamento, audiência, tendências, ganchos, perfil, reaproveitamento e revisão de texto. Eles acompanham o instalador e ficam disponíveis offline.</p><a href="${doc('skills')}">Explorar as skills</a></article>
        <article><h3>O mesmo estúdio pelo terminal</h3><p>O comando <code>opensocial</code> acompanha o app. Use o terminal ou conecte Codex, Claude Code e Antigravity via MCP. Você escolhe as contas e ações permitidas.</p><pre aria-label="Exemplo de configuração do Codex"><code>opensocial doctor --json
opensocial agents setup codex</code></pre><a href="${doc('agents')}">Abrir o manual de agentes</a> <span aria-hidden="true">·</span> <a href="${doc('campaign')}">Agendar em lote</a></article>
      </div>
    </section>
    <section class="installation" id="instalacao"><div class="bound section-space">
      <div class="section-heading" data-reveal><p class="kicker">Download · Versão de teste 0.1.1</p><h2>Instale o OpenSocial.</h2><p>Escolha o pacote do seu computador. Cada um inclui o aplicativo, o CLI, o serviço local, as skills e o manual.</p></div>
      <div class="packages" data-reveal="stagger">${downloads()}</div>
      <p class="compat">No Mac, veja o chip em  → Sobre Este Mac. Os dois pacotes de teste ainda não têm assinatura Developer ID nem notarização da Apple.</p>
      <div class="download-help"><a href="${doc('start')}">Guia de instalação</a><a href="${release}/OpenSocial-0.1.1-source.tar.gz">Código desta versão · AGPL-3.0</a><a href="${release}/SHA256SUMS.txt">Conferir SHA-256</a></div>
    </div></section>
    <section class="questions bound section-space"><div class="section-heading" data-reveal><h2>Antes de publicar.</h2><p>Sobre horários, contas e a fila local.</p></div><div data-reveal="stagger">
      <details open><summary>Como o melhor horário é escolhido?</summary><p>O calendário evita horários ocupados. No Instagram e no TikTok, a sugestão usa o histórico autorizado quando há ao menos três vídeos comparáveis na mesma faixa horária nos últimos 90 dias. O YouTube usa as preferências da conta. Sem histórico suficiente nem preferências, a sugestão inicial é às 18h no seu fuso.</p><a href="${doc('publish')}">Ver como o agendamento funciona</a></details>
      <details><summary>Preciso deixar o computador ligado?</summary><p>O serviço continua após fechar a janela. Para enviar no horário, o computador precisa estar ligado e conectado. Um envio que ainda não começou e atrasou mais de cinco minutos volta para revisão. Para manter a fila ativa com o computador desligado, use uma instalação em servidor próprio.</p><a href="${doc('start')}">Configurar a instalação</a></details>
      <details><summary>Quais redes posso testar?</summary><p>O estúdio tem fluxos para YouTube, Instagram profissional e TikTok. Você pode experimentar o ciclo com contas de simulação. As conexões oficiais estão em homologação. Para publicar de verdade, a instalação precisa de uma integração habilitada e das permissões da rede. Também é possível configurar credenciais próprias aprovadas.</p><p>No TikTok, o titular escolhe a privacidade e confirma cada vídeo. Em campanhas, confira a prévia e acompanhe o resultado de cada destino.</p><a href="${doc('accounts')}">Conectar uma conta</a></details>
    </div></section>
  </main><script defer src="${base}assets/motion.js"></script><script type="module" src="${base}assets/views.js"></script><script type="module" src="${base}assets/landing-motion.js"></script>`
}
