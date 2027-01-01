import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { digest } from '../../bots/managed/managed-binding-store'

const update = lazyZodSchema(() =>
  z.object({
    sessionUpdate: z.enum(['tool_call', 'tool_call_update']),
    toolCallId: z.string().min(1).max(512),
    status: z.string().optional(),
    rawInput: z.unknown().optional(),
    _meta: z.unknown().optional()
  })
)

// The MCP request carries no ACP identity. Join a single live tool call to the
// session-private HTTP endpoint. The host independently checks its journal,
// turn authorization, provider session, fence and native call id before use.
export function liveAcpToolCalls(
  names: string[],
  parse: (
    raw: unknown,
    meta: unknown
  ) => { toolName: string; args: Record<string, unknown> } | undefined,
  issued = new Set<string>()
) {
  const calls = new Map<
    string,
    { thread: string; callId: string; fence: number; key: string; expires: number }
  >()
  const excluded = new Set<string>()
  function exclude(id: string) {
    calls.delete(id)
    if (excluded.size < 16384) {
      excluded.add(id)
    }
  }
  function observe(thread: string, fence: number, event: unknown) {
    const frame = update.safeParse(event)
    if (!frame.success) {
      return
    }
    const { toolCallId: callId, status, rawInput } = frame.data
    if (status && status !== 'pending' && status !== 'in_progress') {
      calls.delete(callId)
      return
    }
    if (
      !thread ||
      !rawInput ||
      issued.has(callId) ||
      excluded.has(callId) ||
      excluded.size >= 16384 ||
      issued.size >= 16384
    ) {
      return
    }
    const data = parse(rawInput, frame.data._meta)
    if (!data || !names.includes(data.toolName)) {
      return
    }
    const key = digest([data.toolName, data.args])
    for (const [id, row] of calls) {
      if (row.expires <= Date.now()) {
        calls.delete(id)
      }
    }
    if (calls.size >= 32) {
      return
    }
    calls.set(callId, { thread, callId, fence, key, expires: Date.now() + 30000 })
  }
  async function take(name: string, args: Record<string, unknown>) {
    const key = digest([name, args])
    for (const wait of [0, 10, 30, 100, 200, 400, 800]) {
      if (wait) {
        await delay(wait)
      }
      const matches = [...calls.values()].filter(
        (row) => row.key === key && row.expires > Date.now()
      )
      if (matches.length > 1) {
        throw new Error('TOOL_FORBIDDEN')
      }
      if (matches.length === 1) {
        const row = matches[0]
        calls.delete(row.callId)
        issued.add(row.callId)
        return row
      }
    }
    throw new Error('TOOL_EXPIRED')
  }
  return { observe, take, exclude }
}
