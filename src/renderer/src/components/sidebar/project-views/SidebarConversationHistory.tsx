import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import { useTerminalSessions } from '@/components/workbench-sessions/WorkbenchSessions'
import {
  providerKey,
  type TerminalSession
} from '@/components/workbench-sessions/terminal-sessions'
import {
  aiVaultSessionInScope,
  createAiVaultScopeCwdMatcher
} from '../../../../../shared/ai-vault/scanning/ai-vault-scope-cwd-match'
import { useAppStore } from '@/store'
import { useShallow } from '@/store/shallow'
import {
  resolveStructuredAgentSessionOwner,
  structuredAgentSessionTargetForHost
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import {
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { AI_VAULT_SCOPE_PATHS_MAX_COUNT } from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import { normalizeWorkspaceSessionKeyToWorkspaceId } from '../../../../../shared/workspace/identity/workspace-scope'
import { getFolderWorkspaceExecutionHostIdForRows } from '../../../../../shared/sidebar-list/hosts/host-filtering'
import { getFolderWorkspaceWorktree } from '../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { ProjectWorkspace } from './project-workspace'
import type { ProjectChatList } from './ProjectChatList'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { ProjectDiscovery } from './use-project-chat-discovery'
import { workspaceDiscoveryDeferred } from '@/startup/embedded-workspace-discovery'
import { onChatDeleted } from '@/lib/agent-session/chat-deletion/chat-deleted'

type Props = Pick<
  React.ComponentProps<typeof ProjectChatList>,
  'worktrees' | 'folders' | 'groups' | 'defaultHostId' | 'repoMap'
>
export type Conversation = ProjectWorkspace & {
  key: string
  terminal?: TerminalSession
  sessionId?: string
  workspaceId: string
  title: string
  time: number
  agent?: string
  tab?: Tab
  closedAt?: number
}
const workspaceKey = (host: string, id: string) => JSON.stringify([host, id])
const chatKey = (host: string, id: string) => JSON.stringify([host, id])
type History = {
  byWorkspace: Map<string, Conversation[]>
  owners: Map<string, ExecutionHostId | null>
  loading: boolean
  failed: Set<ExecutionHostId>
  retry: () => void
}
const Context = createContext<History | null>(null)

export function useConversationHistory(
  entries: readonly ProjectWorkspace[],
  tree?: ProjectWorkspace['tree']
) {
  const history = useContext(Context)
  const host = tree?.hostId ?? (tree && history?.owners.get(tree.id))
  const chats = useMemo(
    () =>
      (tree && host ? [{ tree, host }] : entries)
        .flatMap(({ tree, host }) => history?.byWorkspace.get(workspaceKey(host, tree.id)) ?? [])
        .sort((a, b) => b.time - a.time || a.key.localeCompare(b.key)),
    [entries, history, tree, host]
  )
  return {
    chats,
    loading: history?.loading,
    retry: entries.some((e) => history?.failed.has(e.host)) ? history?.retry : undefined
  }
}

export function SidebarConversationHistory({
  worktrees,
  folders,
  groups,
  defaultHostId,
  repoMap,
  children
}: Props & { children: ReactNode }) {
  const profile = useAppStore((s) => s.activeOrcaProfileId)
  const entries = useMemo(
    () => [
      ...worktrees.map((tree) => ({
        tree,
        host: getWorktreeExecutionHostId(tree, repoMap.get(tree.repoId), defaultHostId)
      })),
      ...folders.map((folderWorkspace) => ({
        tree: getFolderWorkspaceWorktree(folderWorkspace),
        host: getFolderWorkspaceExecutionHostIdForRows({
          folderWorkspace,
          projectGroup: groups.find((g) => g.id === folderWorkspace.projectGroupId),
          defaultHostId
        })
      }))
    ],
    [worktrees, folders, groups, defaultHostId, repoMap]
  )
  if (!isPairedWebClientWindow()) {
    return children
  }
  const scope = JSON.stringify(
    entries.map(({ tree, host }) => [host, tree.id, tree.path, tree.instanceId]).sort()
  )
  const history = (
    <HistoryIndex key={JSON.stringify([profile, scope])} entries={entries}>
      {children}
    </HistoryIndex>
  )
  return workspaceDiscoveryDeferred() ? (
    <ProjectDiscovery key={profile}>{history}</ProjectDiscovery>
  ) : (
    history
  )
}

async function readHost(
  host: ExecutionHostId,
  paths: string[],
  workspaces: Map<string, ProjectWorkspace>
) {
  const rows: Conversation[] = []
  const scopes = [...workspaces.values()]
    .filter((entry) => entry.host === host)
    .map((entry) => ({ entry, matches: createAiVaultScopeCwdMatcher([entry.tree.path]) }))
    .sort((a, b) => b.entry.tree.path.length - a.entry.tree.path.length)
  for (let i = 0; i < paths.length; i += AI_VAULT_SCOPE_PATHS_MAX_COUNT) {
    const result = await window.api.aiVault.listSessions({
      executionHostScope: host,
      scopeOnly: true,
      scopePaths: paths.slice(i, i + AI_VAULT_SCOPE_PATHS_MAX_COUNT),
      unlimited: true
    })
    if (result.cancelled || result.issues.some((issue) => issue.kind === 'host')) {
      throw new Error('History unavailable')
    }
    for (const session of result.sessions) {
      const owner = session.structuredSession
      if (session.executionHostId !== host || session.subagent) {
        continue
      }
      if (!owner) {
        // Vault paths only establish project scope. Never use them to assign a Bot.
        if (!session.sessionId || !session.messageCount) {
          continue
        }
        const candidates = scopes.filter((scope) => aiVaultSessionInScope(scope.matches, session))
        const entry = candidates[0]?.entry
        if (
          !entry ||
          entry.tree.botOwner ||
          candidates[1]?.entry.tree.path.length === entry.tree.path.length
        ) {
          continue
        }
        const key = providerKey(host, entry.tree.id, session.agent, session.sessionId)
        const time = Date.parse(session.updatedAt || session.modifiedAt) || 0
        const terminal: TerminalSession = {
          key,
          host,
          workspaceId: entry.tree.id,
          instanceId: entry.tree.instanceId,
          agent: session.agent,
          providerId: session.sessionId,
          title: session.title,
          time
        }
        rows.push({ ...entry, ...terminal, terminal })
        continue
      }
      const entry = workspaces.get(
        workspaceKey(host, normalizeWorkspaceSessionKeyToWorkspaceId(owner.workspaceId))
      )
      if (!entry) {
        continue
      }
      const time = Date.parse(session.updatedAt || session.modifiedAt)
      rows.push({
        ...entry,
        ...owner,
        key: chatKey(host, owner.sessionId),
        time: Number.isFinite(time) ? time : 0,
        title: session.title,
        agent: session.agent
      })
    }
  }
  return rows
}

function HistoryIndex({ entries, children }: { entries: ProjectWorkspace[]; children: ReactNode }) {
  const terminals = useTerminalSessions()
  const tabs = useAppStore(
    useShallow((s) => entries.map(({ tree }) => s.unifiedTabsByWorktree[tree.id]))
  )
  // Only older tabs need a workspace owner. Subscribe to those owners even when tabs stay open.
  const legacyWorktrees = useMemo(() => {
    const ids = new Set<string>()
    for (const group of tabs) {
      for (const tab of group ?? []) {
        if (tab.contentType === 'agent-session' && tab.executionHostId == null) {
          ids.add(tab.worktreeId)
        }
      }
    }
    return [...ids]
  }, [tabs])
  const legacyOwners = useAppStore(
    useShallow(
      (state) =>
        new Map(legacyWorktrees.map((id) => [id, resolveStructuredAgentSessionOwner(state, id)]))
    )
  )
  const open = useMemo(() => {
    const result = new Map<string, Conversation>()
    for (const [index, entry] of entries.entries()) {
      for (const tab of tabs[index] ?? []) {
        if (
          tab.contentType !== 'agent-session' ||
          !tab.entityId ||
          tab.worktreeId !== entry.tree.id ||
          (tab.executionHostId ?? legacyOwners.get(tab.worktreeId)) !== entry.host
        ) {
          continue
        }
        const key = chatKey(entry.host, tab.entityId)
        result.set(key, {
          ...entry,
          key,
          sessionId: tab.entityId,
          workspaceId: entry.tree.id,
          tab,
          title: tab.customLabel || tab.generatedLabel || tab.label,
          time: tab.lastFocusedAt ?? tab.createdAt,
          agent: tab.agentSessionAgent
        })
      }
    }
    return result
  }, [entries, tabs, legacyOwners])
  const [snapshot, setSnapshot] = useState<{
    rows: Conversation[]
    failed: Set<ExecutionHostId>
  } | null>(null)
  const [revision, setRevision] = useState(0)
  const [removed, setRemoved] = useState(() => new Set<string>())
  const previous = useRef(open)
  const [closed, setClosed] = useState(() => new Map<string, Conversation>())
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = open
    const missing = [...before.values()].filter((row) => !open.has(row.key))
    if (!missing.length && ![...open.keys()].some((key) => closed.has(key))) {
      return
    }
    const next = new Map(closed)
    for (const row of missing) {
      next.set(row.key, { ...row, tab: undefined, closedAt: Date.now() })
    }
    for (const key of open.keys()) {
      next.delete(key)
    }
    if (missing.length) {
      setRevision((n) => n + 1)
    }
    setClosed(next)
  }, [open, closed])
  useEffect(
    () =>
      onChatDeleted((host, id) => setRemoved((before) => new Set(before).add(chatKey(host, id)))),
    []
  )
  // A change of scope remounts this index. Tab focus and live status updates do not trigger scans.
  const [scope] = useState(entries)
  useEffect(() => {
    let stale = false
    const hosts = new Map<ExecutionHostId, Set<string>>()
    const workspaces = new Map<string, ProjectWorkspace>()
    for (const entry of scope) {
      const { host, tree } = entry
      if (!tree.path || !structuredAgentSessionTargetForHost(host)) {
        continue
      }
      workspaces.set(workspaceKey(host, tree.id), entry)
      hosts.set(host, (hosts.get(host) ?? new Set()).add(tree.path))
    }
    const timer = setTimeout(
      () => {
        const failed = new Set<ExecutionHostId>()
        void Promise.all(
          [...hosts].map(async ([host, paths]) => {
            try {
              return await readHost(host, [...paths], workspaces)
            } catch {
              failed.add(host)
              return []
            }
          })
        ).then((results) => {
          if (!stale) {
            setSnapshot({ rows: results.flat(), failed })
          }
        })
      },
      revision ? 400 : 100
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [scope, revision])
  const value = useMemo(() => {
    const records = new Map<string, Conversation>()
    for (const row of snapshot?.rows ?? []) {
      if ((records.get(row.key)?.time ?? -1) < row.time) {
        records.set(row.key, row)
      }
    }
    for (const rows of [closed, open]) {
      for (const [key, row] of rows) {
        const saved = records.get(key)
        if (!saved || row.tree.id === saved.tree.id) {
          records.set(key, {
            ...row,
            workspaceId: saved?.workspaceId ?? row.workspaceId,
            time: saved?.time || row.time
          })
        }
      }
    }
    const entriesById = new Map(
      entries.map((entry) => [workspaceKey(entry.host, entry.tree.id), entry])
    )
    for (const row of terminals) {
      const entry = entriesById.get(workspaceKey(row.host, row.workspaceId))
      if (!entry || entry.tree.instanceId !== row.instanceId) {
        continue
      }
      if (!row.live && records.has(row.key)) {
        continue
      }
      records.set(row.key, {
        ...entry,
        terminal: row,
        key: row.key,
        workspaceId: row.workspaceId,
        title: row.title,
        agent: row.agent,
        time: row.time,
        tab: row.live?.tab
      })
    }
    const owners = new Map<string, ExecutionHostId | null>()
    for (const { tree, host } of scope) {
      owners.set(tree.id, owners.has(tree.id) && owners.get(tree.id) !== host ? null : host)
    }
    const byWorkspace = new Map<string, Conversation[]>()
    for (const row of records.values()) {
      if (removed.has(row.key)) {
        continue
      }
      const key = workspaceKey(row.host, row.tree.id)
      const list = byWorkspace.get(key) ?? []
      list.push(row)
      byWorkspace.set(key, list)
    }
    return {
      byWorkspace,
      owners,
      loading: !snapshot,
      failed: snapshot?.failed ?? new Set<ExecutionHostId>(),
      retry: () => setRevision((n) => n + 1)
    }
  }, [snapshot, open, closed, removed, scope, entries, terminals])
  return <Context.Provider value={value}>{children}</Context.Provider>
}
