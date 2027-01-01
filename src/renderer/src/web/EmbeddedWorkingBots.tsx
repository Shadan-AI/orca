import { Check, Loader2, SquareTerminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ActivityThreadHoverCardRoot } from '@/components/activity/thread-preview/activity-thread-hover-card-root'
import { BotAvatar } from '@/components/bots/BotAvatar'
import { BotHoverDetails, useBotRowDetails } from '@/components/bots/BotHoverDetails'
import { openBotHomePanelFromSidebar } from '@/components/bots/BotRow'
import { openBotSession } from '@/components/bots/bot-session-open'
import {
  useOpenTerminal,
  useSessionOwners
} from '@/components/workbench-sessions/WorkbenchSessions'
import { terminalStatusText } from '@/components/workbench-sessions/BotTerminalRows'
import type { BotHomeWorkersEntry } from '@/components/bots/use-bot-sidebar-arrangement'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { HoverCardContent } from '@/components/ui/hover-card'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import type { Bot } from '../../../shared/bot-types'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import { useWorkingChats, type TaskChat } from './use-working-chats'

// Only the faces live in the same-origin header. Details and session navigation stay in Orca.
export function EmbeddedWorkingBots({ slot }: { slot: HTMLElement | null }) {
  const rows = useSessionOwners()
  const [preview, setPreview] = useState<string | null>(null)
  return rows.map(({ id, bot, home, activity }) => (
    <WorkingBot
      key={id}
      slot={slot}
      bot={bot}
      home={home}
      activity={activity}
      preview={preview === id}
      warm={preview !== null}
      onPreview={(open) => setPreview((current) => (open ? id : current === id ? null : current))}
    />
  ))
}

type Face = { bot: Bot; home: FolderWorkspace }

function WorkingBot({
  slot,
  bot,
  home,
  activity,
  preview,
  warm,
  onPreview
}: Face & {
  slot: HTMLElement | null
  activity: BotHomeWorkersEntry
  preview: boolean
  warm: boolean
  onPreview: (open: boolean) => void
}) {
  const { visible, busy, chats, retry } = useWorkingChats(bot, home, activity, !!slot)
  const t = useTranslate()
  const openTerminal = useOpenTerminal()
  const working = t('sidebar.cardSlot.working', 'Working')
  const done = t('bots.activity.completed', 'Completed')
  const completed = chats.some((chat) => chat.done)
  const trigger = useRef<HTMLButtonElement>(null)
  const [offset, setOffset] = useState(0)
  const [choosing, setChoosing] = useState(false)
  // Radix reads the trigger in the parent viewport. Align both surfaces just inside the frame.
  const align = () => setOffset(8 - (trigger.current?.getBoundingClientRect().bottom ?? 0))
  useEffect(() => {
    if ((!visible || !slot) && preview) {
      onPreview(false)
    }
  }, [visible, slot, preview, onPreview])
  if (!visible || !slot) {
    if (choosing) {
      setChoosing(false)
    }
    return null
  }
  const open = (chat: TaskChat) => {
    onPreview(false)
    setChoosing(false)
    if (chat.terminal) {
      openTerminal(chat.terminal)
    } else {
      openBotSession(bot, chat.chatId)
    }
  }
  const locate = () => {
    if (chats.length === 1) {
      open(chats[0]!)
      return
    }
    if (!chats.length) {
      retry()
    }
    onPreview(false)
    align()
    setChoosing(true)
  }
  return createPortal(
    <Popover open={choosing} onOpenChange={setChoosing}>
      <ActivityThreadHoverCardRoot
        open={preview && !choosing}
        enabled={!choosing}
        onOpenChange={(show) => {
          if (show) {
            align()
          }
          onPreview(show)
        }}
        pointerOpenMode={warm ? 'immediate' : 'rest'}
        closeDelay={120}
        trigger={
          <PopoverAnchor asChild>
            <button
              type="button"
              ref={trigger}
              data-working-bot=""
              data-task-state={busy ? (completed ? 'mixed' : 'running') : 'done'}
              aria-label={[
                bot.name,
                ...chats.map(
                  (chat) =>
                    `${chat.title} · ${chat.terminal ? terminalStatusText(chat.terminal, t) : chat.done ? done : working}`
                )
              ].join(' · ')}
              onClick={(event) => {
                // Keyboard activation has detail 0. The first click also handles a double-click.
                if (event.detail <= 1) {
                  locate()
                }
              }}
            >
              <BotAvatar bot={bot} />
              {completed && <Check aria-hidden data-task-check="" />}
            </button>
          </PopoverAnchor>
        }
      >
        {preview && !choosing && (
          <HoverCardContent
            side="bottom"
            sideOffset={offset}
            collisionPadding={8}
            variant="workspace-details"
            motion="none"
          >
            <Details bot={bot} home={home} busy={busy} close={() => onPreview(false)} />
            <TaskList chats={chats} open={open} />
          </HoverCardContent>
        )}
      </ActivityThreadHoverCardRoot>
      <PopoverContent side="bottom" sideOffset={offset} collisionPadding={8} tone="menu">
        {chats.length ? (
          <TaskList chats={chats} open={open} />
        ) : (
          <Button variant="ghost" size="menu" onClick={retry}>
            {t('bots.chats.searchRetry', 'Try again')}
          </Button>
        )}
      </PopoverContent>
    </Popover>,
    slot
  )
}

function TaskList({ chats, open }: { chats: TaskChat[]; open: (chat: TaskChat) => void }) {
  const t = useTranslate()
  if (!chats.length) {
    return null
  }
  return (
    <div className="scrollbar-sleek max-h-64 overflow-y-auto">
      {chats.map((chat) => (
        <Button
          key={chat.key}
          variant="ghost"
          size="menu"
          className="h-auto w-full justify-start text-left"
          onClick={() => open(chat)}
        >
          {chat.terminal ? (
            <SquareTerminal className="size-3.5" aria-hidden />
          ) : chat.done ? (
            <Check className="size-3.5 text-status-success" aria-hidden />
          ) : (
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden />
          )}
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-xs">
              <span className="truncate">{chat.title}</span>
              <span className="ml-auto shrink-0 text-muted-foreground">
                {chat.terminal
                  ? terminalStatusText(chat.terminal, t)
                  : chat.done
                    ? t('bots.activity.completed', 'Completed')
                    : t('sidebar.cardSlot.working', 'Working')}
              </span>
            </span>
            {chat.preview && (
              <span className="mt-0.5 line-clamp-2 text-xs font-normal whitespace-normal break-words text-muted-foreground">
                {chat.preview}
              </span>
            )}
          </span>
        </Button>
      ))}
    </div>
  )
}

function Details({ bot, home, close, busy }: Face & { close: () => void; busy: boolean }) {
  const details = useBotRowDetails(bot, home)
  return (
    <BotHoverDetails
      bot={bot}
      details={details}
      taskStatus={busy ? 'working' : 'done'}
      showHostOnFocus={false}
      onOpenHome={() => {
        close()
        openBotHomePanelFromSidebar(bot, close)
      }}
    />
  )
}
