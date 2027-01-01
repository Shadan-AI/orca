import type { Project } from '../../../../shared/project/project-types'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'

// Older hosts rebuild project rows from the primary checkout during a repo scan.
// Keep the owner's confirmed name for that exact config revision, never across
// another host, a different set of members, or a newer edit.
function storageKey(environmentId: string, project: Project): string {
  return `orca.importedProjectName.v1.${JSON.stringify([environmentId, project.id])}`
}

function revision(project: Project) {
  return JSON.stringify([project.configUpdatedAt, project.members?.map((m) => m.id)])
}

export function rememberImportedProjectName(environmentId: string, project: Project): void {
  if (!isPairedWebClientWindow() || !project.members?.length || !project.configUpdatedAt) {
    return
  }
  try {
    window.localStorage.setItem(
      storageKey(environmentId, project),
      JSON.stringify({ version: revision(project), name: project.displayName })
    )
  } catch {
    // Blocked storage must not turn a successful owner edit into an import failure.
  }
}

export function restoreImportedProjectName(environmentId: string, project: Project): Project {
  if (!isPairedWebClientWindow() || !project.members?.length || !project.configUpdatedAt) {
    return project
  }
  try {
    const saved = window.localStorage.getItem(storageKey(environmentId, project))
    if (!saved) {
      return project
    }
    const label: unknown = JSON.parse(saved)
    if (
      label &&
      typeof label === 'object' &&
      'version' in label &&
      label.version === revision(project) &&
      'name' in label &&
      typeof label.name === 'string' &&
      label.name.trim() &&
      label.name !== project.displayName
    ) {
      return { ...project, displayName: label.name }
    }
  } catch {
    // A missing or unreadable browser preference never blocks project discovery.
  }
  return project
}
