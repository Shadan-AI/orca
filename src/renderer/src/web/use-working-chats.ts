import { useEffect, useState, useSyncExternalStore } from 'react'
import { useBotChatTree } from '@/components/bots/use-bot-chat-tree'
import { useBotHomeStatus } from '@/components/bots/use-bot-home-status'
import { useWorktreeAgentRows } from '@/components/sidebar/workspace-card/activity/useWorktreeAgentRows'
import { chatPaneKeySessionId } from '../../../shared/agent-session/view/chat-pane-address'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { useBotHostDown } from '@/lib/bot-host-views'
import { useBotOthersWorkScope, useBotOwnChats } from '@/lib/bot-own-work'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHomeFrontTab } from '@/components/bots/use-bot-sidebar-older-chats'
import type { BotHomeWorkersEntry } from '@/components/bots/use-bot-sidebar-arrangement'
import type { Bot } from '../../../shared/bot-types'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import { reviewCompletedTurn, type TurnReview } from '@/components/workbench-sessions/turn-review'
import { useBotTerminals } from '@/components/workbench-sessions/WorkbenchSessions'
import {
  terminalInFront,
  matchesBotPane,
  type TerminalSession
} from '@/components/workbench-sessions/terminal-sessions'
import { useAppStore } from '@/store'
import { webStoragePrefix } from './pairing/embedded-scope'

export type TaskChat = {
  key: string
  title: string
  preview?: string
  done: boolean
} & ({ chatId: string; terminal?: never } | { terminal: TerminalSession; chatId?: never })
type Marks = Map<string, TurnReview>

function restore(key: string): Marks {
  try {
    const marks: Marks = new Map(JSON.parse(sessionStorage.getItem(key) ?? '[]'))
    for (const mark of marks.values()) {
      if (mark.phase === 'viewing') {
        mark.phase = 'pending'
      }
    }
    return marks
  } catch {
    return new Map()
  }
}

function subscribeVisible(update: () => void) {
  document.addEventListener('visibilitychange', update)
  return () => document.removeEventListener('visibilitychange', update)
}
const visible = () => document.visibilityState === 'visible'

function working(status: BotHomeWorkersEntry['own']) {
  return status === 'working' || status === 'monitoring'
}

