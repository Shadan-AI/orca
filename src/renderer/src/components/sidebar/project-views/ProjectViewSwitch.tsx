import { useEffect, useState } from 'react'
import { MessageSquare, PanelsTopLeft } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { selectSidebarCycleOrigin } from '../worktree-list/navigation/sidebar-keyboard-cycle-state'

import { requestWorkspaceDiscovery } from '@/startup/embedded-workspace-discovery'
import { embeddedScope, webStoragePrefix } from '@/web/pairing/embedded-scope'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
type View = 'chats' | 'workspaces'

// Start a new embedded frame in chats. Preserve explicit choices across sidebar remounts.
const frameViews = new Map<string, View>()

function readView(preference: string): View | null {
  if (embeddedScope) {
    try {
      return (
        frameViews.get(preference) ??
        (sessionStorage.getItem(webStoragePrefix + preference) === 'workspaces'
          ? 'workspaces'
          : 'chats')
      )
    } catch {
      return frameViews.get(preference) ?? 'chats'
    }
  }
  try {
    const value = window.localStorage.getItem(preference)
    return value === 'chats' || value === 'workspaces' ? value : null
  } catch {
    return null
  }
}

export function useProjectView() {
  const profile = useAppStore((s) => s.activeOrcaProfileId)
  const preference = `orca.sidebar.projectView.v1.${profile ?? 'default'}`
  const [saved, save] = useState(() => ({ preference, view: readView(preference) }))
  const chosen = saved.preference === preference ? saved.view : readView(preference)
  function setChosen(view: View) {
    save({ preference, view })
  }
  const ready = useAppStore((s) => s.startupWorktreeRefreshCompleted)
  const hasProjects = useAppStore((s) => s.repos.length > 0)
  useEffect(() => {
    if (isPairedWebClientWindow() && !chosen && ready) {
      save({ preference, view: hasProjects ? 'workspaces' : 'chats' })
    }
  }, [chosen, ready, hasProjects, preference])
  useEffect(() => {
    if (embeddedScope || !isPairedWebClientWindow() || !chosen) {
      return
    }
    try {
      window.localStorage.setItem(preference, chosen)
    } catch {
      // Storage may be blocked inside an embedded workbench.
    }
  }, [chosen, preference])
  useEffect(() => {
    if (embeddedScope && chosen === 'workspaces') {
      requestWorkspaceDiscovery()
    }
  }, [chosen])
  function choose(next: string): void {
    if (next !== 'chats' && next !== 'workspaces') {
      return
    }
    if (embeddedScope) {
      frameViews.set(preference, next)
      try {
        sessionStorage.setItem(webStoragePrefix + preference, next)
      } catch {
        /* Keep the choice for this frame. */
      }
    }
    setChosen(next)
    const state = useAppStore.getState()
    const current = selectSidebarCycleOrigin(state)
    if (next === 'workspaces' && current) {
      state.revealWorktreeInSidebar(current, {
        behavior: 'auto',
        executionHostId: state.activeWorkspaceExecutionHostId ?? undefined
      })
    }
  }
  return { view: chosen ?? 'workspaces', choose }
}

export function ProjectViewSwitch({ view, choose }: ReturnType<typeof useProjectView>) {
  const t = useTranslate()
  const chat = t('sidebar.projectView.chats', 'Chats')
  const workspaces = t('dashboard.sidebar.workspaces', 'Workspaces')
  return (
    <ToggleGroup
      type="single"
      variant="segmented-pill"
      size="xs"
      value={view}
      onValueChange={choose}
      aria-label={t('sidebar.projectView.label', 'Project view')}
      className="relative ml-auto"
      data-project-view={view}
    >
      <ToggleGroupItem value="chats" aria-label={chat} title={chat}>
        <MessageSquare className="size-3.5 @[19rem]/project:hidden" />
        <span className="hidden @[19rem]/project:inline">{chat}</span>
      </ToggleGroupItem>
      <ToggleGroupItem value="workspaces" aria-label={workspaces} title={workspaces}>
        <PanelsTopLeft className="size-3.5 @[19rem]/project:hidden" />
        <span className="hidden @[19rem]/project:inline">{workspaces}</span>
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
