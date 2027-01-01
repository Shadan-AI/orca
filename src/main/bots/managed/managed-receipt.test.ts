import { expect, it } from 'vitest'
import { agentSessionFailureWords } from '../../../shared/agent-session/failures/agent-session-failure-words'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { AgentSessionAcquisitionRefusal } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { createQueuedMessageTestRig } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { hostTestMessage } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import {
  CREATE_TEST_CALLER,
  createTestParams
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-create.test-fixture'
import { eventually } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import type { ManagedSend, ManagedBindingStore } from './managed-binding-store'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { managedReceipt, managedRoutingFailure } from './managed-receipt'

it('settles only the original unadmitted control send when native sign-in returns its card', async () => {
  const sessionId = 'controlled-session'
  const rig = await createQueuedMessageTestRig({ restartable: true, linksOnOpen: true })
  try {
    const params = createTestParams(undefined, {}, sessionId)
    expect(await rig.host.create(CREATE_TEST_CALLER, params)).toMatchObject({ ok: true })
    rig.failNextStart(new AgentSessionAcquisitionRefusal('Not signed in', 'notSignedIn'))
    const sent = rig.send('test', 'queue-if-active', {
      sessionId,
      fence: rig.store.getRecord(sessionId)!.lease.runtimeFence,
      internal: true,
      personsMessage: true
    })
    expect((await sent.result).ok).toBe(true)
    await eventually(async () => {
      expect(await rig.submission(sent.id, sessionId)).toMatchObject({
        dispatchState: 'rejected',
        recovered: true,
        handoverRecorded: true,
        answeredInTurn: null,
        rejection: { kind: 'notSignedIn' }
      })
    })
    const original: ManagedSend = {
      sessionId,
      operationId: sent.id,
      source: 'control',
      state: 'registered',
      fingerprint: 'one',
      bodyHash: agentSessionSendBodyFingerprint(sessionId, hostTestMessage('test'))
    }
    let current = original
    const store: Pick<ManagedBindingStore, 'advance'> = {
      async advance(row, state, extra) {
        if (row !== current) {
          throw new Error('changed')
        }
        current = { ...row, ...extra, state }
      }
    }
    for (const other of [
      { source: 'native' as const },
      { state: 'admitting' as const },
      { bodyHash: 'changed' }
    ]) {
      expect(await managedReceipt(rig.host, { ...original, ...other }, store)).toMatchObject({
        dispatch: 'waiting'
      })
    }
    expect(current).toEqual(original)
    const receipt = await managedReceipt(rig.host, current, store)
    expect(receipt).toMatchObject({ dispatch: 'rejected', reason: 'AGENT_SIGN_IN_REQUIRED' })
    expect(receipt).not.toHaveProperty('turnId')
    expect(current.state).toBe('denied')
    expect(await managedReceipt(rig.host, current, store)).toEqual(receipt)
    expect(await rig.host.sendAnswer(sessionId, sent.id)).toMatchObject({ kind: 'waiting' })
  } finally {
    await rig.dispose()
  }
})

it('limits routing diagnosis to the terminal root event from the matched turn', () => {
  const data = {
    threadId: 'session',
    turnId: 'turn',
    willRetry: false,
    error: { message: 'workspace routing discovery timed out' }
  }
  const frame = {
    head: JSON.stringify(data),
    truncated: false,
    byteLength: JSON.stringify(data).length,
    digest: 'test'
  }
  const row: AgentJournalRenderItem = {
    itemId: 'error',
    observedAt: 1,
    sequence: 1,
    revision: 1,
    turnScope: { kind: 'turn', turnItemId: 'root' },
    body: {
      kind: 'status',
      tone: 'error',
      ...agentSessionFailureWords({ kind: 'providerResponseFailed' }, { surface: 'row' }),
      providerFrame: { provider: 'codex', kind: 'notification:error', payload: frame }
    }
  }
  const reason = () => managedRoutingFailure([row], 'root', 'turn', 'session')
  expect(reason()).toBe('WORKSPACE_ROUTING_TIMEOUT')
  expect(managedRoutingFailure([row], 'other', 'turn', 'session')).toBeUndefined()
  expect(managedRoutingFailure([row], 'root', 'other', 'session')).toBeUndefined()
  expect(managedRoutingFailure([row], 'root', 'turn', 'other')).toBeUndefined()
  frame.truncated = true
  expect(reason()).toBeUndefined()
  frame.truncated = false
  frame.head = JSON.stringify({ ...data, willRetry: true })
  expect(reason()).toBeUndefined()
  frame.head = '{'
  expect(reason()).toBeUndefined()
})
