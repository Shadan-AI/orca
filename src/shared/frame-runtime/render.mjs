import { validateSource } from './formats.mjs'
import { assets } from './assets.mjs'

// Only local compiled code runs in the opaque document. The input travels on a private port.
async function renderIsolated(format, text, option, signal) {
  const url = await assets[format]()
  const response =
    typeof url === 'string' && url.startsWith('data:')
      ? new Response(Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)))
      : await fetch(url, { signal })
  if (!response.ok) {
    throw new Error('无法加载图表渲染器')
  }
  const bytes = response.body.pipeThrough(new DecompressionStream('gzip'))
  const code = await new Response(bytes).text()
  signal?.throwIfAborted()
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText =
    'position:fixed;left:-100000px;top:0;width:1280px;height:720px;visibility:hidden;pointer-events:none'
  const { port1, port2 } = new MessageChannel()
  const nonce = crypto.randomUUID().replaceAll('-', '')
  const policy = `default-src 'none'; script-src 'nonce-${
    nonce
  }' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`
  const run = async ({ data, ports }) => {
    const reply = ports[0]
    try {
      reply.postMessage({ svg: await engine.render(data.text, data.option) })
    } catch (error) {
      reply.postMessage({ error: String(error?.message || error).slice(0, 1024) })
    }
  }
  let timer, abort
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal?.addEventListener('abort', abort, { once: true })
      timer = setTimeout(() => reject(new Error('图表渲染超时')), 30000)
      port1.onmessage = ({ data }) => {
        if (typeof data?.svg !== 'string' || data.svg.length > 16777216) {
          reject(new Error(data?.error || '图表过大或渲染失败'))
        } else {
          resolve(data.svg)
        }
      }
      frame.onload = () => {
        frame.onload = null
        frame.contentWindow.postMessage({ text, option }, '*', [port2])
      }
      frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${
        policy
      }"><body><script nonce="${nonce}">${code.replace(
        /<\/script/gi,
        '<\\/script'
      )}\n;addEventListener("message",${run.toString()},{once:true})</script>`
      document.body.append(frame)
    })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    port1.close()
    port2.close()
    frame.remove()
  }
}

export async function renderVisualSource({ format, text, preset }, name, signal) {
  validateSource(format, text, preset)
  if (format === 'html' || format === 'svg') {
    return text
  }
  return renderIsolated(format, text, format === 'mermaid' ? name : preset, signal)
}

// Never insert generated markup into the host DOM. SVG is used only as an image.
export async function sourceImage(source, signal) {
  if (source.format === 'html') {
    throw new Error('HTML 需要独立的网页画框')
  }
  const svg = await renderVisualSource(source, undefined, signal)
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  if (root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg') {
    throw new Error('无效的 SVG 图表')
  }
  const binary = new TextEncoder().encode(svg)
  let value = ''
  for (let i = 0; i < binary.length; i += 8192) {
    value += String.fromCharCode(...binary.subarray(i, i + 8192))
  }
  return `data:image/svg+xml;base64,${btoa(value)}`
}

export async function renderFrameBody(frame, signal) {
  if (!frame.source) {
    return frame.html
  }
  const url = await sourceImage(frame.source, signal)
  return `<img alt="图表" style="display:block;max-width:100%;height:auto;margin:auto" src="${
    url
  }">`
}
