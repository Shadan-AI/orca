import * as z from 'zod'
import { api, type Account } from './world-api'

const id = z.string().min(1)
const sources = z.array(
  z.object({
    nodeId: id,
    runtimes: z.array(z.object({ id, type: z.string().optional() })).optional()
  })
)
const session = z.object({
  id,
  nodeId: id,
  runtimeId: id,
  title: z.string(),
  updatedAt: z.string()
})
export type Observation = z.infer<typeof session> & { source: string }
const turn = z.object({
  id,
  nodeId: id,
  runtimeId: id,
  sessionId: id,
  intent: z.string(),
  startedAt: z.string(),
  status: z.string()
})
const nextOffset = z.number().int().positive().nullable()
const sessionPage = z.object({ sessions: z.array(session), nextOffset })
const turnPage = z.object({ turns: z.array(turn), nextOffset })
const detail = turn.omit({ startedAt: true, intent: true }).extend({
  result: z.object({ summary: z.string().optional(), output: z.string().optional() }).nullish()
})
const sessionsPath = (node: string, runtime: string) =>
  '/api/runtime/nodes/' +
  encodeURIComponent(node) +
  '/runtimes/' +
  encodeURIComponent(runtime) +
  '/sessions'
async function read(user: Account, path: string, signal: AbortSignal) {
  if (signal.aborted) {
    throw new Error('Cancelled')
  }
  const response = await api(user, path)
  if (!response.ok || signal.aborted) {
    throw new Error('History unavailable')
  }
  return response.json()
}
export async function historyPages(user: Account, allowed: Set<string>, signal: AbortSignal) {
  const nodes = sources.parse(await read(user, '/api/runtime/nodes', signal))
  let pending = nodes
    .filter((n) => allowed.has(n.nodeId))
    .flatMap((n) => (n.runtimes ?? []).map((runtime) => ({ node: n.nodeId, runtime, offset: 0 })))
  let reading = false
  return {
    get more() {
      return pending.length > 0 && !signal.aborted
    },
    async next() {
      if (reading || signal.aborted) {
        return
      }
      reading = true
      const queue = pending
      pending = []
      const rows: Observation[] = []
      let failed = false
      async function worker() {
        while (!signal.aborted) {
          const task = queue.shift()
          if (!task) {
            return
          }
          const { node, runtime, offset } = task
          try {
            const page = sessionPage.parse(
              await read(user, sessionsPath(node, runtime.id) + '?offset=' + offset, signal)
            )
            rows.push(
              ...page.sessions
                .filter((s) => s.nodeId === node && s.runtimeId === runtime.id)
                .map((s) => ({ ...s, source: runtime.type || runtime.id }))
            )
            if (page.nextOffset && page.nextOffset > offset && page.sessions.length) {
              pending.push({ ...task, offset: page.nextOffset })
            }
          } catch {
            failed = true
          }
        }
      }
      try {
        await Promise.all([worker(), worker(), worker()])
        if (!signal.aborted) {
          return { rows, failed }
        }
      } finally {
        reading = false
      }
    }
  }
}
export async function readTurns(
  user: Account,
  s: Observation,
  offset: number,
  signal: AbortSignal
) {
  const path =
    sessionsPath(s.nodeId, s.runtimeId) + '/' + encodeURIComponent(s.id) + '/turns?offset=' + offset
  const page = turnPage.parse(await read(user, path, signal))
  if (
    page.turns.some(
      (t) => t.sessionId !== s.id || t.runtimeId !== s.runtimeId || t.nodeId !== s.nodeId
    )
  ) {
    throw new Error('Unexpected session')
  }
  return page
}
export async function readAnswer(
  user: Account,
  s: Observation,
  turnId: string,
  signal: AbortSignal
) {
  const result = detail.parse(
    await read(user, '/api/runtime/turns/' + encodeURIComponent(turnId), signal)
  )
  if (
    result.id !== turnId ||
    result.nodeId !== s.nodeId ||
    result.runtimeId !== s.runtimeId ||
    result.sessionId !== s.id
  ) {
    throw new Error('Unexpected turn')
  }
  return result.result?.output || result.result?.summary
}
