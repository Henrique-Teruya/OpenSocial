#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# The generated project name bounds every lifecycle operation to this run.
project="opensocial-rehearsal-$(date +%s)-$$"
stack() {
  docker compose --env-file /dev/null -p "$project" -f tests/compose.delivery.yaml "$@"
}
cleanup() { stack down --volumes; }
trap cleanup EXIT
stack run --rm probe seed
stack up -d worker
stack run --rm probe first
stack stop worker
stack run --rm probe queue
stack start worker
stack run --rm probe verify
