'use client'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, KeyRound, Plus } from 'lucide-react'
import { rpc, request, type Item } from './client'
import { AIConnections, SocialAppSettings } from './connections'
import { Modal } from './components'
export function Settings({
  ws,
  resumeChat,
  accounts,
  projects,
  done,
  problem,
}: {
  ws: Item
  resumeChat: () => void
  accounts: Item[]
  projects: Item[]
  done: (s: string) => void
  problem: (e: unknown) => void
}) {
  const [name, setName] = useState(ws.name),
    [timezone, setZone] = useState(ws.timezone),
    [project, setProject] = useState(''),
    [email, setEmail] = useState(''),
    [role, setRole] = useState('editor'),
    [label, setLabel] = useState(''),
    [scopes, setScopes] = useState(['read']),
    [all, setAll] = useState(false),
    [ids, setIds] = useState<string[]>([]),
    [credential, setCredential] = useState(''),
    [days, setDays] = useState(30),
    [work, setWork] = useState(''),
    [advanced, setAdvanced] = useState(false),
    [op, setOp] = useState('workspace_get'),
    [args, setArgs] = useState('{}'),
    [out, setOut] = useState('')
  const [invite, setInvite] = useState('')
  const admin = ws.role === 'owner'
  const grants = useQuery({
      queryKey: ['grants', ws.id],
      queryFn: () => rpc('agents_list'),
      enabled: admin,
    }),
    members = useQuery({
      queryKey: ['members', ws.id],
      queryFn: () => rpc('members_list'),
      enabled: admin,
    }),
    logs = useQuery({
      queryKey: ['audit', ws.id],
      queryFn: () => rpc('audit_list', { limit: 10 }),
      enabled: admin,
    })
  const catalog = useQuery({
    queryKey: ['catalog'],
    queryFn: () => request('/api/v1/catalog'),
    enabled: advanced,
  })
  const handoffs = useQuery({
    queryKey: ['handoffs', ws.id],
    queryFn: () => rpc('handoffs_list'),
    enabled: admin,
  })
  const act = async (fn: () => Promise<any>, msg: string) => {
    try {
      await fn()
      done(msg)
    } catch (e) {
      problem(e)
    }
  }
  return (
    <div className="settings-grid">
      <section className="panel">
        <h2>Assinatura do estúdio</h2>
        <a className="button" href="/estudio?assinatura=1">
          Ver assinatura
        </a>
      </section>
      <AIConnections ws={ws} resumeChat={resumeChat} />
      {!ws.managed && admin && <SocialAppSettings key={ws.id} ws={ws} done={done} />}
      <section className="panel">
        <h2>Workspace</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void act(() => rpc('workspace_update', { name, timezone }), 'Workspace atualizado.')
          }}
        >
          <label>
            Nome
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label>
            Fuso horário
            <input value={timezone} onChange={(e) => setZone(e.target.value)} required />
          </label>
          <button disabled={!admin}>Salvar alterações</button>
        </form>
        <details>
          <summary>Novo workspace</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void act(async () => {
                const w = await rpc('workspace_create', { name: work, timezone })
                localStorage.setItem('os-workspace', w.id)
                location.reload()
              }, 'Workspace criado.')
            }}
          >
            <input
              aria-label="Novo workspace"
              value={work}
              onChange={(e) => setWork(e.target.value)}
              required
            />
            <button>Criar workspace</button>
          </form>
        </details>
        <h3>Projetos</h3>
        {projects.map((p) => (
          <div className="record" key={p.id}>
            {p.name}
            <button
              onClick={() => {
                const name = prompt('Nome do projeto', p.name)
                if (name)
                  void act(() => rpc('projects_update', { id: p.id, name }), 'Projeto atualizado.')
              }}
            >
              Renomear
            </button>
          </div>
        ))}
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            void act(async () => {
              await rpc('projects_create', { name: project })
              setProject('')
            }, 'Projeto criado.')
          }}
        >
          <input
            aria-label="Novo projeto"
            placeholder="Nome do projeto"
            value={project}
            onChange={(e) => setProject(e.target.value)}
            required
          />
          <button>
            <Plus size={14} /> Criar
          </button>
        </form>
      </section>
      {admin && (
        <section className="panel">
          <h2>Agentes e permissões</h2>
          {handoffs.data?.map((h: Item) => (
            <div className="preview" key={h.id}>
              <h3>Pedido do agente</h3>
              <b>{h.operation}</b>
              <pre>{JSON.stringify(h.input, null, 2)}</pre>
              <div className="row">
                {[false, true].map((approve) => (
                  <button
                    key={String(approve)}
                    onClick={() =>
                      void act(async () => {
                        const response = await rpc('handoffs_resolve', { id: h.id, approve })
                        if (response.result?.credential) setCredential(response.result.credential)
                        if (response.result?.inviteUrl) setInvite(response.result.inviteUrl)
                      }, 'Pedido resolvido.')
                    }
                  >
                    {approve ? 'Autorizar' : 'Recusar'}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void act(async () => {
                const g = await rpc('agents_create', {
                  name: label,
                  scopes,
                  accounts: all ? null : ids,
                  days,
                })
                setCredential(g.credential)
                setLabel('')
              }, 'Delegação criada.')
            }}
          >
            <label>
              Nome do agente
              <input
                placeholder="Codex local"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                required
              />
            </label>
            <fieldset>
              <legend>Operações permitidas</legend>
              {Object.entries({
                read: 'Consultar conteúdo',
                projects: 'Gerenciar projetos',
                media: 'Gerenciar mídias e edições',
                render: 'Executar a ponte local de edição',
                accounts: 'Conectar contas',
                publish: 'Publicar e agendar',
                analytics: 'Ler métricas',
                admin: 'Administrar workspace',
              }).map(([k, v]) => (
                <label className="check" key={k}>
                  <input
                    type="checkbox"
                    checked={scopes.includes(k)}
                    onChange={(e) =>
                      setScopes(e.target.checked ? [...scopes, k] : scopes.filter((s) => s !== k))
                    }
                  />
                  {v}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>Contas autorizadas</legend>
              <label className="check">
                <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
                Todas, incluindo futuras conexões
              </label>
              {!all &&
                accounts.map((a) => (
                  <label className="check" key={a.id}>
                    <input
                      type="checkbox"
                      checked={ids.includes(a.id)}
                      onChange={(e) =>
                        setIds(e.target.checked ? [...ids, a.id] : ids.filter((id) => id !== a.id))
                      }
                    />
                    {a.name}
                  </label>
                ))}
            </fieldset>
            <label>
              Validade em dias
              <input
                type="number"
                min="1"
                max="365"
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
              />
            </label>
            <button disabled={!scopes.length}>
              <KeyRound size={15} /> Criar delegação
            </button>
          </form>
          {grants.data?.map((g: Item) => (
            <div className="record" key={g.id}>
              <b>{g.name}</b>
              {g.revoked ? (
                'Revogada'
              ) : (
                <button
                  onClick={() => {
                    if (confirm('Revogar o acesso deste agente?'))
                      void act(() => rpc('agents_revoke', { id: g.id }), 'Acesso revogado.')
                  }}
                >
                  Revogar
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {admin && (
        <section className="panel">
          <h2>Membros</h2>
          {members.data?.map((m: Item) => (
            <div className="record" key={m.user_id}>
              <span>
                {m.name}
                <small>
                  {m.email} · {m.role}
                </small>
              </span>
              {m.role !== 'owner' && (
                <button
                  onClick={() => {
                    if (confirm('Remover membro?'))
                      void act(
                        () => rpc('members_remove', { userId: m.user_id }),
                        'Membro removido.',
                      )
                  }}
                >
                  Remover
                </button>
              )}
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void act(async () => {
                const r = await rpc('members_set', { email, role })
                if (r.inviteUrl) setInvite(r.inviteUrl)
              }, 'Acesso atualizado.')
            }}
          >
            <label>
              E-mail de usuário cadastrado
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <select aria-label="Função" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="editor">Editor</option>
              <option value="viewer">Leitor</option>
            </select>
            <button>Conceder acesso</button>
          </form>
        </section>
      )}
      {admin && (
        <section className="panel">
          <h2>Atividade recente</h2>
          {logs.data?.map((l: Item, i: number) => (
            <div className="record" key={i}>
              <span>
                {l.operation}
                <small>
                  {l.grant_id ? 'Agente' : 'Usuário'} ·{' '}
                  {new Date(l.created_at).toLocaleString('pt-BR')}
                </small>
              </span>
            </div>
          ))}
        </section>
      )}
      <section className="panel">
        <h2>Operações da API</h2>
        <button onClick={() => setAdvanced(!advanced)}>
          {advanced ? 'Fechar catálogo' : 'Abrir catálogo'}
        </button>
        {advanced && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void act(
                async () => setOut(JSON.stringify(await rpc(op, JSON.parse(args)), null, 2)),
                'Operação concluída.',
              )
            }}
          >
            <label>
              Operação
              <select
                value={op}
                onChange={(e) => {
                  setOp(e.target.value)
                  setOut('')
                }}
              >
                {catalog.data?.map((o: Item) => (
                  <option key={o.name}>{o.name}</option>
                ))}
              </select>
            </label>
            <details>
              <summary>Parâmetros aceitos</summary>
              <pre>
                {JSON.stringify(catalog.data?.find((o: Item) => o.name === op)?.schema, null, 2)}
              </pre>
            </details>
            <label>
              Parâmetros JSON
              <textarea value={args} onChange={(e) => setArgs(e.target.value)} />
            </label>
            <button>Executar operação</button>
            {out && <pre>{out}</pre>}
          </form>
        )}
      </section>
      {invite && (
        <Modal title="Compartilhar convite" close={() => setInvite('')}>
          <p>
            Envie este link à pessoa por um canal conhecido. O convite expira em 48 horas e requer a
            conta destinatária.
          </p>
          <input readOnly aria-label="Link de convite" value={invite} />
          <button onClick={() => navigator.clipboard.writeText(invite).catch(problem)}>
            Copiar link
          </button>
        </Modal>
      )}
      {credential && (
        <Modal title="Credencial do agente" close={() => setCredential('')}>
          <p>Guarde este valor em OPENSOCIAL_TOKEN no ambiente do conector.</p>
          <input aria-label="Credencial" readOnly value={credential} />
          <button onClick={() => navigator.clipboard.writeText(credential).catch(problem)}>
            <Copy size={16} /> Copiar
          </button>
        </Modal>
      )}
    </div>
  )
}
