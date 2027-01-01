import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { BotDatabases } from './bot-databases'
import { createBotTurnAudience } from '../bot-turn-audience'
import { botOfSession } from '../bot-session-tabs'
import { isBotOwnChat } from '../bot-own-chat'
import { readAgentSessionRecordStore } from '../../runtime/orchestration/addressing/session-lineage/structured-session-lineage'

import { databaseTool } from './database-tool'
import { databaseBot } from './managed-session'
import { callSchema, mcpCall } from './managed-tool-call'

// Native owner chats and Bot automations have no managed binding. Derive the
// Bot from the live session, never from a tool argument or a workspace path.
export async function nativeDatabaseRead(
  agent: 'codex' | 'claude',
  sessionId: string,
  threadId: string,
  fence: number,
  params: unknown
) {
  const host = getStructuredAgentSessionHost()
  const botId = databaseBot(sessionId)
  if (!host || !botId) {
    throw new Error('TOOL_FORBIDDEN')
  }
  const call =
    agent === 'codex' ? callSchema.parse(params) : await mcpCall(host, { sessionId, agent }, params)
  if (call.threadId !== threadId || call.tool !== databaseTool.name) {
    throw new Error('TOOL_FORBIDDEN')
  }
  const check = async () => {
    await host.flushStreamedEvents(sessionId, true)
    const live = await (await host.journalReads(sessionId)).runningTurn({ root: true })
    const record = host.deps.store.requireWritableRecord(sessionId)
    if (
      live?.turnId !== call.turnId ||
      databaseBot(sessionId) !== botId ||
      record.lease.runtimeFence !== fence ||
      record.providerHandleChain.at(-1)?.handle.nativeId !== threadId
    ) {
      throw new Error('TOOL_EXPIRED')
    }
  }
  await check()
  const page = await new BotDatabases(botId).query(call.arguments)
  await check()
  return page
}

export function databaseOwner(runtime: OrcaRuntimeService, sessionId: string) {
  try {
    if (!runtime.bots.enabled()) {
      return
    }
    const bot = botOfSession(runtime.bots, sessionId)
    if (!bot) {
      return
    }
    const store = readAgentSessionRecordStore()
    const record = store?.getRecord(sessionId)
    if (
      store &&
      record &&
      isBotOwnChat(record, runtime.getOrchestrationDb(), store) &&
      createBotTurnAudience(runtime)(sessionId).kind === 'owner'
    ) {
      return bot.id
    }
    return undefined
  } catch {
    return undefined
  }
}
