import type { GlobalSettings } from './global-settings-types'

// A new remote workbench must not pre-authorize agent actions or trust opened folders.
export const embeddedProfileDefaults = {
  agentPermissionDefault: 'ask',
  nativeChatPermissionMode: 'ask',
  agentWorkspaceTrustEnabled: false
} as const satisfies Partial<GlobalSettings>
