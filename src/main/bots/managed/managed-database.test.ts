import { z } from 'zod'
import { afterEach, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { databaseCommand, databaseRequest } from './managed-database'
import { managedBotRequest } from './managed-bot-request'

afterEach(() => vi.unstubAllEnvs())
it('restricts real SQLite reads to the owner, world, table, columns and original profile', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-database-'))
  try {
    const file = join(dir, 'test.db')
    const db = new DatabaseSync(file)
    db.exec(
      "CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT, secret TEXT); INSERT INTO items VALUES(1,'泵','private')"
    )
    db.close()
    const path = join(dir, 'sources.json')
    vi.stubEnv('ORCA_DATABASE_PROFILES', path)
    const request = databaseRequest.parse({
      action: 'database',
      hostId: 'host',
      botId: 'bot',
      profile: 'd'.repeat(64),
      world: 'a'.repeat(64),
      scope: 'b'.repeat(64),
      mode: 'list'
    })
    const local = {
      id: '工厂',
      driver: 'sqlite',
      file,
      world: request.world,
      botId: 'bot',
      scope: request.scope,
      tables: [{ name: 'items', key: 'id', columns: ['name', 'id'] }]
    }
    await writeFile(path, JSON.stringify([local]), { mode: 0o600 })
    const runtime = {
      listAutomationRuns: () => [],
      listAutomationsForScope: () => ({ automations: [], items: [] })
    }
    expect(managedBotRequest.safeParse({ ...request, sql: 'select *' }).success).toBe(false)
    const call = (args: Record<string, unknown>) =>
      databaseCommand(runtime, databaseRequest.parse({ ...request, ...args }))
    const listed = z
      .object({ sources: z.array(z.object({ source: z.string() })) })
      .passthrough()
      .parse(await call({}))
    expect(JSON.stringify(listed)).not.toContain(file)
    expect(await call({ world: 'e'.repeat(64) })).toMatchObject({ sources: [] })
    expect(await call({ scope: 'e'.repeat(64) })).toMatchObject({ sources: [] })
    const read = {
      source: listed.sources[0].source,
      table: 'items',
      mode: 'rows',
      columns: ['name', 'id']
    }
    expect(await call({ ...read, mode: 'schema' })).toEqual({ columns: ['name', 'id'], key: 'id' })
    expect(await call(read)).toEqual({ rows: [['泵', '1']], more: false })
    await expect(call({ ...read, columns: ['secret', 'id'] })).rejects.toThrow(
      'DATABASE_READ_FAILED'
    )
    await expect(call({ ...read, table: 'unknown' })).rejects.toThrow('DATABASE_PROFILE_CHANGED')
    await writeFile(path, '[]')
    await expect(call(read)).rejects.toThrow('DATABASE_PROFILE_CHANGED')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
