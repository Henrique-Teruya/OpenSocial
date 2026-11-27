'use client'
import { useState } from 'react'
import { studioAccess } from '../../../packages/core/access'
import { accountLabel, rpc, type Item } from './client'

export const actionLabels: Record<string, string> = {
  ...studioAccess,
  admin: 'Administrar o estúdio',
}
export function AccessChoices({
  choices,
  selected,
  change,
}: {
  choices: { id: string; name: string }[]
  selected: string[]
  change: (ids: string[]) => void
}) {
  return (
    <>
      {choices.map(({ id, name }) => (
        <label className="check" key={id}>
          <input
            type="checkbox"
            checked={selected.includes(id)}
            onChange={(e) =>
              change(e.target.checked ? [...selected, id] : selected.filter((x) => x !== id))
            }
          />
          {name}
        </label>
      ))}
    </>
  )
}
export function AccountChoices({
  accounts,
  selected,
  change,
}: {
  accounts: Item[]
  selected: string[] | null
  change: (ids: string[] | null) => void
}) {
  return (
    <fieldset>
      <legend>Contas de destino</legend>
      <label className="check">
        <input
          type="checkbox"
          checked={selected === null}
          onChange={(e) => change(e.target.checked ? null : accounts.map((a) => a.id))}
        />
        Todas as contas atuais e futuras
      </label>
      {selected !== null && (
        <AccessChoices
          choices={accounts.map((a) => ({ id: a.id, name: accountLabel(a.name, a.handle) }))}
          selected={selected}
          change={change}
        />
      )}
    </fieldset>
  )
}
export function IntegrationLimits({
  ws,
  accounts,
  done,
  problem,
}: {
  ws: Item
  accounts: Item[]
  done: (s: string) => void
  problem: (e: unknown) => void
}) {
  const [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false)
  const [actions, setActions] = useState<string[]>([]),
    [ids, setIds] = useState<string[] | null>(null)
  const limited = ws.integration_scopes != null || ws.integration_accounts != null
  const allActions = Object.keys(actionLabels)
  function edit() {
    setActions(ws.integration_scopes ?? allActions)
    setIds(ws.integration_accounts ?? null)
    setEditing(true)
  }
  async function save(reset: boolean) {
    setBusy(true)
    try {
      await rpc('workspace_integration_limits', {
        scopes: reset || actions.length === allActions.length ? null : actions,
        accounts: reset ? null : ids,
      })
      setEditing(false)
      done(reset ? 'Acesso padrão restaurado.' : 'Acesso atualizado.')
    } catch (e) {
      problem(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <p>
        {limited
          ? 'Há limites ativos para as ferramentas conectadas.'
          : 'As ferramentas conectadas podem usar todas as contas e ações autorizadas pelas redes.'}
      </p>
      {editing ? (
        <>
          <fieldset>
            <legend>Ações disponíveis</legend>
            <AccessChoices
              choices={allActions.map((id) => ({ id, name: actionLabels[id] }))}
              selected={actions}
              change={setActions}
            />
          </fieldset>
          <AccountChoices accounts={accounts} selected={ids} change={setIds} />
          <div className="row">
            <button disabled={busy} onClick={() => void save(false)}>
              Salvar limites
            </button>
            <button disabled={busy} onClick={() => setEditing(false)}>
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <div className="row">
          <button onClick={edit} disabled={busy}>
            {limited ? 'Editar limites' : 'Limitar acesso'}
          </button>
          {limited && (
            <button disabled={busy} onClick={() => void save(true)}>
              Restaurar acesso padrão
            </button>
          )}
        </div>
      )}
    </div>
  )
}
