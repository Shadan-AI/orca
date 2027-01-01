import { AGENT_SESSION_MAX_NEW_OPERATION_AGE_MS } from '../../../../../../shared/agent-session/lifecycle/operations/agent-session-host-authority'
import { useLayoutEffect } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { structuredAgentSessionPayloadFingerprint } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { FrameDocument } from '../../../../../../shared/frame-runtime/frame.mjs'
import type { AgentSessionReadVisualResult } from '../../../../../../shared/rpc-contract/structured-agent-session/agent-session-visual-params'
import type { NativeChatStructuredComposerTransport } from '../../composer/submit/native-chat-structured-composer-transport'
import type { NativeChatVisualOwner } from './native-chat-visual-owner'

const senders = new Map<string, NativeChatStructuredComposerTransport>()
export function useFrameSender(
  tab: string,
  transport: NativeChatStructuredComposerTransport | undefined,
  enabled: boolean
): void {
  useLayoutEffect(() => {
    if (
      !enabled ||
      !transport ||
      transport.sendOut ||
      transport.sendBlockedReason ||
      transport.sessionPending ||
      transport.pendingCreationId
    ) {
      return
    }
    senders.set(tab, transport)
    return () => {
      if (senders.get(tab) === transport) {
        senders.delete(tab)
      }
    }
  }, [enabled, tab, transport])
}

export function frameSession(
  owner: NativeChatVisualOwner,
  frame: FrameDocument,
  revision: string,
  legacyFile?: string
) {
  const environment = owner.target.kind === 'environment' ? owner.target.environmentId : null
  const sessionId = owner.sessionId
  // All devices derive the same operation id. The page cannot choose an arbitrary native operation.
  const fingerprint = structuredAgentSessionPayloadFingerprint({
    method: 'frame.submit.v1',
    sessionId,
    fields: { id: frame.id, revision: frame.revision }
  })
  const clientMessageId = `${String(frame.created)}-${fingerprint.slice(0, 32)}`
  const key = JSON.stringify(['frame.v1', environment, sessionId, clientMessageId, revision])
  const file = (n: number) => `frame-${frame.id}-${n}.frame.html`
  function checkRecorded(): Promise<{ recorded: boolean }> {
    return callRuntimeRpc<{ recorded: boolean }>(
      owner.target,
      'agentSession.sendRecorded',
      { sessionId, clientMessageId },
      { timeoutMs: 8000 }
    )
  }
  async function verify(): Promise<'recorded' | 'expired' | 'ready'> {
    if ((await checkRecorded()).recorded) {
      return 'recorded'
    }
    // A new id for an old document would allow a second admission after the host's replay window.
    if (Date.now() - frame.created > AGENT_SESSION_MAX_NEW_OPERATION_AGE_MS) {
      return 'expired'
    }
    const read = (name: string) =>
      callRuntimeRpc<AgentSessionReadVisualResult>(
        owner.target,
        'agentSession.readVisual',
        {
          sessionId,
          file: name,
          knownRevision: revision.split('+')[0]
        },
        { timeoutMs: 8000 }
      )
    if (legacyFile) {
      const current = await read(legacyFile)
      return current.ok && current.revision === revision.split('+')[0] ? 'ready' : 'expired'
    }
    const [current, next] = await Promise.all([
      read(file(frame.revision)),
      read(file(frame.revision + 1))
    ])
    if (!current.ok || current.revision !== revision.split('+')[0] || next.ok) {
      return 'expired'
    }
    if (next.error !== 'not_found') {
      throw new Error('Cannot verify revision')
    }
    return 'ready'
  }
  async function submit(text: string): Promise<'recorded' | 'returned' | 'unconfirmed'> {
    const transport = owner.tabId && senders.get(owner.tabId)
    if (
      !transport ||
      transport.sessionId !== sessionId ||
      transport.runtimeEnvironmentId !== environment ||
      transport.worktreeId !== owner.worktreeId
    ) {
      return 'returned'
    }
    return new Promise((resolve, reject) => {
      const result = transport.send(text, [], {
        frameOperationId: clientMessageId,
        callerKeepsText: true,
        onSettled: (outcome) => resolve(outcome === 'dropped' ? 'unconfirmed' : outcome)
      })
      void Promise.resolve(result)
        .then((accepted) => {
          if (!accepted) {
            resolve('returned')
          } else {
            transport.onSubmitted?.()
          }
        })
        .catch(reject)
    })
  }
  return { key, verify, submit }
}
