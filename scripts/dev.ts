import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { startDashboardTunnel } from './dashboard-tunnel.ts'
if (existsSync('.env')) process.loadEnvFile('.env')
const env = {
  ...process.env,
  ENABLE_SIMULATED: process.env.ENABLE_SIMULATED ?? 'true',
  INLINE_WORKER: 'true',
}
const api = spawn(process.execPath, ['--import', 'tsx', 'apps/api/main.ts'], {
  env,
  stdio: 'inherit',
})
const web = spawn(
  process.execPath,
  [
    resolve('node_modules/next/dist/bin/next'),
    'dev',
    'apps/web',
    '--webpack',
    '-p',
    process.env.PORT || '3000',
    '-H',
    '127.0.0.1',
  ],
  { env, stdio: 'inherit' },
)
const bridge = spawn(process.execPath, ['--import', 'tsx', 'apps/studio/connections.ts'], {
  env,
  stdio: 'inherit',
})
const shutdown = new AbortController()
void startDashboardTunnel(env, shutdown.signal)
let stopped = false
function stop() {
  if (stopped) return
  stopped = true
  shutdown.abort()
  api.kill('SIGTERM')
  web.kill('SIGTERM')
  bridge.kill('SIGTERM')
}
api.on('exit', (c) => {
  if (c) process.exitCode = c
  stop()
})
web.on('exit', (c) => {
  if (c) process.exitCode = c
  stop()
})
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
