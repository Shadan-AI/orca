import { Check, Loader2, SquareTerminal } from 'lucide-react'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { useOpenTerminal } from './WorkbenchSessions'
import { terminalInFront, type TerminalSession } from './terminal-sessions'
import { cn } from '@/lib/class-names'

export function TerminalStatus({ row }: { row: TerminalSession }) {
  const t = useTranslate()
  if (row.state === 'working') {
    return (
      <Loader2
        className="size-3.5 shrink-0 animate-spin"
        aria-label={t('sidebar.cardSlot.working', 'Working')}
      />
    )
  }
  if (row.state === 'done' && (!row.outcome || row.outcome === 'success')) {
    return (
      <Check
        className="size-3.5 shrink-0 text-status-success"
        aria-label={t('bots.activity.completed', 'Completed')}
      />
    )
  }
  if (!row.state) {
    return null
  }
  return <span className="text-xs text-muted-foreground">{terminalStatusText(row, t)}</span>
}

export function terminalStatusText(row: TerminalSession, t: ReturnType<typeof useTranslate>) {
  if (row.state === 'blocked' || row.state === 'waiting') {
    return t('auto.components.AgentStateDot.permission', 'Needs attention')
  }
  if (row.state !== 'done') {
    return t('sidebar.cardSlot.working', 'Working')
  }
  if (row.outcome === 'failure') {
    return t('sidebar.cardSlot.failed', 'Failed')
  }
  if (row.outcome && row.outcome !== 'success') {
    return t('bots.upcoming.stopped', 'Stopped')
  }
  return t('bots.activity.completed', 'Completed')
}

function TerminalRow({ row, onOpen }: { row: TerminalSession; onOpen?: () => void }) {
  const open = useOpenTerminal()
  const active = useAppStore((s) => terminalInFront(s, row))
  return (
    <button
      type="button"
      data-terminal-session=""
      aria-current={active || undefined}
      title={[row.title, row.preview].filter(Boolean).join('\n')}
      className={cn(
        'flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
        active && 'bg-accent font-medium'
      )}
      onClick={() => {
        if (open(row)) {
          onOpen?.()
        }
      }}
    >
      <SquareTerminal className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{row.title}</span>
      {row.agent && <span className="shrink-0 text-2xs text-muted-foreground">{row.agent}</span>}
      <TerminalStatus row={row} />
    </button>
  )
}

export function BotTerminalRows({
  rows,
  onOpen
}: {
  rows: TerminalSession[]
  onOpen?: () => void
}) {
  return rows.map((row) => <TerminalRow key={row.key} row={row} onOpen={onOpen} />)
}
