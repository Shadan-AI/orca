import { databaseCommand } from './managed-database'
import { ensureCompanion } from './managed-companion'
import { managedRoster, supportsManagedAgent } from './managed-roster'
import { botAccountShare } from '../../../shared/bots/bot-team-shares'
import { teamSharingOn } from '../team-share/team-sharing-switch'
import { botHomeActsFor, botHomeOpenable } from '../../../shared/bots/bot-home-of'
import { structuredAgentSessionPayloadFingerprint } from '../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { sendAgentTurn } from '../../runtime/orchestration/turn-delivery/send-agent-turn'
import { chatFilesAvailable, managedMessage } from './managed-attachments'
import { requireStructuredHost, startBotSession } from '../bot-chat-session'
import { botOfSession } from '../bot-session-tabs'
import { showBotSessionTab } from '../bot-session-tab-show'
import { managedReceipt } from './managed-receipt'
import {
  digest,
  type Binding,
  type ManagedSend,
  type ManagedBindingStore
} from './managed-binding-store'
import { type DocumentAccess, ensureDocumentRoot } from './managed-workspace'
import type { BuildAccess } from './managed-build'
import {
  admittedOptions,
  managedModels,
  managedLaunchDigest,
  checkedLaunch,
  frozenOptions,
  sameLaunch
} from './managed-models'
import { checkResourceScope, managedBotRequest } from './managed-bot-request'

const person = (accountId?: string) => (accountId ? { accountId } : ('owner' as const))
const locks = new Map<string, Promise<void>>()

export class ManagedBotCommands {
  constructor(
    private runtime: OrcaRuntimeService,
    private hostId: string,
    private store: ManagedBindingStore,
    private documents: DocumentAccess,
    private builds: BuildAccess,
    private machineBinding?: string
  ) {}

  bot(input: Pick<Binding, 'hostId' | 'botId' | 'accountId' | 'shareId'>) {
    this.runtime.bots.assertEnabled()
    const bot = this.runtime.bots.list().find((b) => b.id === input.botId)
    if (input.hostId !== this.hostId || !bot || !botHomeOpenable(bot, person(input.accountId))) {
      throw new Error('BOT_FORBIDDEN')
    }
    if (input.accountId) {
      const share = input.shareId && botAccountShare(bot.shares, input.shareId, input.accountId)
      if (!teamSharingOn() || !share || !share.acceptedAt) {
        throw new Error('BOT_FORBIDDEN')
      }
    } else if (input.shareId) {
      throw new Error('BOT_FORBIDDEN')
    }
    return bot
  }

  ownerNative(sessionId: string) {
    const b = this.store.launchBinding(sessionId)
    if (!b?.ownerNative || b.accountId || b.shareId || !b.profile || b.purpose !== 'project') {
      return false
    }
    const bot = this.runtime.bots.list().find((item) => item.id === b.botId)
    return b.hostId === this.hostId && !!bot && sameLaunch(bot, b)
  }

  async configured(binding: Omit<Binding, 'sessionId'>) {
    const selected = await checkedLaunch(this.runtime, this.bot(binding), binding)
    if (!sameLaunch(this.bot(binding), binding)) {
      throw new Error('AGENT_CHANGED')
    }
    return selected
  }

  async admission(binding: Binding, row: ManagedSend, sent?: { model?: string; effort?: string }) {
    try {
      const { host } = await this.resolve(binding, false)
      await this.configured(binding)
      const record = host.deps.store.requireWritableRecord(binding.sessionId)
      return { host, options: admittedOptions(binding, record.options, sent) }
    } catch (error) {
      const change =
        error instanceof Error &&
        [
          'AGENT_CHANGED',
          'MODEL_CHANGED',
          'MODEL_LIST_UNAVAILABLE',
          'MODEL_LIST_UNVERIFIED'
        ].includes(error.message)
      await this.store.advance(row, 'denied', change ? { reason: 'MODEL_CHANGED' } : {})
      return undefined
    }
  }

  async resolve(binding: Binding, write = true) {
    const host = await requireStructuredHost(this.runtime)
    const bot = this.bot(binding)
    const record = host.deps.store.getConversation(binding.sessionId)
    if (
      !record ||
      botOfSession(this.runtime.bots, binding.sessionId, host)?.id !== bot.id ||
      (write && !sameLaunch(bot, binding)) ||
      record.provider !== binding.agent
    ) {
      throw new Error('NEW_SESSION_REQUIRED')
    }
    return { host, bot }
  }

