import { terminalBin, terminalPrograms } from '../../../managed-agent-cli/terminal-bin'
import { gatewayAgent } from '../../../bots/managed/model-gateway'
import { terminalModel } from '../../../bots/managed/terminal-model-argument'
import { agentLaunchQuotingShell } from '../../../../shared/agent-launch/startup/agent-launch-runtime'
import {
  quoteStartupArg,
  resolveStartupShell,
  tokenizeStartupCommand
} from '../../../../shared/agent-launch/startup/tui-agent-startup-shell'
import { SETUP_AGENT_SEQUENCE_STARTUP_COMMAND_ENV } from '../../../../shared/agent-launch/startup/setup-agent-sequencing'
import { claudeToolSearchEnv } from '../../../claude/structured/launch/claude-managed-account-env'
import { prepareGatewayTerminal, terminalExecutable } from '../../../bots/managed/gateway-launch'
import { mergeTerminalEnvDeletionKeys } from './runtime-agent-launch-resolution'
import type { TerminalCreateOptions } from './terminal-create-options'
import type { terminalCreateTeamAllocation } from './terminal-create-team-allocation'

type Teams = Awaited<ReturnType<ReturnType<typeof terminalCreateTeamAllocation>['prepare']>>

// Only the provider spawn can receive secrets. Keep them out of launch plans, team setup,
// layout records, saved commands and replies to the window. Never mint a key for adoption.
export async function terminalChildInputs(
  options: TerminalCreateOptions,
  remote: boolean,
  { plan, sequencedStartupCommand }: Teams,
  env: Record<string, string>,
  ticket?: string
) {
  const child = {
    launchAgent: options.launchAgent,
    command: sequencedStartupCommand ?? plan?.command ?? options.command,
    env,
    envToDelete: mergeTerminalEnvDeletionKeys(options.envToDelete, plan?.envToDelete)
  }
  const shell = options.launchRuntime
    ? agentLaunchQuotingShell(options.launchRuntime)
    : resolveStartupShell(process.platform)
  const bin = ticket && terminalBin()
  const prepared = bin
    ? child
    : await prepareGatewayTerminal(child, shell, remote, !!options.holder)
  if (bin && ticket) {
    prepared.env = {
      ...env,
      ...terminalPrograms(),
      ORCA_TERMINAL_ROUTE: ticket,
      ORCA_TERMINAL_BIN: bin.bin
    }
    if (child.command && gatewayAgent(child.launchAgent)) {
      const { program, span } = terminalExecutable(child.command, shell, child.launchAgent)
      if (program !== child.launchAgent) {
        const prefix = [process.execPath, bin.launcher, child.launchAgent]
          .map((v) => quoteStartupArg(v, shell))
          .join(' ')
        prepared.command = `${(shell === 'powershell' ? '& ' : '') + prefix} ${child.command.slice(
          span.start
        )}`
      }
    }
  }
  if (child.launchAgent === 'claude' && !remote && !options.holder && child.command) {
    const parsed = tokenizeStartupCommand(child.command, shell)
    if (parsed.ok) {
      prepared.env = await claudeToolSearchEnv(
        prepared.env,
        terminalModel(parsed.tokens.slice(1), 'claude'),
        prepared.envToDelete
      )
    }
  }
  return {
    viaGateway: prepared !== child || (!!bin && gatewayAgent(child.launchAgent)),
    inputs: {
      command: sequencedStartupCommand ? options.command : prepared.command,
      env:
        sequencedStartupCommand && prepared.command
          ? { ...prepared.env, [SETUP_AGENT_SEQUENCE_STARTUP_COMMAND_ENV]: prepared.command }
          : prepared.env,
      envToDelete: prepared.envToDelete
    }
  }
}
