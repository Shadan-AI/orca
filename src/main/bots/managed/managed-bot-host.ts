import { databaseOwner } from './native-database'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { messageWords } from '../../../shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { checkManagedQueue, checkManagedCancellation } from './managed-queue'
import { digest, type Binding, type ManagedBindingStore } from './managed-binding-store'
import type { ManagedSessionSupervisor } from './managed-session'
import { DocumentAccess, ensureDocumentRoot } from './managed-workspace'
import { BuildAccess } from './managed-build'
import { managedToolCall } from './managed-tool-call'
import { admittedOptions, checkedComposerInput, sameLaunch } from './managed-models'
import { approvedTurn, modelTools, sessionInstructions } from './managed-turn-tools'
import { ManagedActivity } from './managed-activity'
import { supportsManagedAgent } from './managed-roster'
import { gatewayKeyId } from './model-gateway'
import { ManagedBotCommands } from './managed-bot-commands'

export type ManagedCheck = (
  input: Record<string, unknown>
) => Promise<{ allowed: boolean; result?: unknown }>

export class ManagedBotHost implements ManagedSessionSupervisor {
  readonly activity = new ManagedActivity()
  private readonly commands: ManagedBotCommands
  constructor(
    private runtime: OrcaRuntimeService,
    hostId: string,
    private store: ManagedBindingStore,
    private check: ManagedCheck,
    machineBinding?: string,
    private documents = new DocumentAccess(),
    private builds = new BuildAccess()
  ) {
    this.commands = new ManagedBotCommands(
      runtime,
      hostId,
      store,
      documents,
      builds,
      machineBinding
    )
  }

  ownerNative = (id: string) => this.commands.ownerNative(id)

  databaseBot = (sessionId: string) => databaseOwner(this.runtime, sessionId)

  execute(command: unknown) {
    return this.activity.command(command, () => this.commands.execute(command))
  }

  register: ManagedSessionSupervisor['register'] = (...args) =>
    this.activity.track(() => this.registerWork(...args))

  private registerWork: ManagedSessionSupervisor['register'] = async (
    envelope,
    deviceId,
    kind,
    input
  ) => {
    const { sessionId, clientOperationId: operationId } = envelope
    const binding = this.store.lookup(sessionId)
    if (
      (binding.ownerNative && kind === 'compact') ||
      binding.accountId ||
      ![
        'send',
        'compact',
        'cancel',
        'queue-update',
        'queue-delete',
        'queue-move',
        'queue-hold'
      ].includes(kind)
    ) {
      throw new Error('BOT_FORBIDDEN')
    }
    const { host } = await this.commands.resolve(binding, kind !== 'cancel')
    if (
      (kind === 'send' || kind === 'compact' || kind === 'queue-update') &&
      !(await supportsManagedAgent(binding.agent, binding.accountId))
    ) {
      throw new Error('AGENT_UNAVAILABLE')
    }
    if (kind.startsWith('queue-')) {
      return checkManagedQueue(
        host,
        this.store,
        (data) => this.check({ ...this.address(binding), ...data }),
        envelope,
        deviceId,
        kind,
        input
      )
    }
    if (kind === 'cancel') {
      return checkManagedCancellation(
        host,
        this.store,
        (data) => this.check({ ...this.address(binding), ...data }),
        envelope,
        deviceId,
        input
      )
    }
    const fingerprint = digest(input)
    const existing = await this.store.operation(operationId)
    if (
      existing &&
      (existing.fingerprint !== fingerprint ||
        existing.source !== 'native' ||
        existing.sessionId !== sessionId)
    ) {
      throw new Error('OPERATION_CONFLICT')
    }
    const fields = await checkedComposerInput(binding, host, input)
    const bodyHash = fields.body
      ? agentSessionSendBodyFingerprint(sessionId, fields.body)
      : undefined
    const result = await this.check({
      ...this.address(binding),
      action: 'register',
      operationId,
      fingerprint,
      kind,
      leaseId: deviceId,
      bodyHash,
      text: fields.body ? messageWords(fields.body) : fields.instructions,
      expectedRuntimeFence: envelope.expectedRuntimeFence
    })
    if (!result.allowed) {
      throw new Error('智元世界暂时无法确认本轮授权，消息未发送。')
    }
    await this.store.record({
      sessionId,
      operationId,
      fingerprint,
      leaseId: deviceId,
      bodyHash,
      source: 'native',
      state: 'registered'
    })
  }

  private address({ sessionId, bindingId, scope, hostId, botId }: Binding) {
    return { sessionId, bindingId, scope, hostId, botId }
  }

  authorize: ManagedSessionSupervisor['authorize'] = (...args) =>
    this.activity.track(() => this.authorizeWork(...args))

