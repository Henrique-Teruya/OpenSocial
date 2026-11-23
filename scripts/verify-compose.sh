#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Every resource created for this drill belongs to a new Compose project.
drill="opensocial-check-$(date +%s)-$$"
scratch="$(mktemp -d)"
export PORT="${OPENSOCIAL_TEST_PORT:-43994}"
export PUBLIC_URL="http://127.0.0.1:$PORT"
export ENABLE_SIMULATED=true
export OPENSOCIAL_SMOKE_URL="$PUBLIC_URL"
dc() { docker compose -p "$drill" "$@"; }
cleanup() { dc down --volumes --remove-orphans >/dev/null; rm -f "$scratch/db.dump" "$scratch/media.tar"; rmdir "$scratch"; }
trap cleanup EXIT
dc up -d --wait --no-build
npm run test:browser
dc stop web worker api storage
dc exec -T db pg_dump -Fc -U opensocial opensocial > "$scratch/db.dump"
dc run --rm --no-deps -T --entrypoint tar storage cf - -C /data . > "$scratch/media.tar"
test -s "$scratch/media.tar"
# Only the uniquely named drill and its volumes are replaced here.
dc down --volumes
dc up -d --wait db redis
dc exec -T db pg_restore --exit-on-error -U opensocial -d opensocial < "$scratch/db.dump"
dc run --rm --no-deps -T --entrypoint tar storage xf - -C /data < "$scratch/media.tar"
dc up -d --wait --no-build
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
const base=process.env.PUBLIC_URL
let ready=false
for(let attempt=0;attempt<60;attempt++){
  try{ready=(await fetch(base+'/health')).ok}catch{}
  if(ready)break
  await new Promise(resolve=>setTimeout(resolve,1000))
}
assert.ok(ready,'Frontend pronto após a restauração')
const login=await fetch(base+'/api/auth/sign-in/email',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({email:'studio@example.test',password:'senha-local-de-testes-123'})})
assert.equal(login.status,200)
const cookie=login.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
async function op(name,body={}){const r=await fetch(base+'/api/v1/operations/'+name,{method:'POST',headers:{cookie,'content-type':'application/json',origin:base},body:JSON.stringify(body)});assert.equal(r.status,200);return r.json()}
const posts=await op('publications_list')
assert.ok(posts.some(p=>p.status==='confirmed'&&p.remote_id?.startsWith('sim-')))
const [asset]=await op('media_list')
const preview=await op('media_preview',{id:asset.id})
const bytes=await fetch(preview.url)
assert.equal(bytes.status,200)
assert.equal((await bytes.arrayBuffer()).byteLength,asset.metadata.size)
console.log('Restauração verificada no PostgreSQL e no armazenamento S3 do projeto temporário.')
JS

