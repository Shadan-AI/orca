import { isManagedSession, ownerNative } from '../../bots/managed/managed-session'
import { managedWorkBuddyCli } from '../../codebuddy/managed-workbuddy'
import {
  antigravityChatAuthEnvironment,
  launchAntigravityChatAuth
} from '../../antigravity/antigravity-chat-auth-environment'
import { acpSpecRelays } from '../process/acp-relay-work-markers'
import type { AgentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type * as contract from './acp-launch-contract'
import { acpLaunchSpecForAccount, resolveAcpLaunchCommandAsync } from './acp-launch-command'
import { keptRunningProviderRelayPid } from '../../provider-relay/app-provider-relays'
import {
  overlayEnvironmentVariables,
  overlayLaunchEnvironment
} from '../../../shared/shell/launch/environment-overlay'

import {
  assertStructuredAgentResolutionCurrent,
  resolveAgainAfterRefreshOnMissingProgram,
  type StructuredAgentCommand
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
import type { AcpLaunchInvocation, AcpLaunchInvocationDeps } from './acp-launch-invocation'

/** Resolve chats and probes consistently; optionally refresh once after a missing-program lookup. */
export function resolveAcpLaunchInvocation(
  spec: contract.AcpLaunchSpec,
  accountHome: AgentSessionAccountHome,
  deps: AcpLaunchInvocationDeps
): Promise<AcpLaunchInvocation> {
  return resolveAgainAfterRefreshOnMissingProgram(
    () => readAcpLaunchInvocation(spec, accountHome, deps),
    deps.refreshEnvironmentAfterMiss,
    { env: ({ env }) => env, cwd: deps.resolveWorkingDirectory },
    deps.operation
  )
}

async function readAcpLaunchInvocation(
  agentSpec: contract.AcpLaunchSpec,
  accountHome: AgentSessionAccountHome,
  deps: AcpLaunchInvocationDeps
): Promise<AcpLaunchInvocation> {
  const baseSpec = acpLaunchSpecForAccount(agentSpec, accountHome)
  assertStructuredAgentResolutionCurrent(deps.operation)
  const base = await deps.resolveEnvironment()
  assertStructuredAgentResolutionCurrent(deps.operation)
  const env: Record<string, string> = baseSpec.account.environment(
    accountHome,
    overlayEnvironmentVariables(base, deps.resolveLaunchEnv?.(baseSpec.agent), process.platform)
  )
  const commandSettings = deps.resolveCommandSettings?.()
  const auth = launchAntigravityChatAuth(baseSpec, commandSettings?.antigravityChatAuth)
  const spec = baseSpec.dialectForAuth
    ? { ...baseSpec, dialect: baseSpec.dialectForAuth(auth) }
    : baseSpec
  const scrubbed = spec.scrubEnvironment?.(env, deps.inheritedEnv ?? process.env, auth) ?? []
  const authEnv = auth ? await antigravityChatAuthEnvironment(auth, env) : undefined
  if (auth) {
    assertStructuredAgentResolutionCurrent(deps.operation)
  }
  const resolved = overlayLaunchEnvironment(
    { env, envToDelete: scrubbed },
    process.platform,
    authEnv,
    spec.env
  )
  const kept =
    deps.chat !== undefined &&
    acpSpecRelays(spec) &&
    keptRunningProviderRelayPid(deps.chat) !== null
  if (
    deps.chat &&
    isManagedSession(deps.chat) &&
    !(spec.agent === 'cursor' && ownerNative(deps.chat))
  ) {
    const cli = await managedWorkBuddyCli()
    assertStructuredAgentResolutionCurrent(deps.operation)
    if (spec.agent !== 'codebuddy' || !cli) {
      throw new Error('AGENT_UNAVAILABLE')
    }
    return { command: process.execPath, prefixArgs: [cli], ...resolved, spec }
  }
  let invocation: StructuredAgentCommand & { version?: string; kept?: contract.AcpKeptLaunch }
  try {
    const resolve = deps.resolveCommand
    invocation = {
      ...(await resolveAcpLaunchCommandAsync(spec, resolved.env, {
        ...deps,
        commandSettings,
        resolveCommand: resolve ? async (command, options) => resolve(command, options) : undefined
      })),
      ...(kept ? { kept: 'running' } : {})
    }
  } catch (error) {
    if (!kept) {
      throw error
    }
    invocation = { command: spec.command, prefixArgs: [], kept: 'only' }
  }
  assertStructuredAgentResolutionCurrent(deps.operation)
  return { ...invocation, ...resolved, spec, ...(auth ? { antigravityChatAuth: auth } : {}) }
}
