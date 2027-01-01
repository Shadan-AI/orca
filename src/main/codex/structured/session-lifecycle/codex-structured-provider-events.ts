import { databaseTool } from '../../../bots/managed/database-tool'
import {
  isManagedSession,
  databaseBot,
  managedSupervisor,
  managedToolFailed
} from '../../../bots/managed/managed-session'
import type { CodexAppServerServerRequest } from '../../app-server/codex-app-server-connection-types'
import { disposeCodexServerRequest } from '../prompts/codex-server-request-disposition'
import type { CodexJournalTranslationAdmission } from '../journal/codex-structured-journal-contracts'
import * as codexRewind from '../threads/codex-structured-rewind'
import type { CodexSession, CodexStructuredSessionEvent } from './codex-structured-session-state'
import { readCodexThreadId } from '../../app-server/codex-structured-thread-facts'

type EmitCodexEvent = (
  session: CodexSession,
  event: CodexStructuredSessionEvent
) => CodexJournalTranslationAdmission

export function translateCodexNotification(input: {
  sessionId: string
  session: CodexSession
  method: string
  params: unknown
  observedAt?: number
  dispatchSequenceAtReceipt?: number
  emit: EmitCodexEvent
}): CodexJournalTranslationAdmission {
  const { sessionId, session, method, params, observedAt, dispatchSequenceAtReceipt } = input
  codexRewind.observeCodexRewindActivity(session, method, params)
  session.turnOpenWaits.observe(session.threadId, method, params)
  return deliverCodexNotification(
    sessionId,
    session,
    method,
    params,
    input.emit,
    observedAt,
    dispatchSequenceAtReceipt
  )
}

export function deliverCodexNotification(
  sessionId: string,
  session: CodexSession | undefined,
  method: string,
  params: unknown,
  emit: EmitCodexEvent,
  observedAt?: number,
  dispatchSequenceAtReceipt?: number
): CodexJournalTranslationAdmission {
  if (!session) {
    return { accepted: true }
  }
  const threadId = readCodexThreadId(params) ?? session.threadId
  // Settle echoes in the translator, where replay-stable ordinals are assigned.
  return emit(session, {
    type: 'notification',
    sessionId,
    threadId,
    method,
    params,
    ...(observedAt !== undefined ? { observedAt } : {}),
    ...(dispatchSequenceAtReceipt !== undefined ? { dispatchSequenceAtReceipt } : {})
  })
}

export function deliverCodexServerRequest(
  sessionId: string,
  session: CodexSession | undefined,
  request: CodexAppServerServerRequest,
  emit: EmitCodexEvent
): CodexJournalTranslationAdmission {
  if (!session) {
    return { accepted: true }
  }
  if (
    request.method === 'item/tool/call' &&
    (isManagedSession(sessionId) ||
      (!session.readOnly &&
        request.params &&
        typeof request.params === 'object' &&
        'tool' in request.params &&
        request.params.tool === databaseTool.name &&
        databaseBot(sessionId)))
  ) {
    const admission = emit(session, {
      type: 'server-request',
      sessionId,
      threadId: session.threadId,
      method: request.method,
      params: request.params
    })
    if (!admission.accepted) {
      session.connection.respond(request.id, { contentItems: [], success: false })
      return admission
    }
    const answer = (text: string, success: boolean) => {
      if (!session.ended) {
        session.connection.respond(request.id, {
          contentItems: [{ type: 'inputText', text }],
          success
        })
      }
    }
    void Promise.resolve()
      .then(() =>
        isManagedSession(sessionId)
          ? managedSupervisor().tool(sessionId, session.threadId, session.fence, request.params)
          : import('../../../bots/managed/native-database').then((m) =>
              m.nativeDatabaseRead(
                'codex',
                sessionId,
                session.threadId,
                session.fence,
                request.params
              )
            )
      )
      .then(
        (result) => answer(JSON.stringify(result ?? null), !managedToolFailed(result)),
        () => answer('TOOL_DENIED', false)
      )
      .catch(() => session.forceCloseUnexpected?.(new Error('Managed tool response was lost')))
    return admission
  }
  const disposition = disposeCodexServerRequest(
    session.prompts,
    session.connection,
    request,
    session.readOnly ?? null
  )
  const threadId = readCodexThreadId(request.params) ?? session.threadId
  if (disposition.kind === 'responded') {
    const admission = emit(session, {
      type: 'server-request',
      sessionId,
      threadId,
      method: request.method,
      params: request.params
    })
    if (!admission.accepted) {
      void session.forceCloseUnexpected?.(
        new Error(
          `Codex server request ${request.method} could not be durably recorded (${admission.reason})`
        )
      )
    }
    return admission
  }
  const prompt = disposition.prompt
  const admission = emit(session, {
    type: 'prompt',
    sessionId,
    threadId: prompt.threadId,
    method: request.method,
    params: request.params,
    codexItemId: prompt.codexItemId,
    promptKey: prompt.promptKey
  })
  if (!admission.accepted) {
    session.prompts.forget(prompt)
    session.connection.respondWithError(
      request.id,
      -32001,
      `Orca could not durably record ${request.method} prompt (${admission.reason})`
    )
  }
  return admission
}

export function deliverCodexUnhandledFrame(
  sessionId: string,
  session: CodexSession | undefined,
  kind: string,
  payload: unknown,
  emit: EmitCodexEvent
): CodexJournalTranslationAdmission {
  if (!session) {
    return { accepted: true }
  }
  const admission = emit(session, {
    type: 'provider-frame',
    sessionId,
    threadId: readCodexThreadId(payload) ?? session.threadId,
    kind,
    payload
  })
  if (!admission.accepted) {
    // Unhandled frames have no replay cursor; recover the provider rather than drop diagnostics.
    void session.forceCloseUnexpected?.(
      new Error(`Codex provider frame ${kind} could not be durably recorded (${admission.reason})`)
    )
  }
  return admission
}
