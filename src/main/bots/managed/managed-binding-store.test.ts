import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { inProcessBotsDbWorkerClient } from '../bot-work-worker.test-fixture'
import { closeBotsDbStores } from '../db-worker/bots-db-worker-entry'
import type { Binding, ManagedSend } from './managed-binding-store'

it('retains only confirmed bindings and preserves the original turn and receipts on reopen', async () => {
  const path = await mkdtemp(join(tmpdir(), 'orca-bindings-'))
  const client = inProcessBotsDbWorkerClient()
  try {
    const store = await client.openManagedBindings(path)
    const selection: Omit<Binding, 'sessionId'> = {
      hostId: 'host',
      botId: 'bot',
      scope: 'scope',
      agent: 'codex',
      purpose: 'main',
      tools: [],
      bindingId: 'primary'
    }
    const { binding } = await store.reserve(selection)
    const { sessionId } = binding
    const pending = await store.reserve({ ...selection, bindingId: 'pending' })
    expect(() => store.lookup(sessionId)).toThrow('BINDING_UNKNOWN')
    await store.confirm(sessionId)
    expect(store.lookup(sessionId)).toEqual(binding)
    await expect(store.reserve({ ...selection, botId: 'other' })).rejects.toThrow(
      'BINDING_CONFLICT'
    )

    const send: ManagedSend = {
      sessionId,
      operationId: 'op',
      source: 'control',
      fingerprint: 'one',
      state: 'registered'
    }
    expect(await Promise.all([store.record(send), store.record(send)])).toEqual([true, false])
    await expect(store.record({ ...send, fingerprint: 'other' })).rejects.toThrow(
      'OPERATION_CONFLICT'
    )
    const admission = { providerSessionId: 'native', fence: 42 }
    await store.advance(send, 'admitting', admission)
    await expect(store.advance(send, 'denied')).rejects.toThrow('OPERATION_UNCERTAIN')
    expect(store.protectsProvider('native')).toBe(true)
    await store.advance({ ...send, ...admission, state: 'admitting' }, 'authorized')
    const build = { callId: 'build', request: 'hash', state: 'started' as const }
    expect(await store.beginBuild('op', build)).toBe(true)
    await store.finishBuild('op', { ...build, state: 'succeeded' })
    await store.recordRead('op', 'read', 'first')
    await store.record({ ...send, operationId: 'next' })
    await expect(store.missingHistory(sessionId)).rejects.toThrow('NEW_SESSION_REQUIRED')

    closeBotsDbStores()
    const reopened = await client.openManagedBindings(path)
    expect(reopened.lookup(sessionId)).toEqual(binding)
    expect(() => reopened.lookup(pending.binding.sessionId)).toThrow('BINDING_UNKNOWN')
    expect(reopened.canContinue(sessionId)).toBe(false)
    expect(reopened.protectsProvider('native')).toBe(true)
    expect(await reopened.operation('op')).toEqual({ ...send, ...admission, state: 'authorized' })
    expect(await reopened.operation('next')).toMatchObject({
      state: 'denied',
      reason: 'NEW_SESSION_REQUIRED'
    })
    await expect(reopened.record({ ...send, operationId: 'late' })).rejects.toThrow(
      'NEW_SESSION_REQUIRED'
    )
    await expect(reopened.recordRead('op', 'read', 'changed')).rejects.toThrow('READ_CHANGED')
    expect(await reopened.beginBuild('op', build)).toBe(false)
    expect(await reopened.builds('op')).toEqual([{ ...build, state: 'succeeded' }])
  } finally {
    client.dispose()
    closeBotsDbStores()
    await rm(path, { recursive: true, force: true })
  }
})
