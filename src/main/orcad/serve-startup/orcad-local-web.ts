import { pairedWorkbench, revokeWorkbenchLease } from '../../bots/managed/managed-session'
import type { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { orcadSupervisorOwnsLifetime } from '../host-lifecycle/orcad-supervisor-channel'
import type { OrcadOptions } from './orcad-start-contract'

// Only the parent of a dedicated, loopback-only server can provision its embedded browsers.
export function bindLocalWebPairing(
  rpc: Pick<OrcaRuntimeRpcServer, 'createPairingOffer' | 'revokeRuntimeAccess'>,
  options: OrcadOptions
): () => void {
  if (
    !orcadSupervisorOwnsLifetime() ||
    !process.connected ||
    !process.send ||
    options.bind !== '127.0.0.1' ||
    !options.refusePublic ||
    !options.noPairing ||
    options.pairingAddress
  ) {
    throw new Error('Local web pairing requires a private supervised server')
  }
  const leases = new Map<string, string>()
  const revoke = (id: string): void => {
    const device = leases.get(id)
    if (device) {
      revokeWorkbenchLease(id, (child) => rpc.revokeRuntimeAccess(child))
      leases.delete(id)
    }
  }
  const receive = (message: unknown): void => {
    if (!message || typeof message !== 'object' || !('id' in message) || !('type' in message)) {
      return
    }
    const { id, type } = message
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) {
      return
    }
    if (type === 'local-web.revoke') {
      revoke(id)
      return
    }
    if (type !== 'local-web.pair' || !process.connected || leases.has(id)) {
      return
    }
    const offer =
      leases.size < 8 &&
      rpc.createPairingOffer({
        name: 'Cogniton Web',
        scope: 'runtime',
        reach: 'this-computer',
        rotate: true,
        offerTtlMs: 90_000
      })
    if (offer && offer.available) {
      pairedWorkbench(offer.deviceId, id)
      leases.set(id, offer.deviceId)
      process.send?.({ type: 'local-web.offer', id, pairing: offer.pairingUrl })
    } else {
      process.send?.({ type: 'local-web.offer', id, pairing: null })
    }
  }
  process.on('message', receive)
  return () => {
    process.off('message', receive)
    for (const id of leases.keys()) {
      revoke(id)
    }
  }
}
