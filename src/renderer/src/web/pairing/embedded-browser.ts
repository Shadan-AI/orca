import { parseWebPairingInput } from './web-pairing'
import {
  createStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment
} from './web-runtime-environment'
import { getRemoteRuntimeStatus } from '../runtime/client/web-runtime-calls'
import { subscribeWebRuntimeStatus } from '../runtime/client/web-runtime-session'
import { markRuntimeEnvironmentCompatible } from '../../runtime/rpc/compatibility/runtime-compatibility-cache'
import { isRuntimeStatusCompatible } from '../../runtime/rpc/compatibility/runtime-protocol-compat'
import { embeddedEnvironmentId } from './embedded-scope'

// Only a same-origin parent holding this frame's transferred port can supply a pairing.
export async function connectEmbeddedBrowser(): Promise<boolean> {
  if (!embeddedEnvironmentId) {
    return true
  }
  const channel = new MessageChannel()
  const port = channel.port1
  const report = (state: string): void => port.postMessage({ state })
  try {
    const input = await new Promise<{ id: string; pairing: string; name: string }>(
      (resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Host timeout')), 60_000)
        port.onmessage = ({ data }) => {
          clearTimeout(timer)
          port.onmessage = null
          resolve(data)
        }
        window.parent.postMessage({ type: 'cogniton-orca/v1' }, window.location.origin, [
          channel.port2
        ])
      }
    )
    const offer = parseWebPairingInput(input.pairing)
    if (!offer || offer.scope !== 'runtime' || !/^[0-9a-f-]{36}$/.test(input.id)) {
      throw new Error('Invalid local pairing')
    }
    const endpoint = new URL(`/ws/orca/${input.id}`, window.location.origin)
    endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
    const environment = createStoredWebRuntimeEnvironment({
      name: input.name,
      offer: { ...offer, endpoint: endpoint.href }
    })
    saveStoredWebRuntimeEnvironment({
      ...environment,
      id: embeddedEnvironmentId,
      sessionOnly: true
    })
    const status = await getRemoteRuntimeStatus()
    if (status.deviceScope !== 'runtime') {
      throw new Error('Runtime access required')
    }
    // Reuse this live handshake for the paired catalog's capability checks.
    if (isRuntimeStatusCompatible(status)) {
      markRuntimeEnvironmentCompatible(embeddedEnvironmentId, status)
    }
    let latest = 0
    port.onmessage = ({ data }) => {
      const generation = ++latest
      if (
        data?.type !== 'workbench.focus' ||
        typeof data.requestId !== 'string' ||
        !data.location
      ) {
        return
      }
      const current = () => generation === latest
      const done = (status: string) => {
        if (current()) {
          port.postMessage({ type: 'workbench.focused', requestId: data.requestId, status })
        }
      }
      void import('./embedded-bot')
        .then(({ openEmbeddedBot }) => openEmbeddedBot(data.location, current))
        .then(done, () => done('unavailable'))
    }
    report('connected')
    subscribeWebRuntimeStatus((snapshot) => {
      if (snapshot.verification === 'blocked' || snapshot.retired) {
        report('blocked')
      } else if (snapshot.transport === 'disconnected') {
        report('disconnected')
      } else if (snapshot.verification === 'verified' && snapshot.transport === 'ready') {
        report('connected')
      }
    })
    return true
  } catch {
    report('failed')
    port.close()
    return false
  }
}
