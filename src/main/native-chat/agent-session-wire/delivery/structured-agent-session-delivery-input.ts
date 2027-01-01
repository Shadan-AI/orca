import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import { agentJournalSubmissionKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { handOverStructuredAgentSessionCommand } from '../operations/structured-agent-session-command-turn'
import { isPromptCommand } from '../../../../shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import {
  buildStructuredAgentSessionProviderHandoffText,
  hasProviderHandoffBeenConsumed
} from '../operations/structured-agent-session-provider-handoff'
import { whileStructuredAgentSessionHandingOver } from './structured-agent-session-handing-over'
import { approveManagedDelivery, isManagedSession } from '../../../bots/managed/managed-session'
import type { AgentSessionHandoverContext } from '../host/structured-agent-session-host-types'
import type {
  AgentJournalSubmission,
  AgentJournalMessageItem
} from '../../../../shared/agent-session/journal/agent-session-journal-types'

export const managedDeliveryRefusal = (
  text = '智元世界未授权本轮工作，请回到原对话核对后再继续。'
) => ({
  state: 'rejected' as const,
  ...agentSessionFailureWords(
    agentSessionFailureFact('providerRejected', {
      detail: { text, audience: 'person' },
      neverReachedAgent: true
    }),
    { surface: 'rejection' }
  )
})

/** Commands also reach a provider and must be admitted even without a regular message body. */
export async function submissionMessage(
  ctx: AgentSessionHandoverContext,
  submission: AgentJournalSubmission
) {
  const { clientMessageId } = submission
  const body = await ctx.journal.reads.itemBody(agentJournalSubmissionKey(clientMessageId))
  if (body?.kind !== 'message') {
    await ctx.journal.resolveDispatch({
      clientMessageId,
      state: 'rejected',
      ...agentSessionFailureWords(agentSessionFailureFact('hostFault'), { surface: 'rejection' }),
      fence: ctx.fence
    })
    return null
  }
  const managed = isManagedSession(ctx.sessionId)
  if (body.command) {
    if (managed && !(await approveManagedDelivery(ctx.sessionId, submission, body, ctx.fence))) {
      await ctx.journal.resolveDispatch({
        clientMessageId,
        ...managedDeliveryRefusal(),
        fence: ctx.fence
      })
      return null
    }
    await whileStructuredAgentSessionHandingOver(
      ctx.journal,
      clientMessageId,
      async () => handOverStructuredAgentSessionCommand(ctx, submission, body),
      ctx.workChanged
    )
    return null
  }
  return body
}

export function providerHandoff(
  ctx: AgentSessionHandoverContext,
  clientMessageId: string,
  body: AgentJournalMessageItem
) {
  const state: { text: string | null; pending: boolean } = { text: null, pending: false }
  const loadProviderHandoff = async (): Promise<void> => {
    const rec = ctx.record?.()
    let needsHandoff = rec?.providerHandoff?.contextRequired === true && !isPromptCommand(body)
    if (
      needsHandoff &&
      rec?.providerSwitchedAtFence !== undefined &&
      (await hasProviderHandoffBeenConsumed(
        ctx.journal,
        rec.providerSwitchedAtFence,
        clientMessageId,
        ctx.fence
      ))
    ) {
      await ctx.clearProviderHandoff?.()
      needsHandoff = false
    }
    state.pending = needsHandoff
    state.text = needsHandoff
      ? await buildStructuredAgentSessionProviderHandoffText(
          ctx.journal,
          clientMessageId,
          ctx.fence
        )
      : null
  }

  return { state, load: loadProviderHandoff }
}
