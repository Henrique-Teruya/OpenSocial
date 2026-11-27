const providers = [
  { id: 'codex', name: 'ChatGPT', connection: 'via Codex', model: 'Padrão do Codex' },
  { id: 'claude', name: 'Claude', connection: 'via Claude Code', model: 'Padrão do Claude' },
  {
    id: 'antigravity',
    name: 'Antigravity',
    connection: 'via ponte local',
    model: 'Padrão do Antigravity',
  },
]
const series = [
  { name: 'Visualizações', values: [280, 1240, 3960, 5680] },
  { name: 'Curtidas', values: [12, 76, 138, 184] },
  { name: 'Minutos assistidos', values: [27, 108, 382, 610] },
]
const moments = ['1 hora', '24 horas', '7 dias', '30 dias']
const fmt = new Intl.NumberFormat('pt-BR', { useGrouping: true })
function report(metric, index) {
  return `<figure class="report" data-series="${index}" ${index ? 'hidden' : ''}>
    <figcaption>${metric.name} <small>por momento da coleta</small></figcaption>
    <ol class="chart">${metric.values.map((value, i) => `<li><div class="column" style="--height:${(value / Math.max(...metric.values)) * 100}%"><b>${fmt.format(value)}</b><i aria-hidden="true"></i></div><span>${moments[i]}</span></li>`).join('')}</ol>
  </figure>`
}
export function landing({ base, app, interest }) {
  const assets = base + 'assets/'
  return `<script>document.documentElement.classList.add('motion-pending')</script><main id="conteudo">
    <section class="hero bound" aria-labelledby="headline">
      <div class="intro" data-reveal="stagger"><p class="kicker">Estúdio de vídeo e redes sociais</p>
        <h1 id="headline">Edite vídeos<br>com a <em>sua IA.</em></h1>
        <p>Use os modelos que você já conhece para editar vídeos em uma conversa. Organize as versões, planeje os posts e acompanhe os resultados no mesmo estúdio.</p>
        <div class="actions"><a class="cta" href="#assinatura">Ver assinatura</a><a class="demo-link" href="#estudio">Explorar recursos</a></div>
      </div>
      <figure class="film-console" data-reveal>
        <figcaption><strong><i aria-hidden="true"></i> Entre Picos</strong><span>Filme de exemplo · 8 s</span></figcaption>
        <video id="filme" controls playsinline preload="metadata" poster="${assets}entre-picos-capa.webp" width="1120" height="630" aria-label="Exemplo de edição sem áudio. Um trilheiro ao amanhecer, um corte para a serra e os títulos Entre picos, Antes do sol e Acima das nuvens."><source src="${assets}entre-picos.mp4" type="video/mp4"><source src="${assets}entre-picos.webm" type="video/webm"><a href="${assets}entre-picos.mp4">Abrir o filme de exemplo</a></video>
        <div class="film-timeline">
          <div class="film-ruler" aria-hidden="true"><span>00:00</span><span>00:04</span><span>00:08</span></div>
          <div class="film-tracks" aria-hidden="true"><span></span><span></span><span></span></div>
          <div class="film-file"><span>entre-picos.mp4</span><span>Versão final</span></div>
        </div>
      </figure>
    </section>
    <section class="features bound" id="estudio" aria-labelledby="features-heading">
      <div class="features-head" data-reveal>
        <h2 id="features-heading">Do corte à publicação</h2>
        <nav class="feature-index" aria-label="Recursos do estúdio">
          <a href="#edicao">Edição</a><a href="#modelos">Modelos de IA</a><a href="#calendario">Calendário</a><a href="#insights">Insights</a>
        </nav>
      </div>
      <div class="feature-grid">

    <section class="chapter editing" id="edicao" data-reveal>
      <div class="chapter-copy"><p class="kicker">Edição de vídeo</p><h3>Peça o corte. Assista à versão.</h3>
        <p>Arraste seus vídeos, fotos e áudios para a conversa. Diga onde cortar, qual cena deve abrir o vídeo e quando o título deve entrar. O modelo usa as ferramentas do estúdio e devolve um arquivo que você pode reproduzir ali mesmo.</p>
        <p>Quer mudar o ritmo? Peça outra versão no mesmo chat. O material original e os cortes anteriores ficam à mão para comparar antes de publicar.</p>
        <details><summary>Como usar estilos e dublagem</summary><p>Digite @ no chat para incluir instruções no pedido. A tipografia cinética destaca palavras no ritmo da fala. Para dublar, escolha o idioma e forneça um áudio de referência com autorização de uso. A dublagem depende dos recursos de voz instalados na ponte de edição.</p></details>
      </div>
      <div class="cut-sheet">
        <div class="demo-head"><strong>Mesa de edição</strong><span>Projeto de exemplo</span></div>
        <div class="contact-sheet">
          <figure><img src="${assets}trilha-ao-amanhecer.jpg" width="1360" height="765" alt="Trilheiro a caminho do cume" loading="lazy"><figcaption>trilha.jpg</figcaption></figure>
          <figure><img src="${assets}entre-picos.jpg" width="1400" height="608" alt="As cristas da serra vistas entre nuvens" loading="lazy"><figcaption>serra.jpg</figcaption></figure>
        </div>
        <div class="brief"><span>Seu pedido no chat</span><blockquote>“Abra com a trilha, corte para a serra e termine com ‘Acima das nuvens’. Quero um teaser de oito segundos.”</blockquote></div>
        <a class="file-link" href="#filme"><b aria-hidden="true">▶</b> Ver o filme deste exemplo</a>
      </div>
    </section>

    <section class="chapter models" id="modelos" data-reveal>
      <div class="chapter-copy"><p class="kicker">Provedores e modelos</p><h3>Escolha a IA para cada edição.</h3>
        <p>Conecte ChatGPT via Codex, Claude ou Antigravity em Configurações. A ponte de edição no seu computador identifica os modelos disponíveis nas suas contas e reúne as opções no seletor do chat.</p>
        <p>Escolha quem vai executar cada pedido. O modelo recebe a mídia e suas instruções, pode aplicar cortes, compor texto na imagem e renderizar o resultado. Ao conectar outro provedor, os modelos dele também entram na lista.</p>
      </div>
      <div class="model-console">
        <div class="demo-head"><strong>Seletor do chat</strong><span>Simulação</span></div>
        <fieldset class="provider-picker"><legend>Experimente combinar provedores</legend>${providers.map((p, i) => `<label><input type="checkbox" value="${p.id}" data-model="${p.model}" ${i === 0 ? 'checked' : ''}><span><b>${p.name}</b><small>${p.connection}</small></span></label>`).join('')}</fieldset>
        <div class="select-model"><label for="model-choice">Modelo para esta edição</label><select id="model-choice"><option value="codex">${providers[0].model}</option></select><small aria-live="polite" id="model-count">1 provedor selecionado</small></div>
        <p class="demo-note">A simulação mostra uma opção por provedor. No seu estúdio, a lista vem das contas conectadas.</p>
      </div>
    </section>

    <section class="chapter planning" id="calendario" data-reveal>
      <div class="chapter-copy"><p class="kicker">Calendário editorial</p><h3>Agende a versão que você aprovou.</h3>
        <p>Escolha a versão final na biblioteca, escreva a legenda e confira a prévia de cada destino. Você pode guardar o rascunho ou marcar dia, hora e fuso para publicar em uma conta habilitada.</p>
        <p>No calendário, acompanhe o que já saiu e o que ainda precisa de revisão. Cada conta tem seu próprio status. Se um envio pedir atenção, você sabe qual publicação abrir.</p>
      </div>
      <figure class="agenda"><figcaption class="demo-head"><strong>Calendário da campanha</strong><span>Semana de exemplo</span></figcaption>
        <div class="agenda-heading"><span>Entre Picos</span><strong>23–29 nov.</strong></div>
        <ol data-reveal="stagger">
          <li><time datetime="2026-11-23T09:00">SEG <b>23</b></time><div><small>09h00 · YouTube</small><strong>O teaser da trilha</strong></div><span class="state published">Publicado</span></li>
          <li><time datetime="2026-11-25T18:30">QUA <b>25</b></time><div><small>18h30 · YouTube</small><strong>Bastidores do corte</strong></div><span class="state scheduled">Agendado</span></li>
          <li><div class="draft-date">A definir</div><div><small>YouTube</small><strong>O filme completo</strong></div><span class="state">Rascunho</span></li>
        </ol>
      </figure>
    </section>

    <section class="chapter insights" id="insights" data-reveal>
      <div class="chapter-copy"><p class="kicker">Insights por publicação</p><h3>Veja o que acontece depois do play.</h3>
        <p>Abra os resultados do vídeo e acompanhe como as visualizações evoluem da primeira hora ao primeiro mês. No YouTube, consulte também curtidas, comentários, compartilhamentos e minutos assistidos quando o canal disponibilizar os dados.</p>
        <p>Filtre por projeto, conta, rede ou período. Use o ranking de visualizações para escolher quais vídeos rever com a equipe e exporte a seleção em CSV para montar seu relatório.</p>
      </div>
      <div class="analytics-demo"><div class="demo-head"><strong>O teaser da trilha</strong><span>Dados ilustrativos</span></div>
        <label class="metric-select">Métrica do YouTube <select id="metric-choice">${series.map((s, i) => `<option value="${i}">${s.name}</option>`).join('')}</select></label>
        <div aria-live="polite">${series.map(report).join('')}</div>
      </div>
    </section>
      </div>
    </section>

    <section class="networks bound" id="redes"><div class="section-heading" data-reveal><p class="kicker">Contas conectadas</p><h2>Entre com a conta da própria rede.</h2><p>A Seele 7th cuida do cadastro do aplicativo. Quando uma rede está disponível, basta escolher Conectar no estúdio e autorizar o acesso na plataforma.</p></div>
      <dl data-reveal="stagger"><div><dt>YouTube</dt><dd>Envio de vídeos e métricas em teste com canais autorizados.</dd></div><div><dt>Instagram</dt><dd>Conexão de contas profissionais em preparação.</dd></div><div><dt>TikTok</dt><dd>Conexão de perfil em preparação. Publicação direta ainda indisponível.</dd></div></dl>
    </section>
    <section class="plan-wrap" id="assinatura"><div class="plan bound" data-reveal="stagger"><div><p class="kicker">Assinatura mensal</p><h2>OpenSocial Estúdio</h2><p>Um só espaço para reunir os modelos da equipe, editar os materiais da campanha, organizar o calendário e consultar resultados. Você conecta suas próprias contas de IA.</p></div>
      <div class="price"><span><small>R$</small> 100</span><strong>por estúdio / mês</strong><a class="cta" href="${app ? app + '?assinatura=1' : interest}">${app ? 'Consultar assinatura' : 'Solicitar acesso'}</a><small>${app ? 'Cobrança recorrente pela Stripe.' : 'Abertura por etapas. Solicitar acesso é gratuito.'}</small></div></div></section>
    </main><script defer src="${assets}motion.js"></script><script type="module" src="${assets}studio-demo.js"></script><script type="module" src="${assets}landing-motion.js"></script>`
}
