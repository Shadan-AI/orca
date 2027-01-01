import { worldAvailable } from '../../../bots/managed/workbench-world'
import { NATIVE_CHAT_SCRATCH_DIR_ENV } from '../../../native-chat/conversation-files/native-chat-visuals-delivery'
import { databaseTool, databaseConfigured } from '../../../bots/managed/database-tool'
import {
  isManagedSession,
  managedSupervisor,
  ownerNative
} from '../../../bots/managed/managed-session'
import type {
  CodexAcquisitionAttempt,
  CodexStructuredLaunch
} from './codex-structured-session-state'
import type * as codexBotTools from '../launch/codex-bot-tools-fit'
type Thread = Parameters<typeof codexBotTools.openCodexThreadFitted>[1]

export async function codexThreadInput(
  sessionId: string,
  launch: CodexStructuredLaunch,
  threadLaunch: Thread,
  config?: Record<string, unknown>
) {
  const native = ownerNative(sessionId)
  if (
    isManagedSession(sessionId) &&
    (native ? !!launch.readOnly : launch.readOnly !== 'reply-only')
  ) {
    throw new Error('MANAGED_SANDBOX_UNVERIFIED')
  }
  const commandEnv = {
    ...launch.commandEnv,
    ...(launch.visuals ? { [NATIVE_CHAT_SCRATCH_DIR_ENV]: launch.visuals.folder } : {})
  }
  return {
    ...threadLaunch,
    ...(config ? { threadConfig: { ...threadLaunch.threadConfig, ...config } } : {}),
    commandEnv,
    ...(isManagedSession(sessionId)
      ? {
          ownerNative: native,
          dynamicTools: managedSupervisor().tools(sessionId),
          developerInstructions: [
            threadLaunch.developerInstructions,
            !native && managedSupervisor().instructions(sessionId)
          ]
            .filter(Boolean)
            .join('\n\n')
        }
      : !launch.readOnly && (await databaseConfigured(sessionId))
        ? { botDatabaseTool: databaseTool }
        : {})
  }
}

export async function openWorld(
  sessionId: string,
  fence: number,
  launch: CodexStructuredLaunch,
  attempt: CodexAcquisitionAttempt,
  current: () => void
) {
  const world =
    !launch.readOnly && worldAvailable(sessionId)
      ? await (await import('../../../bots/managed/native-world')).codexWorld(sessionId, fence)
      : undefined
  if (world) {
    try {
      current()
    } catch (error) {
      world.close()
      throw error
    }
    attempt.closeWorld = world.close
  }
  return world
}
