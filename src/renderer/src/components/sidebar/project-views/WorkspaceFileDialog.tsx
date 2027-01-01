import { importMemberId } from './project-removal'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { useMemo, useState } from 'react'
import { Folder } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getRepoExecutionHostId,
  toRuntimeExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { browseRuntimeServerDirectory } from '@/runtime/files/reads/runtime-server-directory-browser'
import { locateWorkspaceFile } from './workspace-location'
import { groupProjectMembers, projectOfRepo } from './project-members'
import { WorkspaceLocation } from './WorkspaceLocation'
import { needsWorkspaceBase, parseWorkspaceFile, type FolderRef } from './code-workspace'
import type { ProjectMember } from '../../../../../shared/project/project-types'
import { fetchProjectHostSetupCompatibility } from '@/store/projects/project-host-routing'
import {
  getProjectGroupingForRepo,
  buildProjectGroupingIndex
} from '../../../../../shared/sidebar-list/sections/project-section-grouping'
import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'

const state = () => useAppStore.getState()

export default function WorkspaceFileDialog({
  environmentId,
  hostLabel,
  onClose
}: {
  environmentId: string
  hostLabel: string
  onClose: () => void
}) {
  const t = useTranslate()
  const [source, setSource] = useState('')
  const [name, setName] = useState('')
  const [base, setBase] = useState('')
  const [relative, setRelative] = useState(false)
  const [locations, setLocations] = useState<string[]>([])
  const [browsing, setBrowsing] = useState(false)
  const [locating, setLocating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const preview = useMemo(() => {
    try {
      return {
        folders: source && (!relative || base.trim()) ? parseWorkspaceFile(source, base) : [],
        message: ''
      }
    } catch (e) {
      return { folders: [], message: String(e instanceof Error ? e.message : e) }
    }
  }, [source, base, relative])
  async function readFile(file: File) {
    setSource('')
    setBase('')
    setRelative(false)
    setBrowsing(false)
    setLocations([])
    setError('')
    if (!file.name.toLowerCase().endsWith('.code-workspace') || file.size > 1024 * 1024) {
      setError(t('sidebar.projectView.size', 'Choose a .code-workspace file smaller than 1 MB.'))
      return
    }
    setBusy(true)
    try {
      setName(file.name.slice(0, -'.code-workspace'.length))
      const text = await file.text()
      if (needsWorkspaceBase(text)) {
        setRelative(true)
        setLocating(true)
        const host = toRuntimeExecutionHostId(environmentId)
        const repos = state()
          .repos.filter((r) => getRepoExecutionHostId(r) === host)
          .map((r) => r.path)
        const found = await locateWorkspaceFile(
          file.name,
          text,
          (path) => browseRuntimeServerDirectory(environmentId, path),
          repos
        ).catch(() => [])
        setLocations(found)
        if (found.length === 1) {
          setBase(found[0])
        }
        setLocating(false)
      }
      setSource(text)
    } catch (e) {
      setError(String(e))
    }
    setBusy(false)
  }
  async function apply(folders: FolderRef[]) {
    const target = { kind: 'environment', environmentId } as const
    const hostId = toRuntimeExecutionHostId(environmentId)
    const unavailable = t(
      'sidebar.projectView.refused',
      'The host could not save project membership. Check project permissions. Already registered folders are retained.'
    )
    if (!(await fetchProjectHostSetupCompatibility(target))) {
      throw new Error(unavailable)
    }
    const members: ProjectMember[] = []
    for (const folder of folders) {
      const result = await callRuntimeRpc<{ resolvedPath: string; isGitRepo?: boolean }>(
        target,
        'files.browseServerDir',
        { path: folder.path, markGitRepos: true },
        { timeoutMs: 15000 }
      ).catch((reason: unknown) => {
        if (/ENOENT|ENOTDIR|not a directory|no such file/i.test(String(reason))) {
          throw new Error(
            t(
              'sidebar.projectView.missing',
              'Folder not found on this device. Check the location of the project file or correct the folder path. {{path}}',
              { path: folder.path }
            )
          )
        }
        if (/EACCES|EPERM|permission denied/i.test(String(reason))) {
          throw new Error(
            t(
              'sidebar.projectView.denied',
              'This device cannot read {{path}}. Check folder permissions.',
              { path: folder.path }
            )
          )
        }
        throw reason
      })
      if (typeof result.isGitRepo !== 'boolean' || !result.resolvedPath) {
        throw new Error(unavailable)
      }
      if (members.some((m) => m.sourcePath === result.resolvedPath)) {
        continue
      }
      const known = state().repos.find(
        (r) => r.path === result.resolvedPath && getRepoExecutionHostId(r) === hostId
      )
      members.push({
        id: importMemberId(createNonSecureContextUuid(), Boolean(known)),
        displayName: folder.name,
        sourceHostId: hostId,
        sourcePath: result.resolvedPath,
        repoId: known?.id,
        kind: result.isGitRepo ? 'git' : 'folder'
      })
    }
    for (const member of members) {
      if (member.repoId) {
        continue
      }
      if (!member.sourcePath) {
        throw new Error(unavailable)
      }
      const repo = await state().addRepoPath(member.sourcePath, member.kind, {
        runtimeEnvironmentId: environmentId
      })
      if (!repo || getRepoExecutionHostId(repo) !== hostId) {
        throw new Error(unavailable)
      }
      member.repoId = repo.id
    }
    const first = members[0]
    const anchor = state().repos.find(
      (r) => r.id === first.repoId && getRepoExecutionHostId(r) === hostId
    )
    if (!anchor) {
      throw new Error(unavailable)
    }

    const catalog = await fetchProjectHostSetupCompatibility(target)
    const setup = catalog?.setups.find((s) => s.repoId === anchor.id && s.hostId === hostId)
    const project = catalog?.projects.find((p) => p.id === setup?.projectId)
    if (!project) {
      throw new Error(unavailable)
    }
    const next = [...(project.members ?? [])]
    let changedMembers = false
    for (const member of members) {
      const index = next.findIndex(
        (saved) =>
          (!saved.sourceHostId || saved.sourceHostId === hostId) &&
          ((member.repoId && saved.repoId === member.repoId) ||
            saved.sourcePath === member.sourcePath)
      )
      if (index === -1) {
        changedMembers = true
        next.push(member)
      } else if (
        next[index].displayName !== member.displayName ||
        next[index].repoId !== member.repoId
      ) {
        changedMembers = true
        next[index] = { ...next[index], displayName: member.displayName, repoId: member.repoId }
      }
    }
    if (next.length > 128) {
      throw new Error(unavailable)
    }
    if (
      !(await state().updateProject(
        project.id,
        { ...(changedMembers ? { members: next } : {}), displayName: name.trim() },
        hostId
      ))
    ) {
      throw new Error(unavailable)
    }
    await state().fetchRuntimeEnvironmentRepos(environmentId)
    await Promise.all(
      members.flatMap((member) =>
        member.repoId ? [state().fetchWorktrees(member.repoId, { executionHostId: hostId })] : []
      )
    )
    const projection = getProjectHostSetupProjectionFromState(state())
    const model = groupProjectMembers({
      projects: projection.projects,
      projectHostSetups: projection.setups
    })
    const saved = projectOfRepo(model, anchor.id, hostId)
    if (
      saved?.id !== project.id ||
      saved.displayName !== name.trim() ||
      !members.every((member) =>
        saved.members?.some(
          (m) => m.repoId === member.repoId && (!m.sourceHostId || m.sourceHostId === hostId)
        )
      )
    ) {
      throw new Error(
        t(
          'sidebar.projectView.refreshFailed',
          'Project saved, but the sidebar could not verify its name and folders. Refresh the page before importing again.'
        )
      )
    }
    const section = getProjectGroupingForRepo(
      anchor.id,
      new Map(state().repos.map((r) => [r.id, r])),
      buildProjectGroupingIndex(model)
    )
    if (state().collapsedGroups.has(section.key)) {
      state().toggleCollapsedGroup(section.key)
    }
    toast.success(t('sidebar.projectView.imported', 'Project added'), { description: name.trim() })
  }
  async function submit() {
    if (busy || browsing || !name.trim() || !preview.folders.length) {
      return
    }
    setBusy(true)
    setError('')
    try {
      await apply(preview.folders)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent scrollable>
        <DialogHeader>
          <DialogTitle>{t('sidebar.projectView.import', 'Open project file…')}</DialogTitle>
          <DialogDescription>
            {hostLabel} ·{' '}
            {t(
              'sidebar.projectView.help',
              'Open these folders as one project. Files and branches stay in place.'
            )}
          </DialogDescription>
        </DialogHeader>
        <Input
          type="file"
          accept=".code-workspace"
          disabled={busy}
          aria-label={t('sidebar.projectView.import', 'Open project file…')}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            if (file) {
              void readFile(file)
            }
          }}
        />
        {locating && (
          <p role="status" className="text-xs text-muted-foreground">
            {t(
              'sidebar.projectView.locating',
              'Finding the project file and checking its folders…'
            )}
          </p>
        )}
        {source && (
          <>
            <label className="space-y-1 text-xs">
              {t('sidebar.projectView.name', 'Project name')}
              <Input value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
            </label>
            {relative && (
              <WorkspaceLocation
                browsing={browsing}
                setBrowsing={setBrowsing}
                base={base}
                locations={locations}
                environmentId={environmentId}
                busy={busy}
                onChange={(path) => {
                  setBase(path)
                  setError('')
                }}
              />
            )}
            {!browsing && preview.folders.length > 0 && (
              <div className="min-w-0 space-y-1">
                <div className="text-xs font-medium">
                  {t('sidebar.projectView.folders', 'Project folders')} · {preview.folders.length}
                </div>
                <ul className="max-h-[clamp(6rem,90dvh-24rem,24rem)] overflow-auto text-xs scrollbar-sleek">
                  {preview.folders.map((f) => (
                    <li key={f.path} className="flex items-start gap-2 py-1">
                      <Folder className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <div className="break-all font-medium">{f.name}</div>
                        <div className="break-all text-2xs text-muted-foreground">{f.path}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {(error || preview.message) && (
          <p role="alert" className="text-xs text-destructive">
            {error || preview.message}
          </p>
        )}
        {!browsing && (
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              disabled={busy || !preview.folders.length || !name.trim()}
              onClick={() => void submit()}
            >
              {busy ? '…' : t('sidebar.projectView.confirm', 'Confirm project and folders')}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
