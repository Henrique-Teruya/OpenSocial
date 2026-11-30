'use client'
import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  MessageSquare,
  SquarePen,
  Activity,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  CircleAlert,
  Clapperboard,
  Film,
  GalleryVerticalEnd,
  Layers2,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  Plus,
  Radio,
  Settings2,
  Sun,
  X,
  ChartNoAxesColumn,
} from 'lucide-react'
import { Badge, Brand, Empty, Modal, PostList, Timeline } from './components'
import { accountLabel, rpc, request, networks, type Item } from './client'
import {
  authClient,
  openDesktopSession,
  restoreWorkspaceSelection,
  selectWorkspace,
} from './auth-client'
import { Subscription } from './billing-panel'
import { Chat } from './chat'
import { Composer, type PublicationProposal } from './composer'
import { AccountChoices, AccessChoices, actionLabels } from './integration-access'
import { DeliveryHealth } from './delivery'
import { Analytics } from './analytics'
import { Accounts, Calendar, Detail, Library } from './panels'
import { Settings } from './settings'
import { AgentBatches } from './agent-tools'
const pages = [
  ['dashboard', 'Visão geral', LayoutDashboard],
  ['publications', 'Publicações', Clapperboard],
  ['calendar', 'Calendário', CalendarDays],
  ['library', 'Biblioteca', GalleryVerticalEnd],
  ['analytics', 'Analytics', ChartNoAxesColumn],
  ['accounts', 'Contas', Link2],
  ['settings', 'Configurações', Settings2],
] as const
const guideFor: Record<string, string> = {
  chat: 'chat',
  dashboard: 'overview',
  publications: 'publish',
  calendar: 'calendar',
  library: 'library',
  analytics: 'analytics',
  accounts: 'accounts',
  settings: 'workspace',
  'batch-review': 'review',
}
const titles: Record<string, string> = {
  chat: 'Chat',
  dashboard: 'Visão geral',
  publications: 'Publicações',
  calendar: 'Calendário editorial',
  library: 'Biblioteca de mídias',
  analytics: 'Analytics',
  accounts: 'Contas conectadas',
  settings: 'Configurações',
  'batch-review': 'Revisão de agendamentos',
}
function Login({ reload, legacy = false }: { reload: () => void; legacy?: boolean }) {
  const [create, setCreate] = useState(false),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [name, setName] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <main className="auth-layout">
      <section className="auth-art">
        <Brand />
        <div className="reel-illustration" aria-hidden="true">
          <div className="track" />
          <div className="reel big" />
          <div className="reel small" />
          <div className="track last" />
        </div>
        <div className="auth-caption">
          <Film size={18} /> Estúdio editorial
        </div>
      </section>
      <section className="auth-form">
        <div>
          <a className="text-button" href="/conhecer">
            Conhecer o OpenSocial
          </a>
          <a className="text-button" href="/docs/pt-BR/start.html">
            Guia de acesso
          </a>
          <h1>{create ? 'Crie seu estúdio' : 'Entre no estúdio'}</h1>
          <p>
            {create
              ? 'Cadastre sua conta para abrir um workspace.'
              : legacy
                ? 'Entre uma vez para vincular este computador ao seu estúdio existente.'
                : 'Consulte resultados e programe seus vídeos.'}
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setBusy(true)
              setError('')
              try {
                const result = create
                  ? await authClient.signUp.email({
                      email: email.trim(),
                      password,
                      name: name.trim(),
                    })
                  : await authClient.signIn.email({ email: email.trim(), password })
                if (result.error)
                  throw new Error(result.error.message || 'Não foi possível entrar.')
                await restoreWorkspaceSelection()
                reload()
              } catch (e: any) {
                setError(e.message)
              } finally {
                setBusy(false)
              }
            }}
          >
            {create && (
              <label>
                Nome
                <input
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <label>
              E-mail
              <input
                type="email"
                required
                value={email}
                autoComplete="email"
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Senha
              <input
                type="password"
                required
                minLength={create ? 10 : 1}
                value={password}
                autoComplete={create ? 'new-password' : 'current-password'}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {create && (
              <label className="check">
                <input type="checkbox" required />
                <span>
                  Aceito os{' '}
                  <a href="/termos" target="_blank" rel="noreferrer">
                    termos de uso
                  </a>{' '}
                  e a{' '}
                  <a href="/privacidade" target="_blank" rel="noreferrer">
                    política de privacidade
                  </a>
                  .
                </span>
              </label>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button disabled={busy} className="primary">
              {busy ? 'Aguarde…' : create ? 'Criar conta' : 'Entrar'}
              <ArrowRight size={17} />
            </button>
          </form>
          {!legacy && (
            <button
              className="text-button"
              onClick={() => {
                setCreate(!create)
                setError('')
              }}
            >
              {create ? 'Já tenho conta' : 'Criar uma conta'}
            </button>
          )}
        </div>
      </section>
    </main>
  )
}
function AcceptInvite({ invitation }: { invitation: string }) {
  const [error, setError] = useState('')
  return (
    <main className="loading">
      <Brand />
      <p>Você recebeu um convite para um estúdio.</p>
      <button
        onClick={async () => {
          try {
            const r = await rpc('members_accept', { invitation })
            await selectWorkspace(r.workspaceId)
            location.assign('/estudio')
          } catch (e) {
            setError((e as Error).message)
          }
        }}
      >
        Aceitar convite
      </button>
      {error && <p role="alert">{error}</p>}
    </main>
  )
}
function Studio() {
  const qc = useQueryClient(),
    [view, setView] = useState('chat'),
    [batchId, setBatchId] = useState(''),
    [chat, setChat] = useState(''),
    [draftNo, newDraft] = useState(0),
    [chatProposal, setChatProposal] = useState<{ value: PublicationProposal; intent: string }>(),
    [composer, setComposer] = useState(false),
    [post, setPost] = useState(''),
    [postTrigger, setPostTrigger] = useState<HTMLButtonElement>(),
    [mobile, setMobile] = useState(false),
    [message, setMessage] = useState(''),
    [dark, setDark] = useState(false),
    [project, setProject] = useState(''),
    [account, setAccount] = useState(''),
    [state, setState] = useState(''),
    [authorize, setAuthorize] = useState(''),
    [oauthIds, setOauthIds] = useState<string[] | null>(null),
    [limitConnection, setLimitConnection] = useState(false),
    [oauthScopes, setOauthScopes] = useState<string[] | null>(null),
    [oauthDays, setOauthDays] = useState('')
  const [invite, setInvite] = useState('')
  const me = useQuery({
    queryKey: ['workspace'],
    queryFn: async () => {
      // Move the selection from older installations into the authenticated session once.
      await openDesktopSession()
      await restoreWorkspaceSelection()
      try {
        return await rpc('workspace_get')
      } catch (error: any) {
        if (error.status === 401 && (await request('/api/v1/info')).personalDesktop)
          throw new Error('Abra o estúdio pelo aplicativo OpenSocial neste computador.')
        throw error
      }
    },
    retry: false,
  })
  const ws = me.data
  const [billing, setBilling] = useState(false)
  useEffect(() => {
    const update = () => {
      const url = new URL(location.href)
      setBilling(url.searchParams.has('assinatura'))
      const v = url.searchParams.get('view') || 'chat'
      const batch = url.searchParams.get('batch') || ''
      const screen = v === 'settings' && batch ? 'batch-review' : v
      setBatchId(batch)
      setView(Object.hasOwn(titles, screen) ? screen : 'chat')
      setChat(url.searchParams.get('chat') || '')
      setPost(url.searchParams.get('publication') || '')
      setPostTrigger(undefined)
      setAuthorize(url.searchParams.get('authorize') || '')
      setOauthIds(null)
      setLimitConnection(false)
      setOauthScopes(null)
      setOauthDays('')
      const connection = url.searchParams.get('connection')
      if (connection && v === 'accounts') {
        const feedback: Record<string, string> = {
          connected: 'Conta conectada. Ela já aparece em Contas.',
          cancelled: 'Você cancelou a conexão. Pode tentar de novo quando quiser.',
          channel_required: 'Escolha uma conta Google que tenha um canal do YouTube.',
          instagram_account_required:
            'Escolha um perfil profissional no portfólio que administra a conta do Instagram.',
          unauthorized: 'Entre novamente no OpenSocial e conecte sua conta.',
          not_found: 'Esta autorização expirou ou já foi usada. Clique em conectar novamente.',
          failed: 'A rede não concluiu a conexão. Tente novamente.',
        }
        if (Object.hasOwn(feedback, connection)) setMessage(feedback[connection])
        url.searchParams.delete('connection')
        window.history.replaceState(window.history.state, '', url)
      }
      setInvite(url.searchParams.get('invite') || '')
    }
    update()
    setDark(localStorage.getItem('os-theme') === 'dark')
    window.addEventListener('popstate', update)
    return () => window.removeEventListener('popstate', update)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(''), 6500)
    return () => clearTimeout(t)
  }, [message])
  const query = (key: string, op: string) => ({
    queryKey: [key, ws?.id],
    queryFn: () => rpc(op),
    enabled: Boolean(ws),
  })
  const ac = useQuery(query('accounts', 'accounts_list')),
    pr = useQuery(query('projects', 'projects_list')),
    work = useQuery(query('workspaces', 'workspace_list'))
  const authPreview = useQuery({
    queryKey: ['oauth-consent-preview', ws?.id, authorize],
    queryFn: () =>
      request('/api/oauth/consent/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new URLSearchParams(authorize))),
      }),
    enabled: Boolean(ws && authorize),
    retry: false,
  })
  const allPages = async (op: string) => {
    const rows: Item[] = []
    for (let offset = 0; ; offset += 200) {
      const batch = await rpc(op, { limit: 200, offset })
      rows.push(...batch)
      if (batch.length < 200) return rows
    }
  }
  const media = useQuery({
      ...query('media', 'media_list'),
      queryFn: () => allPages('media_list'),
    }),
    pub = useQuery({
      ...query('posts', 'publications_list'),
      queryFn: () => allPages('publications_list'),
      refetchInterval: 7000,
    })
  const conversations = useQuery({
    ...query('chats', 'chats_list'),
    queryFn: () => rpc('chats_list', { limit: 40 }),
    refetchInterval: 20000,
  })
  const accounts: Item[] = ac.data || [],
    projects: Item[] = pr.data || [],
    rows: Item[] = pub.data || [],
    assets: Item[] = media.data || []
  const filtered = rows.filter(
    (p) =>
      (!project || p.project_id === project) &&
      (!account || account === p.account_id) &&
      (!state || state === p.status),
  )
  function openComposer() {
    setChatProposal(undefined)
    setComposer(true)
    void qc.invalidateQueries({ queryKey: ['media'] })
    void qc.invalidateQueries({ queryKey: ['accounts'] })
    void qc.invalidateQueries({ queryKey: ['projects'] })
  }
  function navigate(v: string, conversation = '', resume = false) {
    if (v === 'chat') setChat(conversation)
    if (v === 'chat' && !conversation && !resume) newDraft((n) => n + 1)
    setView(v)
    setMobile(false)
    const url = new URL(location.href)
    url.hash = ''
    url.searchParams.set('view', v)
    url.searchParams.delete('batch')
    if (conversation) url.searchParams.set('chat', conversation)
    else url.searchParams.delete('chat')
    history.pushState({}, '', url)
    setState('')
  }
  const done = (s: string) => {
      setMessage(s)
      void qc.invalidateQueries()
    },
    problem = (e: unknown) => setMessage(e instanceof Error ? e.message : 'Falha na operação.')
  if (me.isPending)
    return (
      <main className="loading">
        <Brand />
        <p>Carregando estúdio…</p>
      </main>
    )
  if (!ws) {
    if ((me.error as any)?.status === 402) {
      if (invite) return <AcceptInvite invitation={invite} />
      return <Subscription locked />
    }
    if ((me.error as any)?.status === 401)
      return (
        <Login
          legacy={Boolean((me.error as any)?.desktopLink)}
          reload={() => void qc.invalidateQueries()}
        />
      )
    return (
      <main className="loading">
        <Brand />
        <p>{me.error?.message}</p>
        <button
          onClick={() => {
            localStorage.removeItem('os-workspace')
            void me.refetch()
          }}
        >
          Recarregar estúdio
        </button>
      </main>
    )
  }
  if (billing) return <Subscription locked={false} />
  const pending = rows.filter((p) => ['scheduled', 'sending', 'processing'].includes(p.status)),
    attention = rows.filter((p) => ['action_required', 'unknown', 'failed'].includes(p.status))
  const open = (p: Item, trigger?: HTMLButtonElement) => {
      setPostTrigger(trigger)
      setPost(p.id)
    },
    zone = ws.timezone,
    changeWs = async (v: string) => {
      try {
        await selectWorkspace(v)
        qc.clear()
        location.reload()
      } catch (error) {
        problem(error)
      }
    }
  return (
    <div className="shell">
      {mobile && (
        <button className="scrim" aria-label="Fechar menu" onClick={() => setMobile(false)} />
      )}
      <aside className={mobile ? 'sidebar show' : 'sidebar'}>
        <Brand />
        <div className="workspace-select">
          <span className="workspace-avatar">{ws.name[0]?.toUpperCase()}</span>
          <div>
            <small>Workspace</small>
            <select aria-label="Workspace" value={ws.id} onChange={(e) => changeWs(e.target.value)}>
              {(work.data || [ws]).map((w: Item) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <nav aria-label="Conversas" className="chat-nav">
          <button
            className="new-chat"
            onClick={() => navigate('chat')}
            aria-current={view === 'chat' && !chat ? 'page' : undefined}
          >
            <SquarePen size={18} />
            Nova conversa
          </button>
          {Boolean(conversations.data?.length) && (
            <>
              <span className="nav-label">Conversas recentes</span>
              <div className="recents">
                {conversations.data.map((c: Item) => (
                  <button
                    key={c.id}
                    aria-current={chat === c.id ? 'page' : undefined}
                    onClick={() => navigate('chat', c.id)}
                    title={c.title}
                  >
                    <MessageSquare size={14} />
                    <span>{c.title}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </nav>
        <nav aria-label="Gestão editorial">
          <span className="nav-label">Workspace</span>
          {pages.map(([key, label, I]) => (
            <button
              key={key}
              aria-current={view === key ? 'page' : undefined}
              onClick={() => navigate(key)}
            >
              <I size={18} />
              {label}
              {key === 'publications' && rows.length > 0 && <small>{rows.length}</small>}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <a className="text-button" href="/docs/pt-BR/index.html">
            Documentação
          </a>
          <button
            onClick={() => {
              localStorage.setItem('os-theme', dark ? 'light' : 'dark')
              setDark(!dark)
            }}
          >
            {dark ? <Sun size={16} /> : <Moon size={16} />} Tema {dark ? 'claro' : 'escuro'}
          </button>
          {!sessionStorage.getItem('opensocial-personal') && (
            <button
              onClick={() =>
                authClient
                  .signOut()
                  .then((result) => {
                    if (result.error) throw new Error(result.error.message)
                    localStorage.removeItem('os-workspace')
                    qc.clear()
                    location.reload()
                  })
                  .catch(problem)
              }
            >
              <LogOut size={16} /> Sair
            </button>
          )}
        </div>
      </aside>
      <main className="main">
        <div className="topbar">
          <button
            className="mobile-toggle icon"
            aria-label="Abrir menu"
            onClick={() => setMobile(true)}
          >
            <Menu size={20} />
          </button>
          <span>Workspace</span>
          <span className="slash">/</span>
          <b>{titles[view]}</b>
          <a className="text-button" href={'/docs/pt-BR/' + guideFor[view] + '.html'}>
            Guia desta tela
          </a>
          <div className="user-dot" title={ws.name}>
            {ws.name[0]?.toUpperCase()}
          </div>
        </div>
        <div hidden={view !== 'chat'}>
          <Chat
            key={ws.id + ':' + chat + ':' + draftNo}
            id={chat}
            ws={ws}
            settings={() => navigate('settings')}
            assets={assets}
            accounts={accounts}
            project={projects[0]?.id || ''}
            open={(id) => navigate('chat', id)}
            publish={(value, intent) => {
              openComposer()
              setChatProposal({ value, intent })
            }}
          />
        </div>
        {view !== 'chat' && (
          <div className="canvas">
            <header className="page-title">
              <div>
                <p className="eyebrow">
                  {view === 'dashboard'
                    ? new Date().toLocaleDateString('pt-BR', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                        timeZone: zone,
                      })
                    : ws.name}
                </p>
                <h1>{titles[view]}</h1>
              </div>
              {['dashboard', 'publications', 'calendar'].includes(view) && (
                <button className="primary" onClick={openComposer}>
                  <Plus size={18} /> Nova publicação
                </button>
              )}
            </header>
            {(ac.error || pr.error || media.error || pub.error) && (
              <p role="alert" className="error">
                Alguns dados não carregaram.{' '}
                <button onClick={() => void qc.invalidateQueries()}>Tentar de novo</button>
              </p>
            )}
            {view === 'dashboard' && (
              <>
                <DeliveryHealth workspace={ws.id} zone={zone} open={setPost} />
                <div className="stats">
                  {[
                    [pending.length, 'Na programação', CalendarDays, 'calendar'],
                    [
                      rows.filter((p) => p.status === 'confirmed').length,
                      'Confirmadas',
                      Clapperboard,
                      'publications',
                    ],
                    [
                      assets.filter((m) => m.status === 'ready').length,
                      'Mídias na biblioteca',
                      Film,
                      'library',
                    ],
                    [
                      accounts.filter((a) => a.status === 'connected').length,
                      'Contas conectadas',
                      Radio,
                      'accounts',
                    ],
                  ].map(([n, label, Icon, v]) => {
                    const I = Icon as typeof Film
                    return (
                      <button
                        key={String(label)}
                        onClick={() => {
                          navigate(String(v))
                          if (label === 'Confirmadas') setState('confirmed')
                        }}
                      >
                        <div>
                          <I size={18} />
                          <ArrowUpRight size={13} />
                        </div>
                        <strong>{String(n)}</strong>
                        <span>{String(label)}</span>
                      </button>
                    )
                  })}
                </div>
                <Timeline rows={rows} open={open} zone={zone} />
                <section className="panel">
                  <div className="section-top">
                    <h2>Publicações recentes</h2>
                    <button className="text-button" onClick={() => navigate('publications')}>
                      Ver todas <ArrowRight size={15} />
                    </button>
                  </div>
                  {rows.length ? (
                    <PostList rows={rows.slice(0, 6)} zone={zone} open={open} />
                  ) : (
                    <Empty
                      title="Seu calendário começa aqui"
                      detail="Selecione um vídeo e as contas que vão recebê-lo."
                      action="Criar publicação"
                      run={openComposer}
                    />
                  )}
                </section>
                {attention.length > 0 && (
                  <section className="panel">
                    <h2>Precisam de atenção</h2>
                    <PostList rows={attention} zone={zone} open={open} />
                  </section>
                )}
              </>
            )}
            {['publications', 'calendar'].includes(view) && (
              <>
                <div className="toolbar">
                  <select
                    aria-label="Filtrar projeto"
                    value={project}
                    onChange={(e) => setProject(e.target.value)}
                  >
                    <option value="">Todos os projetos</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filtrar conta"
                    value={account}
                    onChange={(e) => setAccount(e.target.value)}
                  >
                    <option value="">Todas as contas</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filtrar estado"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                  >
                    <option value="">Todos os estados</option>
                    {Object.entries({
                      draft: 'Rascunhos',
                      scheduled: 'Agendadas',
                      confirmed: 'Confirmadas',
                      failed: 'Falhas',
                      unknown: 'Resultado incerto',
                      cancelled: 'Canceladas',
                      action_required: 'Ação necessária',
                      processing: 'Processando',
                      sending: 'Enviando',
                    }).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                {view === 'calendar' ? (
                  <Calendar rows={filtered} zone={zone} open={open} />
                ) : filtered.length ? (
                  <PostList rows={filtered} zone={zone} open={open} />
                ) : (
                  <Empty
                    title="Nenhuma publicação nesta seleção"
                    action="Nova publicação"
                    run={openComposer}
                  />
                )}
              </>
            )}
            {view === 'library' && (
              <Library items={assets} projects={projects} done={done} problem={problem} />
            )}
            {view === 'accounts' && (
              <Accounts
                ws={ws}
                rows={accounts}
                done={done}
                problem={problem}
                settings={() => {
                  navigate('settings')
                  history.replaceState(
                    history.state,
                    '',
                    location.pathname + location.search + '#redes-sociais',
                  )
                }}
              />
            )}
            {view === 'analytics' && <Analytics accounts={accounts} zone={zone} />}
            {view === 'settings' && (
              <Settings
                resumeChat={() => navigate('chat', chat, true)}
                ws={ws}
                accounts={accounts}
                done={done}
                problem={problem}
              />
            )}
            {view === 'batch-review' &&
              (ws.role === 'owner' ? (
                <AgentBatches
                  key={ws.id + ':' + batchId}
                  workspaceId={ws.id}
                  initialBatchId={batchId}
                  done={done}
                  problem={problem}
                />
              ) : (
                <p role="alert">Use a conta do titular do workspace para revisar o lote.</p>
              ))}
          </div>
        )}
      </main>
      {composer && (
        <Composer
          workspace={ws.id}
          initialProposal={chatProposal?.value}
          intentId={chatProposal?.intent}
          accounts={accounts}
          media={assets}
          projects={projects}
          zone={zone}
          close={() => setComposer(false)}
          finish={(s) => {
            setComposer(false)
            navigate('publications')
            done(s)
          }}
        />
      )}
      {post && (
        <Detail
          key={post}
          owner={ws?.role === 'owner'}
          id={post}
          zone={zone}
          returnFocus={postTrigger}
          close={() => {
            const url = new URL(location.href)
            if (url.searchParams.has('publication')) {
              url.searchParams.delete('publication')
              window.history.replaceState(window.history.state, '', url)
            }
            setPost('')
          }}
          done={done}
          problem={problem}
        />
      )}
      {invite && (
        <Modal title="Convite para workspace" close={() => setInvite('')}>
          <p>Aceite para acessar o workspace com a conta atual.</p>
          <button
            className="primary"
            onClick={() =>
              rpc('members_accept', { invitation: invite })
                .then(async (r) => {
                  await selectWorkspace(r.workspaceId)
                  location.assign('/')
                })
                .catch(problem)
            }
          >
            Aceitar convite
          </button>
        </Modal>
      )}
      {authorize && (
        <Modal title="Conectar ferramenta" close={() => setAuthorize('')}>
          <p>
            Workspace <b>{ws.name}</b>
          </p>
          {authPreview.error && <p role="alert">{authPreview.error.message}</p>}
          {authPreview.isLoading && <p>Conferindo a solicitação de conexão…</p>}
          {authPreview.data && (
            <>
              <p>
                Cliente <b>{authPreview.data.clientName}</b>
              </p>
              <p>
                Retorno <code>{authPreview.data.redirectUri}</code>
              </p>
              <p>
                Ações solicitadas ·{' '}
                {authPreview.data.scopes.map((s: string) => actionLabels[s] ?? s).join(', ')}
              </p>
              <p>Esta conexão segue os limites do estúdio até você desconectá-la.</p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={limitConnection}
                  onChange={(e) => setLimitConnection(e.target.checked)}
                />
                Limitar esta conexão
              </label>
              {limitConnection && (
                <>
                  <fieldset>
                    <legend>Ações desta conexão</legend>
                    <AccessChoices
                      choices={authPreview.data.scopes.map((id: string) => ({
                        id,
                        name: actionLabels[id] ?? id,
                      }))}
                      selected={oauthScopes ?? authPreview.data.scopes}
                      change={setOauthScopes}
                    />
                  </fieldset>
                  <AccountChoices accounts={accounts} selected={oauthIds} change={setOauthIds} />
                  <label>
                    Validade em dias (opcional)
                    <input
                      type="number"
                      min="1"
                      max="365"
                      value={oauthDays}
                      placeholder="Até desconectar"
                      onChange={(e) => setOauthDays(e.target.value)}
                    />
                  </label>
                </>
              )}
            </>
          )}
          <footer>
            {[false, true].map((approve) => (
              <button
                className={approve ? 'primary' : ''}
                key={String(approve)}
                disabled={
                  approve &&
                  (!authPreview.data ||
                    authPreview.data.workspace.id !== ws.id ||
                    (limitConnection &&
                      (oauthScopes?.length === 0 ||
                        (oauthDays !== '' &&
                          (!Number.isInteger(Number(oauthDays)) ||
                            Number(oauthDays) < 1 ||
                            Number(oauthDays) > 365)))))
                }
                onClick={() =>
                  request('/api/oauth/consent', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                      params: Object.fromEntries(new URLSearchParams(authorize)),
                      accounts: limitConnection ? oauthIds : null,
                      scopes: limitConnection ? (oauthScopes ?? undefined) : undefined,
                      days: limitConnection && oauthDays ? Number(oauthDays) : null,
                      approve,
                    }),
                  })
                    .then((r) => location.assign(r.url))
                    .catch(problem)
                }
              >
                {approve ? 'Continuar' : 'Recusar'}
              </button>
            ))}
          </footer>
        </Modal>
      )}
      {message && (
        <div role="status" className="toast">
          {message}
          <button aria-label="Fechar aviso" onClick={() => setMessage('')}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  )
}
export default function Page() {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 1500, retry: false } } }),
  )
  return (
    <QueryClientProvider client={client}>
      <Studio />
    </QueryClientProvider>
  )
}
