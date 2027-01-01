import { isManagedSession } from '../../../../shared/bots/managed-session-identity'
import { useAppStore } from '@/store'
import { requireActiveEnvironment } from '../runtime/client/web-runtime-session'
import { toRuntimeExecutionHostId } from '../../../../shared/execution-host/execution-host'

const wait = () => new Promise<void>((resolve) => window.setTimeout(resolve, 100))

type BotLocation = {
  kind: 'bot'
  botId: string
  workspaceId: string
  sessionId: string
}

export async function openEmbeddedBot(
  location: BotLocation,
  current: () => boolean
): Promise<string> {
  if (location?.kind !== 'bot') {
    return 'unavailable'
  }
  for (let i = 0; i < 200 && current() && !useAppStore.getState().persistedUIWriteBaseline; i++) {
    await wait()
  }
  if (!current()) {
    return 'cancelled'
  }
  const environmentId = requireActiveEnvironment().id
  const hostId = toRuntimeExecutionHostId(environmentId)
  const { botId, workspaceId, sessionId } = location
  if (!isManagedSession(sessionId) || !botId || !workspaceId) {
    return 'unavailable'
  }
  const [{ readHostBots }, { refreshBotHost }, { openBotChatTab }, { folderWorkspaceKey }] =
    await Promise.all([
      import('@/lib/bot-catalog-snapshot'),
      import('@/lib/bot-host-refresh'),
      import('@/components/bots/bot-session-open'),
      import('../../../../shared/workspace/identity/workspace-scope')
    ])
  await refreshBotHost(hostId)
  if (!current() || requireActiveEnvironment().id !== environmentId) {
    return 'cancelled'
  }
  const bot = readHostBots(hostId).find(
    (b) => b.id === botId && folderWorkspaceKey(b.folderWorkspaceId) === workspaceId
  )
  if (!bot) {
    return 'gone'
  }
  const opened = await openBotChatTab({ ...bot, hostId }, sessionId)
  if (!current() || requireActiveEnvironment().id !== environmentId) {
    return 'cancelled'
  }
  return opened ? 'focused' : 'unavailable'
}
