import { spawn } from 'node:child_process'
import { open } from 'node:fs/promises'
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
  if (
    !args.includes('--url') &&
    !process.env.OPENSOCIAL_URL &&
    profile.local &&
    !['--help', '-h', 'help', 'docs', 'skills', 'agents'].includes(args[0]) &&
    args.length
  )
    await start()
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
