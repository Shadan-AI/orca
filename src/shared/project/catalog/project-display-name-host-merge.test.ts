import { carryProjectStateThroughIdentityChange } from './project-identity-succession'
import {
  getReposById,
  mergeUpdatedProjectCompatibilityProject
} from './project-compatibility-merge'
import { describe, expect, it } from 'vitest'
import type { Repo } from '../../repository/repo-types'
import { projectHostSetupProjectionFromRepos } from '../host-setup/project-host-setup-projection'
import { mergeFetchedHostProjectCatalog } from './project-compatibility-host-merge'
import type { ProjectCatalogRows } from './project-compatibility-merge'

const REMOTE_HOST_ID = 'runtime:env-a'

function repo(id: string, displayName: string, executionHostId: Repo['executionHostId']): Repo {
  return {
    id,
    path: `/work/${id}`,
    displayName,
    badgeColor: '#000000',
    addedAt: 1,
    kind: 'git',
    executionHostId,
    upstream: { owner: 'acme', repo: 'widget' }
  }
}

function foldHosts(
  repos: readonly Repo[],
  hostOrder: readonly string[],
  start: ProjectCatalogRows = { projects: [], projectHostSetups: [] }
): ProjectCatalogRows {
  let rows = start
  for (const hostId of hostOrder) {
    const hostRepos = repos.filter((entry) => (entry.executionHostId ?? 'local') === hostId)
    rows = mergeFetchedHostProjectCatalog({
      previous: rows,
      fetched: projectHostSetupProjectionFromRepos(hostRepos),
      repos,
      hostId
    })
  }
  return rows
}

describe('project display name across host refreshes', () => {
  it('shows the local checkout name whatever order hosts refresh in', () => {
    const repos = [
      repo('local-repo', 'My widget', 'local'),
      repo('remote-repo', 'widget', REMOTE_HOST_ID)
    ]
    for (const order of [
      ['local', REMOTE_HOST_ID, REMOTE_HOST_ID],
      [REMOTE_HOST_ID, 'local', REMOTE_HOST_ID],
      [REMOTE_HOST_ID, REMOTE_HOST_ID]
    ]) {
      const { projects } = foldHosts(repos, order)
      expect(projects.map((project) => project.displayName)).toEqual(['My widget'])
    }

    const renamed = [repo('local-repo', 'Renamed', 'local'), repos[1]!]
    expect(
      foldHosts(renamed, [REMOTE_HOST_ID, 'local', REMOTE_HOST_ID]).projects[0]?.displayName
    ).toBe('Renamed')

    const remoteOnly = foldHosts([repos[1]!], [REMOTE_HOST_ID])
    const renamedOnRemote = [repo('remote-repo', 'Remote renamed', REMOTE_HOST_ID)]
    expect(foldHosts(renamedOnRemote, [REMOTE_HOST_ID], remoteOnly).projects[0]?.displayName).toBe(
      'Remote renamed'
    )
  })
})

it('retains the edited collection name through a host rescan and repeated catalog refreshes', () => {
  const repos = [repo('anchor', 'Stage', REMOTE_HOST_ID)]
  const derived = projectHostSetupProjectionFromRepos(repos)
  const anchor = derived.projects[0]!
  const saved = mergeUpdatedProjectCompatibilityProject(
    anchor,
    {
      ...anchor,
      displayName: 'World',
      configUpdatedAt: 25,
      members: [
        { id: 'a', displayName: 'Stage', kind: 'git', repoId: 'anchor' },
        { id: 'b', displayName: 'Web', kind: 'git', repoId: 'web' }
      ]
    },
    { displayName: 'World' },
    getReposById(repos)
  )
  expect(saved.displayName).toBe('World')
  const scanned = carryProjectStateThroughIdentityChange(derived.projects, [saved]).projects
  expect(scanned[0]?.displayName).toBe('World')
  let previous: ProjectCatalogRows = {
    projects: derived.projects,
    projectHostSetups: derived.setups
  }
  for (const projects of [scanned, scanned, derived.projects]) {
    previous = mergeFetchedHostProjectCatalog({
      previous,
      fetched: { projects: [...projects], setups: derived.setups },
      repos,
      hostId: REMOTE_HOST_ID
    })
    expect(previous.projects[0]?.displayName).toBe('World')
    expect(previous.projects[0]?.members?.map((m) => m.id)).toEqual(['a', 'b'])
  }
})
