'use client'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plug, Check } from 'lucide-react'
import logo from '../public/opensocial-ai-dois-picos-barras-120.png'
import { rpc, type Item } from './client'
import { Modal, Network } from './components'
export const aiNames: Record<string, string> = {
  codex: 'ChatGPT (Codex)',
  claude: 'Claude',
  antigravity: 'Antigravity',
}
export function AIConnections({ ws, resumeChat }: { ws: Item; resumeChat: () => void }) {
  const qc = useQueryClient(),
    [active, setActive] = useState(''),
    [error, setError] = useState('')
  const connections = useQuery({
    queryKey: ['ai-connections', ws.id],
    queryFn: () => rpc('studio_connections'),
    refetchInterval: 8000,
  })
  async function link(provider: string, remove = false) {
    setError('')
    setActive(provider)
    try {
      if (remove) await rpc('studio_disconnect', { provider })
      else {
        const { ticket } = await rpc('studio_pair_start', { provider })
        let response: Response
        try {
          response = await fetch('http://127.0.0.1:41731/connect', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ticket }),
            signal: AbortSignal.timeout(360000),
            redirect: 'error',
          })
        } catch {
          throw Error(
            'A ponte local está fechada ou o navegador bloqueou o acesso ao computador. Inicie a ponte de edição no computador e permita a conexão local no navegador.',
          )
        }
        const data = await response.json()
        if (!response.ok) throw Error(data.message)
      }
      await qc.invalidateQueries({ queryKey: ['ai-connections', ws.id] })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setActive('')
    }
  }
  return (
    <section className="panel ai-panel" id="ias">
      <div className="section-top">
        <h2>Inteligências artificiais</h2>
        <button onClick={resumeChat} className="text-button">
          Voltar ao chat
        </button>
      </div>
      <p>Conecte as contas deste computador para escolher seus modelos no chat.</p>
      <div className="ai-grid">
        {Object.entries(aiNames).map(([id, name]) => {
          const account = connections.data?.find((a: Item) => a.provider === id)
          return (
            <section className="ai-card" key={id}>
              <b>{name}</b>
              <small>
                {account
                  ? account.online
                    ? 'Conectada'
                    : 'Conectada · ponte offline'
                  : 'Desconectada'}
              </small>
              {account && (
                <details>
                  <summary>{account.models.length} modelo(s)</summary>
                  <ul>
                    {account.models.map((m: Item) => (
                      <li key={m.id}>{m.name}</li>
                    ))}
                  </ul>
                </details>
              )}
              <button
                disabled={ws.role !== 'owner' || Boolean(active)}
                onClick={() => void link(id)}
              >
                {account ? <Check size={15} /> : <Plug size={15} />}{' '}
                {active === id ? 'Aguardando…' : account ? 'Atualizar modelos' : 'Conectar'}
              </button>
              {account && (
                <button
                  className="text-button"
                  disabled={ws.role !== 'owner' || Boolean(active)}
                  onClick={() => void link(id, true)}
                >
                  Desconectar
                </button>
              )}
            </section>
          )
        })}
      </div>
      {active && <p role="status">Conclua o login do provedor se uma janela for aberta.</p>}
      {(error || connections.error) && (
        <p className="error" role="alert">
          {error || connections.error?.message}
        </p>
      )}
    </section>
  )
}
type SetupStep = { text: string; links?: [string, string][] }
export const networkSetup: Record<
  string,
  { login: string; name: string; detail: string; steps: SetupStep[] }
