import { terminalInFront } from '@/components/workbench-sessions/terminal-sessions'
import { ConversationRows } from './ConversationRows'
import { useConversationHistory } from './SidebarConversationHistory'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useProjectChatDiscovery } from './use-project-chat-discovery'
import { getRepoHostIdentity } from '../../../../../shared/repository/repo-host-identity'
import { ProjectChatHeader } from './ProjectChatHeader'
import {
  visitedProjectFolder,
  lastProjectWorkspace,
  type ProjectWorkspace as Entry
} from './project-workspace'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import type { Project } from '../../../../../shared/project/project-types'
import { selectSidebarCycleOrigin } from '../worktree-list/navigation/sidebar-keyboard-cycle-state'
import {
  selectFrontTab,
  selectActiveTabForWorktree
} from '@/store/slices/tabs/active-tab-selection'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { openProjectWorkspace } from './open-project-workspace'
import { openHeaderCreateComposer } from '../worktree-list/rows/header-create-workspace-target'
import {
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  buildProjectSections,
  buildProjectGroupingIndex,
  type ProjectGroupingModel
} from '../../../../../shared/sidebar-list/sections/project-section-grouping'
import {
  getLogicalRepoOrderRankById,
  withRepoSectionDisplayLabels
} from '../../../../../shared/sidebar-list/sections/project-section-order'
import { getProjectGroupHeaderKey } from '../../../../../shared/sidebar-list/sections/group-keys'
import { getFolderWorkspaceExecutionHostIdForRows } from '../../../../../shared/sidebar-list/hosts/host-filtering'
import { getFolderWorkspaceWorktree } from '../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectGroup } from '../../../../../shared/project/groups/project-group-types'

const readProjectState = () => useAppStore.getState()

