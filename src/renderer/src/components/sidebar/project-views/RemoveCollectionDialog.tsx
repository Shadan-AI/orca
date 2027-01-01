import { useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle
} from '@/components/ui/dialog'
import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'
import { countOpenRepoTerminalTabs } from '@/store/repos/repo-removal'
import { repoMatchesHostIdentity } from '@/store/repos/repo-host-identity'
import { getRecipeVmRemovalTargets } from '@/store/repos/recipe-vm-project-removal'
import {
  blockRemovalForUnsavedFiles,
  projectRemovalTargets
} from '../workspace-actions/deletion/removal-unsaved-files'
import { planProjectRemoval, sameProjectMembers, type ProjectRemovalPlan } from './project-removal'
import {
  fetchProjectHostSetupCompatibility,
  getProjectSetupRuntimeTarget
} from '@/store/projects/project-host-routing'

const state = () => useAppStore.getState()

async function runRemoval(
  plan: ProjectRemovalPlan,
  terminals: number,
  changed: string,
  failed: string,
  close: () => void
) {
  const { project, host, anchor, remove, keep } = plan
  function checkRemaining(remaining: typeof remove) {
    const s = state()
    const next = planProjectRemoval(
      getProjectHostSetupProjectionFromState(s),
      s.repos,
      anchor.id,
      host
    )
    if (
      !next ||
      next.blocked ||
      !sameProjectMembers(next.project, project) ||
      next.remove.length !== remaining.length ||
      next.remove.some(
        (r, i) =>
          r.id !== remaining[i].id ||
          r.path !== remaining[i].path ||
          getRecipeVmRemovalTargets(s, r, host) !== null
      ) ||
      remaining.reduce((sum, r) => sum + countOpenRepoTerminalTabs(s, r.id, host), 0) > terminals
    ) {
      throw new Error(changed)
    }
    const targets = projectRemovalTargets(
      s,
      remaining.map((r) => ({ repoId: r.id, hostId: host }))
    )
    return !blockRemovalForUnsavedFiles(useAppStore.getState, targets, project.displayName)
  }
  try {
    const target = getProjectSetupRuntimeTarget(host)
    if (target.kind === 'environment') {
      const fresh = await fetchProjectHostSetupCompatibility(target)
      const live = fresh && planProjectRemoval(fresh, state().repos, anchor.id, host)
      if (
        !live ||
        live.blocked ||
        !sameProjectMembers(live.project, project) ||
        live.remove.length !== remove.length ||
        live.remove.some((r, i) => r.id !== remove[i].id)
      ) {
        throw new Error(changed)
      }
    }
    // Keep the anchor until the last successful removal. A failed step must
    // leave the remaining folders grouped and allow a deliberate retry.
    for (const [i, repo] of remove.entries()) {
      if (!checkRemaining(remove.slice(i))) {
        return
      }
      await state().removeProject(repo.id, { hostId: host, errorFeedback: 'silent' })
      if (state().repos.some((r) => repoMatchesHostIdentity(r, repo.id, host))) {
        throw new Error(failed)
      }
    }
    if (keep.some((r) => r.id === anchor.id)) {
      if (!checkRemaining([])) {
        return
      }
      if (
        !(await state().updateProject(
          project.id,
          { members: [], displayName: anchor.displayName },
          host
        ))
      ) {
        throw new Error(failed)
      }
    }
    close()
  } catch (e) {
    toast.error(e instanceof Error && e.message === changed ? changed : failed)
  }
}

export function RemoveCollectionDialog({
  plan,
  close
}: {
  plan: ProjectRemovalPlan
  close: () => void
}) {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const { project, host, remove, keep } = plan
  const terminals = useAppStore((s) =>
    remove.reduce((count, r) => count + countOpenRepoTerminalTabs(s, r.id, host), 0)
  )
  const changed = t(
    'sidebar.projectView.changed',
    'Folder ownership changed or could not be verified. Refresh and review the project before removing it.'
  )
  const failed = t(
    'sidebar.projectView.stopped',
    'Removal stopped. Check the remaining folders and device permissions before retrying.'
  )
  async function confirm() {
    if (busy || plan.blocked) {
      return
    }
    setBusy(true)
    await runRemoval(plan, terminals, changed, failed, close)
    setBusy(false)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          close()
        }
      }}
    >
      <DialogContent surface="security" showCloseButton={false}>
        <DialogTitle>
          {t(
            'auto.components.settings.RepositoryRemoveProjectSection.dialogTitle',
            'Remove {{name}}?',
            { name: project.displayName }
          )}
        </DialogTitle>
        <DialogDescription>
          {t(
            'sidebar.projectView.removeInfo',
            'Remove this project and its listed workspaces from Orca on this device. Files stay on disk.'
          )}
        </DialogDescription>
        <div className="max-h-64 space-y-3 overflow-y-auto scrollbar-sleek">
          {remove.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium">
                {t('sidebar.projectView.removing', 'Remove from Orca')}
              </p>
              {remove.toReversed().map((r) => (
                <div className="break-all text-xs text-muted-foreground" key={r.id}>
                  {r.path}
                </div>
              ))}
            </div>
          )}
          {keep.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium">
                {t('sidebar.projectView.keeping', 'Keep existing or shared folders')}
              </p>
              {keep.map((r) => (
                <div className="break-all text-xs text-muted-foreground" key={r.id}>
                  {r.path}
                </div>
              ))}
            </div>
          )}
        </div>
        {terminals > 0 && (
          <p className="text-xs">
            {t(
              'auto.components.settings.RepositoryRemoveProjectSection.terminalWarning',
              '{{count}} open terminals in this project will be closed.',
              {
                count: terminals,
                defaultValue_one: '{{count}} open terminal in this project will be closed.'
              }
            )}
          </p>
        )}
        {plan.blocked && <p className="text-xs text-destructive">{changed}</p>}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            variant="destructive"
            disabled={busy || plan.blocked}
            onClick={() => void confirm()}
          >
            {t('auto.components.settings.RepositoryRemoveProjectSection.confirm', 'Remove')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
