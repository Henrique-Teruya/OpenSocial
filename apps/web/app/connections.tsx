'use client'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import logo from '../public/opensocial-ai-dois-picos-barras-120.png'
import { rpc, type Item } from './client'
import { Modal, Network } from './components'
export const aiNames: Record<string, string> = {
  codex: 'Codex / ChatGPT',
  claude: 'Claude',
  antigravity: 'Antigravity',
}
export function AIConnections({ ws, resumeChat }: { ws: Item; resumeChat: () => void }) {
  const qc = useQueryClient(),
    [bridgePort, setBridgePort] = useState('41731'),
    [active, setActive] = useState(''),
    [error, setError] = useState('')
  const connections = useQuery({
    queryKey: ['ai-connections', ws.id],
    queryFn: () => rpc('studio_connections'),
    refetchInterval: 8000,
  })
  useEffect(() => {
    setBridgePort(localStorage.getItem('opensocial.bridgePort') || '41731')
  }, [])
  async function link(
    action: 'connect' | 'disconnect' | 'switch',
    provider = 'codex',
    useCli = false,
    browserLogin = false,
  ) {
    setActive(browserLogin ? 'browser-login' : action)
    setError('')
    try {
      const port = Number(bridgePort)
      if (!/^\d+$/.test(bridgePort) || port < 1024 || port > 65535)
        throw Error('Informe uma porta de 1024 a 65535.')
      localStorage.setItem('opensocial.bridgePort', String(port))
      const { ticket } = await rpc('studio_pair_start', { provider })
      try {
        const response = await fetch(
          'http://127.0.0.1:' + port + '/' + (action === 'disconnect' ? 'disconnect' : 'connect'),
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(360000),
            body: JSON.stringify({
              ticket,
              changeAccount: action === 'switch',
              useCli,
              browserLogin,
            }),
          },
        )
        const result = await response.json()
        if (!response.ok) throw Error(result.message)
        if (result.revoked === false) setError('Confira a revogação em Configurações do ChatGPT.')
      } catch (e) {
        if (action !== 'disconnect')
          throw e instanceof TypeError
            ? Error('Abra o OpenSocial Desktop e permita a conexão local no navegador.')
            : e
        setError('Ponte indisponível. A conexão será revogada no Estúdio.')
      }
      if (action === 'disconnect') await rpc('studio_disconnect', { provider })
      await qc.invalidateQueries({ queryKey: ['ai-connections', ws.id] })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setActive('')
    }
  }
  const account = connections.data?.find((a: Item) => a.provider === 'codex')
  return (
    <section className="panel ai-panel" id="ias">
      <div className="section-top">
        <h2>Inteligências artificiais</h2>
        <button onClick={resumeChat} className="text-button">
          Voltar ao chat
        </button>
      </div>
      <div className="ai-grid">
        <section className="ai-card">
          <b>Codex / ChatGPT</b>
          <small>
            {account
              ? account.online
                ? 'Conectado'
                : 'Conectado · dispositivo offline'
              : 'Usar meu plano no chat'}
          </small>
          {account && (
            <>
              <small>{account.account_label}</small>
              <details>
                <summary>{account.models.length} modelo(s)</summary>
                <ul>
                  {account.models.map((m: Item) => (
                    <li key={m.id}>{m.name}</li>
                  ))}
                </ul>
              </details>
            </>
          )}
          <button
            type="button"
            data-oai-siwc-button=""
            disabled={!!active}
            onClick={() => void link('connect')}
          >
            Continuar com ChatGPT
          </button>
          <button
            type="button"
            disabled={!!active}
            onClick={() => void link('connect', 'codex', true)}
          >
            Usar Codex CLI local
          </button>
          {account && (
            <>
              <button type="button" disabled={!!active} onClick={() => void link('switch')}>
                Trocar conta
              </button>
              <button type="button" disabled={!!active} onClick={() => void link('disconnect')}>
                Desconectar
              </button>
              <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">
                Uso do plano ChatGPT
              </a>
            </>
          )}
        </section>
        {['claude', 'antigravity'].map((provider) => {
          const paired = connections.data?.find((item: Item) => item.provider === provider)
          return (
            <section key={provider} className="ai-card">
              <b>{aiNames[provider]}</b>
              <small>
                {paired
                  ? paired.online
                    ? 'Conectado'
                    : 'Conectado · dispositivo offline'
                  : provider === 'claude'
                    ? 'Requer o Claude Code instalado no computador'
                    : 'Requer o Antigravity CLI instalado no computador'}
              </small>
              {paired && <small>{paired.models.map((model: Item) => model.id).join(', ')}</small>}
              <button
                type="button"
                disabled={!!active}
                onClick={() => void link('connect', provider, false, true)}
              >
                {provider === 'claude' ? 'Entrar pelo Claude Code' : 'Entrar com Google'}
              </button>
              <button
                type="button"
                disabled={!!active}
                onClick={() => void link('connect', provider)}
              >
                Usar cliente ou API já configurada
              </button>
              {paired && (
                <button
                  type="button"
                  disabled={!!active}
                  onClick={() => void link('disconnect', provider)}
                >
                  Desconectar
                </button>
              )}
              <a href="/docs/pt-BR/models.html" target="_blank" rel="noreferrer">
                Como configurar a ponte
              </a>
            </section>
          )
        })}
      </div>
      <details>
        <summary>Endereço da ponte local</summary>
        <label>
          Porta da ponte em 127.0.0.1
          <input
            type="number"
            min="1024"
            max="65535"
            value={bridgePort}
            onChange={(e) => setBridgePort(e.target.value)}
          />
        </label>
      </details>
      {active && (
        <p role="status">
          {active === 'browser-login'
            ? 'Conclua o login no navegador e volte ao OpenSocial.'
            : 'Verificando a conexão com o provedor…'}
        </p>
      )}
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
    detail: 'Compartilhe uma conta profissional do Instagram.',
    steps: [
      {
        text: 'Na Meta, abra um aplicativo empresarial com o caso de uso Gerenciar mensagens e conteúdo no Instagram.',
        links: [['Meus aplicativos da Meta', 'https://developers.facebook.com/apps/']],
      },
      {
        text: 'Em Configuração da API com Login Unificado, selecione uma configuração que permita publicar conteúdo. Registre o endereço de retorno e copie o ID da configuração.',
      },
      {
        text: 'Informe o ID e o segredo do aplicativo da Meta. Após salvar, abra Contas e escolha seu perfil de Criador ou Empresa no portfólio que administra a conta.',
        links: [
          [
            'Guia da Meta',
            'https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started',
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
        text: 'Em Credentials, copie a Client key e o Client secret do mesmo ambiente para os campos abaixo. Para habilitar publicação, o aplicativo precisa da Content Posting API com Direct Post e da permissão video.publish. Autorize a publicação em Contas depois de liberar a permissão.',
        links: [
          [
            'Content Posting API',
            'https://developers.tiktok.com/docs/en/content-posting-api-get-started',
          ],
        ],
      },
    ],
  },
}
export function SocialAppSettings({ ws, done }: { ws: Item; done: (s: string) => void }) {
  const [setup, setSetup] = useState<Item | null>(null),
    [clientId, setClientId] = useState(''),
    [secret, setSecret] = useState(''),
    [configId, setConfigId] = useState(''),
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
      <p>
        Configuração avançada para usar seu próprio aplicativo de desenvolvedor. A conexão oficial
        fica em Contas.
      </p>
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
                setConfigId('')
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
                  configId:
                    setup.platform === 'instagram' ? configId.trim() || undefined : undefined,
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
              {setup.platform === 'tiktok'
                ? 'Client key'
                : setup.platform === 'instagram'
                  ? 'ID do aplicativo da Meta'
                  : 'ID do cliente'}
              <input
                autoComplete="off"
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              />
            </label>
            <label>
              {setup.platform === 'instagram'
                ? 'Segredo do aplicativo da Meta'
                : 'Segredo do cliente'}
              <input
                type="password"
                autoComplete="new-password"
                required
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
            </label>
            {setup.platform === 'instagram' && (
              <label>
                ID da configuração do Login Unificado
                <input
                  inputMode="numeric"
                  pattern="[0-9]+"
                  autoComplete="off"
                  value={configId}
                  onChange={(e) => setConfigId(e.target.value)}
                />
                <small>
                  Preencha para apps com Login Unificado. No login antigo, deixe em branco e use as
                  credenciais do app do Instagram.
                </small>
              </label>
            )}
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
