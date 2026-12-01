import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { officialLogin } from '../apps/studio/provider-auth.ts'

test(
  'browser sign-in delegates authentication to the official clients',
  {
    skip: process.platform === 'win32',
  },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'opensocial-provider-test-'))
    const oldPath = process.env.PATH
    const fixture = '#!/usr/bin/env node\n'
    try {
      await writeFile(
        join(directory, 'claude'),
        fixture +
          `
      const assert = require('node:assert/strict')
      assert.deepEqual(process.argv.slice(2), ['auth', 'login', '--claudeai'])
    `,
        { mode: 0o700 },
      )
      const agent = (type: string) =>
        fixture +
        `
      const assert = require('node:assert/strict')
      const readline = require('node:readline')
      assert.deepEqual(process.argv.slice(2), ['acp'])
      readline.createInterface({ input: process.stdin }).on('line', (line) => {
        const { id, method, params } = JSON.parse(line)
        let result
        if (method === 'initialize') {
          assert.deepEqual(params, { protocolVersion: 1, clientCapabilities: {} })
          result = { protocolVersion: 1, authMethods: [{ id: 'oauth-personal', type: '${type}' }] }
        } else {
          assert.equal(method, 'authenticate')
          assert.deepEqual(params, { methodId: 'oauth-personal' })
          result = {}
        }
        console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
      })
    `
      await writeFile(join(directory, 'agy'), agent('agent'), { mode: 0o700 })
      process.env.PATH = directory + delimiter + oldPath
      await officialLogin('claude')
      await officialLogin('antigravity')
      await writeFile(join(directory, 'agy'), agent('terminal'))
      await assert.rejects(officialLogin('antigravity'), /login não foi concluído/)
    } finally {
      if (oldPath === undefined) delete process.env.PATH
      else process.env.PATH = oldPath
      await rm(directory, { recursive: true, force: true })
    }
  },
)
