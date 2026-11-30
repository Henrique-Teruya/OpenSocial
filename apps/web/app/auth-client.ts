'use client'

import { createAuthClient } from 'better-auth/react'
import { organizationClient } from 'better-auth/client/plugins'

export const authClient = createAuthClient({ plugins: [organizationClient()] })

export async function selectWorkspace(organizationId: string) {
  const result = await authClient.organization.setActive({ organizationId })
  if (result.error) throw Object.assign(new Error(result.error.message), result.error)
  localStorage.removeItem('os-workspace')
}

export async function restoreWorkspaceSelection() {
  const legacy = localStorage.getItem('os-workspace')
  if (!legacy) return
  try {
    await selectWorkspace(legacy)
  } catch (error: any) {
    if (![400, 403, 404].includes(error.status)) throw error
    localStorage.removeItem('os-workspace')
  }
}

let ticket = ''
export async function openDesktopSession() {
  const fragment = new URLSearchParams(location.hash.slice(1))
  if (fragment.has('desktop')) {
    ticket = fragment.get('desktop') || ''
    history.replaceState(history.state, '', location.pathname + location.search)
  }
  if (!ticket) return
  const res = await fetch('/api/auth/desktop-session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ticket }),
    cache: 'no-store',
  })
  if (!res.ok) {
    ticket = ''
    throw new Error('Reabra o estúdio pelo aplicativo para renovar o acesso local.')
  }
  if ((await res.json()).linkRequired)
    throw Object.assign(new Error('Entre uma vez com a sua conta existente.'), {
      desktopLink: true,
      status: 401,
    })
  ticket = ''
  sessionStorage.setItem('opensocial-personal', '1')
}
