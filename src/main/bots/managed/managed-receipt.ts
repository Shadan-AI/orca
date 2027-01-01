import { isRootAgentJournalItem } from '../../../shared/agent-session/journal/agent-session-journal-producer'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { readWholeAgentSessionFailureFact } from '../../../shared/agent-session/failures/agent-session-failure'
import { structuredAgentSessionTurnReply } from '../../../shared/agent-session/requests/structured-agent-session-turn-reply'
import { quietBotResultText } from '../../../shared/bot-quiet-result'
import { botGroupTurnOperation, indexBotGroupJournal } from '../../../shared/bots/bot-group-journal'
import { messageWords } from '../../../shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { gatewayRefusal } from './model-gateway'
import { queuedVersion } from './managed-queue'
import type { ManagedBindingStore, ManagedSend } from './managed-binding-store'

// Only a terminal frame for this exact turn may supply a public reason code.
export function managedRoutingFailure(
  rows: readonly AgentJournalRenderItem[],
  turnItemId: string,
  turnId: string,
  threadId: string | undefined
) {
  const row = rows.findLast(
    (item) =>
      item.turnScope?.kind === 'turn' &&
      item.turnScope.turnItemId === turnItemId &&
      isRootAgentJournalItem(item) &&
      item.body.kind === 'status' &&
      item.body.tone === 'error'
  )
  if (
    !threadId ||
    row?.body.kind !== 'status' ||
    row.body.failure?.kind !== 'providerResponseFailed'
  ) {
    return undefined
  }
  const frame = row.body.providerFrame
  if (
    frame?.provider !== 'codex' ||
    frame.kind !== 'notification:error' ||
    frame.payload.truncated
  ) {
    return undefined
  }
  try {
    const data = JSON.parse(frame.payload.head)
    if (
      data?.threadId === threadId &&
      data.turnId === turnId &&
      data.willRetry === false &&
      data.error?.message === 'workspace routing discovery timed out'
    ) {
      return 'WORKSPACE_ROUTING_TIMEOUT' as const
    }
  } catch {
    return undefined
  }
  return undefined
}

export async function managedReceipt(
  host: StructuredAgentSessionHost,
  send: ManagedSend,
  store: Pick<ManagedBindingStore, 'advance'>
) {
  const { sessionId, operationId } = send
  try {
    const answer = await host.sendAnswer(sessionId, operationId)
    const reads = await host.journalReads(sessionId)
    const { snapshot } = await reads.operationWindow({
      operationIds: [operationId],
      throughAnchoredTurns: true,
      anchorsOnly: true,
      withoutToolOutput: true
    })
    const rows = indexBotGroupJournal(snapshot)(operationId)
    const turns = rows.flatMap(({ body, itemId, observedAt, recovered }) =>
      body.kind === 'turn' && botGroupTurnOperation(snapshot, itemId) === operationId
        ? [{ body, itemId, observedAt, recovered }]
        : []
    )
    const matchedTurn = turns.length === 1 ? turns[0] : undefined
    const turn = matchedTurn?.body
    // Keep the full transcript for history. Only the native end-of-turn projection
    // separates progress before a tool call from the Bot's actual answer.
    const reply =
      matchedTurn && turn?.state === 'completed' && turn.outcome === 'success'
        ? quietBotResultText(structuredAgentSessionTurnReply(rows, matchedTurn.itemId).botProse)
        : undefined
    const submission = snapshot.submissions.findLast(
      (s) => (s.queuedMessageId ?? s.clientMessageId) === operationId
    )
    // A retained draft can still say "waiting" after the CLI proved it never started the turn.
    const startReason = (value: unknown) => {
      const fact = readWholeAgentSessionFailureFact(value)
      if (fact?.kind === 'notSignedIn') {
        return 'AGENT_SIGN_IN_REQUIRED' as const
      }
      if (fact?.kind === 'launchPreparationFailed' && gatewayRefusal(fact.detail?.text)) {
        return 'GATEWAY_DENIED' as const
      }
      return undefined
    }
    const returned = startReason(submission?.rejection)
    let reason = send.reason
    if (
      send.source === 'control' &&
      send.state === 'registered' &&
      answer.kind === 'waiting' &&
      !turns.length &&
      submission?.dispatchState === 'rejected' &&
      submission.clientMessageId === operationId &&
      submission.keptAsQueuedMessageId === operationId &&
      // start-failure-settle marks the rejected journal row recovered, even without a handoff.
      submission.handoverRecorded === true &&
      submission.handedOverAt === undefined &&
      submission.answeredInTurn === null &&
      !submission.providerItemId &&
      returned
    ) {
      const { journal } = await host.conversation(sessionId)
      const card = await journal.queuedMessages.get(operationId)
      if (
        card?.state === 'returned' &&
        card.fingerprint === send.bodyHash &&
        startReason(card.returnedRejection) === returned
      ) {
        reason = returned
        await store.advance(send, 'denied', { reason })
      }
    }
    const accepted = answer.kind === 'accepted' && submission?.dispatchState === 'accepted'
    const state =
      send.state === 'denied' || reason === 'AGENT_SIGN_IN_REQUIRED' || reason === 'GATEWAY_DENIED'
        ? 'rejected'
        : answer.kind === 'absent'
          ? 'unknown'
          : answer.kind
    const matched =
      send.state === 'authorized' &&
      send.messageId === submission?.clientMessageId &&
      send.fence === submission?.fence
    const queue =
      state === 'waiting' && send.source === 'native'
        ? await queuedVersion(host, sessionId, operationId)
        : undefined
    return {
      sessionId,
      operationId,
      dispatch: state,
      ...(reason ? { reason } : {}),
      cursor: snapshot.cursor,
      queue,
      ...(submission ? { messageId: submission.clientMessageId, fence: submission.fence } : {}),
      ...(accepted && matched && turn
        ? {
            admittedOptions: send.admittedOptions,
            authorization: send.authorization,
            turnId: turn.turnId,
            lifecycle: turn.state,
            outcome: turn.outcome,
            ...(matchedTurn && turn.state === 'completed' && turn.outcome === 'failure' && !reason
              ? {
                  reason: managedRoutingFailure(
                    rows,
                    matchedTurn.itemId,
                    turn.turnId,
                    send.providerSessionId
                  )
                }
              : {}),
            // Never present a clipped prefix as a complete structured document.
            botReply: reply !== undefined && reply.length > 500_000 ? null : reply,
            // Evidence from the native journal only. A queue entry, a server permit
            // and an HTTP response each precede real delivery in different ways.
            timing: {
              submitted: submission.submittedAt,
              handedOver: submission.handedOverAt,
              accepted: submission.resolvedAt ?? undefined,
              started: turn.startedAt,
              completed: turn.completedAt,
              observed: matchedTurn?.observedAt,
              recovered: !!(submission.recovered || matchedTurn?.recovered)
            },
            providerSessionId: send.providerSessionId,
            messages: rows.flatMap(({ itemId, revision, body, sequence }) =>
              body.kind === 'message' && (body.role === 'user' || body.role === 'assistant')
                ? [
                    {
                      itemId,
                      revision,
                      sequence,
                      role: body.role,
                      text: messageWords(body).slice(0, 65536)
                    }
                  ]
                : []
            ),
            calls: rows.flatMap(({ body, itemId }) =>
              body.kind === 'tool-call'
                ? [{ itemId, name: body.name, callId: body.callId, state: body.state }]
                : []
            )
          }
        : {})
    }
  } catch {
    return { sessionId, operationId, dispatch: 'unreadable' }
  }
}