  async execute(command: unknown) {
    const parsed = managedBotRequest.safeParse(command)
    if (!parsed.success) {
      throw new Error('BAD_BOT_REQUEST')
    }
    const input = parsed.data
    if (input.action === 'list') {
      return managedRoster(
        this.runtime,
        this.hostId,
        this.documents,
        this.builds,
        input.accountId,
        this.machineBinding
      )
    }
    if (input.action === 'companion') {
      return ensureCompanion(this.runtime, this.hostId, input)
    }
    const bot = this.bot(input)
    if (input.action === 'database') {
      if (
        bot.agent === 'cursor' ||
        managedLaunchDigest(bot) !== input.profile ||
        !(await supportsManagedAgent(bot.agent))
      ) {
        throw new Error('AGENT_CHANGED')
      }
      const result = await databaseCommand(this.runtime, input)
      if (managedLaunchDigest(this.bot(input)) !== input.profile) {
        throw new Error('AGENT_CHANGED')
      }
      return result
    }
    if (input.action === 'catalog') {
      return managedModels(this.runtime, bot, input.local)
    }
    if (input.action === 'open') {
      const { action: _action, title, documents, build, ...selection } = input
      checkResourceScope(input)
      const identity = {
        ...selection,
        ...(build ? { build: await this.builds.bind(build) } : {}),
        ...(documents ? { documents: await this.documents.require(documents.path) } : {})
      }
      if (!(await supportsManagedAgent(identity.agent, identity.accountId))) {
        throw new Error('AGENT_UNAVAILABLE')
      }
      if (!sameLaunch(bot, identity)) {
        throw new Error('AGENT_CHANGED')
      }
      return runKeyedSerializedOperation(locks, input.bindingId, async () => {
        const selected = await this.configured(identity)
        const { binding, fresh } = await this.store.reserve(identity)
        if (fresh) {
          await this.store.creating(binding, () =>
            startBotSession(this.runtime, selected, {
              sessionId: binding.sessionId,
              actsFor: { actsFor: botHomeActsFor(bot, person(binding.accountId)) },
              userConversationName: title
            })
          )
        }
        await this.resolve(binding)
        await this.store.confirm(binding.sessionId)
        return this.location(binding, false)
      })
    }
    const binding = this.store.lookup(input.sessionId)
    if (
      binding.bindingId !== input.bindingId ||
      binding.hostId !== input.hostId ||
      binding.botId !== input.botId ||
      binding.scope !== input.scope ||
      binding.accountId !== input.accountId ||
      binding.shareId !== input.shareId
    ) {
      throw new Error('BINDING_CONFLICT')
    }
    if (input.action === 'locate' || input.action === 'inspect') {
      return this.location(binding, input.action === 'locate')
    }
    const { host } = await this.resolve(binding, input.action === 'send')
    if (
      input.action === 'send' &&
      !(await supportsManagedAgent(binding.agent, binding.accountId))
    ) {
      throw new Error('AGENT_UNAVAILABLE')
    }
    if (input.action === 'send' && binding.build) {
      await this.builds.require(binding.build)
    }
    if (input.action === 'send' && binding.documents) {
      await ensureDocumentRoot(binding.documents)
      await this.documents.require(binding.documents.path)
    }
    const { sessionId, operationId } = input
    if (input.action === 'send') {
      const callerKey = `cogniton:${input.scope}`
      const body = await managedMessage(sessionId, callerKey, input.text, input.files)
      const fresh = await this.store.record({
        sessionId,
        operationId,
        fingerprint: digest(input),
        source: 'control',
        state: 'registered',
        bodyHash: agentSessionSendBodyFingerprint(sessionId, body)
      })
      if (fresh) {
        const reply = await sendAgentTurn({
          kind: 'structured-session',
          sessionId,
          host,
          callerKey,
          turn: {
            operationId,
            expectedRuntimeFence: input.fence,
            body,
            delivery: 'queue',
            options: frozenOptions(binding),
            personsMessage: true
          },
          admissionOnly: true
        })
        if (reply.kind === 'refused') {
          const row = await this.store.operation(operationId)
          if (row?.state === 'registered') {
            await this.store.advance(row, 'denied')
          }
          return { sessionId, operationId, dispatch: 'refused', reason: reply.refusal.code }
        }
      }
    }
    const row = await this.store.operation(operationId)
    if (!row || row.sessionId !== sessionId) {
      throw new Error('OPERATION_UNKNOWN')
    }
    const currentReceipt = async () => ({
      ...(await managedReceipt(host, row, this.store)),
      ...(binding.build ? { builds: await this.store.builds(operationId) } : {})
    })
    const receipt = await currentReceipt()
    if (
      input.action !== 'stop' ||
      !('turnId' in receipt) ||
      receipt.turnId !== input.turnId ||
      receipt.fence !== input.fence ||
      receipt.lifecycle !== 'running'
    ) {
      return receipt
    }
    const result = await host.cancel(
      { callerKey: `cogniton:${input.scope}` },
      {
        envelope: {
          sessionId,
          clientOperationId: input.stopId,
          expectedRuntimeFence: input.fence,
          payloadFingerprint: structuredAgentSessionPayloadFingerprint({
            method: 'agentSession.cancel',
            sessionId,
            fields: { turnId: input.turnId }
          })
        },
        turnId: input.turnId
      }
    )
    return { ...(await currentReceipt()), stopping: result.ok && result.value.cancelled }
  }

  private async location(binding: Binding, show: boolean) {
    const { host, bot } = await this.resolve(binding)
    const { sessionId } = binding
    if (!this.store.canContinue(sessionId)) {
      throw new Error('NEW_SESSION_REQUIRED')
    }
    if (show && !binding.accountId) {
      await showBotSessionTab(this.runtime, bot, sessionId, { activate: true })
    }
    const record = host.deps.store.requireWritableRecord(sessionId)
    return {
      bindingId: binding.bindingId,
      hostId: this.hostId,
      botId: bot.id,
      sessionId,
      rootId: sessionId,
      workspaceId: record.location.workspaceId,
      agent: record.provider,
      chatFiles: chatFilesAvailable(),
      fence: record.lease.runtimeFence
    }
  }
}
