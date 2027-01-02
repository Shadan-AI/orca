import type { KnownAppUpdate } from '../storage/app-update-preferences'

// The page bundle cannot see the native app's install source.
export const isGooglePlayInstall = false
export const isWorldAndroid =
  typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)

// The page bundle must not carry the checker; the wall inside the page keeps the fallback link.
export function useWallAppUpdate(): KnownAppUpdate | null {
  return null
}
