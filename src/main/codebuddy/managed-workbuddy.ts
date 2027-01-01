import { privateMcp } from '../bots/managed/private-mcp'
import { worldTool } from '../bots/managed/world-tool'
import { access, realpath } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { digest } from '../bots/managed/managed-binding-store'
import { managedMcpServer } from '../bots/managed/managed-mcp'
import { liveAcpToolCalls } from '../acp/session/live-acp-tool-calls'
import { cursorToolInput } from '../cursor/cursor-managed-tools'
import { managedSupervisor, isManagedSession } from '../bots/managed/managed-session'
import type {
  RequestPermissionRequest,
  RequestPermissionResponse
} from '../acp/generated/acp-protocol.generated'

export async function managedWorkBuddyCli() {
  const path = process.env.ORCA_SUPERVISED_WORKBUDDY_CLI
  if (!path || !isAbsolute(path)) {
    return
  }
  try {
    const cli = await realpath(path)
    if (!cli.endsWith(join('cli', 'bin', 'codebuddy'))) {
      return
    }
    await access(join(cli, '../../dist/codebuddy-lite-wb.mjs'))
    return cli
  } catch {
    return undefined
  }
}
const prefix = 'mcp__cogniton__'
const args = lazyZodSchema(() => z.record(z.string(), z.unknown()))
const deferred = lazyZodSchema(() => z.strictObject({ toolName: z.string(), params: args }))
const meta = lazyZodSchema(() => z.looseObject({ 'codebuddy.ai/toolName': z.string() }))
function buddyToolInput(raw: unknown, metadata: unknown) {
  const name = meta.safeParse(metadata).data?.['codebuddy.ai/toolName']
  const input = deferred.safeParse(
    name === 'DeferExecuteTool' ? raw : { toolName: name, params: raw }
  ).data
  if (!input?.toolName.startsWith(prefix)) {
    return
  }
  return { toolName: input.toolName.slice(prefix.length), args: input.params }
}
const declined: RequestPermissionResponse = { outcome: { outcome: 'cancelled' } }
type Permit = { thread: string; fence: number; callId: string; expires: number }

export type WorkBuddyTools = {
  observe?: (thread: string, fence: number, update: unknown) => void
  permission: (request: RequestPermissionRequest, fence: number) => RequestPermissionResponse
  accepts: (update: unknown) => boolean
}

// ACP carries the native id on the permission request. WorkBuddy's MCP carries
// the provider session instead. Consume an unambiguous single-use match, then
// check the real turn, call and current business grant in managedToolCall.
export function workBuddyTools(sessionId: string) {
  return ownerAcpTools(sessionId, 'codebuddy')
}

export async function ownerAcpTools(sessionId: string, agent: 'cursor' | 'codebuddy') {
  const supervisor = managedSupervisor()
  const bound = isManagedSession(sessionId)
  const manifest = bound ? supervisor.tools(sessionId) : [worldTool]
  const execute = async (thread: string, fence: number, params: unknown) => {
    if (bound) {
      return supervisor.tool(sessionId, thread, fence, params)
    }
    const { nativeWorldRead } = await import('../bots/managed/native-world')
    return nativeWorldRead(agent, sessionId, thread, fence, params)
  }
  const pending = new Map<string, Permit>()
  const issued = new Set<string>()
  let open = true
  const names = manifest.map((t) => t.name)
  const has = (name: string) => names.some((tool) => prefix + tool === name)
  // An already approved read may have a live ACP call but no permission request.
  // Keep managed WorkBuddy jobs on the explicit approval path.
  const observed =
    agent === 'cursor'
      ? liveAcpToolCalls(names, cursorToolInput)
      : !bound
        ? liveAcpToolCalls(names, buddyToolInput, issued)
        : undefined
  const access: WorkBuddyTools = {
    ...(observed ? { observe: observed.observe } : {}),
    accepts(update) {
      if (agent === 'cursor') {
        return false
      }
      if (!update || typeof update !== 'object' || !('_meta' in update)) {
        return false
      }
      const name = meta.safeParse(update._meta).data?.['codebuddy.ai/toolName']
      return !!name && (name === 'ToolSearch' || name === 'DeferExecuteTool' || has(name))
    },
    permission({ sessionId: thread, toolCall, options }, fence) {
      const option = options.find((o) => o.kind === 'allow_once')
      const { toolCallId: callId, rawInput } = toolCall
      if (agent === 'codebuddy' && callId) {
        observed?.exclude(callId)
      }
      if (
        !open ||
        !thread ||
        !option ||
        !callId ||
        issued.has(callId) ||
        issued.size >= 16384 ||
        pending.size >= 32
      ) {
        return declined
      }
      const input = buddyToolInput(rawInput, toolCall._meta)
      if (!input || !has(prefix + input.toolName)) {
        return declined
      }
      const key = digest([thread, prefix + input.toolName, input.args])
      if (pending.has(key)) {
        return declined
      }
      issued.add(callId)
      pending.set(key, { thread, fence, callId, expires: Date.now() + 30000 })
      return { outcome: { outcome: 'selected', optionId: option.optionId } }
    }
  }
  const http = await privateMcp(() =>
    managedMcpServer(manifest, async (params) => {
      const thread = params._meta?.['workbuddy.ai/conversationId']
      const values = params.arguments ?? {}
      if (agent === 'codebuddy' && (typeof thread !== 'string' || !thread)) {
        throw new Error('TOOL_FORBIDDEN')
      }
      const key = digest([thread, prefix + params.name, values])
      const approved = pending.get(key)
      const permit = approved ?? (await observed?.take(params.name, values))
      if (
        !open ||
        !permit ||
        (agent === 'codebuddy' && permit.thread !== thread) ||
        supervisor !== managedSupervisor() ||
        (agent === 'cursor' && bound && !supervisor.ownerNative?.(sessionId))
      ) {
        throw new Error('TOOL_FORBIDDEN')
      }
      if (approved) {
        pending.delete(key)
      }
      if (permit.expires <= Date.now()) {
        throw new Error('TOOL_EXPIRED')
      }
      return execute(permit.thread, permit.fence, {
        threadId: permit.thread,
        callId: permit.callId,
        tool: params.name,
        arguments: values
      })
    })
  )
  return {
    access,
    servers: manifest.length
      ? [
          {
            name: 'cogniton',
            type: 'http' as const,
            url: http.url,
            headers: [{ name: 'Authorization', value: http.token }]
          }
        ]
      : [],
    release: async () => {
      if (!open) {
        return
      }
      open = false
      pending.clear()
      issued.clear()
      http.close()
    }
  }
}
