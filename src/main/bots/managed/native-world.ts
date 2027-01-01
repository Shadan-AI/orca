import { setTimeout as delay } from 'node:timers/promises'
import { botGroupTurnOperation, indexBotGroupJournal } from '../../../shared/bots/bot-group-journal'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { digest } from './managed-binding-store'
import { mcpCall } from './managed-tool-call'
import { managedMcpServer } from './managed-mcp'
import { privateMcp } from './private-mcp'
import { queryWorkbench, worldAvailable } from './workbench-world'
import { worldArgs, worldTool } from './world-tool'

export async function nativeWorldRead(
  agent: 'claude' | 'cursor' | 'codebuddy',
  sessionId: string,
  threadId: string,
  fence: number,
  params: unknown
) {
  const host = getStructuredAgentSessionHost()
  if (!host || !worldAvailable(sessionId)) {
    throw new Error('TOOL_FORBIDDEN')
  }
  const call = await mcpCall(host, { sessionId, agent }, params)
  if (call.threadId !== threadId || call.tool !== worldTool.name) {
    throw new Error('TOOL_FORBIDDEN')
  }
  return read(sessionId, threadId, fence, call.arguments, call)
}

type Call = { turnId: string; callId: string }
async function read(
  sessionId: string,
  threadId: string,
  fence: number,
  args: Record<string, unknown>,
  call?: Call,
  issued?: Set<string>
) {
  const host = getStructuredAgentSessionHost()
  if (!host || !worldAvailable(sessionId)) {
    throw new Error('TOOL_FORBIDDEN')
  }
  const reads = await host.journalReads(sessionId)
  const verify = async () => {
    await host.flushStreamedEvents(sessionId, true)
    const live = await reads.runningTurn({ root: true })
    if (!live || (call && live.turnId !== call.turnId)) {
      throw new Error('TOOL_EXPIRED')
    }
    const { snapshot } = await reads.operationWindow({
      turnIds: [live.turnId],
      withoutToolOutput: true,
      anchorsOnly: true,
      withoutTurnAhead: true
    })
    const operation = botGroupTurnOperation(snapshot, live.item.itemId)
    const record = host.deps.store.requireWritableRecord(sessionId)
    if (
      !operation ||
      record.lease.runtimeFence !== fence ||
      record.providerHandleChain.at(-1)?.handle.nativeId !== threadId
    ) {
      throw new Error('TOOL_EXPIRED')
    }
    return { operation, snapshot, turnId: live.turnId }
  }
  // Codex MCP omits the call ID. Match exactly one live journal entry on this launch.
  for (const wait of [0, 10, 30, 100, 200, 400, 800]) {
    if (wait) {
      await delay(wait)
    }
    const { operation, snapshot, turnId } = await verify()
    let id = call?.callId
    if (issued) {
      const matches = indexBotGroupJournal(snapshot)(operation).flatMap(({ body }) =>
        body.kind === 'tool-call' &&
        body.state === 'running' &&
        body.mcpIdentity?.server === 'cogniton_world' &&
        body.mcpIdentity.tool === worldTool.name &&
        body.callId &&
        digest(body.input) === digest(args)
          ? [body.callId]
          : []
      )
      if (!matches.length) {
        continue
      }
      if (matches.length !== 1 || issued.has(matches[0]) || issued.size >= 16384) {
        throw new Error('TOOL_FORBIDDEN')
      }
      id = matches[0]
      issued.add(id)
    }
    if (!id) {
      throw new Error('TOOL_FORBIDDEN')
    }
    const result = await queryWorkbench(sessionId, operation, turnId, id, worldArgs(args))
    const after = await verify()
    if (after.operation !== operation || after.turnId !== turnId) {
      throw new Error('TOOL_EXPIRED')
    }
    return result
  }
  throw new Error('TOOL_EXPIRED')
}

export async function codexWorld(sessionId: string, fence: number) {
  const issued = new Set<string>()
  let threadId = ''
  const relay = await privateMcp(() =>
    managedMcpServer([worldTool], async (params) => {
      if (!threadId) {
        throw new Error('TOOL_EXPIRED')
      }
      return read(sessionId, threadId, fence, params.arguments ?? {}, undefined, issued)
    })
  )
  return {
    config: {
      'mcp_servers.cogniton_world.url': relay.url,
      'mcp_servers.cogniton_world.http_headers': { Authorization: relay.token }
    },
    bind(thread: string) {
      threadId = thread
    },
    close() {
      threadId = ''
      relay.close()
    }
  }
}