type Props = {
  worktrees: readonly Worktree[]
  folders: readonly FolderWorkspace[]
  groups: readonly ProjectGroup[]
  defaultHostId: ExecutionHostId
  repoMap: ReadonlyMap<string, Repo>
  grouping: ProjectGroupingModel
  placeholders: ReadonlySet<string>
  collapsed: ReadonlySet<string>
  onToggle: (key: string) => void
  onSettings: (repoId: string) => void
}
function ChatSection({
  project,
  previous,
  selectedProjectId,
  label,
  repo,
  entries,
  members,
  identity,
  collapsed,
  toggle,
  settings
}: {
  project?: Project
  previous?: ReturnType<typeof visitedProjectFolder>
  selectedProjectId?: string
  label: string
  repo?: Repo
  entries: Entry[]
  members: Repo[]
  identity: string
  collapsed: boolean
  toggle: () => void
  settings: () => void
}) {
  const t = useTranslate()
  const active = useAppStore(selectSidebarCycleOrigin)
  const front = useAppStore(
    (s) =>
      selectFrontTab(s) ??
      (active && s.activeView === 'terminal' ? selectActiveTabForWorktree(s, active) : null)
  )
  const activeHost = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const selected = useRef<HTMLButtonElement>(null)
  const { chats, loading, retry } = useConversationHistory(entries)
  const [openHistory, setOpenHistory] = useState(false)
  const current = selectedProjectId
    ? selectedProjectId === project?.id
      ? previous
      : undefined
    : entries.find((item) => item.tree.id === active && (!activeHost || activeHost === item.host))
  const activeIndex = useAppStore((s) =>
    chats.findIndex(
      (row) =>
        row.tree.id === current?.tree.id &&
        row.host === current.host &&
        (row.terminal ? terminalInFront(s, row.terminal) : row.tab && row.tab === front)
    )
  )
  const revealed = useRef<string | null>(null)
  useEffect(() => {
    const id = activeIndex === -1 ? null : (front?.id ?? null)
    if (id && revealed.current !== id && collapsed) {
      toggle()
    }
    revealed.current = id
  }, [front?.id, activeIndex, collapsed, toggle])
  const target =
    current ??
    (entries.length === 1
      ? entries[0]
      : entries.find((e) => e.tree.isMainWorktree && e.tree.repoId === repo?.id))
  useEffect(() => {
    if (activeIndex !== -1 && !collapsed) {
      selected.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [front?.id, collapsed, activeIndex])
  const unavailable = (): void => {
    toast.error(
      t(
        'sidebar.projectView.unavailable',
        'This workspace or chat is unavailable. Check the connection and try again.'
      )
    )
  }
  function open(entry: Entry, action: 'compose' | 'resume') {
    if (!openProjectWorkspace(entry, action, project?.id)) {
      return unavailable()
    }
    if (action === 'resume' && collapsed) {
      toggle()
    }
  }
  const create = () => {
    if (target) {
      open(target, 'compose')
    } else if (repo) {
      openHeaderCreateComposer(repo, { pinHost: true })
    }
  }
  const discovery = useProjectChatDiscovery(
    identity,
    members,
    entries.length > 0,
    Boolean(target),
    {
      expand: () => {
        if (collapsed) {
          toggle()
        }
      },
      compose: create,
      history: () => setOpenHistory(true),
      resume: () => {
        const entry =
          current ?? lastProjectWorkspace(readProjectState(), entries, repo?.id, previous)
        if (entry) {
          open(entry, 'resume')
        } else {
          unavailable()
        }
      }
    },
    unavailable
  )
  return (
    <section className="mb-1" aria-label={label} aria-busy={discovery.loading}>
      <ProjectChatHeader
        label={label}
        repo={repo}
        project={project}
        current={current}
        entries={entries}
        target={target}
        collapsed={collapsed || discovery.deferred}
        toggle={discovery.deferred ? () => discovery.run('expand') : toggle}
        create={() => discovery.run('compose')}
        history={discovery.deferred ? () => discovery.run('history') : undefined}
        openHistory={openHistory}
        onCloseHistory={() => setOpenHistory(false)}
        settings={settings}
        resume={() => discovery.run('resume')}
      />
      {!collapsed && !discovery.deferred && (
        <div className="ml-4">
          <ConversationRows chats={chats} current={chats[activeIndex]} selected={selected} />
          {retry ? (
            <Button size="sm" variant="ghost-muted" onClick={retry}>
              {t('sidebar.projectView.retryHistory', 'Retry loading history')}
            </Button>
          ) : (
            !chats.length && (
              <div className="px-2 py-1 text-2xs text-muted-foreground" aria-busy={loading}>
                {loading ? '…' : t('sidebar.projectView.empty', 'No chats yet')}
              </div>
            )
          )}
        </div>
      )}
    </section>
  )
}

export function ProjectChatList({
  worktrees,
  folders,
  groups,
  defaultHostId,
  repoMap,
  grouping,
  placeholders,
  collapsed,
  onToggle,
  onSettings
}: Props) {
  const order = useAppStore((s) => s.projectOrderBy)
  const visits = useAppStore((s) => s.projectFileVisits)
  const profile = useAppStore((s) => s.activeOrcaProfileId)
  const request = useAppStore((s) => s.rightSidebarRouteRequestId)
  const active = useAppStore(selectSidebarCycleOrigin)
  const host = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const projects = useMemo(() => {
    const sections = withRepoSectionDisplayLabels(
      buildProjectSections({
        items: worktrees,
        repoIdOf: (tree) => tree.repoId,
        repoMap,
        projectIndex: buildProjectGroupingIndex(grouping),
        placeholderRepoIds: placeholders,
        repoOrder: getLogicalRepoOrderRankById([...repoMap.keys()]),
        projectOrderBy: order
      })
    )
    const anchors = new Map(
      grouping.projects
        .filter((p) => (p.members?.length ?? 0) > 1)
        .map((p) => [`project:${p.id}`, p])
    )
    const owner = (tree: Worktree) =>
      getWorktreeExecutionHostId(tree, repoMap.get(tree.repoId), defaultHostId)
    const rows = sections.map(([key, section]) => {
      const project = anchors.get(key)
      return {
        key,
        members: [...section.repoIds].flatMap((id) => repoMap.get(id) ?? []),
        label: section.label,
        project,
        previous: project
          ? visitedProjectFolder(visits.get(project.id), project, profile, worktrees, owner)
          : undefined,
        repo: repoMap.get(project?.members?.[0]?.repoId ?? '') ?? section.repo,
        entries: section.items.map((tree) => ({
          tree,
          host: owner(tree)
        }))
      }
    })
    for (const group of groups) {
      const entries = folders
        .filter((f) => f.projectGroupId === group.id)
        .map((folderWorkspace) => ({
          tree: getFolderWorkspaceWorktree(folderWorkspace),
          host: getFolderWorkspaceExecutionHostIdForRows({
            folderWorkspace,
            projectGroup: group,
            defaultHostId
          })
        }))
      if (entries.length) {
        rows.push({
          key: getProjectGroupHeaderKey(group.id),
          members: [],
          label: group.name,
          project: undefined,
          previous: undefined,
          repo: undefined,
          entries
        })
      }
    }
    return rows
  }, [
    worktrees,
    folders,
    groups,
    defaultHostId,
    repoMap,
    grouping,
    placeholders,
    order,
    visits,
    profile
  ])
  const selectedProjectId = projects.find(
    ({ previous }) =>
      previous &&
      previous.request === request &&
      previous.tree.id === active &&
      previous.host === host
  )?.project?.id
  return (
    <div
      data-project-chats=""
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2 scrollbar-sleek"
    >
      {projects.map(({ key, repo, entries, label, project, previous, members }) => (
        <ChatSection
          key={key}
          identity={JSON.stringify([key, profile, members.map(getRepoHostIdentity).sort()])}
          members={members}
          previous={previous}
          selectedProjectId={selectedProjectId}
          project={project}
          label={label}
          entries={entries}
          repo={repo}
          collapsed={collapsed.has(key)}
          toggle={() => onToggle(key)}
          settings={() => {
            if (repo) {
              onSettings(repo.id)
            }
          }}
        />
      ))}
    </div>
  )
}
