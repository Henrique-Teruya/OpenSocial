#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ref="$(git rev-parse --verify "${1:-HEAD}^{commit}")"
version="$(git show "$ref:package.json" | node -p 'JSON.parse(require("fs").readFileSync(0)).version')"
base="OpenSocial-$version"
out="${2:-desktop/dist/source}"
mkdir -p "$out"
tmp="$(mktemp -d "$out/.pack.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
name="$base-source.tar.gz"
git archive --format=tar.gz --prefix="$base/" -o "$tmp/$name" "$ref"
(
  cd "$tmp"
  tar -xzf "$name"
  for path in Dockerfile compose.yaml .env.example docs/03-system-architecture.md tests/auth.test.ts desktop/server.ts desktop/install/macos.sh packages/database/017-desktop-access.sql scripts/opensocial.mjs skills/opensocial-tt-caption-writer/SKILL.md; do
    test -s "$base/$path" || { echo "Missing source file: $path" >&2; exit 1; }
  done
  shasum -a 256 "$name" > SHA256SUMS.txt
)
mv "$tmp/$name" "$tmp/SHA256SUMS.txt" "$out/"
