import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const databaseEngines = { postgresql: 5432, mysql: 3306, mongodb: 27017, sqlite: 0 } as const
export type DatabaseEngine = keyof typeof databaseEngines

const column = lazyZodSchema(() => z.string().regex(/^[\p{L}\p{N}_][\p{L}\p{N}_ $-]{0,99}$/u))
const connection = lazyZodSchema(() =>
  z.discriminatedUnion('engine', [
    z.strictObject({ engine: z.literal('sqlite'), file: z.string().min(1).max(2048) }),
    z.strictObject({
      engine: z.enum(['postgresql', 'mysql', 'mongodb']),
      host: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/),
      port: z.number().int().positive().max(65535),
      database: column,
      user: z.string().min(1).max(256),
      password: z.string().min(1).max(2048),
      tls: z.boolean()
    })
  ])
)
export const DatabaseConfig = lazyZodSchema(() =>
  z.strictObject({
    title: z.string().trim().min(1).max(80),
    connection,
    table: column,
    columns: z
      .array(column)
      .min(1)
      .max(24)
      .refine((names) => new Set(names).size === names.length)
  })
)
export type DatabaseConfig = z.infer<typeof DatabaseConfig>
export type DatabaseSummary = Pick<DatabaseConfig, 'title' | 'table' | 'columns'> & {
  source: string
  engine: DatabaseEngine
}
const botId = lazyZodSchema(() => z.string().min(1).max(256))
export const BotDatabaseManage = lazyZodSchema(() =>
  z.discriminatedUnion('action', [
    z.strictObject({ botId, action: z.literal('list') }),
    z.strictObject({ botId, action: z.literal('remove'), source: z.uuid() }),
    z.strictObject({ botId, action: z.enum(['test', 'save']), config: DatabaseConfig })
  ])
)
export type BotDatabaseManage = z.infer<typeof BotDatabaseManage>
export const BotDatabaseRead = lazyZodSchema(() =>
  z
    .strictObject({
      source: z.uuid().optional(),
      offset: z.number().int().min(0).max(1000000).optional()
    })
    .refine((input) => input.source !== undefined || input.offset === undefined)
)
