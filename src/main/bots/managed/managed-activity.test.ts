import { afterEach, describe, expect, it, vi } from 'vitest'
import { ManagedActivity } from './managed-activity'

const clear = async () => ({ active: 0, changing: false })
afterEach(() => vi.useRealTimers())

describe('supervised host restart', () => {
  it('requires idle evidence for the entire inspection and rejects a changed host', async () => {
    const activity = new ManagedActivity()
    const deadline = Date.now() + 4000
    const held = await activity.inspect(async () => {
      await activity.track(async () => true)
      return clear()
    }, deadline)
    expect(held).toEqual({ active: 0, changing: true })
    expect(
      await activity.inspect(async () => ({ active: 1, changing: false }), deadline)
    ).not.toHaveProperty('heldUntil')
    expect(
      await activity.inspect(async () => ({ active: 0, changing: true }), deadline)
    ).not.toHaveProperty('heldUntil')
    await expect(
      activity.inspect(async () => {
        throw new Error('unreadable')
      }, deadline)
    ).rejects.toThrow('unreadable')
    await expect(activity.track(async () => 'working')).resolves.toBe('working')
  })

  it('cannot freeze from a read or a late request and releases a lost decision', async () => {
    vi.useFakeTimers()
    const activity = new ManagedActivity()
    expect(await activity.inspect(clear)).toEqual({ active: 0, changing: false })
    expect(await activity.inspect(clear, Date.now() - 1)).not.toHaveProperty('heldUntil')
    expect(await activity.inspect(clear, Date.now() + 6000)).not.toHaveProperty('heldUntil')
    const held = await activity.inspect(clear, Date.now() + 4000)
    expect(held.heldUntil).toBe(Date.now() + 6000)
    await expect(activity.track(async () => 1)).rejects.toThrow('HOST_RESTARTING')
    expect(await activity.inspect(clear, Date.now() + 3000)).not.toHaveProperty('heldUntil')
    vi.advanceTimersByTime(6000)
    await expect(activity.track(async () => 1)).resolves.toBe(1)
  })

  it('keeps a pending native check or a tool alive, then allows a fresh idle check', async () => {
    const activity = new ManagedActivity()
    await expect(
      activity.track(async () => {
        expect(await activity.inspect(clear, Date.now() + 3000)).toEqual({
          active: 0,
          changing: true
        })
        throw new Error('declined')
      })
    ).rejects.toThrow('declined')
    expect(await activity.inspect(clear, Date.now() + 3000)).toHaveProperty('heldUntil')
  })
})
