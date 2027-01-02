import type { StableLogicalRpcClient } from '../transport/connection/stable-logical-rpc-client'
import type { HostProfile } from '../host-catalog/host-profile'
import type { WorldLease } from './world-api'
import { worldLease, replaceWorldLease } from './world-host'

// Keep the logical client (and its subscriptions) when a suspended phone outlives
// a gateway lease. Only the connection is retried, never application requests.
export function superviseWorldClient(
  id: string,
  client: Pick<
    StableLogicalRpcClient,
    'getState' | 'notifyForeground' | 'probeLivenessNow' | 'onStateChange'
  >,
  migrate: (profile: HostProfile, stale: () => boolean) => Promise<void>,
  renew: (old: WorldLease) => Promise<WorldLease>,
  foreground: () => boolean
) {
  let stopped = false
  let busy = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  function schedule(delay: number) {
    clearTimeout(timer)
    if (!stopped && !busy && foreground()) {
      timer = setTimeout(() => void check(), delay)
    }
  }
  function changed() {
    const state = client.getState()
    if (state === 'connected') {
      down = false
      failures = 0
      schedule(25000)
    } else if (state === 'disconnected' || state === 'auth-failed' || state === 'reconnecting') {
      // Repeated dial phases must not postpone recovery indefinitely.
      if (!timer || (failures === 0 && !down)) {
        down = true
        schedule(4500)
      }
    }
  }
  let down = false
  async function check() {
    timer = undefined
    if (stopped || busy || !foreground()) {
      return
    }
    const old = worldLease(id)
    if (!old) {
      return
    }
    if (client.getState() === 'connected') {
      down = false
      schedule(25000)
      client.probeLivenessNow?.()
      return
    }
    busy = true
    const stale = () =>
      stopped || !foreground() || worldLease(id) !== old || client.getState() === 'connected'
    let candidate: WorldLease | undefined
    try {
      client.notifyForeground('focus')
      if (stale()) {
        return
      }
      candidate = await renew(old)
      if (
        stale() ||
        candidate.uid !== old.uid ||
        candidate.nodeId !== old.nodeId ||
        candidate.profile.id !== id
      ) {
        return
      }
      await migrate(candidate.profile, stale)
      if (stopped || !replaceWorldLease(old, candidate)) {
        return
      }
      candidate = undefined
      void old.release()
    } catch {
      // Offline, desktop restarting, or access revoked. Never clear the login cookie.
    } finally {
      if (candidate) {
        void candidate.release()
      }
      busy = false
      down = client.getState() !== 'connected'
      failures = down ? Math.min(failures + 1, 5) : 0
      schedule(down ? Math.min(60000, 2500 * 2 ** failures) : 25000)
    }
  }
  const unsubscribe = client.onStateChange(changed)
  function wake() {
    if (stopped) {
      return
    }
    if (client.getState() === 'connected') {
      down = false
      schedule(25000)
      if (foreground()) {
        client.probeLivenessNow?.()
      }
    } else {
      schedule(1200)
    }
  }
  schedule(client.getState() === 'connected' ? 25000 : 15000)
  return {
    wake,
    stop() {
      stopped = true
      clearTimeout(timer)
      unsubscribe()
    }
  }
}
