import { useAppStore } from '@/store'
import { selectActiveTabForWorktree } from '@/store/slices/tabs/active-tab-selection'
import { activateAndRevealWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { requestWorkspaceDiscovery } from '@/startup/embedded-workspace-discovery'
import { toRuntimeExecutionHostId } from '../../../shared/execution-host/execution-host'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { embeddedEnvironmentId, webStoragePrefix } from './pairing/embedded-scope'

// Save only a cursor. The paired host owns the actual tabs, processes and chat history.
type Cursor = { workspace: string; tab?: string; entity?: string; kind?: string }
const key = `${webStoragePrefix}view.v1`
function readCursor(): Cursor | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (typeof value?.workspace === 'string' && value.workspace.length <= 1024) {
      return value
    }
  } catch {
    /* Storage may be blocked. */
  }
  return null
}

export function observeEmbeddedView(): () => void {
  const frame = window.frameElement
  if (!embeddedEnvironmentId || !frame || frame.getAttribute('data-resume-view') !== '1') {
    return () => {}
  }
  const host = toRuntimeExecutionHostId(embeddedEnvironmentId)
  let pending = readCursor()
  if (pending && parseWorkspaceKey(pending.workspace)?.type !== 'folder') {
    requestWorkspaceDiscovery()
  }
  let activated = false
  let restoring = false
  let previous: Cursor | undefined
  const cancel = () => {
    pending = null
  }
  function sync() {
    const state = useAppStore.getState()
    if (restoring || !state.hydrationSucceeded) {
      return
    }
    if (frame?.getAttribute('data-resume-view') !== '1') {
      cancel()
      return
    }
    if (pending) {
      const { workspace, tab, entity, kind } = pending
      if (!state.getKnownWorktreeById(workspace, host)) {
        return
      }
      if (!activated) {
        restoring = true
        try {
          const result = activateAndRevealWorkspaceWithOutcome(workspace, {
            executionHostId: host,
            providesInitialSurface: true,
            revealInSidebar: false,
            clearSidebarFilters: false
          })
          if ('refused' in result) {
            cancel()
            return
          }
          activated = true
        } finally {
          restoring = false
        }
      }
      const live = useAppStore.getState()
      if (live.activeWorktreeId !== workspace) {
        cancel()
        return
      }
      if (tab) {
        const match = live.unifiedTabsByWorktree[workspace]?.find(
          (t) =>
            (!t.executionHostId || t.executionHostId === host) &&
            t.contentType === kind &&
            t.entityId === entity &&
            t.id === tab
        )
        if (!match) {
          return
        }
        cancel()
        live.activateTab(match.id, { worktreeId: workspace, recordFocus: false })
      }
      cancel()
      return
    }
    const workspace = state.activeWorktreeId
    if (
      !workspace ||
      state.activeView !== 'terminal' ||
      (state.activeWorkspaceExecutionHostId && state.activeWorkspaceExecutionHostId !== host)
    ) {
      return
    }
    const tab = selectActiveTabForWorktree(state, workspace)
    if (tab?.executionHostId && tab.executionHostId !== host) {
      return
    }
    // Editor tab IDs can be file paths. Only keep opaque chat/terminal identifiers.
    const target =
      tab?.contentType === 'agent-session' || tab?.contentType === 'terminal' ? tab : null
    if (
      previous?.workspace === workspace &&
      previous.tab === target?.id &&
      previous.entity === target?.entityId &&
      previous.kind === target?.contentType
    ) {
      return
    }
    if (!state.getKnownWorktreeById(workspace, host)) {
      return
    }
    previous = { workspace, tab: target?.id, entity: target?.entityId, kind: target?.contentType }
    try {
      sessionStorage.setItem(key, JSON.stringify(previous))
    } catch {
      /* Navigation still works without storage. */
    }
  }
  const stop = useAppStore.subscribe(sync)
  const timer = window.setTimeout(cancel, 25000)
  window.addEventListener('pointerdown', cancel, true)
  window.addEventListener('keydown', cancel, true)
  sync()
  return () => {
    stop()
    clearTimeout(timer)
    window.removeEventListener('pointerdown', cancel, true)
    window.removeEventListener('keydown', cancel, true)
  }
}
