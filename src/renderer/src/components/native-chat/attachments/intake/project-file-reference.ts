import type { WorkspaceFileDragSource } from '@/lib/files/drop/workspace-file-drag'
import type { AppState } from '@/store/types'
import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'
import { getIndexedAllWorktrees } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { getConnectionIdFromState } from '@/lib/workspace/ownership/connection-owner-resolution'
import { projectFileGroup } from '@/components/sidebar/project-views/project-file-group'
import {
  isPathInsideOrEqual,
  isRuntimePathAbsolute
} from '../../../../../../shared/file-access/cross-platform-path'
import { parseExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { resolveNativeChatAttachmentHost } from '../uploads/native-chat-attachment-owner'

/** A delayed drop must still name the same project, checkouts and device. */
export function projectFileReferenceScope(
  state: AppState,
  source: WorkspaceFileDragSource,
  destination: string,
  paths: readonly string[]
): string | null {
  const host = source.executionHostId
  const route = parseExecutionHostId(host)
  if (
    !state.activeWorktreeId ||
    !route ||
    (source.runtimeEnvironmentId &&
      (route.kind !== 'runtime' || route.environmentId !== source.runtimeEnvironmentId)) ||
    resolveNativeChatAttachmentHost(state, source.workspaceId) !== host
  ) {
    return null
  }
  const connection = getConnectionIdFromState(state, destination)
  if (
    connection === undefined ||
    connection !== getConnectionIdFromState(state, source.workspaceId)
  ) {
    return null
  }
  const tree = state.getKnownWorktreeById(state.activeWorktreeId, host)
  const group = projectFileGroup({
    tree,
    hostId: state.activeWorkspaceExecutionHostId,
    worktrees: getIndexedAllWorktrees(selectWorktreesByRepo(state)),
    repos: state.repos,
    projection: getProjectHostSetupProjectionFromState(state),
    visits: state.projectFileVisits,
    profile: state.activeOrcaProfileId,
    request: state.rightSidebarRouteRequestId
  })
  if (!group || group.host !== host) {
    return null
  }
  const from = group.roots.find((r) => r.source?.id === source.workspaceId)
  const to = group.roots.find((r) => r.source?.id === destination)
  const root = from?.source?.path
  if (
    !root ||
    !to?.source ||
    !paths.every(
      (path) =>
        isRuntimePathAbsolute(path) &&
        !path.split(/[\\/]/).includes('..') &&
        isPathInsideOrEqual(root, path)
    )
  ) {
    return null
  }
  return JSON.stringify([
    state.activeOrcaProfileId,
    group.project.id,
    group.key,
    from.key,
    to.key,
    connection
  ])
}
