import { spawn } from 'node:child_process'
import { open, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { active, config, control, home, node, packagedPath, root, select } from './state.mjs'

const args = process.argv.slice(2),
  cfg = await config()
const output = (value) => console.log(JSON.stringify(value))
function offline(e) {
  return e.cause?.code === 'ECONNREFUSED'
}
async function start() {
  try {
    return await control(cfg, 'start')
  } catch (e) {
    if (!offline(e)) throw e
  }
  const log = await open(join(home, 'service.log'), 'a', 0o600)
  try {
    const child = spawn(node, [join(root, 'desktop', 'supervisor.mjs')], {
      cwd: root,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', log.fd, log.fd],
    })
    child.unref()
  } finally {
    await log.close()
  }
  for (let i = 0; i < 80; i++) {
    await delay(100)
    try {
      return await control(cfg, 'start')
    } catch (e) {
      if (!offline(e)) throw e
    }
  }
  throw Error('Falha ao iniciar o OpenSocial. Consulte ' + join(home, 'service.log'))
}
async function main() {
  if (args[0] === 'profile') {
    if (args[1] === 'local' && args.length === 2) await select(null)
    else if (args[1] === 'use' && args.length === 3) await select(args[2])
    else if (args[1] !== 'show' || args.length !== 2)
      throw Error('Use opensocial profile show, local ou use https://servidor.')
    // An existing worker continues to deliver locally when the active profile changes.
    if (args[1] !== 'show')
      try {
        await control(cfg, 'start')
      } catch (e) {
        if (!offline(e)) throw e
      }
    return output(await active(cfg))
  }
  if (args[0] === 'service') {
    if (args[1] === 'open') {
      await start()
      return output(await control(cfg, 'window'))
    }
    if (args[1] === 'start') return output(await start())
    if (['stop', 'status'].includes(args[1])) {
      try {
        return output(await control(cfg, args[1]))
      } catch (e) {
        if (!offline(e)) throw e
      }
      return output({ ...(await active(cfg)), running: false, bridge: false })
    }
    throw Error('Use opensocial service start, stop ou status.')
  }
  if (['--help', '-h', 'help'].includes(args[0]) || !args.length)
    console.log(
      'Desktop: opensocial profile show|local|use https://servidor\n         opensocial service start|stop|status',
    )
  const profile = await active(cfg)
  const origin = process.env.OPENSOCIAL_URL || profile.origin
  const implicit =
    !process.env.OPENSOCIAL_URL && !args.some((arg) => arg === '--url' || arg.startsWith('--url='))
  const usesService =
    args.length && !['--help', '-h', 'help', 'docs', 'skills', 'agents'].includes(args[0])
  if (profile.local && usesService && (implicit || args.includes('login'))) {
    const { register } = await import('tsx/esm/api')
    register()
    const { useDesktopProfile } = await import('../apps/cli/vault.ts')
    // After explicit OAuth, honor the chosen scope (including expiry or revocation) on later runs.
    const preference = join(home, 'use-vault-' + cfg.port)
    const useVault = await stat(preference).catch((error) => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    const credentials = new Map()
    useDesktopProfile(
      profile.origin,
      async (action) => {
        if (credentials.has(action)) return credentials.get(action)
        await start()
        const reply = await control(cfg, action)
        if (action === 'window') {
          const url = new URL(reply.url)
          if (url.origin !== profile.origin) throw Error('O perfil ativo mudou.')
          return url.hash
        }
        if (reply.origin !== profile.origin) throw Error('O perfil ativo mudou.')
        credentials.set(action, reply.credential)
        return reply.credential
      },
      implicit && !useVault,
      () => writeFile(preference, '', { mode: 0o600, flag: 'a' }),
    )
    if (implicit) await start()
  }
  process.env.OPENSOCIAL_URL = origin
  process.env.PATH = packagedPath
  // Loading the installed CLI in this process preserves stdin, signals and the caller's cwd.
  await import(pathToFileURL(join(root, 'scripts', 'opensocial.mjs')).href)
}
try {
  await main()
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
