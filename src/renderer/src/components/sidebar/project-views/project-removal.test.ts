import { describe, expect, it } from 'vitest'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ProjectMember } from '../../../../../shared/project/project-types'
import { projectHostSetupProjectionFromRepos } from '../../../../../shared/project/host-setup/project-host-setup-projection'
import { importMemberId, planProjectRemoval, sameProjectMembers } from './project-removal'

function collection() {
  const repos: Repo[] = ['stage', 'web', 'assets', 'tools', 'api'].map((id) => ({
    id,
    displayName: id,
    path: `/work/${id}`,
    addedAt: 1,
    badgeColor: '#000',
    kind: 'git',
    executionHostId: 'runtime:a'
  }))
  const catalog = projectHostSetupProjectionFromRepos(repos)
  function member(repo: Repo): ProjectMember {
    return {
      id: importMemberId(repo.id, repo.id === 'tools'),
      displayName: repo.id,
      repoId: repo.id,
      sourcePath: repo.path,
      sourceHostId: 'runtime:a',
      kind: 'git'
    }
  }
  const primary = catalog.projects.find((p) => p.sourceRepoIds.includes('stage'))!
  primary.members = repos.slice(0, 4).map(member)
  const existing = catalog.projects.find((p) => p.sourceRepoIds.includes('api'))!
  existing.members = [member(repos[4]), member(repos[2])]
  return { repos, catalog, primary }
}

describe('removing a multi-folder project', () => {
  it('removes only exclusive registrations, leaves the anchor until last and can resume after a failure', () => {
    const { catalog, repos, primary } = collection()
    primary.members![0].id = 'legacy-member'
    const plan = planProjectRemoval(catalog, repos, 'stage', 'runtime:a')!
    expect(plan.blocked).toBe(false)
    expect(plan.remove.map((r) => r.id)).toEqual(['web', 'stage'])
    expect(plan.keep.map((r) => r.id)).toEqual(['assets', 'tools'])
    const remaining = repos.filter((r) => r.id !== 'web')
    expect(
      planProjectRemoval(catalog, remaining, 'stage', 'runtime:a')?.remove.map((r) => r.id)
    ).toEqual(['stage'])
    expect(planProjectRemoval(catalog, repos, 'web', 'runtime:a')).toBeNull()
    expect(planProjectRemoval(catalog, repos, 'stage', 'runtime:b')).toBeNull()
  })
  it('protects a pre-existing primary folder and refuses a stale path or changed membership', () => {
    const { catalog, repos, primary } = collection()
    primary.members![0].id = importMemberId('stage', true)
    const plan = planProjectRemoval(catalog, repos, 'stage', 'runtime:a')!
    expect(plan.remove.map((r) => r.id)).toEqual(['web'])
    expect(sameProjectMembers(primary, { ...primary, members: primary.members!.slice(1) })).toBe(
      false
    )
    repos[1].path = '/different'
    expect(planProjectRemoval(catalog, repos, 'stage', 'runtime:a')?.blocked).toBe(true)
  })
})
