'use client'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, KeyRound } from 'lucide-react'
import { rpc, request, type Item } from './client'
import { AIConnections, SocialAppSettings } from './connections'
import { IntegrationLimits } from './integration-access'
import { Modal } from './components'
import { AgentConnectionGuide } from './agent-tools'
export function Settings({
  ws,
  resumeChat,
  accounts,
  done,
  problem,
}: {
  ws: Item
  resumeChat: () => void
  accounts: Item[]
  done: (s: string) => void
  problem: (e: unknown) => void
}) {
  const [email, setEmail] = useState(''),
    [role, setRole] = useState('editor'),
    [label, setLabel] = useState(''),
    [credential, setCredential] = useState(''),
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
      {ws.managed && (
        <section className="panel">
          <h2>Assinatura do estúdio</h2>
          <a className="button" href="/estudio?assinatura=1">
            Ver assinatura
          </a>
        </section>
      )}
      <AIConnections ws={ws} resumeChat={resumeChat} />
      {!ws.managed && admin && <SocialAppSettings key={ws.id} ws={ws} done={done} />}
      {admin && (
        <section className="panel">
          <h2 id="acesso">Integrações</h2>
          <IntegrationLimits
            key={ws.id}
            ws={ws}
            accounts={accounts}
            done={done}
            problem={problem}
          />
          <a href="/docs/pt-BR/agents.html">Consultar guia</a>
          <AgentConnectionGuide key={ws.id} workspaceId={ws.id} />
          {handoffs.data?.map((h: Item) => (
            <div className="preview" key={h.id}>
              <h3>Solicitação administrativa</h3>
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
          <details>
            <summary>Chaves de API e conexões</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void act(async () => {
                  const g = await rpc('agents_create', { name: label })
                  setCredential(g.credential)
                  setLabel('')
                }, 'Chave de API criada.')
              }}
            >
              <label>
                Nome da integração
                <input
                  required
                  placeholder="Minha ferramenta"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </label>
              <button>
                <KeyRound size={15} /> Criar chave de API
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
                      if (confirm('Desconectar esta ferramenta?'))
                        void act(() => rpc('agents_revoke', { id: g.id }), 'Acesso revogado.')
                    }}
                  >
                    Revogar
                  </button>
                )}
              </div>
            ))}
          </details>
        </section>
      )}
      {admin && (
        <section className="panel">
          <h2>Membros</h2>
          <a href="/docs/pt-BR/team.html">Consultar guia</a>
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
          <a href="/docs/pt-BR/team.html">Consultar guia</a>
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
        <a href="/docs/pt-BR/api.html">Consultar guia</a>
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
        <Modal title="Chave de API" close={() => setCredential('')}>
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
