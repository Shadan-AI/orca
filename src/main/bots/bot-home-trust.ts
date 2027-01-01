import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { TUI_AGENT_CONFIG } from '../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { Bot } from '../../shared/bot-types'
import { restrictedSession } from './managed/managed-session'
import {
  isNativeLocalLocation,
  LOCAL_EXECUTION_HOST_ID
} from '../../shared/execution-host/execution-host'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { applyAgentWorkspaceTrust } from '../agent-launch/trust/agent-workspace-trust'
import { botHomeFolder, botHomeOwner, localBotHomeFilesystem } from './bot-home'

export type BotHomeTrust = (
  bot: Bot,
  launch?: { record: AgentSessionRecord; directory: string }
) => Promise<void>

type HomeBot = Pick<Bot, 'id' | 'hostId' | 'folder' | 'folderWorkspaceId' | 'agent'>
type HomeLaunch = {
  record: Pick<AgentSessionRecord, 'location' | 'provider' | 'sessionId'>
  directory: string
}

/** Never follow a replacement home or use a linked project's launch directory as a trust key. */
async function ownedHome(bot: HomeBot, root: string, launch?: HomeLaunch): Promise<string | null> {
  if (
    bot.hostId !== LOCAL_EXECUTION_HOST_ID ||
    !isAbsolute(root) ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(bot.folder)
  ) {
    return null
  }
  const home = botHomeFolder(bot, root)
  if (launch) {
    const { record, directory } = launch
    if (
      restrictedSession(record.sessionId) ||
      record.provider !== bot.agent ||
      !isNativeLocalLocation(record.location) ||
      record.location.workspaceKind !== 'folder' ||
      record.location.workspaceId !== folderWorkspaceKey(bot.folderWorkspaceId) ||
      !isAbsolute(directory) ||
      relative(home, directory) !== ''
    ) {
      return null
    }
  }
  const metadata = join(home, 'bot.json')
  const [parent, folder, file] = await Promise.all([lstat(root), lstat(home), lstat(metadata)])
  if (!parent.isDirectory() || !folder.isDirectory() || !file.isFile() || file.nlink !== 1) {
    return null
  }
  if ((await botHomeOwner(localBotHomeFilesystem, home)) !== bot.id) {
    return null
  }
  const expected = join(await realpath(dirname(root)), basename(root), bot.folder)
  return relative(expected, await realpath(home)) === '' ? expected : null
}

/** The selected agent may trust its own Orca-created home independently of project pre-trust. */
export async function trustBotHome(
  bot: HomeBot,
  root: string,
  resolveEnvironment: () => Promise<Record<string, string> | null>,
  launch?: HomeLaunch
): Promise<void> {
  const preset = TUI_AGENT_CONFIG[bot.agent].preflightTrust
  if (!preset) {
    return
  }
  try {
    const env = await resolveEnvironment()
    if (!env || (preset === 'codex' && !isAbsolute(env.CODEX_HOME ?? ''))) {
      return
    }
    const home = await ownedHome(bot, root, launch)
    if (!home) {
      return
    }
    await applyAgentWorkspaceTrust(preset, home, {
      env,
      envIsComplete: true,
      exactFolderOnly: true,
      claudeAuth: null,
      codexHome: env.CODEX_HOME,
      connectionId: null,
      wslDistro: null
    })
  } catch (error) {
    // Keep the new bot and its draft. A later launch can retry after account setup or a disk error.
    console.warn('[bots] could not prepare home trust', bot.id, error)
  }
}
