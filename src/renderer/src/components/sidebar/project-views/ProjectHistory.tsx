import { Suspense, useState } from 'react'
import { History } from 'lucide-react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

const SessionHistory = lazyWithRetry(
  () => import('../../right-sidebar/ai-vault/panel/AiVaultPanel'),
  {
    reloadKey: 'project-session-history'
  }
)
type Entry = { tree: Worktree; host: ExecutionHostId }
const keyOf = ({ tree, host }: Entry) => JSON.stringify([host, tree.id])
export function ProjectHistory({
  label,
  entries,
  prepare,
  requested,
  onClose,
  current
}: {
  label: string
  entries: Entry[]
  prepare?: () => void
  requested: boolean
  onClose: () => void
  current?: Entry
}) {
  const t = useTranslate()
  const [selection, setSelection] = useState<string | null>(null)
  const selected =
    entries.find((item) => keyOf(item) === selection) ??
    (requested ? (current ?? entries[0]) : undefined)
  const title = t('sidebar.projectView.history', 'Chat history')
  const initial = current ?? entries[0]
  if (!initial && !prepare) {
    return null
  }
  return (
    <>
      <Button
        variant="ghost-muted"
        size="icon-xs"
        title={title}
        aria-label={title}
        onClick={() => (initial ? setSelection(keyOf(initial)) : prepare?.())}
      >
        <History className="size-3.5" />
      </Button>
      <Dialog
        open={requested || selection !== null}
        onOpenChange={(open) => {
          if (!open) {
            onClose()
            setSelection(null)
          }
        }}
      >
        {(requested || selection !== null) && (
          <DialogContent
            aria-describedby={undefined}
            surface="panel"
            className="flex h-[min(650px,calc(100vh-4rem))] flex-col overflow-hidden sm:max-w-[600px]"
          >
            <DialogTitle>
              <span className="block truncate pr-8">
                {label} · {title}
              </span>
            </DialogTitle>
            {entries.length > 1 && (
              <select
                className="h-8 shrink-0 rounded-md border bg-background px-2 text-xs"
                aria-label={t('dashboard.sidebar.workspaces', 'Workspaces')}
                value={selection ?? (selected ? keyOf(selected) : '')}
                onChange={(e) => setSelection(e.target.value)}
              >
                {!selected && (
                  <option disabled value={selection ?? ''}>
                    —
                  </option>
                )}
                {entries.map((item) => (
                  <option key={keyOf(item)} value={keyOf(item)}>
                    {item.tree.displayName} · {item.tree.path}
                  </option>
                ))}
              </select>
            )}
            <div className="min-h-0 flex-1">
              {selected ? (
                <Suspense fallback="…">
                  <SessionHistory
                    key={keyOf(selected)}
                    workspace={{ worktreeId: selected.tree.id, executionHostId: selected.host }}
                    onSessionOpened={() => {
                      onClose()
                      setSelection(null)
                    }}
                  />
                </Suspense>
              ) : (
                t(
                  'sidebar.projectView.unavailable',
                  'This workspace or chat is unavailable. Check the connection and try again.'
                )
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
