import { getProjectCheckoutKey } from '../../../../../shared/project/grouping/project-grouping-settings'
import type { ProjectGroupingModel } from '../../../../../shared/sidebar-list/sections/project-section-grouping'
import type { Project, ProjectHostSetup } from '../../../../../shared/project/project-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

/** A member can also be an independent project. Never guess between two owning projects. */
export function groupProjectMembers(model: ProjectGroupingModel): ProjectGroupingModel {
  const anchors = new Map(
    model.projects.filter((p) => (p.members?.length ?? 0) > 1).map((p) => [p.id, p])
  )
  const groups = new Map<string, Project | null>()
  const hosts = new Set<string>()
  const setupsByRepo = new Map<string, ProjectHostSetup[]>()
  for (const setup of model.projectHostSetups) {
    hosts.add(JSON.stringify([setup.projectId, setup.hostId]))
    const existing = setupsByRepo.get(setup.repoId) ?? []
    existing.push(setup)
    setupsByRepo.set(setup.repoId, existing)
  }
  for (const project of anchors.values()) {
    for (const member of project.members ?? []) {
      if (!member.repoId) {
        continue
      }
      for (const setup of setupsByRepo.get(member.repoId) ?? []) {
        if (
          (member.sourceHostId && member.sourceHostId !== setup.hostId) ||
          !hosts.has(JSON.stringify([project.id, setup.hostId]))
        ) {
          continue
        }
        const id = keyOf(setup)
        groups.set(id, groups.has(id) && groups.get(id) !== project ? null : project)
      }
    }
  }
  if (!groups.size) {
    return model
  }
  const overrides = { ...model.groupingSettings?.overrides }
  const projectHostSetups = model.projectHostSetups.map((setup) => {
    // A repo that anchors a project keeps that section even when another
    // project also lists it. Both file lists retain the original membership.
    const project = anchors.get(setup.projectId) ?? groups.get(keyOf(setup))
    if (!project) {
      return setup
    }
    const grouped = { ...setup, projectId: project.id }
    overrides[getProjectCheckoutKey(grouped)] = 'repository'
    return grouped
  })
  return { ...model, projectHostSetups, groupingSettings: { ...model.groupingSettings, overrides } }
}
function keyOf(setup: Pick<ProjectHostSetup, 'hostId' | 'repoId'>) {
  return JSON.stringify([setup.hostId, setup.repoId])
}

export function projectOfRepo(
  grouping: ProjectGroupingModel,
  repoId: string,
  hostId: ExecutionHostId
) {
  const id = grouping.projectHostSetups.find(
    (s) => s.repoId === repoId && s.hostId === hostId
  )?.projectId
  return grouping.projects.find((p) => p.id === id)
}
