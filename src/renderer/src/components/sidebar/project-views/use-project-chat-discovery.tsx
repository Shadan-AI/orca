import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { useAppStore } from '@/store'
import { workspaceDiscoveryDeferred } from '@/startup/embedded-workspace-discovery'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'

type Intent = 'expand' | 'compose' | 'resume' | 'history'
type Request = { key: string; intent: Intent; ready: boolean; failed?: boolean }
const Context = createContext<{
  pending: Request | null
  begin: (key: string, intent: Intent, members: readonly Repo[]) => void
  consume: (request: Request) => boolean
} | null>(null)

// A new set of worktrees remounts the history index. Keep the click above that boundary,
// but never carry it across profiles, tab changes or a newer project selection.
export function ProjectDiscovery({ children }: { children: ReactNode }) {
  const latest = useRef<Request | null>(null)
  const [pending, setPending] = useState<Request | null>(null)
  const controller = useMemo(() => {
    function consume(request: Request) {
      if (latest.current !== request) {
        return false
      }
      latest.current = null
      setPending(null)
      return true
    }
    function begin(key: string, intent: Intent, members: readonly Repo[]) {
      const request = { key, intent, ready: false }
      latest.current = request
      setPending(request)
      const state = useAppStore.getState()
      void Promise.allSettled(
        members.map((repo) =>
          state.fetchWorktrees(repo.id, {
            executionHostId: getRepoExecutionHostId(repo),
            suppressRemoteLineageRefresh: true
          })
        )
      ).then((answers) => {
        if (latest.current === request) {
          const ready = {
            ...request,
            ready: true,
            failed: answers.some((answer) => answer.status === 'rejected' || !answer.value)
          }
          latest.current = ready
          setPending(ready)
        }
      })
    }
    return { pending, begin, consume }
  }, [pending])
  return <Context.Provider value={controller}>{children}</Context.Provider>
}

export function useProjectChatDiscovery(
  key: string,
  members: readonly Repo[],
  hasEntries: boolean,
  hasTarget: boolean,
  actions: Record<Intent, () => void>,
  unavailable: () => void
) {
  const controller = useContext(Context)
  const pending = controller?.pending
  const canRead = controller && workspaceDiscoveryDeferred() && members.length > 0
  const deferred = canRead && !hasEntries
  useEffect(() => {
    if (pending?.ready && pending.key === key && controller?.consume(pending)) {
      if (!pending.failed && (hasEntries || pending.intent === 'compose')) {
        actions[pending.intent]()
      } else {
        unavailable()
      }
    }
  }, [pending, controller, key, hasEntries, actions, unavailable])
  function run(action: Intent) {
    if (canRead && (!hasEntries || (!hasTarget && (action === 'resume' || action === 'compose')))) {
      controller.begin(key, action, members)
    } else {
      if (pending) {
        controller?.consume(pending)
      }
      actions[action]()
    }
  }
  return { deferred: Boolean(deferred), loading: pending?.key === key, run }
}
