import { compareAppVersions } from '../../../shared/app-lifecycle/identity/app-version'
import { probeRecentClaudeCliVersion } from '../../claude/cli-capabilities/claude-hook-event-versions'
import { resolveClaudeCommandAsync } from '../../codex-cli/command'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { teamSharingOn } from '../team-share/team-sharing-switch'
import { managedWorkBuddyCli } from '../../codebuddy/managed-workbuddy'
import { gatewaySupervised } from './model-gateway'
import { managedLaunchDigest } from './managed-models'
import type { DocumentAccess } from './managed-workspace'
import type { BuildAccess } from './managed-build'

// Each provider is enabled only on a host explicitly configured for its
// supervised launch. Team sharing needs its own provider isolation proof.
export async function supportsManagedAgent(agent: string, guest?: string) {
  if (agent === 'codex') {
    return true
  }
  if (guest) {
    return false
  }
  if (agent === 'cursor') {
    return true // Owner jobsite only. No restricted or delegated ACP launch.
  }
  if (agent === 'codebuddy') {
    return !!(await managedWorkBuddyCli())
  }
  if (agent !== 'claude' || process.env.ORCA_SUPERVISED_CLAUDE !== '1') {
    return false
  }
  if (process.platform !== 'win32') {
    return true
  }
  // Windows 2.1.96 can echo the opening prompt as a steer after output starts.
  // Its completed turn then has no provable link to the managed operation.
  try {
    const version = await probeRecentClaudeCliVersion(await resolveClaudeCommandAsync())
    return version !== null && compareAppVersions(version, '2.1.96') > 0
  } catch {
    return false
  }
}
export async function managedRoster(
  runtime: OrcaRuntimeService,
  hostId: string,
  documents: DocumentAccess,
  builds: BuildAccess,
  accountId?: string,
  machineBinding?: string
) {
  runtime.bots.assertEnabled()
  const roster = runtime.bots.list()
  const agents = [...new Set(roster.map((bot) => bot.agent))]
  const available = new Set(
    await Promise.all(
      agents.map(async (agent) => ((await supportsManagedAgent(agent, accountId)) ? agent : null))
    )
  )
  const bots = roster.flatMap((bot) => {
    const { id, name, agent, launch, shares } = bot
    const share =
      accountId && teamSharingOn()
        ? shares?.find(
            (s) =>
              s.kind === 'account' && s.accountId === accountId && s.acceptedAt && !s.declinedAt
          )
        : undefined
    if (accountId && !share) {
      return []
    }
    return [
      {
        botId: id,
        ...(!accountId && bot.cognitonCompanion ? { companionKey: bot.cognitonCompanion } : {}),
        name,
        agent,
        model: launch?.model,
        profile: managedLaunchDigest(bot),
        shareId: share?.shareId,
        capabilities: available.has(agent)
          ? [
              'native',
              ...(agent === 'cursor'
                ? ['owner-native/v1', 'owner-project-only/v1']
                : !accountId
                  ? ['world-database/v1', 'owner-native/v1']
                  : []),
              ...(!accountId && agent === 'codex' ? ['model-catalog', 'model-choice/v2'] : []),
              'admission',
              'receipt',
              'stop',
              'dynamic-tools',
              'bot-turn-tools/v2',
              'bot-turn-receipt/v2',
              ...(!accountId && agent !== 'cursor' && documents.enabled
                ? ['documents-read-only']
                : []),
              ...(!accountId && agent !== 'cursor' && builds.capability ? [builds.capability] : [])
            ]
          : []
      }
    ]
  })
  return {
    protocol: 'cogniton-bot/v2',
    ...(!accountId ? { companionProtocol: 1, botDatabaseProtocol: 1, dispatchProtocol: 1 } : {}),
    modelGateway: gatewaySupervised() ? 1 : undefined,
    hostId,
    machineBinding,
    generation: runtime.getRuntimeId(),
    bots
  }
}
