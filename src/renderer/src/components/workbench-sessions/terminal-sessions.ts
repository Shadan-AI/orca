import type { AppState } from '@/store/types'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import { getPtyExecutionHost } from '../../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import { collectLeafIds } from '../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'
import { isTerminalLeafId, makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { toHostSessionPaneKey } from '../../../../shared/workspace-layout/terminal-surface-id'
import { isProgramStatusRow } from '../../../../shared/program-status/program-status-row'
import { resolveStructuredAgentSessionOwner } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { worktreeWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import {
  selectActiveTabForWorktree,
  selectFrontTab
} from '@/store/slices/tabs/active-tab-selection'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { cancelPendingChatOpen } from '@/lib/agent-session/open/chat-open-intent'
import { cancelPendingBotThreadOpen } from '@/lib/agent-session/open/bot-thread-open-lifecycle'
import { useAppStore } from '@/store'

export type TerminalSession = {
  key: string
  host: ExecutionHostId
  workspaceId: string
  instanceId?: string
  title: string
  time: number
  agent?: string
  providerId?: string
  preview?: string
  paneKey?: string
  live?: { tab: Tab; leafId: string | null }
  state?: AgentStatusEntry['state']
  outcome?: string
  unread?: boolean
}

export function providerKey(host: ExecutionHostId, workspaceId: string, agent: string, id: string) {
  return JSON.stringify(['terminal', host, workspaceId, agent, id])
}

// This is the only adapter that knows about the current renderer's terminal and status stores.
export function readTerminalSessions(s: AppState, workspaceId: string): TerminalSession[] {
  const result: TerminalSession[] = []
  const terminals = s.tabsByWorktree[workspaceId]
  if (!terminals?.length) {
    return result
  }
  const tabs = new Map(
    (s.unifiedTabsByWorktree[workspaceId] ?? [])
      .filter((tab) => tab.contentType === 'terminal' && tab.worktreeId === workspaceId)
      .map((tab) => [tab.entityId, tab])
  )
  for (const terminal of terminals) {
    const tab = tabs.get(terminal.id)
    if (!tab || terminal.worktreeId !== workspaceId) {
      continue
    }
    const layout = s.terminalLayoutsByTabId[terminal.id]
    const leaves = collectLeafIds(layout?.root)
    const owner = tab.executionHostId ?? resolveStructuredAgentSessionOwner(s, workspaceId)
    for (const [index, leafId] of (leaves.length ? leaves : [null]).entries()) {
      if (leafId !== null && (!isTerminalLeafId(leafId) || terminal.id.includes(':'))) {
        continue
      }
      const paneKey = leafId ? makePaneKey(terminal.id, leafId) : undefined
      const pty = (leafId && layout?.ptyIdsByLeafId?.[leafId]) || terminal.ptyId
      const host = getPtyExecutionHost(pty) ?? owner
      if (!host || host === 'foreign' || (tab.executionHostId && tab.executionHostId !== host)) {
        continue
      }
      const workspace = s.getKnownWorktreeById(workspaceId, host)
      if (!workspace || workspace.isArchived) {
        continue
      }
      const raw = paneKey ? s.agentStatusByPaneKey.get(paneKey) : undefined
      if (raw?.worktreeId && raw.worktreeId !== workspaceId) {
        continue
      }
      const entry = raw && !isProgramStatusRow(raw) ? raw : undefined
      const agent = entry?.agentType ?? (leaves.length <= 1 ? terminal.launchAgent : undefined)
      const providerId = entry?.providerSession?.id
      const key =
        agent && providerId
          ? providerKey(host, workspaceId, agent, providerId)
          : JSON.stringify([
              'pane',
              host,
              workspaceId,
              entry?.orcaSessionId ?? paneKey ?? terminal.id,
              terminal.createdAt
            ])
      const title =
        entry?.prompt.trim() ||
        (leafId && layout?.titlesByLeafId?.[leafId]) ||
        (leaves.length > 1 && (terminal.defaultTitle || workspace.displayName)) ||
        terminal.customTitle ||
        terminal.generatedTitle ||
        terminal.title ||
        tab.label
      const status =
        paneKey && entry
          ? (s.agentStatusByPaneKey.projection.row(paneKey)?.state ?? entry.state)
          : undefined
      const state =
        !entry?.sessionBoundary &&
        !entry?.restoredUnconfirmed &&
        status !== 'unverifiable' &&
        status !== 'idle'
          ? status
          : undefined
      const at = entry?.turnEndedAt ?? entry?.stateStartedAt ?? terminal.createdAt
      result.push({
        key,
        host,
        workspaceId,
        instanceId: workspace.instanceId,
        agent,
        providerId,
        paneKey,
        title: leaves.length > 1 ? `${title} · ${index + 1}` : title,
        time:
          state === 'done'
            ? at
            : (entry?.stateStartedAt ?? tab.lastFocusedAt ?? terminal.createdAt),
        state,
        outcome: entry?.mainAgent?.outcome ?? (entry?.interrupted ? 'interruption' : undefined),
        preview:
          entry?.mainAgent?.failure?.message ||
          (!entry?.lastAssistantMessageIsToolOutput && entry?.lastAssistantMessage) ||
          undefined,
        live: { tab, leafId },
        unread: !!paneKey && (s.acknowledgedAgentsByPaneKey[paneKey] ?? 0) < at
      })
    }
  }
  return result
}

export function terminalInFront(s: AppState, row: TerminalSession) {
  // Project groups can still be indexed by the raw worktree ID while the active key is scoped.
  const front =
    selectFrontTab(s) ??
    (s.activeView === 'terminal' &&
    s.activeWorktreeId === row.workspaceId &&
    s.activeWorkspaceKey === worktreeWorkspaceKey(row.workspaceId)
      ? selectActiveTabForWorktree(s, row.workspaceId)
      : null)
  if (
    !row.live ||
    !front ||
    front.contentType !== 'terminal' ||
    front.entityId !== row.live.tab.entityId ||
    front.worktreeId !== row.workspaceId ||
    (s.activeWorkspaceExecutionHostId ?? front.executionHostId) !== row.host
  ) {
    return false
  }
  const layout = s.terminalLayoutsByTabId[front.entityId]
  return (
    !row.live.leafId ||
    (layout?.activeLeafId ?? (layout?.root?.type === 'leaf' ? layout.root.leafId : null)) ===
      row.live.leafId
  )
}

export function matchesBotPane(row: TerminalSession, hasPane: (key: string) => boolean) {
  return !!row.paneKey && (hasPane(row.paneKey) || hasPane(toHostSessionPaneKey(row.paneKey)))
}

export function revealTerminal(row: TerminalSession): boolean {
  const { live, workspaceId, host } = row
  if (!live) {
    return false
  }
  const current = () =>
    readTerminalSessions(useAppStore.getState(), workspaceId).some(
      (item) =>
        item.host === host &&
        item.instanceId === row.instanceId &&
        item.key === row.key &&
        item.live?.tab.entityId === live.tab.entityId &&
        item.live.leafId === live.leafId
    )
  if (!current()) {
    return false
  }
  cancelPendingChatOpen()
  cancelPendingBotThreadOpen()
  if (
    activateAndRevealWorkspace(workspaceId, {
      executionHostId: host,
      revealInSidebar: false,
      clearSidebarFilters: false,
      providesInitialSurface: true
    }) === false ||
    !current()
  ) {
    return false
  }
  activateTabAndFocusPane(live.tab.entityId, live.leafId, {
    flashFocusedPane: true,
    scrollToBottomIfOutputSinceLastView: true
  })
  return true
}
