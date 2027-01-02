import { afterEach, expect, it, vi } from 'vitest'
import type { ConnectionState } from '../transport/connection/connection-state'
import type { WorldLease } from './world-api'
import { registerWorldHost, removeWorldHost, worldLease } from './world-host'
import { superviseWorldClient } from './world-recovery'

const id = 'world-test'
function setup() {
  vi.useFakeTimers()
  const old: WorldLease = {
    uid: 'owner',
    nodeId: 'node',
    profile: {
      id,
      name: 'test',
      endpoint: 'wss://example.com',
      deviceToken: 'a',
      publicKeyB64: 'b',
      lastConnected: 0
    },
    release: vi.fn(async () => {})
  }
  const next = { ...old, release: vi.fn(async () => {}) }
  registerWorldHost(old)
  let state: ConnectionState = 'connected'
  let change = (s: ConnectionState) => {
    state = s
  }
  const migrateTo = vi.fn(async () => change('connected'))
  const probeLivenessNow = vi.fn()
  const client = {
    getState: () => state,
    onStateChange: (cb: typeof change) => {
      change = (s) => {
        state = s
        cb(s)
      }
      return () => {}
    },
    probeLivenessNow,
    notifyForeground: vi.fn()
  }
  let active = true
  const renew = vi.fn(async () => next)
  const health = superviseWorldClient(id, client, migrateTo, renew, () => active)
  return {
    old,
    next,
    change,
    renew,
    health,
    migrateTo,
    probeLivenessNow,
    foreground: (v: boolean) => {
      active = v
      health.wake()
    }
  }
}
afterEach(async () => {
  await removeWorldHost(id)
  vi.useRealTimers()
})
it('probes only in foreground and replaces an expired lease from a covered conversation', async () => {
  const f = setup()
  await vi.advanceTimersByTimeAsync(25000)
  expect(f.probeLivenessNow).toHaveBeenCalledTimes(1)
  f.foreground(false)
  f.change('reconnecting')
  await vi.advanceTimersByTimeAsync(90000)
  expect(f.renew).not.toHaveBeenCalled()
  f.foreground(true)
  f.health.wake()
  await vi.advanceTimersByTimeAsync(1300)
  expect(f.renew).toHaveBeenCalledTimes(1)
  expect(worldLease(id)).toBe(f.next)
  expect(f.old.release).toHaveBeenCalledTimes(1)
  f.health.stop()
  await vi.advanceTimersByTimeAsync(30000)
  expect(f.probeLivenessNow).toHaveBeenCalledTimes(1)
})
it('drops a late lease after logout even if the same account reconnects', async () => {
  const f = setup()
  f.renew.mockImplementationOnce(async () => {
    await removeWorldHost(id)
    registerWorldHost({ ...f.old })
    return f.next
  })
  f.change('disconnected')
  await vi.advanceTimersByTimeAsync(5000)
  expect(f.migrateTo).not.toHaveBeenCalled()
  expect(f.next.release).toHaveBeenCalledOnce()
  f.health.stop()
})
it('backs off, refuses another node and stops racing when the original connection wins', async () => {
  const f = setup()
  f.renew
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ...f.next, nodeId: 'other' })
    .mockImplementationOnce(async () => {
      f.change('connected')
      return f.next
    })
  f.change('auth-failed')
  await vi.advanceTimersByTimeAsync(9000)
  expect(f.renew).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(12000)
  expect(f.renew).toHaveBeenCalledTimes(3)
  expect(f.migrateTo).not.toHaveBeenCalled()
  expect(worldLease(id)).toBe(f.old)
  f.health.stop()
})
