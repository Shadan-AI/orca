import { useState } from 'react'
import { Ellipsis, FolderOpen, Pencil, Settings2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'
import { openProjectWorkspace } from './open-project-workspace'
import {
  getRepoExecutionHostId,
  getWorktreeExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { Project } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'

export function ProjectActions({
  project,
  repo,
  settings,
  onOpenFiles
}: {
  project: Project
  repo: Repo
  settings: () => void
  onOpenFiles?: () => void
}) {
  const t = useTranslate()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const host = getRepoExecutionHostId(repo)
  const rename = t('sidebar.projectView.rename', 'Rename project')
  const name = t('sidebar.projectView.name', 'Project name')
  const menu = t(
    'auto.components.sidebar.WorktreeList.609633a9e6',
    'Project actions for {{value0}}',
    { value0: project.displayName }
  )
  const showFiles = () => {
    const candidates = selectWorktreesByRepo(useAppStore.getState())[repo.id]?.filter(
      (tree) =>
        tree.isMainWorktree &&
        getWorktreeExecutionHostId(tree, repo) === host &&
        tree.path === repo.path
    )
    if (
      candidates?.length !== 1 ||
      !openProjectWorkspace({ tree: candidates[0], host }, 'resume', project.id)
    ) {
      toast.error(
        t('sidebar.projectView.readError', 'Folder unavailable. Check the host and permissions.')
      )
    }
  }
  async function submit() {
    const value = draft?.trim()
    if (!value || saving) {
      return
    }
    setSaving(true)
    const saved = await appStoreActions.updateProject(project.id, { displayName: value }, host)
    setSaving(false)
    if (saved) {
      setDraft(null)
    }
  }
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            data-repo-header-action=""
            title={menu}
            aria-label={menu}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Ellipsis className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <DropdownMenuItem onSelect={onOpenFiles ?? showFiles}>
            <FolderOpen />
            {t('sidebar.projectView.openFiles', 'Open project files')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDraft(project.displayName)}>
            <Pencil />
            {rename}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={settings}>
            <Settings2 />
            {t('sidebar.projectView.settings', 'Project settings')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() =>
              appStoreActions.openModal('confirm-remove-folder', {
                repoId: repo.id,
                hostId: host,
                displayName: project.displayName
              })
            }
          >
            <Trash2 />
            {t('sidebar.projectView.remove', 'Remove project…')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {draft !== null && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !saving) {
              setDraft(null)
            }
          }}
        >
          <DialogContent
            aria-describedby={undefined}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <DialogTitle>{rename}</DialogTitle>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                void submit()
              }}
            >
              <Input
                autoFocus
                aria-label={name}
                value={draft}
                disabled={saving}
                onChange={(e) => setDraft(e.target.value)}
              />
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => setDraft(null)}
                >
                  {t('common.cancel', 'Cancel')}
                </Button>
                <Button type="submit" disabled={saving || !draft.trim()}>
                  {t('common.save', 'Save')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
