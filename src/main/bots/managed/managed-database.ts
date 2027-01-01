import { runProcess } from '@orca/process-host'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { databaseReader } from './database-reader'

const token = lazyZodSchema(() => z.string().min(1).max(256))
const digest = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{64}$/))
const field = lazyZodSchema(() => z.string().min(1).max(100))
export const databaseRequest = lazyZodSchema(() =>
  z.strictObject({
    action: z.literal('database'),
    hostId: token,
    botId: token,
    scope: digest,
    world: digest,
    profile: digest,
    mode: z.enum(['list', 'schema', 'rows', 'trigger']),
    source: token.optional(),
    table: token.optional(),
    columns: z.array(field).min(1).max(24).optional(),
    offset: z.number().int().min(0).max(1000000).optional(),
    suggestion: digest.optional(),
    automation: token.optional()
  })
)
const drivers = lazyZodSchema(() =>
  z.enum([
    'external',
    'sqlite',
    'duckdb',
    'sqlalchemy',
    'odbc',
    'jdbc',
    'mongodb',
    'redis',
    'elasticsearch',
    'opensearch',
    'neo4j'
  ])
)
const profile = lazyZodSchema(() =>
  z.looseObject({
    botId: token,
    scope: digest,
    world: digest,
    id: token,
    driver: drivers,
    tables: z
      .array(
        z.looseObject({
          name: token,
          key: field,
          columns: z.union([z.literal('*'), z.array(field).min(1).max(512)])
        })
      )
      .min(1)
      .max(256)
  })
)
type Request = z.infer<typeof databaseRequest>
type Runtime = Pick<OrcaRuntimeService, 'listAutomationsForScope' | 'listAutomationRuns'>

async function sources(input: Request) {
  const path =
    process.env.ORCA_DATABASE_PROFILES || join(homedir(), '.orca', 'world-databases.json')
  const info = await stat(path)
  if (
    !info.isFile() ||
    info.size > 1048576 ||
    (process.platform !== 'win32' && ((info.mode & 0o077) !== 0 || info.uid !== process.getuid?.()))
  ) {
    throw new Error('DATABASE_PROFILE_PRIVATE')
  }
  const configs = z
    .array(profile)
    .max(256)
    .parse(JSON.parse(await readFile(path, 'utf8')))
  return configs
    .filter((p) => p.scope === input.scope && p.world === input.world && p.botId === input.botId)
    .map((p) => ({ p, source: createHash('sha256').update(JSON.stringify(p)).digest('hex') }))
}

export async function readDatabase(payload: string): Promise<unknown> {
  try {
    const result = await runProcess({
      program:
        process.env.ORCA_DATABASE_PYTHON ||
        (process.platform === 'win32' ? 'python.exe' : 'python3'),
      args: ['-I', '-c', databaseReader],
      input: payload,
      timeoutMs: 12000,
      maxOutputBytes: 256 * 1024,
      killOnOutputLimit: true
    })
    if (result.code === 0 && !result.timedOut && !result.outputTruncated) {
      return JSON.parse(result.stdout)
    }
  } catch {
    // Driver diagnostics may include connection strings.
  }
  throw new Error('DATABASE_READ_FAILED')
}

export async function databaseCommand(runtime: Runtime, input: Request) {
  const available = await sources(input).catch((e: unknown) => {
    if (e instanceof Error && 'code' in e && e.code === 'ENOENT') {
      return []
    }
    throw new Error('DATABASE_PROFILE_INVALID')
  })
  if (!available.length && input.mode !== 'list') {
    throw new Error('DATABASE_PROFILE_CHANGED')
  }
  const tasks =
    input.mode === 'list' || input.mode === 'trigger'
      ? runtime
          .listAutomationsForScope()
          .automations.filter(
            (a) =>
              a.bot?.botId === input.botId &&
              !a.bot.home &&
              !a.bot.agentSetup &&
              !a.once &&
              !a.on?.length
          )
      : []
  if (input.mode === 'list') {
    return {
      sources: available.map(({ p, source }) => ({
        source,
        title: p.id,
        driver: p.driver,
        tables: p.tables.map((t) => t.name)
      })),
      tasks: tasks.map((a) => ({ id: a.id, name: a.name, enabled: a.enabled }))
    }
  }
  const current = available.find((x) => x.source === input.source)
  const table = current?.p.tables.find((t) => t.name === input.table)
  if (!current || !table) {
    throw new Error('DATABASE_PROFILE_CHANGED')
  }
  if (input.mode === 'trigger') {
    const task = tasks.find((a) => a.id === input.automation)
    if (!task?.enabled) {
      throw new Error('DATABASE_TASK_PAUSED')
    }
    const last = runtime
      .listAutomationRuns(task.id)
      .filter(
        (r) =>
          r.automationId === task.id &&
          r.sessionKind === 'chat' &&
          r.status === 'completed' &&
          !r.error &&
          r.trigger !== 'event'
      )
      .sort((a, b) => b.createdAt - a.createdAt)[0]
    const { lastRunAt: _last, updatedAt: _updated, nextRunAt: _next, ...definition } = task
    const version = createHash('sha256').update(JSON.stringify(definition)).digest('hex')
    let mapping
    if (input.suggestion) {
      if (
        !task.prompt.startsWith(`[world-database:${input.suggestion}]\n`) ||
        task.bot?.runsIn !== 'new' ||
        task.bot.resultsTo !== 'none'
      ) {
        throw new Error('DATABASE_TASK_MISMATCH')
      }
      if (last?.outputSnapshot && !last.outputSnapshot.truncated) {
        try {
          const text = last.outputSnapshot.content.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')
          mapping = z
            .strictObject({
              type: field,
              relationship: field,
              labels: z.array(field).min(1).max(24)
            })
            .parse(JSON.parse(text))
        } catch {
          mapping = undefined
        }
      }
    }
    return {
      clock: Date.now(),
      version,
      run: last ? { id: last.id, at: last.createdAt } : null,
      mapping
    }
  }
  if (input.mode === 'rows' && (!input.columns || !input.columns.includes(table.key))) {
    throw new Error('DATABASE_COLUMNS')
  }
  const { tables: _, ...config } = current.p
  const result = await readDatabase(
    JSON.stringify([config, table, input.mode, input.columns, input.offset ?? 0])
  )
  if (!(await sources(input)).some((x) => x.source === input.source)) {
    throw new Error('DATABASE_PROFILE_CHANGED')
  }
  return result
}
