// Run after npm ci and npm run build on the target architecture.
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { dirname, join, relative, resolve, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(fileURLToPath(new URL('../', import.meta.url))),
  dest = join(root, 'desktop/dist/runtime')
const media = process.env.OPENSOCIAL_MEDIA_BIN
if (!media)
  throw Error('Set OPENSOCIAL_MEDIA_BIN to the directory created by desktop/install/media.sh.')
await rm(dest, { recursive: true, force: true })
await mkdir(join(dest, 'bin'), { recursive: true })
const copy = (from, to = from) =>
  cp(join(root, from), join(dest, to), {
    recursive: true,
    // Packaged sources are selected from the repository. Never follow a developer's local credentials or build caches.
    filter: (path) => {
      const n = basename(path)
      return (
        !['.data', '.git', 'node_modules', '.env', '.DS_Store'].includes(n) &&
        !n.startsWith('.env.') &&
        !/\.(p12|pfx|pem|key)$/.test(n)
      )
    },
  })
const suffix = process.platform === 'win32' ? '.exe' : ''
const nodeTarget = join(dest, 'bin/node' + suffix)
if (
  process.platform === 'darwin' &&
  execFileSync('lipo', ['-archs', process.execPath], { encoding: 'utf8' }).trim().split(/\s+/)
    .length > 1
) {
  execFileSync('lipo', [
    process.execPath,
    '-thin',
    process.arch === 'arm64' ? 'arm64' : 'x86_64',
    '-output',
    nodeTarget,
  ])
  // Extracting a slice invalidates the signature on some universal Node builds.
  execFileSync('codesign', ['--force', '--sign', '-', nodeTarget])
  execFileSync('codesign', ['--verify', '--strict', nodeTarget])
} else await cp(process.execPath, nodeTarget, { dereference: true })
const nodeLicense =
  process.env.OPENSOCIAL_NODE_LICENSE || join(dirname(dirname(process.execPath)), 'LICENSE')
await cp(nodeLicense, join(dest, 'Node-LICENSE'))
for (const tool of ['ffmpeg', 'ffprobe'])
  await cp(join(media, tool + suffix), join(dest, 'bin', tool + suffix), { dereference: true })
await cp(join(dirname(media), 'FFmpeg-LICENSE'), join(dest, 'FFmpeg-LICENSE'))
await writeFile(
  join(dest, 'FFmpeg-SOURCE.txt'),
  'FFmpeg 8.1\nhttps://ffmpeg.org/releases/ffmpeg-8.1.tar.xz\nSee desktop/install/media.sh in the corresponding OpenSocial source release.\n',
)
const pkg = JSON.parse(await readFile(join(root, 'package.json')))
for (const dir of [
  'apps/api',
  'apps/cli',
  'apps/connector',
  'apps/studio',
  'apps/worker',
  'packages',
  'apps/site/manual',
  'skills',
  'scripts/opensocial.mjs',
  'scripts/opensocial-mcp.mjs',
  'package.json',
  'LICENSE',
])
  await copy(dir)
for (const f of ['launch.mjs', 'supervisor.mjs', 'state.mjs', 'server.ts'])
  await copy('desktop/' + f)
const defaults = {}
for (const key of [
  'OPENSOCIAL_AUTH_URL',
  'OPENSOCIAL_AUTH_NETWORKS',
  'TIKTOK_POSTING',
  'TIKTOK_VIDEO_LIST',
  'TIKTOK_USER_STATS',
])
  if (process.env[key]) defaults[key] = process.env[key]
await writeFile(join(dest, 'desktop/defaults.json'), JSON.stringify(defaults))
for (const name of ['LICENSE-Barlow.txt', 'LICENSE-DM-Sans.txt']) {
  await copy('apps/site/assets/' + name, 'licenses/' + name)
}
await copy('apps/web/public', 'web')
await copy('apps/web/.next/static', 'web/_next/static')
await copy('apps/web/.next/server/app/estudio.html', 'web/estudio.html')
// Walk the installed dependency graph, retaining npm's exact nested layout and native optional packages.
const seen = new Set()
async function collect(name, parent, optional = false) {
  let at = parent,
    p
  while (at === root || at.startsWith(root)) {
    const candidate = join(at, 'node_modules', name)
    if (await stat(join(candidate, 'package.json')).catch(() => false)) {
      p = candidate
      break
    }
    const up = dirname(at)
    if (up === at) break
    at = up
  }
  if (!p) {
    if (optional) return
    throw Error('Missing runtime dependency ' + name + ' from ' + parent)
  }
  if (seen.has(p)) return
  seen.add(p)
  const meta = JSON.parse(await readFile(join(p, 'package.json')))
  await cp(p, join(dest, relative(root, p)), {
    recursive: true,
    dereference: true,
    filter: (f) => {
      const n = basename(f)
      return (
        f === p ||
        (n !== 'node_modules' &&
          n !== '.bin' &&
          !n.endsWith('.map') &&
          !/\.d\.(ts|cts|mts)$/.test(n))
      )
    },
  })
  for (const child of Object.keys(meta.dependencies || {}))
    await collect(child, p, !!meta.optionalDependencies?.[child])
  for (const child of Object.keys(meta.optionalDependencies || {})) await collect(child, p, true)
  for (const child of Object.keys(meta.peerDependencies || {})) {
    if (!meta.peerDependenciesMeta?.[child]?.optional) await collect(child, p)
  }
}
for (const name of [
  '@aws-sdk/client-s3',
  '@better-auth/infra',
  '@electric-sql/pglite',
  '@modelcontextprotocol/sdk',
  'better-auth',
  'bullmq',
  'drizzle-orm',
  'fastify',
  'jose',
  'pg',
  'stripe',
  'tsx',
  'zod',
]) {
  if (pkg.dependencies[name]) await collect(name, root)
}
console.log('Packaged desktop runtime at ' + dest)
