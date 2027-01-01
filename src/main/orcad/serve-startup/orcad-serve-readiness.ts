import { setTimeout as delay } from 'node:timers/promises'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { ServeReadiness } from '../../server/serve-readiness'
import type { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { buildServePairingReadiness } from '../../server/serve-pairing-readiness'
import type { OrcadHealth } from '../diagnostics/orcad-health'
import type { OrcadOptions } from './orcad-start-contract'
import { bindLocalWebPairing } from './orcad-local-web'

export async function buildOrcadServeReadiness(input: {
  options: OrcadOptions
  runtime: OrcaRuntimeService
  rpc: Pick<
    OrcaRuntimeRpcServer,
    'getWebSocketEndpoint' | 'createPairingOffer' | 'revokeRuntimeAccess'
  >
  registerCleanup: (cleanup: () => void) => void
  collectHealth: () => Promise<OrcadHealth>
}): Promise<ServeReadiness> {
  const localWeb = process.env.ORCA_LOCAL_WEB_IPC === '1'
  if (localWeb) {
    input.registerCleanup(bindLocalWebPairing(input.rpc, input.options))
    if (process.env.ORCA_MANAGED_BOTS_IPC === '1') {
      const { bindManagedBots } = await import('./orcad-local-bots')
      input.registerCleanup(await bindManagedBots(input.runtime, input.options))
    }
  }
  const pairing = await buildServePairingReadiness(input.options, input.rpc)
  let health = await input.collectHealth()
  // A cold daemon can miss its first 3s socket deadline on a busy host. Keep the private
  // supervisor waiting for a real spawn probe. Never retry a refused handshake or a bad PTY.
  if (localWeb) {
    for (const wait of [250, 750, 1500]) {
      if (health.terminalDaemon.selfTest.verdict !== 'unreachable' || !process.connected) {
        break
      }
      await delay(wait)
      if (!process.connected) {
        break
      }
      health = await input.collectHealth()
    }
  }
  return {
    runtimeId: input.runtime.getRuntimeId(),
    ...pairing,
    // WSL CLI reconciliation runs only in desktop launch, so no repair is pending here.
    managedWslCliReconciliation: 'settled',
    // Deployers inspect readiness health to reject hosts whose terminal daemon is unavailable.
    health
  }
}