> = {
  youtube: {
    name: 'YouTube',
    login: 'Google',
    detail: 'Escolha a conta Google que administra seu canal.',
    steps: [
      {
        text: 'Crie um projeto chamado OpenSocial e mantenha esse projeto selecionado.',
        links: [
          ['Criar projeto no Google Cloud', 'https://console.cloud.google.com/projectcreate'],
        ],
      },
      {
        text: 'Abra as duas APIs e clique em Ativar em cada uma.',
        links: [
          [
            'YouTube Data API v3',
            'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
          ],
          [
            'YouTube Analytics API',
            'https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com',
          ],
        ],
      },
      {
        text: 'Em Branding, informe OpenSocial e seu e-mail. Para um Gmail pessoal, escolha o público Externo. Em Público-alvo, adicione como usuário de teste o e-mail que administra o canal.',
        links: [
          ['Branding', 'https://console.cloud.google.com/auth/branding'],
          ['Público-alvo', 'https://console.cloud.google.com/auth/audience'],
        ],
      },
      {
        text: 'Em Acesso a dados, adicione youtube.readonly, youtube.upload e yt-analytics.readonly.',
        links: [['Acesso a dados', 'https://console.cloud.google.com/auth/scopes']],
      },
      {
        text: 'Em Clientes, clique em Criar cliente e escolha Aplicativo da Web. Cole o endereço de retorno em URIs de redirecionamento autorizados e crie o cliente. Copie o ID e o segredo para os campos abaixo.',
        links: [['Clientes OAuth', 'https://console.cloud.google.com/auth/clients']],
      },
    ],
  },
  instagram: {
    name: 'Instagram',
    login: 'Instagram',
    detail: 'Entre com uma conta de criador ou empresa.',
    steps: [
      {
        text: 'Entre na Meta com o Facebook e conclua seu cadastro de desenvolvedor, se solicitado. Em Meus aplicativos, clique em Criar aplicativo. No fluxo por tipo, escolha Outro → Empresa e dê o nome OpenSocial.',
        links: [
          ['Cadastro de desenvolvedor', 'https://developers.facebook.com/async/registration'],
          ['Meus aplicativos da Meta', 'https://developers.facebook.com/apps/'],
        ],
      },
      {
        text: 'Adicione o produto Instagram e abra Configuração da API com login do Instagram. Para testar, adicione sua conta profissional de criador ou empresa e aceite o convite se solicitado.',
      },
      {
        text: 'Em Configurar login empresarial do Instagram, cole o endereço de retorno no campo Redirect URL. Copie o Instagram App ID e o Instagram App Secret da área do Instagram para os campos abaixo.',
        links: [
          [
            'Guia da Meta',
            'https://developers.facebook.com/documentation/instagram-platform/create-an-instagram-app',
          ],
        ],
      },
      {
        text: 'Para atender contas externas à equipe de teste, solicite a revisão das permissões de perfil, publicação e métricas usadas pelo OpenSocial.',
      },
    ],
  },
  tiktok: {
    name: 'TikTok',
    login: 'TikTok',
    detail: 'Autorize o acesso ao seu perfil.',
    steps: [
      {
        text: 'Cadastre seu e-mail no TikTok for Developers. Em Manage apps, clique em Connect an app, escolha o proprietário e informe OpenSocial.',
        links: [
          ['Cadastro de desenvolvedor', 'https://developers.tiktok.com/signup'],
          ['Manage apps', 'https://developers.tiktok.com/portal/apps'],
        ],
      },
      {
        text: 'Para testar com sua própria conta, abra Sandbox, clique em Create Sandbox e adicione sua conta em Target users → Add account.',
        links: [['Configurar o teste', 'https://developers.tiktok.com/docs/en/add-a-sandbox']],
      },
      {
        text: 'Escolha a plataforma Web, adicione Login Kit em Products e habilite user.info.basic em Scopes. Cole o endereço de retorno em Login Kit → Web → Redirect URI.',
        links: [['Login Kit para Web', 'https://developers.tiktok.com/docs/en/login-kit-web']],
      },
      {
        text: 'Em Credentials, copie a Client key e o Client secret do mesmo ambiente para os campos abaixo. Para abrir o login ao público, envie o aplicativo de produção para revisão. O OpenSocial conecta o perfil do TikTok.',
      },
    ],
  },
}
export function SocialAppSettings({ ws, done }: { ws: Item; done: (s: string) => void }) {
  const [setup, setSetup] = useState<Item | null>(null),
    [clientId, setClientId] = useState(''),
    [secret, setSecret] = useState(''),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState(''),
    [copied, setCopied] = useState(false)
  useEffect(() => {
    if (location.hash === '#redes-sociais')
      document.getElementById('redes-sociais')?.scrollIntoView()
  }, [])
  return (
    <section className="panel" id="redes-sociais">
      <h2>Aplicativos das redes sociais</h2>
      <a href={logo.src} download="OpenSocial-AI-120.png">
        Baixar logo em PNG (120 × 120)
      </a>
      <p>Ative as redes uma vez para que todos neste workspace entrem com suas próprias contas.</p>
      {ws.platforms
        .filter((p: Item) => networkSetup[p.platform])
        .map((p: Item) => (
          <div className="record" key={p.platform}>
            <Network platform={p.platform} />
            <small>
              {p.ready
                ? 'Disponível para conectar'
                : p.configured
                  ? 'Precisa de HTTPS'
                  : 'Aguardando ativação'}
            </small>
            <button
              onClick={() => {
                setClientId('')
                setSecret('')
                setFailure('')
                setCopied(false)
                setSetup(p)
              }}
            >
              {p.configured ? 'Configurar' : 'Ativar'}
            </button>
          </div>
        ))}
      {setup && (
        <Modal
          title={'Configurar ' + networkSetup[setup.platform].name}
          close={() => {
            setSetup(null)
            setSecret('')
          }}
        >
          <ol className="connect-steps">
            {networkSetup[setup.platform].steps.map((step) => (
              <li key={step.text}>
                {step.text}
                {step.links?.map(([label, href]) => (
                  <span key={href}>
                    {' '}
                    <a href={href} target="_blank" rel="noreferrer">
                      {label} ↗
                    </a>
                  </span>
                ))}
              </li>
            ))}
          </ol>
          {setup.callbackAllowed && (
            <>
              <label>
                Endereço de retorno
                <input readOnly value={setup.callback} onFocus={(e) => e.target.select()} />
              </label>
              <button
                type="button"
                className="text-button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(setup.callback)
                    setCopied(true)
                  } catch {
                    setFailure('Selecione o endereço de retorno acima para copiá-lo.')
                  }
                }}
              >
                {copied ? 'Endereço copiado' : 'Copiar endereço'}
              </button>
            </>
          )}
          {!setup.callbackAllowed && (
            <p className="error">
              Esta rede precisa de um endereço público HTTPS. Depois que o operador apontar
              PUBLIC_URL para esse endereço, o retorno correto aparecerá aqui.
            </p>
          )}
          {setup.configured && <p>As credenciais deste aplicativo já estão cadastradas.</p>}
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setBusy(true)
              setFailure('')
              try {
                await rpc('accounts_configure', {
                  platform: setup.platform,
                  clientId,
                  clientSecret: secret,
                })
                done('Aplicativo configurado.')
                setSecret('')
                setSetup(null)
              } catch (e) {
                setFailure((e as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          >
            <label>
              {setup.platform === 'tiktok' ? 'Client key' : 'ID do cliente'}
              <input
                autoComplete="off"
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              />
            </label>
            <label>
              Segredo do cliente
              <input
                type="password"
                autoComplete="new-password"
                required
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
            </label>
            <footer>
              <button disabled={busy} className="primary">
                Salvar configuração
              </button>
            </footer>
          </form>
          {failure && (
            <p role="alert" className="error">
              {failure}
            </p>
          )}
        </Modal>
      )}
    </section>
  )
}
