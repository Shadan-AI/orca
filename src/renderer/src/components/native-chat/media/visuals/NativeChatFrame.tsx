import { renderFrameBody } from '../../../../../../shared/frame-runtime/render.mjs'
import { useEffect, useLayoutEffect, useState, type ComponentProps } from 'react'
import { NativeChatVisualFrame } from './NativeChatVisualFrame'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import {
  createInteraction,
  createFrame,
  type FrameDocument,
  type InteractionView
} from '../../../../../../shared/frame-runtime/frame.mjs'
import type { NativeChatVisualOwner } from './native-chat-visual-owner'
import { frameSession } from './frame-session'

type VisualProps = ComponentProps<typeof NativeChatVisualFrame>

export function NativeChatFrame({
  owner,
  frame,
  document: visual,
  legacyFile,
  ...props
}: Omit<VisualProps, 'controls'> & {
  owner: NativeChatVisualOwner
  frame: FrameDocument
  legacyFile?: string
}): React.JSX.Element {
  const t = useTranslate()
  const [interaction, setInteraction] = useState<
    ReturnType<typeof createInteraction> & { fields: FrameDocument['fields'] }
  >()
  const [view, setView] = useState<InteractionView>()
  const [exportError, setExportError] = useState(false)
  const [preview, setPreview] = useState<{ frame: FrameDocument; html: string }>()
  useEffect(() => {
    if (!frame.source) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    void renderFrameBody(frame, signal)
      .then((html) => {
        if (!signal.aborted) {
          setPreview({ frame, html })
        }
      })
      .catch(() => {
        if (!signal.aborted) {
          setPreview({ frame, html: frame.html })
        }
      })
    return () => controller.abort()
  }, [frame])
  const isolated = !!frame.source || frame.isolated || visual.hasLocalImages !== false
  const revision = visual.revision
  useLayoutEffect(() => {
    const host = frameSession(owner, frame, revision, legacyFile)
    const controller = createInteraction(frame, host, setView)
    setInteraction({ ...controller, fields: frame.fields })
    return controller.dispose
  }, [owner, frame, revision, legacyFile])
  function download(): void {
    setExportError(!downloadFrame({ ...frame, isolated, initial: view?.state ?? frame.initial }))
  }
  const status = view?.status ?? 'checking'
  const editable = status === 'ready' || status === 'returned'
  const retry = status === 'offline' || status === 'unconfirmed' || status === 'storage'
  const label = {
    checking: t('frame.checking', 'Checking this session…'),
    returned: t('frame.returned', 'Not sent. Wait for this chat to be ready, then confirm again.'),
    sending: t('frame.sending', 'Sending…'),
    recorded: t('frame.recorded', 'Recorded in this chat. Check the conversation for the result.'),
    cancelled: t('frame.cancelled', 'Cancelled on this device'),
    offline: t('frame.offline', 'Cannot verify this session. Your selections are preserved.'),
    storage: t('frame.storage', 'Cannot save this request on this device.'),
    unconfirmed: t('frame.unknown', 'Receipt pending. Check this conversation before continuing.'),
    expired: t('frame.expired', 'This version is closed or superseded.'),
    ready: view?.reply?.summary ?? t('frame.required', 'Complete the required fields.')
  }[status]
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <div inert={frame.fields.length > 0 && !editable && status !== 'offline'}>
        {interaction && (
          <NativeChatVisualFrame
            {...props}
            document={{
              ...visual,
              html: preview?.frame === frame ? preview.html : frame.html,
              hasLocalImages: isolated
            }}
            controls={interaction}
          />
        )}
      </div>
      <div className="flex flex-col gap-2 border-t border-border p-3 text-xs">
        {(frame.fields.length > 0 || frame.closed) && (
          <div role="status" className="break-words text-chat-foreground-faint">
            {label}
          </div>
        )}
        {editable && view?.reply && (
          <details>
            <summary className="cursor-pointer">{t('frame.review', 'Review message')}</summary>
            <pre className="whitespace-pre-wrap break-all">{view.reply.text}</pre>
          </details>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button size="sm" variant="ghost" className="mr-auto" onClick={download}>
            {t('frame.export', 'Save for 2D editor')}
          </Button>
          {retry && (
            <Button size="sm" variant="outline" onClick={() => interaction?.refresh()}>
              {t('frame.verify', 'Check receipt')}
            </Button>
          )}
          {(editable || status === 'offline') && (
            <Button size="sm" variant="ghost" onClick={() => interaction?.cancel()}>
              {t('frame.cancel', 'Cancel')}
            </Button>
          )}
          {editable && (
            <Button
              size="sm"
              disabled={!view?.reply}
              onClick={(event) => {
                if (event.isTrusted) {
                  interaction?.confirm()
                }
              }}
            >
              {t('frame.submit', 'Confirm and send')}
            </Button>
          )}
        </div>
        {exportError && (
          <div role="alert">
            {t(
              'frame.exportError',
              'Could not save Frame. The editor accepts up to 2 Mi characters.'
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function downloadFrame(frame: FrameDocument): boolean {
  try {
    const source = createFrame(frame)
    if (source.length > 2097152) {
      return false
    }
    const url = URL.createObjectURL(new Blob([source], { type: 'application/octet-stream' }))
    const link = document.createElement('a')
    link.download = `frame-${frame.id}-${frame.revision}.frame.html`
    link.href = url
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    return true
  } catch {
    return false
  }
}
