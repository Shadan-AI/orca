import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useDocumentDarkTheme } from '@/hooks/theme/use-document-dark-theme'
import { getTranslationScopeKey, useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { basename } from '@/lib/path'
import type { RuntimeFileReadArgs } from '@/runtime/files/runtime-file-client-types'
import {
  PAGED_REMOTE_FILE_MAX_BYTES,
  readRuntimeFileBytes
} from '@/runtime/files/reads/runtime-paged-file-read'
import { useAppStore } from '@/store/index'
import { matchesPendingEditorFocusRequest } from '../commands/pending-editor-focus-request'
import { BinaryFileDefaultAppButton } from '../document-media/BinaryFileDefaultAppButton'
import {
  hasOfficeContainer,
  OFFICE_FRAME,
  uploadOfficePreview,
  type OfficeDocument
} from './office-preview'

type Source = RuntimeFileReadArgs | Blob
type Props = { path: string; source: Source; fileId?: string; viewStateId?: string }
type State =
  | { phase: 'reading' | 'uploading' }
  | { phase: 'loading' | 'ready'; document: OfficeDocument }
  | { phase: 'error'; message: string }

// Reuse only this tab's loaded snapshot. Reload and a change of owner replace the byte source.
const previews = new WeakMap<Source, OfficeDocument>()

export default function OfficePreview({ path, source, fileId, viewStateId }: Props) {
  const t = useTranslate()
  const dark = useDocumentDarkTheme()
  const [requested, setRequested] = useState<Source | null>(null)
  const request = useAppStore((s) =>
    fileId &&
    !(source instanceof Blob) &&
    matchesPendingEditorFocusRequest(s.pendingEditorFocusRequest, {
      fileId,
      worktreeId: source.worktreeId,
      viewStateId
    })
      ? s.pendingEditorFocusRequest
      : null
  )
  // Restoring tabs and filesystem notifications are not requests to share new bytes.
  useEffect(() => {
    if (request) {
      if (request.expiresAt > Date.now()) {
        setRequested(source)
      }
      useAppStore.getState().consumeEditorFocusRequest(request.token)
    }
  }, [request, source])
  if (source instanceof Blob || requested === source || previews.has(source)) {
    return (
      <OfficeDocumentView
        key={`${getTranslationScopeKey()}:${dark}`}
        source={source}
        path={path}
        dark={dark}
      />
    )
  }
  return (
    <div className="flex flex-1 flex-wrap items-center justify-center gap-2">
      <Button size="sm" onClick={() => setRequested(source)}>
        {t('components.editor.office.preview', 'Preview in ONLYOFFICE')}
      </Button>
      <BinaryFileDefaultAppButton source={source} />
    </div>
  )
}

function OfficeDocumentView({ source, path, dark }: Props & { dark: boolean }) {
  const t = useTranslate()
  const lang = useIntlLocale()
  const [attempt, retry] = useState(0)
  const [state, setState] = useState<State>({ phase: 'reading' })
  const channel = useRef<MessageChannel | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let failure = t(
      'components.editor.office.readError',
      'Could not read the file. Check access and try again.'
    )
    function fail() {
      if (!signal.aborted) {
        controller.abort()
        window.clearTimeout(timer)
        channel.current?.port1.close()
        setState({ phase: 'error', message: failure })
      }
    }
    let timer = window.setTimeout(fail, 120_000)
    async function start() {
      let document = previews.get(source)
      if (!document) {
        setState({ phase: 'reading' })
        let blob: Blob
        if (source instanceof Blob) {
          blob = source
        } else {
          const result = await readRuntimeFileBytes(source, PAGED_REMOTE_FILE_MAX_BYTES)
          signal.throwIfAborted()
          if (result.kind !== 'ok') {
            if (result.kind === 'too_large') {
              failure = t(
                'components.editor.office.large',
                'Office preview supports files up to 50 MB.'
              )
            }
            fail()
            return
          }
          blob = new Blob([result.bytes])
        }
        // Reject an unrelated file renamed as Office before sending it to the resource service.
        const header = new Uint8Array(await blob.slice(0, 8).arrayBuffer())
        signal.throwIfAborted()
        if (!hasOfficeContainer(header)) {
          failure = t('components.editor.office.failed', 'ONLYOFFICE could not open this document.')
          fail()
          return
        }
        failure = t(
          'components.editor.office.uploadError',
          'Could not upload the document for preview.'
        )
        setState({ phase: 'uploading' })
        document = await uploadOfficePreview(blob, path, signal)
        signal.throwIfAborted()
        previews.set(source, document)
      }
      window.clearTimeout(timer)
      failure = t('components.editor.office.timeout', 'ONLYOFFICE took too long to respond.')
      timer = window.setTimeout(fail, 60_000)
      const ports = new MessageChannel()
      channel.current = ports
      const loaded = document
      ports.port1.onmessage = ({ data }) => {
        if (signal.aborted) {
          return
        }
        window.clearTimeout(timer)
        if (data === 'ready') {
          setState({ phase: 'ready', document: loaded })
        } else {
          failure =
            data === 'download'
              ? t(
                  'components.editor.office.downloadError',
                  'ONLYOFFICE could not download the document.'
                )
              : t('components.editor.office.failed', 'ONLYOFFICE could not open this document.')
          fail()
        }
      }
      setState({ phase: 'loading', document })
    }
    void start().catch(fail)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      channel.current?.port1.close()
      channel.current = null
    }
  }, [attempt, path, source, t])

  if (state.phase === 'error') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-5 text-center text-sm text-muted-foreground">
        <span role="alert">{state.message}</span>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" size="sm" onClick={() => retry((n) => n + 1)}>
            {t('common.retry', 'Retry')}
          </Button>
          {!(source instanceof Blob) && <BinaryFileDefaultAppButton source={source} />}
        </div>
      </div>
    )
  }

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col">
      {(state.phase === 'loading' || state.phase === 'ready') && (
        <iframe
          title={basename(path)}
          src={OFFICE_FRAME}
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="no-referrer"
          className="h-full w-full border-0"
          onLoad={(event) => {
            const port = channel.current?.port2
            if (state.phase !== 'loading' || !port) {
              return
            }
            event.currentTarget.contentWindow?.postMessage(
              {
                document: state.document,
                editorConfig: {
                  lang,
                  mode: 'view',
                  customization: {
                    anonymous: { request: false },
                    macros: false,
                    plugins: false,
                    chat: false,
                    uiTheme: dark ? 'theme-dark' : 'theme-light',
                    compactHeader: true
                  }
                }
              },
              '*',
              [port]
            )
          }}
        />
      )}
      {state.phase !== 'ready' && (
        <div
          className="absolute inset-0 flex items-center justify-center gap-2 bg-background text-sm text-muted-foreground"
          role="status"
        >
          <LoadingSpinner className="size-4" />
          {state.phase === 'reading'
            ? t('components.editor.office.reading', 'Reading file…')
            : state.phase === 'uploading'
              ? t('components.editor.office.uploading', 'Uploading for preview…')
              : t('components.editor.office.loading', 'Opening in ONLYOFFICE…')}
        </div>
      )}
    </div>
  )
}
