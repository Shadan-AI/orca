import { botGroupTurnOperation } from '../../../shared/bots/bot-group-journal'
import { z } from 'zod'
import { structuredAgentSessionPayloadFingerprint } from '../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { QueuedMessageUpdateParams } from '../../../shared/rpc-contract/structured-agent-session/structured-agent-session-queued-edit-params'
import { queuedMessageUpdateDecision } from '../../native-chat/agent-session-journal/queued-messages/queued-message-update'
import { isUnsettledQueuedMessage } from '../../native-chat/agent-session-journal/queued-messages/queued-message-table'
import { messageWords } from '../../../shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import { digest, type ManagedBindingStore } from './managed-binding-store'
import type { ManagedCheck } from './managed-bot-host'
import type { ManagedOperation } from './managed-session'

/** An edit is a proposal until the journal exposes the changed body. The
 * journal's own compare-and-set remains authoritative if two editors race. */
export async function checkManagedQueue(
  host: StructuredAgentSessionHost,
  store: ManagedBindingStore,
  check: ManagedCheck,
  envelope: ManagedOperation,
  leaseId: string,
  kind: string,
  input: unknown
): Promise<void> {
  const { sessionId, clientOperationId: changeId } = envelope
  const { messageId: operationId } = z.object({ messageId: z.string().min(1) }).parse(input)
  const op = await store.operation(operationId)
  const discard =
    kind === 'queue-delete' &&
    op?.state === 'denied' &&
    op.source === 'control' &&
    (op.reason === 'AGENT_SIGN_IN_REQUIRED' || op.reason === 'GATEWAY_DENIED')
  if (
    !op ||
    op.sessionId !== sessionId ||
    (!discard && op.state !== 'registered') ||
    (op.source === 'native' && op.leaseId !== leaseId)
  ) {
    throw new Error('QUEUE_CHANGED')
  }
  const { journal } = await host.conversation(sessionId)
  const row = await journal.queuedMessages.get(operationId)
  if (
    !row ||
    !isUnsettledQueuedMessage(row) ||
    (discard && (row.state !== 'returned' || row.fingerprint !== op.bodyHash))
  ) {
    throw new Error('QUEUE_CHANGED')
  }
  let nextHash: string | undefined
  if (kind === 'queue-update') {
    const fields = QueuedMessageUpdateParams.parse(input)
    if (op.source !== 'native' || fields.skills?.length) {
      throw new Error('QUEUE_EDIT_FORBIDDEN')
    }
    const decision = queuedMessageUpdateDecision(row, sessionId, fields)
    if (decision.status === 'unchanged') {
      nextHash = row.fingerprint
    } else if (decision.status === 'ready' && messageWords(decision.body).length <= 200000) {
      nextHash = decision.fingerprint
    } else {
      throw new Error('QUEUE_CHANGED')
    }
  }
  const permission = await check({
    action: 'queue',
    operationId,
    kind,
    leaseId,
    changeId,
    digest: digest(input),
    bodyHash: row.fingerprint,
    nextHash
  })
  if (!permission.allowed) {
    throw new Error('暂时无法确认队列操作权限，请保留草稿。')
  }
}

export async function queuedVersion(
  host: StructuredAgentSessionHost,
  sessionId: string,
  operationId: string
) {
  const { journal } = await host.conversation(sessionId)
  const row = await journal.queuedMessages.get(operationId)
  if (!row || !isUnsettledQueuedMessage(row)) {
    return
  }
  return { bodyHash: row.fingerprint, text: messageWords(row.body).slice(0, 200000) }
}

export async function checkManagedCancellation(
  host: StructuredAgentSessionHost,
  store: ManagedBindingStore,
  check: ManagedCheck,
  envelope: ManagedOperation,
  deviceId: string,
  input: unknown
) {
  const { sessionId, clientOperationId: operationId } = envelope
  const { turnId } = z.object({ turnId: z.string().min(1).max(256) }).parse(input)
  const fingerprint = structuredAgentSessionPayloadFingerprint({
    method: 'agentSession.cancel',
    sessionId,
    fields: { turnId }
  })
  if (envelope.payloadFingerprint !== fingerprint) {
    throw new Error('BAD_BOT_REQUEST')
  }
  const { snapshot } = await (
    await host.journalReads(sessionId)
  ).operationWindow({ turnIds: [turnId], withoutToolOutput: true, anchorsOnly: true })
  const turn = snapshot.items.find(
    (r) => r.body.kind === 'turn' && r.body.turnId === turnId && r.body.state === 'running'
  )
  const sentId = turn && botGroupTurnOperation(snapshot, turn.itemId)
  const op = sentId && (await store.operation(sentId))
  if (
    !op ||
    op.sessionId !== sessionId ||
    op.state !== 'authorized' ||
    op.fence !== envelope.expectedRuntimeFence
  ) {
    throw new Error('TURN_MISMATCH')
  }
  const answer = await check({
    action: 'cancel',
    leaseId: deviceId,
    operationId: op.operationId,
    turnId,
    stopId: operationId,
    fence: op.fence,
    providerSessionId: op.providerSessionId
  })
  if (!answer.allowed) {
    throw new Error('BOT_FORBIDDEN')
  }
}
