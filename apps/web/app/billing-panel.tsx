'use client'
import { useEffect, useState } from 'react'
import { Brand } from './components'
import { request, rpc, type Item } from './client'

export function Subscription({ locked }: { locked: boolean }) {
  const [info, setInfo] = useState<Item | null>(null),
    [work, setWork] = useState<Item[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [terms, setTerms] = useState(false)
  const [result, setResult] = useState('')
  useEffect(() => {
    let alive = true
    const load = async () => {
      const query = new URLSearchParams(location.search)
      const returned = query.get('assinatura') || ''
      const data = await request('/api/billing/status')
      if (alive) {
        setInfo(data)
        setResult(returned)
      }
      if (returned === 'retorno' && data.owner && data.ready && data.canManage) {
        await request('/api/billing/refresh', { method: 'POST' })
        const refreshed = await request('/api/billing/status')
        if (alive) setInfo(refreshed)
      }
    }
    void rpc('workspace_list')
      .then((v) => {
        if (alive) setWork(v)
      })
      .catch(() => {})
    void load().catch((e) => {
      if (alive) setError(e.message)
    })
    return () => {
      alive = false
    }
  }, [])
  const open = async (path: 'checkout' | 'portal') => {
    setBusy(true)
    setError('')
    try {
      const data = await request('/api/billing/' + path, {
        method: 'POST',
        ...(path === 'checkout'
          ? {
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ acceptTerms: info?.termsVersion }),
            }
          : {}),
      })
      location.assign(data.url)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <main className="billing-view">
      <div className="billing-top">
        <Brand />
        <a href="/conhecer">Conhecer o OpenSocial</a>
      </div>
      <section className="panel">
        <p className="eyebrow">Assinatura do estúdio</p>
        <h1>OpenSocial Estúdio</h1>
        <a href="/docs/pt-BR/start.html">Guia de instalação</a>
        <p className="bill-price">
          R$ 100,00 <small>por estúdio / mês</small>
        </p>
        {!info && !error && <p role="status">Consultando assinatura…</p>}
        {result === 'cancelado' && (
          <p role="status">Você saiu do checkout. Pode retomar quando quiser.</p>
        )}
        {info && (
          <>
            {info.active ? (
              <p role="status">
                Assinatura ativa. Acesso confirmado até{' '}
                {new Date(info.paidUntil).toLocaleDateString('pt-BR')}.
              </p>
            ) : info.mode === 'local' ? (
              <p>Você está no estúdio local. O plano comercial está em pré-lançamento.</p>
            ) : !info.ready ? (
              <p>
                Estamos preparando a abertura das assinaturas. Para solicitar acesso, fale com a
                Seele 7th.
              </p>
            ) : !info.owner ? (
              <p>Peça ao titular deste estúdio para gerenciar a assinatura.</p>
            ) : result === 'retorno' ? (
              <p role="status">
                Aguardando a confirmação do pagamento.{' '}
                <button className="text-button" onClick={() => location.reload()}>
                  Verificar novamente
                </button>
              </p>
            ) : (
              <p>A cobrança é mensal e recorrente. Você pode gerenciar a renovação pela Stripe.</p>
            )}
            {info.mode === 'test' && <p>Ambiente de teste da Stripe.</p>}
            {info.ready &&
              info.owner &&
              !info.active &&
              ['inactive', 'canceled', 'incomplete_expired'].includes(info.status) && (
                <>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={terms}
                      onChange={(e) => setTerms(e.target.checked)}
                    />
                    <span>
                      Li e aceito os{' '}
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
                  <button
                    className="primary"
                    disabled={!terms || busy}
                    onClick={() => void open('checkout')}
                  >
                    Assinar pela Stripe
                  </button>
                </>
              )}
            {info.ready && info.canManage && (
              <button disabled={busy} onClick={() => void open('portal')}>
                Gerenciar na Stripe
              </button>
            )}
            {!info.ready && (
              <a className="button primary" href="/contato">
                Solicitar acesso
              </a>
            )}
            {(!locked || info.active) && (
              <a className="button" href="/estudio">
                Abrir o chat
              </a>
            )}
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {work.length > 1 && (
          <label>
            Alternar estúdio
            <select
              defaultValue={
                localStorage.getItem('os-workspace') || work.find((w) => w.role === 'owner')?.id
              }
              onChange={(e) => {
                localStorage.setItem('os-workspace', e.target.value)
                location.assign('/estudio')
              }}
            >
              {work.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <p>
          <a href="/contato">Ajuda com a assinatura</a>
        </p>
        {locked && (
          <button
            className="text-button"
            onClick={async () => {
              try {
                await request('/api/auth/sign-out', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: '{}',
                })
                localStorage.removeItem('os-workspace')
                location.assign('/conhecer')
              } catch (e) {
                setError((e as Error).message)
              }
            }}
          >
            Sair da conta
          </button>
        )}
      </section>
    </main>
  )
}
