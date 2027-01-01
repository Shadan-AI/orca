import { embeddedScope } from '../web/pairing/embedded-scope'

// One latch per embedded document. Switching back to chats must not cancel a live scan.
let requested = !embeddedScope
const firstSelection = Promise.withResolvers<void>()

export function workspaceDiscoveryDeferred(): boolean {
  return !requested
}

export function requestWorkspaceDiscovery(): void {
  requested = true
  firstSelection.resolve()
}

export function waitForWorkspaceDiscovery(): Promise<void> {
  return firstSelection.promise
}
