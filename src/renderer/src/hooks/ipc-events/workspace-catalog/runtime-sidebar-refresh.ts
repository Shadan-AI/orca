import { workspaceDiscoveryDeferred } from '@/startup/embedded-workspace-discovery'
import { settleAllOrThrowFirst } from '../../../../../shared/concurrency/map-with-concurrency'
import { useAppStore } from '../../../store'
import { refreshRuntimeProjectWorktreesAndLineage } from './runtime-project-refresh-scheduler'

export async function refreshRuntimeSidebar(
  environmentId: string,
  { refreshGroups = false } = {}
): Promise<void> {
  const store = useAppStore.getState()
  await store.fetchRuntimeEnvironmentRepos(environmentId, async (repos) => {
    // Connect and replay still update the project catalog and folder owners in chat view.
    const worktrees = workspaceDiscoveryDeferred()
      ? Promise.resolve()
      : refreshRuntimeProjectWorktreesAndLineage(
          environmentId,
          repos,
          store.fetchWorktrees,
          store.fetchWorktreeLineage
        )
    if (!refreshGroups) {
      return worktrees
    }
    // Folder owners need the new groups, but neither read should delay lineage.
    const owner = { runtimeEnvironmentId: environmentId }
    const folders = store.fetchProjectGroups(owner).then(() => store.fetchFolderWorkspaces(owner))
    await settleAllOrThrowFirst([worktrees, folders])
  })
}
