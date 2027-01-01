import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import {
  BotDatabaseRead,
  DatabaseConfig,
  type DatabaseSummary,
  type BotDatabaseManage
} from '../../../shared/rpc-contract/bot-database-params'
import { getSecretStore } from '../../../shared/secure-storage/secret-store'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { readDatabase } from './managed-database'

const queues = new Map<string, Promise<void>>()
type Entry = { source: string; config: DatabaseConfig }
function summary({ source, config }: Entry): DatabaseSummary {
  const { title, table, columns, connection } = config
  return { source, title, table, columns, engine: connection.engine }
}
async function rows(config: DatabaseConfig, offset = 0) {
  const { connection, columns, table } = config
  if (connection.engine === 'sqlite' && !isAbsolute(connection.file)) {
    throw new Error('DATABASE_PATH')
  }
  const profile =
    connection.engine === 'sqlite'
      ? { driver: 'sqlite', file: connection.file }
      : { driver: 'bot', ...connection }
  return readDatabase(
    JSON.stringify([profile, { name: table, key: columns[0], columns }, 'rows', columns, offset])
  )
}

export class BotDatabases {
  private readonly path: string
  constructor(
    private botId: string,
    private root = join(getProfileUserDataPath(), 'bot-databases')
  ) {
    this.path = join(root, `${createHash('sha256').update(botId).digest('hex')}.sealed`)
  }

  configured() {
    return access(this.path).then(
      () => true,
      () => false
    )
  }
  private async load(): Promise<Entry[]> {
    const bytes = await readFile(this.path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return null
      }
      throw error
    })
    if (!bytes) {
      return []
    }
    const file = z.strictObject({
      botId: z.literal(this.botId),
      entries: z.array(z.strictObject({ source: z.uuid(), config: DatabaseConfig })).max(64)
    })
    return file.parse(JSON.parse(getSecretStore().decryptString(bytes))).entries
  }

  async manage(command: BotDatabaseManage, authorized: () => boolean) {
    if (command.botId !== this.botId || !authorized()) {
      throw new Error('DATABASE_DENIED')
    }
    if (command.action === 'test' || command.action === 'save') {
      await rows(command.config)
      if (!authorized()) {
        throw new Error('DATABASE_DENIED')
      }
      if (command.action === 'test') {
        return []
      }
    }
    return runKeyedSerializedOperation(queues, this.path, async () => {
      let entries = await this.load()
      if (!authorized()) {
        throw new Error('DATABASE_DENIED')
      }
      if (command.action === 'list') {
        return entries.map(summary)
      }
      if (command.action === 'remove') {
        entries = entries.filter((entry) => entry.source !== command.source)
      } else {
        if (
          entries.length >= 64 ||
          entries.some((entry) => entry.config.title === command.config.title)
        ) {
          throw new Error('DATABASE_DUPLICATE')
        }
        entries.push({ source: randomUUID(), config: command.config })
      }
      if (!entries.length) {
        await rm(this.path, { force: true })
        return []
      }
      const store = getSecretStore()
      if (!store.isEncryptionAvailable()) {
        throw new Error('DATABASE_STORAGE')
      }
      const sealed = store.encryptString(JSON.stringify({ botId: this.botId, entries }))
      await mkdir(this.root, { recursive: true, mode: 0o700 })
      const tmp = `${this.path}.${randomUUID()}`
      try {
        await writeFile(tmp, sealed, { flag: 'wx', mode: 0o600 })
        if (!authorized()) {
          throw new Error('DATABASE_DENIED')
        }
        await rename(tmp, this.path)
      } finally {
        await rm(tmp, { force: true })
      }
      return entries.map(summary)
    })
  }

  async query(args: unknown) {
    const input = BotDatabaseRead.parse(args)
    const entries = await this.load()
    if (!input.source) {
      return { sources: entries.map(summary) }
    }
    const entry = entries.find((e) => e.source === input.source)
    if (!entry) {
      throw new Error('DATABASE_REVOKED')
    }
    const page = await rows(entry.config, input.offset)
    if (!(await this.load()).some((e) => e.source === entry.source)) {
      throw new Error('DATABASE_REVOKED')
    }
    return { ...summary(entry), offset: input.offset ?? 0, page }
  }
}
