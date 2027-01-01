import { useState, type Ref } from 'react'
import { useOpenTerminal } from '@/components/workbench-sessions/WorkbenchSessions'
import { TerminalStatus } from '@/components/workbench-sessions/BotTerminalRows'
import { MessageSquare, SquareTerminal } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { useShallow } from '@/store/shallow'
import { useNow } from '@/lib/window-activity/use-now'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { BotAvatar } from '@/components/bots/BotAvatar'
import { useWorktreeBot } from '@/components/bots/use-worktree-bot'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { cn } from '@/lib/class-names'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { chatPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import {
  OLDER_BOT_CHAT_AGE_MS,
  OLDER_CHATS_MIN,
  RECENT_CHAT_COUNT
} from '../../../../../shared/bots/bot-sidebar-older-chats'
import type { Worktree } from '../../../../../shared/worktree/types'
import { useConversationHistory, type Conversation } from './SidebarConversationHistory'
import { openProjectWorkspace } from './open-project-workspace'
import { OlderChatsButton } from '../../bots/BotSidebarOlderChats'

function ChatMark({ tree, agent }: Conversation) {
  const bot = useWorktreeBot(tree, true)
  if (bot) {
    return <BotAvatar bot={bot} className="size-4 shrink-0 rounded-sm" />
  }
  return agent ? (
    <AgentTypeIcon agentType={agent} size={15} />
  ) : (
    <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
  )
}

export function ConversationRows({
  chats,
  current,
  selected,
  onlyClosed = false
}: {
  chats: Conversation[]
  current?: Conversation
  selected?: Ref<HTMLButtonElement>
  onlyClosed?: boolean
}) {
  const [all, setAll] = useState(false)
  const t = useTranslate()
  const locale = useIntlLocale()
  const now = useNow(60_000, chats.length > 0)
  const openTerminal = useOpenTerminal()
  const attention = useAppStore(
    useShallow((s) =>
      chats.map((row) => {
        if (!row.sessionId) {
          return Boolean(row.terminal?.live)
        }
        const key = chatPaneKey(row.sessionId)
        const status = s.agentStatusByPaneKey.get(key)
        return (
          status &&
          (status.state !== 'done' ||
            (s.acknowledgedAgentsByPaneKey[key] ?? 0) < status.stateStartedAt)
        )
      })
    )
  )
  const recent: Conversation[] = []
  const older: Conversation[] = []
  chats.forEach((row, index) => {
    if (onlyClosed && row.tab) {
      return
    }
    const last = Math.max(row.time, row.closedAt ?? 0, row.tab?.lastFocusedAt ?? 0)
    const due =
      index >= RECENT_CHAT_COUNT &&
      row !== current &&
      !row.tab?.isPinned &&
      !attention[index] &&
      last > 0 &&
      now - last >= OLDER_BOT_CHAT_AGE_MS
    ;(due ? older : recent).push(row)
  })
  const open = (row: Conversation) => {
    if (row.terminal) {
      openTerminal(row.terminal)
      return
    }
    const { host, tree, tab, sessionId, workspaceId } = row
    const target = structuredAgentSessionTargetForHost(host)
    const live = useAppStore.getState().getKnownWorktreeById(tree.id, host)
    if (tab && openProjectWorkspace(row, tab)) {
      return
    }
    if (
      !tab &&
      sessionId &&
      target &&
      live &&
      live.instanceId === tree.instanceId &&
      live.path === tree.path
    ) {
      void activateAiVaultStructuredSession(
        { structuredSession: { sessionId, workspaceId }, agent: row.agent, executionHostId: host },
        undefined,
        target
      )
      return
    }
    toast.error(
      t(
        'sidebar.projectView.unavailable',
        'This workspace or chat is unavailable. Check the connection and try again.'
      )
    )
  }
  const render = (row: Conversation) => {
    const title = row.title || row.terminal?.agent || t('sidebar.projectView.start', 'New chat')
    const isActive = row === current
    return (
      <button
        type="button"
        key={row.key}
        ref={isActive ? selected : undefined}
        aria-current={isActive || undefined}
        data-terminal-session={row.terminal ? '' : undefined}
        title={[title, row.terminal?.agent, row.tree.displayName, row.terminal?.preview]
          .filter(Boolean)
          .join(' · ')}
        onClick={() => open(row)}
        className={cn(
          'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-worktree-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring',
          isActive && 'bg-worktree-sidebar-accent font-medium'
        )}
      >
        {row.terminal ? (
          <SquareTerminal className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        ) : (
          <ChatMark {...row} />
        )}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {row.terminal && <TerminalStatus row={row.terminal} />}
        {row.time > 0 && (
          <span className="shrink-0 text-2xs text-muted-foreground">
            {formatUiShortTimeAgo(row.time, locale)}
          </span>
        )}
      </button>
    )
  }
  if (older.length < OLDER_CHATS_MIN) {
    return chats.filter((row) => !onlyClosed || !row.tab).map(render)
  }
  return (
    <>
      {recent.map(render)}
      <OlderChatsButton open={all} count={older.length} onToggle={() => setAll(!all)} />
      {all && older.map(render)}
    </>
  )
}

export function WorkspaceHistoryRows({ tree }: { tree: Worktree }) {
  const { chats } = useConversationHistory([], tree)
  if (!chats.some((row) => !row.tab)) {
    return null
  }
  return (
    <div
      className="ml-4"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <ConversationRows chats={chats} onlyClosed />
    </div>
  )
}
