import type { Project } from '../../../../../shared/project/project-types'
import type { ProjectFileVisit } from '@/store/slices/right-sidebar/right-sidebar-state'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { AppState } from '@/store/types'
import {
  getWorktreeVisitKey,
  getWorktreeVisitTimestamp
} from '@/lib/workspace/activation/worktree-visit-recency'

export type ProjectWorkspace = { tree: Worktree; host: ExecutionHostId }

// Read the persisted visit stamps on click. A background chat message, a
// terminal writing output or the sidebar sort order must not redirect a visit.
export function lastProjectWorkspace(
  state: Pick<AppState, 'lastVisitedAtByWorktreeId' | 'unifiedTabsByWorktree'>,
  entries: readonly ProjectWorkspace[],
  primaryRepoId?: string,
  previous?: ReturnType<typeof visitedProjectFolder>
): ProjectWorkspace | undefined {
  if (!previous && entries.length <= 1) {
    return entries[0]
  }
  const ids = new Set<string>()
  const twins = new Set<string>()
  for (const { tree } of entries) {
    if (ids.has(tree.id)) {
      twins.add(tree.id)
    }
    ids.add(tree.id)
  }
  let last: ProjectWorkspace | undefined = previous
  let lastVisit = previous?.visitedAt ?? 0
  let lastFocus = 0
  for (const entry of entries) {
    const { tree, host } = entry
    const id = tree.id
    // Bare timestamps and unowned tabs from older sessions cannot identify a twin.
    const twin = twins.has(id)
    const visit =
      (twin
        ? state.lastVisitedAtByWorktreeId[getWorktreeVisitKey(id, host)]
        : getWorktreeVisitTimestamp(state.lastVisitedAtByWorktreeId, { id, hostId: host })) ?? 0
    let focus = 0
    for (const tab of state.unifiedTabsByWorktree[id] ?? []) {
      if (
        tab.worktreeId === id &&
        (tab.executionHostId === host || (!twin && !tab.executionHostId))
      ) {
        focus = Math.max(focus, tab.lastFocusedAt ?? 0)
      }
    }
    if (visit > lastVisit || (visit === lastVisit && focus > lastFocus)) {
      last = entry
      lastVisit = visit
      lastFocus = focus
    }
  }
  if (last || !primaryRepoId) {
    return last ?? entries[0]
  }
  const main = entries.filter((e) => e.tree.isMainWorktree && e.tree.repoId === primaryRepoId)
  return main.length === 1 ? main[0] : undefined
}

// Only a project the user actually chose can claim the shared folder for
// navigation. Revalidate membership and the checkout on each catalog change.
export function visitedProjectFolder(
  visit: ProjectFileVisit | undefined,
  project: Project,
  profileId: string | null,
  worktrees: readonly Worktree[],
  owner: (tree: Worktree) => ExecutionHostId
) {
  if (!visit || visit.profileId !== profileId || visit.projectId !== project.id) {
    return undefined
  }
  const tree = worktrees.find(
    (w) =>
      w.id === visit.worktreeId &&
      owner(w) === visit.host &&
      w.isMainWorktree &&
      w.instanceId === visit.instanceId &&
      w.path === visit.path
  )
  if (
    !tree ||
    !project.members?.some(
      (m) =>
        m.repoId === tree.repoId &&
        (!m.sourceHostId || m.sourceHostId === visit.host) &&
        (!m.sourcePath || m.sourcePath === tree.path)
    )
  ) {
    return undefined
  }
  return { tree, host: visit.host, visitedAt: visit.visitedAt, request: visit.request }
}
