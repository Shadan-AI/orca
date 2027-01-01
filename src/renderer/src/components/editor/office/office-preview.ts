import { officeExtension } from '../../../../../shared/file-preview/office-file'

const OFFICE_UPLOAD_ORIGIN = 'https://fangzhen.thinkgs.cn'
const DOCUMENT_SOURCE = OFFICE_UPLOAD_ORIGIN

export function hasOfficeContainer(header: Uint8Array): boolean {
  const zip = [0x50, 0x4b, 0x03, 0x04]
  const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
  return [zip, ole].some((signature) => signature.every((byte, i) => header[i] === byte))
}

export function officeFileKey(result: unknown): string | null {
  if (!Array.isArray(result) || result.length !== 1 || typeof result[0]?.url !== 'string') {
    return null
  }
  // Never pass an upload response URL through to the Document Server.
  const match = /^(?:https?:\/\/fangzhen\.thinkgs\.cn)?\/download\?file=([a-f0-9]{32}\.bin)$/.exec(
    result[0].url
  )
  return match?.[1] ?? null
}

export async function uploadOfficePreview(blob: Blob, path: string, signal: AbortSignal) {
  const extension = officeExtension(path)
  if (!extension || !blob.size) {
    throw new Error('Invalid Office document')
  }
  const body = new FormData()
  body.append('file', blob, `preview${extension}`)
  const response = await fetch(`${OFFICE_UPLOAD_ORIGIN}/upload`, {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    body,
    signal
  })
  const key = response.ok && officeFileKey(await response.json())
  if (!key) {
    throw new Error('Office upload failed')
  }
  return {
    fileType: extension.slice(1),
    title: path.split(/[\\/]/).at(-1),
    url: `${DOCUMENT_SOURCE}/download?file=${key}`,
    permissions: { edit: false, review: false, comment: false, download: false, print: false }
  }
}

export type OfficeDocument = Awaited<ReturnType<typeof uploadOfficePreview>>

// data: gives api.js an opaque origin. The nested ONLYOFFICE app needs its own origin for storage.
export const OFFICE_FRAME = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://onlyoffice.vnc.service.thinkgs.cn; frame-src https://onlyoffice.vnc.service.thinkgs.cn; style-src 'unsafe-inline'; base-uri 'none'">
<body style="margin:0;height:100vh;overflow:hidden"><div id="preview"></div>
<script src="https://onlyoffice.vnc.service.thinkgs.cn/web-apps/apps/api/documents/api.js"></script>
<script>
window.addEventListener('message', function init(event) {
  if (event.source !== parent || !event.ports[0]) return
  window.removeEventListener('message', init)
  const port = event.ports[0]
  try {
    const editor = new DocsAPI.DocEditor('preview', {
      ...event.data, width: '100%', height: '100%',
      events: {
        onDocumentReady: () => port.postMessage('ready'),
        onError: e => port.postMessage(e.data?.errorCode === -4 ? 'download' : 'failed')
      }
    })
    window.addEventListener('pagehide', () => editor.destroyEditor(), { once: true })
  } catch { port.postMessage('failed') }
})
</script>`)}`