export function useWorkingChats(
  bot: Bot,
  home: FolderWorkspace,
  activity: BotHomeWorkersEntry,
  shown: boolean
) {
  const key = `${webStoragePrefix}task-review.${JSON.stringify([bot.hostId, bot.id])}`
  const [marks, setMarks] = useState(() => restore(key))
  const front = useBotHomeFrontTab(home.id)
  const foreground = useSyncExternalStore(subscribeVisible, visible)
  const focused =
    !front?.executionHostId || front.executionHostId === bot.hostId ? front?.entityId : null
  useEffect(() => {
    try {
      if (marks.size) {
        sessionStorage.setItem(key, JSON.stringify([...marks]))
      } else {
        sessionStorage.removeItem(key)
      }
    } catch {
      // The current frame keeps tracking when browser storage is unavailable.
    }
  }, [key, marks])

  const t = useTranslate()
  const offline = useBotHostDown(bot.hostId)
  const tree = useBotChatTree(offline ? null : bot)
  const others = useBotOthersWorkScope(bot)
  const ownChats = useBotOwnChats(bot)
  const workspaceId = folderWorkspaceKey(home.id)
  const homeStatus = useBotHomeStatus(bot, workspaceId)
  const rows = useWorktreeAgentRows(workspaceId, !offline && working(activity.own), bot.hostId)
  const terminals = useBotTerminals(bot)
  const focusedTerminal = useAppStore((s) => terminals.find((row) => terminalInFront(s, row))?.key)
  const running = new Map<string, TaskChat>()
  for (const row of rows) {
    const key = row.activationPaneKey ?? row.paneKey
    if (row.state === 'working' && !others.hasPane(key)) {
      const id = chatPaneKeySessionId(key)
      if (id && !others.hasChat(id)) {
        const title =
          id === bot.chatSessionId
            ? t('bots.chats.home', 'Home Chat')
            : ownChats?.find((chat) => chat.paneKey === key)?.title || row.tab.title
        running.set(id, { key: id, chatId: id, title, done: false })
      }
    }
  }
  // Workspace activity can lead the host's chat tree. Only explicit links identify a task.
  const activeWorkers = activity.workers.filter((_, index) =>
    working(activity.workerStatuses[index]!)
  )
  const workerChats = new Set(activeWorkers.map((worker) => tree.workspaceChats[worker.id]))
  const sessions = new Map<string, TaskChat>()
  const next: Marks = new Map()
  const fresh = tree.landed && !tree.refreshFailed && !offline
  const canReview = fresh && shown && foreground
  for (const chat of tree.chats) {
    const id = chat.liveSessionId ?? chat.chatId
    const prev = marks.get(id)
    const live = running.has(id) || running.has(chat.chatId)
    running.delete(id)
    running.delete(chat.chatId)
    if (chat.run || others.hasChat(chat.chatId) || others.hasChat(id)) {
      continue
    }
    if (
      live ||
      workerChats.has(chat.chatId) ||
      (tree.landed &&
        !tree.refreshFailed &&
        !chat.closed &&
        (chat.live === 'replying' ||
          chat.running.some(
            (worker) =>
              worker.state === 'running' &&
              !worker.idle &&
              !(worker.dispatchId && others.hasDispatch(worker.dispatchId)) &&
              !(worker.paneKey && others.hasPane(worker.paneKey))
          )))
    ) {
      sessions.set(id, {
        key: id,
        chatId: id,
        title: chat.title,
        preview: chat.preview,
        done: false
      })
      // A late workspace update may still say running after the chat has its new receipt.
      next.set(id, { phase: 'running', at: prev?.at ?? chat.turnDone?.at ?? 0 })
      continue
    }
    if (chat.closed || chat.live === 'needs-you') {
      continue
    }
    const at = chat.turnDone?.at ?? (prev?.phase === 'running' ? undefined : prev?.at)
    if (!at) {
      if (prev?.phase === 'running') {
        next.set(id, prev)
      }
      continue
    }
    const review = reviewCompletedTurn(
      prev,
      at,
      chat.unread,
      !canReview ? 'hidden' : focused === id ? 'target' : 'other'
    )
    if (!review) {
      continue
    }
    next.set(id, review)
    if (review.phase !== 'read') {
      sessions.set(id, {
        key: id,
        chatId: id,
        title: chat.title,
        preview: chat.preview,
        done: true
      })
    }
  }
  const assigned = new Set(
    tree.chats.flatMap((chat) =>
      [...chat.running, ...chat.finished].map((worker) => worker.paneKey).concat(chat.run?.paneKey)
    )
  )
  for (const row of terminals) {
    if (!row.live || !row.state || matchesBotPane(row, (key) => assigned.has(key))) {
      continue
    }
    const id = row.key
    const prev = marks.get(id)
    const done = row.state === 'done'
    const review = done
      ? reviewCompletedTurn(
          prev,
          row.time,
          !!row.unread,
          !shown || !foreground || offline ? 'hidden' : focusedTerminal === id ? 'target' : 'other'
        )
      : { phase: 'running' as const, at: 0 }
    if (!review) {
      continue
    }
    next.set(id, review)
    if (review.phase !== 'read') {
      sessions.set(id, { key: id, terminal: row, title: row.title, preview: row.preview, done })
    }
  }
  // An open side chat can be working before bots.chatTree lists it. Its host-scoped
  // pane already names the exact session, even if another tab was last selected.
  for (const [id, chat] of running) {
    sessions.set(id, chat)
    next.set(id, { phase: 'running', at: marks.get(id)?.at ?? 0 })
  }
  if (
    fresh &&
    (next.size !== marks.size ||
      [...next].some(
        ([id, mark]) => mark.phase !== marks.get(id)?.phase || mark.at !== marks.get(id)?.at
      ))
  ) {
    setMarks(next)
  }
  const chats = [...sessions.values()]
  const busy = working(homeStatus) || activeWorkers.length > 0 || chats.some((chat) => !chat.done)
  return { visible: !offline && (chats.length > 0 || busy), busy, chats, retry: tree.retry }
}
