import { timeRendererStartupStep } from '../../startup/startup-diagnostics'
import { embeddedEnvironmentId } from '../../web/pairing/embedded-scope'
import type { StartupActions } from './startup-actions-selector'

/** The paired host is already known. Overlap its live read with preferences, but never
 * merge before pending removals, manual order and the UI write baseline are restored. */
export function prepareStartupCatalog(
  actions: Pick<StartupActions, 'fetchReposForAllHosts'>,
  preferences: Promise<unknown>,
  isCancelled: () => boolean
): () => Promise<void> {
  const environmentId = embeddedEnvironmentId
  if (!environmentId) {
    return () =>
      timeRendererStartupStep('fetch-repos-local', () =>
        actions.fetchReposForAllHosts({ remoteHosts: 'skip' })
      )
  }
  const pending = timeRendererStartupStep('fetch-repos-local', () =>
    actions.fetchReposForAllHosts({
      remoteHosts: 'skip',
      pairedStartup: {
        environmentId,
        isCancelled,
        beforeMerge: () =>
          preferences.then(
            () => !isCancelled(),
            () => false
          )
      }
    })
  )
  // The caller first awaits preferences, which may fail or outlive this read.
  pending.catch(() => {})
  return () => pending
}
