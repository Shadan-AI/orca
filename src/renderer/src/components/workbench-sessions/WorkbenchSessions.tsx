import { createContext, useContext, useMemo, useState, Suspense, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { ownWorkspaceKeys } from '@/lib/workspace/ownership/own-workspace-entries'
import { shallow } from '@/store/shallow'
import { useTranslate } from '@/i18n/use-translate'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { getHostKeyedBotSidebarEntries } from '@/components/bots/bot-sidebar-entry-keys'
import { useBotHomeWorkers } from '@/components/bots/use-bot-sidebar-arrangement'
import { useBotHomeWorkspaces, useBots } from '@/lib/bot-catalog'
import { useBotOthersWorkScope } from '@/lib/bot-own-work'
import { isSharedBotHost } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { isAiVaultAgent } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type { Bot } from '../../../../shared/bot-types'
import { worktreeAgentProjectionInputs } from '../sidebar/workspace-card/activity/worktree-agent-rows-projection'
import {
  readTerminalSessions,
  terminalInFront,
  matchesBotPane,
  revealTerminal,
  type TerminalSession
} from './terminal-sessions'

const History = lazyWithRetry(() => import('../right-sidebar/ai-vault/panel/AiVaultPanel'), {
  reloadKey: 'terminal-session-history'
})
const NO_GROUPS = [] as const

function useOwners() {
  const bots = useBots()
  const homes = useBotHomeWorkspaces(bots, NO_GROUPS)
  const rows = useMemo(
    () => getHostKeyedBotSidebarEntries(bots, NO_GROUPS, homes).filter((row) => row.kind === 'bot'),
    [bots, homes]
  )
  const activities = useBotHomeWorkers(rows)
  return useMemo(
    () => rows.map((row, index) => ({ ...row, activity: activities[index]! })),
    [rows, activities]
  )
}

function createInventory() {
  let previous: readonly unknown[] = []
  let rows: TerminalSession[] = []
  let profile: AppState['activeOrcaProfileId'] | undefined
  return (s: AppState) => {
    const inputs = [s.activeOrcaProfileId, ...worktreeAgentProjectionInputs(s)]
    if (shallow(inputs, previous)) {
      return rows
    }
    previous = inputs
    const live = new Map<string, TerminalSession>()
    for (const id of ownWorkspaceKeys(s.tabsByWorktree)) {
      for (const row of readTerminalSessions(s, id)) {
        if (!live.has(row.key) || terminalInFront(s, row)) {
          live.set(row.key, row)
        }
      }
    }
    // Keep explicit provider links for closed panes only while the same profile and workspace exist.
    if (profile === s.activeOrcaProfileId) {
      for (const row of rows) {
        if (!row.providerId || live.has(row.key)) {
          continue
        }
        const tree = s.getKnownWorktreeById(row.workspaceId, row.host)
        if (!tree || tree.isArchived || tree.instanceId !== row.instanceId) {
          continue
        }
        live.set(
          row.key,
          row.live ? { ...row, live: undefined, preview: undefined, state: undefined } : row
        )
      }
    }
    profile = s.activeOrcaProfileId
    rows = [...live.values()].sort((a, b) => b.time - a.time)
    return rows
  }
}

const Terminals = createContext<readonly TerminalSession[]>([])
const Owners = createContext<ReturnType<typeof useOwners>>([])
const ShowHistory = createContext<((row: TerminalSession | null) => void) | null>(null)
const SelectedHistory = createContext<TerminalSession | null>(null)
export const useTerminalSessions = () => useContext(Terminals)
export const useSessionOwners = () => useContext(Owners)

export function WorkbenchSessions({ children }: { children: ReactNode }) {
  const owners = useOwners()
  const select = useMemo(() => createInventory(), [])
  const terminals = useAppStore(select)
  const [selected, setSelected] = useState<TerminalSession | null>(null)
  const profile = useAppStore((s) => s.activeOrcaProfileId)
  const [lastProfile, setLastProfile] = useState(profile)
  if (profile !== lastProfile) {
    setLastProfile(profile)
    setSelected(null)
  }
  return (
    <Owners.Provider value={owners}>
      <Terminals.Provider value={terminals}>
        <ShowHistory.Provider value={setSelected}>
          <SelectedHistory.Provider value={selected}>{children}</SelectedHistory.Provider>
        </ShowHistory.Provider>
      </Terminals.Provider>
    </Owners.Provider>
  )
}

// Mount inside App so the native history keeps its confirmation, link and tooltip providers.
export function TerminalHistoryDialog() {
  const selected = useContext(SelectedHistory)
  const setSelected = useContext(ShowHistory)
  if (!selected || !setSelected) {
    return null
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          setSelected(null)
        }
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        surface="panel"
        className="flex h-[min(650px,calc(100vh-4rem))] flex-col overflow-hidden sm:max-w-[600px]"
      >
        <DialogTitle>
          <span className="block truncate pr-8">{selected.title}</span>
        </DialogTitle>
        <div className="min-h-0 flex-1">
          <Suspense fallback="…">
            <History
              workspace={{ worktreeId: selected.workspaceId, executionHostId: selected.host }}
              initialAgents={isAiVaultAgent(selected.agent) ? [selected.agent] : undefined}
              exactSession={{
                host: selected.host,
                agent: selected.agent,
                id: selected.providerId
              }}
              onSessionOpened={() => setSelected(null)}
            />
          </Suspense>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function useOpenTerminal() {
  const history = useContext(ShowHistory)
  const t = useTranslate()
  return (row: TerminalSession) => {
    const tree = useAppStore.getState().getKnownWorktreeById(row.workspaceId, row.host)
    if (
      tree &&
      tree.instanceId === row.instanceId &&
      !tree.isArchived &&
      !isSharedBotHost(row.host)
    ) {
      if (row.live && revealTerminal(row)) {
        return true
      }
      if (!row.live && history && row.providerId && row.agent) {
        history(row)
        return true
      }
    }
    toast.error(
      t(
        'sidebar.projectView.unavailable',
        'This workspace or chat is unavailable. Check the connection and try again.'
      )
    )
    return false
  }
}

export function useBotTerminals(bot: Bot) {
  const owners = useSessionOwners()
  const terminals = useTerminalSessions()
  const others = useBotOthersWorkScope(bot)
  return useMemo(() => {
    const owner = owners.find((item) => item.bot.hostId === bot.hostId && item.bot.id === bot.id)
    if (!owner || isSharedBotHost(bot.hostId)) {
      return []
    }
    const home = folderWorkspaceKey(owner.home.id)
    return terminals.filter((row) => {
      const belongs =
        (row.workspaceId === home && row.host === bot.hostId) ||
        owner.activity.workers.some(
          (worker) => worker.id === row.workspaceId && (worker.hostId ?? bot.hostId) === row.host
        )
      return (
        belongs &&
        !others.hasWorkspace(row.workspaceId, row.host, bot.hostId) &&
        !matchesBotPane(row, others.hasPane)
      )
    })
  }, [owners, terminals, bot, others])
}
