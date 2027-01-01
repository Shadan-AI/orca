import { superviseWorkbenchWorld } from '../../bots/managed/workbench-world'
import { actsForOwner } from '../../../shared/bots/bot-acts-for'
import { randomUUID } from 'node:crypto'
import { bindTerminalGateway } from '../../managed-agent-cli/terminal-gateway'
import { BuildAccess } from '../../bots/managed/managed-build'
import { DocumentAccess } from '../../bots/managed/managed-workspace'
import { ManagedBotHost, type ManagedCheck } from '../../bots/managed/managed-bot-host'
import { superviseModelGateway } from '../../bots/managed/model-gateway'
import { superviseManagedSessions } from '../../bots/managed/managed-session'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getCanonicalUserDataPath } from '../../persistence/loading-store/user-data-path'
import { getPublishedHostDescriptor } from '../../runtime/hosts/platform-probe/host-descriptor'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { orcadSupervisorOwnsLifetime } from '../host-lifecycle/orcad-supervisor-channel'
import type { OrcadOptions } from './orcad-start-contract'

type Wire = { id: string; type: string; data: unknown }
type Decision = { allowed: boolean; result?: unknown }
function allowed(data: unknown): data is Decision {
  return (
    !!data && typeof data === 'object' && 'allowed' in data && typeof data.allowed === 'boolean'
  )
}

export async function bindManagedBots(runtime: OrcaRuntimeService, options: OrcadOptions) {
  if (
    !orcadSupervisorOwnsLifetime() ||
    !process.connected ||
    !process.send ||
    options.bind !== '127.0.0.1' ||
    !options.refusePublic ||
    !options.noPairing ||
    options.pairingAddress
  ) {
    throw new Error('Managed chats require a private supervised server')
  }
  const builds = BuildAccess.create(
    process.env.ORCA_SUPERVISED_BUILD,
    process.env.ORCA_SUPERVISED_BUILD_NETWORK === '1'
  )
  delete process.env.ORCA_SUPERVISED_BUILD
  delete process.env.ORCA_SUPERVISED_BUILD_NETWORK
  const documents = DocumentAccess.create(process.env.ORCA_SUPERVISED_READ_ROOTS)
  delete process.env.ORCA_SUPERVISED_READ_ROOTS
  const path = getCanonicalUserDataPath()
  const descriptor = getPublishedHostDescriptor(runtime.getRuntimeId())
  if (!descriptor) {
    throw new Error('Unverifiable installation')
  }
  const store = await runtime.openManagedBindings(path)
  const pending = new Map<string, (decision: Decision) => void>()
  const check: ManagedCheck = async (data) => {
    if (!process.connected || pending.size >= 128) {
      return { allowed: false }
    }
    return new Promise<Decision>((resolve) => {
      const id = randomUUID()
      const finish = (decision: Decision) => {
        clearTimeout(timer)
        pending.delete(id)
        resolve(decision)
      }
      const timer = setTimeout(
        () => finish({ allowed: false }),
        data.action === 'tool' ? 120000 : data.action === 'gateway' ? 45000 : 12000
      )
      pending.set(id, finish)
      process.send?.({ type: 'local-bot.check', id, data }, (error: Error | null) => {
        if (error) {
          finish({ allowed: false })
        }
      })
    })
  }
  const host = new ManagedBotHost(
    runtime,
    descriptor.installationId,
    store,
    check,
    descriptor.machineBinding,
    await documents,
    await builds
  )
  const release = superviseManagedSessions(host)
  const releaseGateway =
    process.env.ORCA_MANAGED_GATEWAY_IPC === '1'
      ? superviseModelGateway({ hostId: descriptor.installationId, check, store })
      : undefined
  const stopTerminal = releaseGateway
    ? await bindTerminalGateway(path, (...args) => runtime.claimTerminalModelSwitch(...args))
    : undefined
  delete process.env.ORCA_MANAGED_GATEWAY_IPC
  const receive = (message: Wire) => {
    if (!message || typeof message.id !== 'string' || !/^[a-f0-9-]{36}$/.test(message.id)) {
      return
    }
    const { id, type, data } = message
    if (type === 'local-bot.decision') {
      pending.get(id)?.(allowed(data) ? data : { allowed: false })
    } else if (
      type === 'local-bot.activity' ||
      type === 'local-bot.request' ||
      type === 'local-agents.request'
    ) {
      const reply = (response: { data: unknown } | { error: string }) => {
        if (process.connected) {
          process.send?.({ type: 'local-bot.reply', id, ...response }, () => {})
        }
      }
      // This is a separate parent-only message. Requests forwarded from the
      // network always go through the validated managed Bot request schema.
      const action =
        type === 'local-bot.activity'
          ? host.activity.inspect(
              async (confirm) => {
                const sessions = getStructuredAgentSessionHost()
                const result = sessions
                  ? await sessions.localActivity(confirm)
                  : { active: 0, changing: false }
                return {
                  active: result.active,
                  changing: result.changing || sessions !== getStructuredAgentSessionHost()
                }
              },
              typeof data === 'number' ? data : undefined
            )
          : type === 'local-agents.request'
            ? import('./orcad-local-agents').then(({ localAgents }) => localAgents(runtime, data))
            : host.execute(data)
      void action.then(
        (result) => reply({ data: result }),
        (error: unknown) => {
          const code =
            error instanceof Error && /^[A-Z_]{3,64}$/.test(error.message)
              ? error.message
              : 'HOST_UNAVAILABLE'
          reply({ error: code })
        }
      )
    }
  }
  const stopWorld = superviseWorkbenchWorld({
    hostId: descriptor.installationId,
    check,
    privateSession(sessionId) {
      const audience = runtime.getOrchestrationDb().getBotConversationActsFor(sessionId)
      return !audience || (!audience.listHolder && actsForOwner(audience.actsFor))
    }
  })
  process.on('message', receive)
  return () => {
    process.off('message', receive)
    stopWorld()
    stopTerminal?.()
    releaseGateway?.()
    release()
    for (const finish of pending.values()) {
      finish({ allowed: false })
    }
  }
}
