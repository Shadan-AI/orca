import { visitedProjectFolder } from './project-workspace'
import { groupProjectMembers, projectOfRepo } from './project-members'
import { getWorktreeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { AppState } from '@/store/types'
import type { ProjectHostSetupProjection } from '../../../../../shared/project/host-setup/project-host-setup-projection'

export function projectFileGroup({
  tree,
  worktrees,
  repos,
  hostId,
  projection,
  visits,
  profile,
  request
}: {
  tree: Worktree | null | undefined
  worktrees: readonly Worktree[]
  repos: AppState['repos']
  hostId: AppState['activeWorkspaceExecutionHostId']
  projection: ProjectHostSetupProjection
  visits: AppState['projectFileVisits']
  profile: AppState['activeOrcaProfileId']
  request: number
}) {
  if (!tree?.isMainWorktree || tree.taskFolderRoot || tree.taskFolderMembers?.length) {
    return null
  }
  const owner = (w: Worktree) =>
    getWorktreeExecutionHostId(
      w,
      repos.find((r) => r.id === w.repoId)
    )
  const host = hostId ?? owner(tree)
  const keyOf = (w: Worktree) => JSON.stringify([host, w.id, w.instanceId, w.path])
  const key = keyOf(tree)
  const preferred = projection.projects.find((p) => {
    const visit = visits.get(p.id)
    return (
      visit &&
      visit.request === request &&
      visit.host === host &&
      visitedProjectFolder(visit, p, profile, [tree], owner)
    )
  })
  const project =
    preferred ||
    projectOfRepo(
      groupProjectMembers({
        projects: projection.projects,
        projectHostSetups: projection.setups
      }),
      tree.repoId,
      host
    )
  if (!project?.members?.length) {
    return null
  }
  const roots = project.members
    .filter((m) => !m.sourceHostId || m.sourceHostId === host)
    .map((m) => {
      const matches = worktrees.filter(
        (w) =>
          w.isMainWorktree &&
          w.repoId === m.repoId &&
          owner(w) === host &&
          (!m.sourcePath || m.sourcePath === w.path)
      )
      const source = matches.length === 1 ? matches[0] : undefined
      return { member: m, source, key: source && keyOf(source) }
    })
  return roots.length > 1 && roots.some((r) => r.key === key) ? { project, host, roots, key } : null
}
