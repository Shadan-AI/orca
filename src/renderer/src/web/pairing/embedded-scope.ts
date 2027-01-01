const scope =
  typeof window !== 'undefined' && window.parent !== window
    ? new URLSearchParams(window.location?.search).get('cogniton')
    : null

export const embeddedScope = scope && /^[0-9a-f]{64}$/.test(scope) ? scope : null
export const embeddedEnvironmentId = embeddedScope ? `web-${embeddedScope}` : null
export const webStoragePrefix = embeddedScope ? `cogniton.${embeddedScope}.` : ''
export const compactWorkbench = embeddedScope ? window.matchMedia('(max-width: 760px)') : null

// A temporary narrow view may change panel visibility but must not overwrite the desktop layout.
export function persistentUpdates<T extends { sidebarOpen?: boolean; rightSidebarOpen?: boolean }>(
  updates: T
): T {
  if (!compactWorkbench?.matches) {
    return updates
  }
  const copy = { ...updates }
  delete copy.sidebarOpen
  delete copy.rightSidebarOpen
  return copy
}
