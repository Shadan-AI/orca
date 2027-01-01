import { ProjectFolderTitle } from './FileExplorerToolbar'
import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Folder, FolderOpen } from 'lucide-react'
import { useAppStore } from '@/store'
import { useProjectHostSetupProjection } from '@/store/projects/use-project-host-setup-projection'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import { useTranslate } from '@/i18n/use-translate'
import { ExplorerFolder } from './explorer-folder'
import { projectFileGroup } from '@/components/sidebar/project-views/project-file-group'
import { writeProjectFolderDrag } from '@/lib/files/drop/chat-file-drag'
import {
  getFileExplorerOperationOwner,
  getFileExplorerOperationExecutionHostId
} from '../navigation/file-explorer-operation-owner'
import { cn } from '@/lib/class-names'

// Browsing a member only changes the explorer. The current workspace keeps its tab groups.
export function ProjectFiles({ children }: { children: React.ReactNode }) {
  const t = useTranslate()
  const tree = useActiveWorktree()
  const hostId = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const repos = useAppStore((s) => s.repos)
  const worktrees = useAllWorktrees()
  const projection = useProjectHostSetupProjection()
  const request = useAppStore((s) => s.rightSidebarRouteRequestId)
  const activeFileId = useAppStore((s) => s.activeFileId)
  const fileOwner = useAppStore((s) =>
    activeFileId ? s.openFiles.find((file) => file.id === activeFileId)?.worktreeId : undefined
  )
  const revealOwner = useAppStore((s) => s.pendingExplorerReveal?.worktreeId)
  const [selection, setSelection] = useState<{
    scope: string
    folder: string | null
    fileId: string | null
  } | null>(null)
  const visits = useAppStore((s) => s.projectFileVisits)
  const profile = useAppStore((s) => s.activeOrcaProfileId)
  const group = useMemo(() => {
    return projectFileGroup({
      tree,
      worktrees,
      repos,
      hostId,
      projection,
      visits,
      profile,
      request
    })
  }, [tree, worktrees, repos, hostId, projection, visits, profile, request])
  if (!group || !tree) {
    return children
  }
  const { project, host, roots, key } = group
  const scope = JSON.stringify([profile, project.id, key, request])
  const rootFor = (id?: string) =>
    id ? roots.find((root) => root.source?.id === id)?.key : undefined
  const requested = rootFor(revealOwner)
  const followFile = selection?.fileId !== activeFileId && rootFor(fileOwner)
  const manual =
    selection?.scope === scope &&
    (selection.folder === null || roots.some((root) => root.key === selection.folder))
  const selected =
    requested || followFile || (manual ? selection.folder : (rootFor(fileOwner) ?? key))
  if (
    selection?.scope !== scope ||
    selection.fileId !== activeFileId ||
    selection.folder !== selected
  ) {
    setSelection({ scope, folder: selected, fileId: activeFileId })
  }
  const unavailable = t(
    'sidebar.projectView.readError',
    'Folder unavailable. Check the host and permissions.'
  )
  return (
    <div
      data-project-files=""
      className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-sleek"
    >
      <div className="shrink-0 truncate px-2 py-1.5 text-xs font-semibold">
        {project.displayName}
      </div>
      {roots.map(({ member, source, key: next }) => {
        const expanded = !!source && next === selected
        const Chevron = expanded ? ChevronDown : ChevronRight
        const Icon = expanded ? FolderOpen : Folder
        const title = (
          <button
            key={member.id}
            type="button"
            className={cn(
              'flex h-7 items-center gap-1.5 rounded-md text-left text-xs hover:bg-accent disabled:opacity-50',
              expanded ? 'min-w-0 flex-1 font-medium' : 'w-full shrink-0 px-2'
            )}
            title={source?.path ?? unavailable}
            disabled={!source}
            aria-expanded={expanded}
            draggable={!!source}
            onDragStart={(event) => {
              const owner = source && getFileExplorerOperationOwner(source.id)
              if (!source || getFileExplorerOperationExecutionHostId(owner) !== host) {
                event.preventDefault()
                return
              }
              writeProjectFolderDrag(event.dataTransfer, source.path, {
                workspaceId: source.id,
                executionHostId: host,
                runtimeEnvironmentId: owner?.kind === 'runtime' ? owner.environmentId : undefined
              })
            }}
            onClick={() =>
              next && setSelection({ scope, folder: expanded ? null : next, fileId: activeFileId })
            }
          >
            <Chevron className="size-3 shrink-0 text-muted-foreground" />
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{member.displayName}</span>
          </button>
        )
        return expanded ? (
          <ProjectFolderTitle key={member.id} value={title}>
            <div className="flex min-h-48 flex-1 flex-col [&_[data-explorer-toolbar]]:bg-accent">
              <ExplorerFolder value={{ source, placementWorkspaceId: tree.id, host }}>
                {children}
              </ExplorerFolder>
            </div>
          </ProjectFolderTitle>
        ) : (
          title
        )
      })}
    </div>
  )
}
