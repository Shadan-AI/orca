import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { agentSessionSignInDisplayCommand } from '../../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { tuiAgentDisplayName } from '../../../shared/agent-launch/catalog/tui-agent-display-names'
import { isAgentCliUpdateAgent } from '../../../shared/agent-launch/installation/agent-cli-update'
import { isTuiAgentEnabled } from '../../../shared/agent-launch/catalog/tui-agent-selection'
import { detectInstalledAgentsWithShellPathHydration } from '../../preflight/installed-agent-detection'
import {
  isManagedAgentCli,
  MANAGED_AGENT_CLI_IDS
} from '../../managed-agent-cli/managed-agent-cli-registry'
import { invalidateClaudeCliVersions } from '../../claude/cli-capabilities/claude-hook-event-versions'
import { getActiveAgentCliPolicy } from '../../orca-profiles/cloud-auth/active-team-capabilities'
import { effectiveAgentCliUpdateMode } from '../../../shared/updater/agent-cli-update-mode'
import { supportsManagedAgent } from '../../bots/managed/managed-roster'
import {
  forgetInstalledVersion,
  installedVersion
} from '../../agent-cli-update/agent-cli-installed-version'
import { findOwnAgentCli } from '../../agent-cli-update/agent-cli-own-install'
import {
  checkAgentCliUpdates,
  runAgentCliUpdate
} from '../../agent-cli-update/agent-cli-update-service'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { selectedInstallation } from '../../runtime/rpc/methods/host-management/managed-runtime-install'

const request = lazyZodSchema(() =>
  z.union([
    z.object({ action: z.literal('list') }).strict(),
    z.object({ action: z.literal('check'), agent: z.string().min(1).max(50).optional() }).strict(),
    z.object({ action: z.enum(['install', 'update']), agent: z.string().max(50) }).strict()
  ])
)

async function inventory(runtime: OrcaRuntimeService, check: boolean, target?: string) {
  const settings = runtime.requireStore().getSettings()
  const found = await detectInstalledAgentsWithShellPathHydration(undefined, {
    agentCmdOverrides: settings.agentCmdOverrides,
    disabledTuiAgents: settings.disabledTuiAgents
  })
  const available = MANAGED_AGENT_CLI_IDS.filter((id) =>
    isTuiAgentEnabled(id, settings.disabledTuiAgents)
  )
  const requested = target ? found.filter((id) => id === target) : found
  if (check) {
    if (!target || target === 'claude') {
      invalidateClaudeCliVersions()
    }
    await Promise.all(
      requested.filter(isAgentCliUpdateAgent).map(async (id) => {
        const cli = await findOwnAgentCli(id, settings)
        if (cli) {
          forgetInstalledVersion(cli)
        }
      })
    )
  }
  const checks = check ? await checkAgentCliUpdates(settings, requested) : undefined
  const policy = getActiveAgentCliPolicy()
  const disabled = effectiveAgentCliUpdateMode(settings, policy) === 'off'
  return Promise.all(
    [...new Set([...found, ...available])].map(async (agent) => {
      const checking = check && (!target || target === agent)
      const state = isManagedAgentCli(agent)
        ? await selectedInstallation(agent, runtime, 'cli').status(checking)
        : undefined
      const managed = state?.source === 'managed'
      const installed = found.includes(agent) || managed
      const cli =
        !managed && installed && isAgentCliUpdateAgent(agent)
          ? await findOwnAgentCli(agent, settings)
          : null
      const version = managed
        ? state.installedVersion
        : cli && isAgentCliUpdateAgent(agent)
          ? await installedVersion(agent, cli)
          : null
      const update = checks?.updates.find((item) => item.agent === agent)
      const newer =
        managed && !state.installedCurrent && !state.updatesAutomatically && state.available
      const action =
        !installed && state?.available && !state.source
          ? 'install'
          : newer || update?.runnable
            ? 'update'
            : undefined
      const current = managed
        ? checking && state.installedCurrent
        : isAgentCliUpdateAgent(agent) && checks?.current.includes(agent)
      let checkIssue: string | undefined
      if (installed && checking && !current && !action && !update && !state?.updatesAutomatically) {
        if (!managed && !isAgentCliUpdateAgent(agent)) {
          checkIssue = 'unsupported'
        } else if (!managed && disabled) {
          checkIssue = policy === 'member' ? 'disabled' : 'policy'
        } else if (!managed && !cli) {
          checkIssue = 'custom'
        } else if (!version) {
          checkIssue = 'version'
        } else {
          checkIssue = 'release'
        }
      }
      return {
        agent,
        singleCheck: true,
        checkIssue,
        name: tuiAgentDisplayName(agent) ?? agent,
        installed,
        active: installed && (await supportsManagedAgent(agent)),
        managed,
        version,
        path: cli?.realPath,
        login: installed ? agentSessionSignInDisplayCommand(agent, { remote: false }) : null,
        manual: update && !update.runnable ? update.command : null,
        latest: newer ? state.version : update?.latestVersion,
        action,
        current,
        automatic: managed && !!state.updatesAutomatically
      }
    })
  )
}

let changing = false
export async function localAgents(runtime: OrcaRuntimeService, data: unknown) {
  const input = request.parse(data)
  if (input.action === 'list' || input.action === 'check') {
    return inventory(
      runtime,
      input.action === 'check',
      input.action === 'check' ? input.agent : undefined
    )
  }
  if (changing) {
    throw new Error('AGENTS_BUSY')
  }
  changing = true
  try {
    const { agent, action } = input
    const row = (await inventory(runtime, action === 'update', agent)).find(
      (item) => item.agent === agent
    )
    if (!row || row.action !== action) {
      throw new Error('AGENT_CHANGED')
    }
    if (action === 'update' && !row.managed && isAgentCliUpdateAgent(agent)) {
      const result = await runAgentCliUpdate(agent, runtime.requireStore().getSettings())
      if (!result.ok) {
        // Return bounded diagnostics, never raw updater output or local credentials.
        if (/EACCES|EPERM|permission denied|access is denied/i.test(result.output)) {
          throw new Error('AGENT_UPDATE_PERMISSION')
        }
        if (/ENOSPC|no space left/i.test(result.output)) {
          throw new Error('AGENT_UPDATE_SPACE')
        }
        if (/EAI_AGAIN|ECONN|ENOTFOUND|ETIMEDOUT|network error|fetch failed/i.test(result.output)) {
          throw new Error('AGENT_UPDATE_NETWORK')
        }
        if (/update deferred|EBUSY|file is being used/i.test(result.output)) {
          throw new Error('AGENTS_BUSY')
        }
        throw new Error('AGENT_UPDATE_FAILED')
      }
    } else {
      if (!isManagedAgentCli(agent)) {
        throw new Error('AGENT_UNAVAILABLE')
      }
      const installation = selectedInstallation(agent, runtime, 'cli')
      const op = installation.install()
      const deadline = Date.now() + 3 * 60 * 60_000 + 60_000
      for (;;) {
        if (Date.now() >= deadline) {
          throw new Error('AGENT_RESULT_UNKNOWN')
        }
        const { operation } = await installation.status(false)
        if (!operation || operation.id !== op.id) {
          throw new Error('AGENT_CHANGED')
        }
        if (operation.phase === 'succeeded') {
          break
        }
        if (operation.phase === 'failed' || operation.phase === 'cancelled') {
          throw new Error('AGENT_INSTALL_FAILED')
        }
        await delay(500)
      }
    }
    return await inventory(runtime, true, agent)
  } finally {
    changing = false
  }
}
