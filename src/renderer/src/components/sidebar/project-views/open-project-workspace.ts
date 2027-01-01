import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { requestProjectTab } from '../../tab-bar/create-menu/project-tab-request'
import { useAppStore } from '@/store'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { ProjectWorkspace } from './project-workspace'

// A project visit restores the active tab. Only the compose button requests a new one.
export function openProjectWorkspace(
  entry: ProjectWorkspace,
  action: Tab | 'compose' | 'resume',
  projectId?: string
): boolean {
  const tab = typeof action === 'string' ? undefined : action
  const state = useAppStore.getState()
  const id = entry.tree.id
  const owner = structuredAgentSessionTargetForHost(entry.host)
  const live = state.getKnownWorktreeById(id, entry.host)
  if (!live || live.instanceId !== entry.tree.instanceId || live.path !== entry.tree.path) {
    return false
  }
  if (
    tab &&
    (!owner ||
      !state.unifiedTabsByWorktree[id]?.includes(tab) ||
      structuredAgentSessionOwnerForTab(state, tab) !== entry.host)
  ) {
    return false
  }
  if (
    activateAndRevealWorkspace(id, {
      executionHostId: entry.host,
      revealInSidebar: false,
      clearSidebarFilters: false,
      providesInitialSurface: action !== 'compose',
      ...(action === 'resume' ? { navigationIntent: 'user-open' } : {})
    }) === false
  ) {
    return false
  }
  if (action === 'resume') {
    useAppStore.getState().showRightSidebarFiles(projectId)
  } else if (!tab) {
    requestProjectTab(id, entry.host)
  } else {
    return Boolean(
      owner && activateStructuredAgentSessionTab({ worktreeId: id, tabId: tab.id, target: owner })
    )
  }
  return true
}
