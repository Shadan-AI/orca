import { gatewayCatalog } from '../../../../../bots/managed/model-gateway'
import { isManagedSession } from '../../../../../../shared/bots/managed-session-identity'
import { seededPermissionMode } from '../../../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../../../shared/agent-launch/permissions/agent-chat-permission-mode-option-id'

export async function sessionLaunchOptions(
  args: {
    agent: string
    options?: Readonly<Record<string, string>>
    optionsMode?: 'replace-model-selection'
    forkFrom?: unknown
    resumeFrom?: unknown
  },
  inherited: Readonly<Record<string, string>> | undefined,
  atRest: boolean,
  replay: boolean,
  sessionId: string
) {
  const overlays = atRest
    ? args.optionsMode !== 'replace-model-selection'
    : Object.keys(args.options ?? {}).every((id) => id === AGENT_CHAT_PERMISSION_MODE_OPTION_ID)
  let picked = args.options
    ? overlays
      ? { ...inherited, ...args.options }
      : { ...seededPermissionMode(inherited), ...args.options }
    : inherited
  // Only replace inherited CLI defaults. Explicit models, managed bindings, forks and
  // resumed conversations retain their own identity and the launch-time check.
  if (
    !replay &&
    !args.options?.model &&
    !args.forkFrom &&
    !args.resumeFrom &&
    !isManagedSession(sessionId)
  ) {
    const catalog = await gatewayCatalog(args.agent, sessionId)
    if (catalog) {
      picked = { ...seededPermissionMode(inherited), ...args.options, model: catalog[0]!.id }
    }
  }
  return picked
}
