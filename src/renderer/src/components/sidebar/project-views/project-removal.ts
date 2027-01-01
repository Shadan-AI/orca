import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { Project } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ProjectHostSetupProjection } from '../../../../../shared/project/host-setup/project-host-setup-projection'

// Member IDs are opaque on existing hosts. Remember which checkouts predate
// import without changing the wire format. Re-import always retains the ID.
export function importMemberId(uuid: string, existing: boolean): string {
  return (existing ? 'linked-' : 'imported-') + uuid
}

export function planProjectRemoval(
  catalog: ProjectHostSetupProjection,
  repos: readonly Repo[],
  anchorId: string,
  host: ExecutionHostId
) {
  const setup = catalog.setups.find((s) => s.repoId === anchorId && s.hostId === host)
  const project = catalog.projects.find((p) => p.id === setup?.projectId)
  const members = project?.members
  if (
    !project ||
    !members ||
    members.length < 2 ||
    members[0].repoId !== anchorId ||
    !members[0].sourceHostId ||
    members[0].sourceHostId !== host ||
    !members[0].sourcePath
  ) {
    return null
  }
  const onHost = repos.filter((r) => getRepoExecutionHostId(r) === host)
  const protectedRepos = new Set<string>()
  for (const other of catalog.projects) {
    if (other.id === project.id) {
      continue
    }
    for (const m of other.members ?? []) {
      if (m.repoId && (!m.sourceHostId || m.sourceHostId === host)) {
        protectedRepos.add(m.repoId)
      }
    }
  }
  const remove: Repo[] = []
  const keep: Repo[] = []
  const anchor = onHost.find((r) => r.id === anchorId)
  if (!anchor) {
    return null
  }
  const seen = new Set<string>()
  let blocked =
    project.isStandalone === true ||
    catalog.setups.some((s) => s.projectId === project.id && s.hostId !== host)
  for (const m of members) {
    if (!m.repoId || m.sourceHostId !== host || !m.sourcePath || seen.has(m.repoId)) {
      blocked = true
      continue
    }
    seen.add(m.repoId)
    const matches = onHost.filter((r) => r.id === m.repoId)
    const repo = matches[0]
    // A partially completed removal can be resumed. Never follow a reused ID.
    if (!repo) {
      continue
    }
    if (
      matches.length !== 1 ||
      repo.path !== m.sourcePath ||
      repo.connectionId ||
      !catalog.setups.some((s) => s.hostId === host && s.repoId === repo.id && s.path === repo.path)
    ) {
      blocked = true
      continue
    }
    if (protectedRepos.has(repo.id) || m.id.startsWith('linked-')) {
      keep.push(repo)
    } else {
      remove.push(repo)
    }
  }
  return { project, anchor, host, remove: remove.toReversed(), keep, blocked }
}

export type ProjectRemovalPlan = NonNullable<ReturnType<typeof planProjectRemoval>>

export function sameProjectMembers(left: Project, right: Project): boolean {
  return (
    left.id === right.id &&
    left.configUpdatedAt === right.configUpdatedAt &&
    left.members?.length === right.members?.length &&
    !!left.members?.every((m, i) => {
      const other = right.members?.[i]
      return (
        m.id === other?.id &&
        m.repoId === other.repoId &&
        m.sourceHostId === other.sourceHostId &&
        m.sourcePath === other.sourcePath
      )
    })
  )
}
