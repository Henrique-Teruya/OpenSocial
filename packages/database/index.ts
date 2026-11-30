import { PGlite } from '@electric-sql/pglite'
import { Pool } from 'pg'
import { readFile, mkdir } from 'node:fs/promises'
import { drizzle as embeddedOrm } from 'drizzle-orm/pglite'
import { drizzle as serverOrm } from 'drizzle-orm/node-postgres'
import { resolve } from 'node:path'

export type Row = Record<string, any>
export interface Sql {
  query<T extends Row = Row>(sql: string, params?: any[]): Promise<T[]>
}
export interface Database extends Sql {
  tx<T>(fn: (s: Sql) => Promise<T>): Promise<T>
  orm: ReturnType<typeof serverOrm> | ReturnType<typeof embeddedOrm>
  close(): Promise<void>
}
type Driver = { query(sql: string, params?: any[]): Promise<{ rows: any[] }> }
function access(driver: Driver): Sql {
  return {
    async query(sql, params = []) {
      return (await driver.query(sql, params)).rows as any
    },
  }
}
export async function database(url?: string, path?: string): Promise<Database> {
  let db: Database
  if (url) {
    const pool = new Pool({ connectionString: url })
    db = {
      ...access(pool),
      orm: serverOrm(pool),
      close: () => pool.end(),
      async tx(fn) {
        const c = await pool.connect()
        try {
          await c.query('BEGIN')
          const result = await fn(access(c))
          await c.query('COMMIT')
          return result
        } catch (e) {
          await c.query('ROLLBACK')
          throw e
        } finally {
          c.release()
        }
      },
    }
  } else {
    if (path) await mkdir(path, { recursive: true })
    const pg = new PGlite(path ? resolve(path) : undefined)
    db = {
      ...access(pg),
      orm: embeddedOrm(pg),
      close: () => pg.close(),
      tx: (fn) => pg.transaction((t) => fn(access(t))),
    }
  }
  const scripts = await Promise.all(
    [
      '001-initial.sql',
      '002-auth.sql',
      '003-operations.sql',
      '004-invitations.sql',
      '005-studio.sql',
      '006-connections.sql',
      '007-billing.sql',
      '008-social-handles.sql',
      '009-publication-batches.sql',
      '010-delivery.sql',
      '011-connection-access.sql',
      '012-analytics-followers.sql',
      '013-chat.sql',
      '014-scheduling.sql',
      '015-provider-delivery.sql',
      '016-organizations.sql',
      '017-desktop-access.sql',
    ]
      .sort()
      .map(async (name) => ({
        version: Number(name.slice(0, 3)),
        sql: await readFile(new URL(name, import.meta.url), 'utf8'),
      })),
  )
  await db.tx(async (q) => {
    await q.query('SELECT pg_advisory_xact_lock(145261)')
    await q.query('CREATE TABLE IF NOT EXISTS schema_versions (version integer primary key)')
    for (const { version, sql: migration } of scripts) {
      if ((await q.query('SELECT version FROM schema_versions WHERE version=$1', [version])).length)
        continue
      for (const sql of migration
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean))
        await q.query(sql)
      await q.query('INSERT INTO schema_versions VALUES ($1)', [version])
    }
  })
  return db
}
