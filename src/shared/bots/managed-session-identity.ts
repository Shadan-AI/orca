/** Protected chats keep the same identity across the Bot tab, RPC and journal.
 * This namespace is a restriction, never proof of access. */
export const managedSessionPrefix = 'cogniton_'

export function isManagedSession(id: unknown): boolean {
  return typeof id === 'string' && id.startsWith(managedSessionPrefix)
}
