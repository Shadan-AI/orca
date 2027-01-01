import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'
import { groupProjectMembers, projectOfRepo } from './project-members'
import { planProjectRemoval } from './project-removal'

export function useProjectCollection(repoId: string, host: ExecutionHostId | null, header = false) {
  const web = isPairedWebClientWindow()
  const catalog = useAppStore((s) =>
    web && host ? getProjectHostSetupProjectionFromState(s) : null
  )
  const repos = useAppStore((s) => (web && host ? s.repos : null))
  return useMemo(() => {
    if (!catalog || !host || !repos) {
      return null
    }
    if (!header) {
      return planProjectRemoval(catalog, repos, repoId, host)
    }
    const project = projectOfRepo(
      groupProjectMembers({ projects: catalog.projects, projectHostSetups: catalog.setups }),
      repoId,
      host
    )
    const primary = project?.members?.[0]?.repoId
    if (!primary || !repos.some((r) => r.id === primary && getRepoExecutionHostId(r) === host)) {
      return null
    }
    return planProjectRemoval(catalog, repos, primary, host)
  }, [catalog, repos, host, repoId, header])
}
