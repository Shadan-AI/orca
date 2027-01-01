type Listener = (hostId: string, sessionId: string) => void
const listeners = new Set<Listener>()
export function onChatDeleted(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function notifyChatDeleted(hostId: string, sessionId: string): void {
  for (const listener of listeners) {
    listener(hostId, sessionId)
  }
}
