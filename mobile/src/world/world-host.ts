import type { WorldLease } from './world-api'
import type { HostCatalogEntry } from '../host-catalog/host-profile'

export function isWorldHostId(hostId: string): boolean {
  return hostId.startsWith('world-')
}

// Session-only credentials never join the durable QR pairing or device key stores.
const sessions = new Map<string, WorldLease>()
export function worldExpired(uid: string | undefined) {
  return Array.from(sessions.values()).some((entry) => entry.uid !== uid)
}
export function worldNode(id: string) {
  return sessions.get(id)?.nodeId
}
export function nodeProfile(node: string) {
  return Array.from(sessions.values()).find((s) => s.nodeId === node)?.profile
}
export function worldHost(id: string) {
  return sessions.get(id)?.profile
}
export function worldProfiles() {
  return Array.from(sessions.values(), (entry) => entry.profile)
}
export function worldCatalog(): HostCatalogEntry[] {
  return worldProfiles().map((profile) => ({
    id: profile.id,
    name: profile.name,
    endpoint: profile.endpoint,
    publicKeyB64: profile.publicKeyB64,
    lastConnected: profile.lastConnected,
    credentialStatus: 'ready',
    profile
  }))
}
export function registerWorldHost(value: WorldLease) {
  if (sessions.has(value.profile.id)) {
    throw new Error('Already connected')
  }
  sessions.set(value.profile.id, value)
}
export async function removeWorldHost(id: string) {
  const current = sessions.get(id)
  if (!current) {
    return
  }
  sessions.delete(id)
  await current.release()
}

export function worldLease(id: string) {
  return sessions.get(id)
}
export function replaceWorldLease(previous: WorldLease, next: WorldLease) {
  if (
    sessions.get(previous.profile.id) !== previous ||
    previous.profile.id !== next.profile.id ||
    previous.nodeId !== next.nodeId ||
    previous.uid !== next.uid
  ) {
    return false
  }
  sessions.set(next.profile.id, next)
  return true
}