  private authorizeWork: ManagedSessionSupervisor['authorize'] = async (
    sessionId,
    submission,
    body,
    fence
  ) => {
    const operationId = submission.queuedMessageId ?? submission.clientMessageId
    const binding = this.store.lookup(sessionId)
    if (!(await supportsManagedAgent(binding.agent, binding.accountId))) {
      return false
    }
    if (!this.store.canContinue(sessionId)) {
      return false
    }
    const row = await this.store.operation(operationId)
    const bodyHash = agentSessionSendBodyFingerprint(sessionId, body)
    if (
      !row ||
      row.sessionId !== sessionId ||
      row.state !== 'registered' ||
      (row.bodyHash &&
        row.bodyHash !== bodyHash &&
        (row.source !== 'native' || !submission.queuedMessageId)) ||
      (submission.targetSelection && submission.targetSelection.agent !== binding.agent) ||
      (binding.ownerNative && (!this.ownerNative(sessionId) || body.command)) ||
      body.from ||
      body.automationRun
    ) {
      return false
    }
    const selection = await this.commands.admission(binding, row, submission.options)
    if (!selection) {
      return false
    }
    const { host, options } = selection
    if (!this.store.canContinue(sessionId)) {
      return false
    }
    const record = host.deps.store.requireWritableRecord(sessionId)
    const providerSessionId = record.providerHandleChain.at(-1)?.handle.nativeId
    if (record.lease.runtimeFence !== fence || !providerSessionId) {
      return false
    }
    const admitted = {
      admittedOptions: options,
      messageId: submission.clientMessageId,
      bodyHash,
      providerSessionId,
      fence
    }
    await this.store.advance(row, 'admitting', admitted)
    if (binding.build) {
      try {
        await this.builds.require(binding.build)
      } catch {
        await this.store.advance({ ...row, ...admitted, state: 'admitting' }, 'denied')
        return false
      }
    }
    if (binding.documents) {
      try {
        await ensureDocumentRoot(binding.documents)
        await this.documents.require(binding.documents.path)
      } catch {
        await this.store.advance({ ...row, ...admitted, state: 'admitting' }, 'denied')
        return false
      }
    }
    const approval = await this.check({
      ...this.address(binding),
      action: 'authorize',
      gatewayKeyId: gatewayKeyId(sessionId),
      operationId,
      bodyHash,
      fence,
      leaseId: row.leaseId,
      providerSessionId,
      messageId: submission.clientMessageId,
      source: row.source,
      fingerprint: row.fingerprint,
      queued: !!submission.queuedMessageId,
      text: messageWords(body),
      command: body.command?.name,
      options,
      catalogRevision: binding.choice?.revision,
      agent: binding.agent,
      attachments: body.blocks
        .filter((b) => b.type !== 'text')
        .map((b) => ({ type: b.type, digest: digest(b) }))
    })
    const turn = approvedTurn(binding, approval, body.command?.name)
    const stillCurrent = () => {
      const bot = this.commands.bot(binding)
      const live = host.deps.store.requireWritableRecord(sessionId)
      return (
        !!turn &&
        sameLaunch(bot, binding) &&
        digest(admittedOptions(binding, live.options, submission.options)) === digest(options) &&
        this.store.canContinue(sessionId) &&
        live.lease.runtimeFence === fence &&
        live.providerHandleChain.at(-1)?.handle.nativeId === providerSessionId
      )
    }
    const current = turn && stillCurrent()
    await this.store.advance(
      { ...row, ...admitted, state: 'admitting' },
      current ? 'authorized' : 'denied',
      current ? { authorization: turn.authorization } : {}
    )
    if (!current || !stillCurrent()) {
      return false
    }
    return turn.context || true
  }

  missingHistory(sessionId: string): Promise<never> {
    return this.store.missingHistory(sessionId)
  }
  protectsProvider(id: string) {
    return this.store.protectsProvider(id)
  }
  readable(sessionId: string) {
    try {
      const binding = this.store.lookup(sessionId)
      return !binding.accountId && !!this.commands.bot(binding)
    } catch {
      return false
    }
  }

  instructions(sessionId: string) {
    return sessionInstructions(this.store.lookup(sessionId))
  }
  tools(sessionId: string) {
    return modelTools(this.store.lookup(sessionId))
  }
  tool: ManagedSessionSupervisor['tool'] = (...args) =>
    this.activity.track(() => this.toolWork(...args))

  private toolWork: ManagedSessionSupervisor['tool'] = async (...args) => {
    const [sessionId, threadId, fence, params] = args
    const binding = this.store.lookup(sessionId)
    const { host } = await this.commands.resolve(binding)
    if (!(await supportsManagedAgent(binding.agent, binding.accountId))) {
      throw new Error('AGENT_UNAVAILABLE')
    }
    if (binding.documents) {
      await this.documents.require(binding.documents.path)
    }
    const { store, check, builds } = this
    return managedToolCall(host, store, binding, threadId, fence, params, check, builds)
  }
}
