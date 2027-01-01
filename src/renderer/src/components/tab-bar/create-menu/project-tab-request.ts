import { getActiveSidebarWorkspaceId } from '../../../../../shared/workspace/identity/workspace-scope'
import { useEffect } from 'react'
import { useAppStore } from '@/store'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

const requests = new EventTarget()
let pending: { id: string; host: ExecutionHostId } | null = null

export function requestProjectTab(id: string, host: ExecutionHostId) {
  const request = { id, host }
  pending = request
  requests.dispatchEvent(new Event('open'))
  window.setTimeout(() => {
    if (pending === request) {
      pending = null
    }
  }, 2000)
}

export function useProjectTabRequest(id: string, group: string, open: (value: boolean) => void) {
  useEffect(() => {
    if (!isPairedWebClientWindow()) {
      return
    }
    function receive() {
      if (!pending || pending.id !== id) {
        return
      }
      const state = useAppStore.getState()
      if (
        getActiveSidebarWorkspaceId(state.activeWorkspaceKey, state.activeWorktreeId) !== id ||
        (state.activeWorkspaceExecutionHostId &&
          state.activeWorkspaceExecutionHostId !== pending.host)
      ) {
        pending = null
        return
      }
      if ((state.activeGroupIdByWorktree[id] ?? id) !== group) {
        return
      }
      pending = null
      open(true)
    }
    receive()
    requests.addEventListener('open', receive)
    return () => requests.removeEventListener('open', receive)
  }, [id, group, open])
}
