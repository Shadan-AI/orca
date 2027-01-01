import { validateSource } from './formats.mjs'
export { sourceFormats, sourceFileFormat, detectSource, fenceFormat } from './formats.mjs'

// Shared by the editor, World, Orca and IM. No filesystem or session access.
export function assembleDocument(html, bridge) {
  // Keep authored html/head attributes and standards mode for complete documents.
  const head = html.match(
    /^\s*(?:<!doctype html\s*>\s*)?(?:<html(?:\s+[^<>]*)?>\s*)?<head(?:\s+[^<>]*)?>/i
  )
  if (head) {
    return head[0] + bridge + html.slice(head[0].length)
  }
  return `<!doctype html>${bridge}${html.replace(/^\s*<!doctype html\s*>/i, '')}`
}

export function seekMedia(
  seconds,
  animations,
  interactive = false,
  receivedInput = false,
  timelineAnimations = new Set()
) {
  for (const animation of animations) {
    if (interactive) {
      if (animation.transitionProperty || (receivedInput && !timelineAnimations.has(animation))) {
        continue
      }
      if (!receivedInput) {
        timelineAnimations.add(animation)
      }
    }
    animation.pause()
    animation.currentTime = seconds * 1000
  }
  for (const svg of document.querySelectorAll('svg')) {
    svg.pauseAnimations()
    svg.setCurrentTime(seconds)
  }
}

const marker = '<!--thinkgs-frame/v1:'
const token = /^[A-Za-z][A-Za-z0-9_-]{0,79}$/
function check(condition) {
  if (!condition) {
    throw new Error('Invalid Frame v1 document')
  }
}
function unsafeText(value) {
  return (
    /[\u202a-\u202e\u2066-\u2069]/.test(value) ||
    Array.from(value).some((c) => c.charCodeAt(0) < 32)
  )
}
function label(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 120 && !unsafeText(value)
}

// Keep large source outside the bounded v1 manifest. Older hosts show the escaped text.
const sourceMarker = '<!--thinkgs-source/v1:'
function sourceBody({ format, text, preset }) {
  validateSource(format, text, preset)
  if (format === 'html') {
    return text
  }
  const json = JSON.stringify({ format, text, preset })
  const bytes = new TextEncoder().encode(json)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `${sourceMarker + btoa(binary)}-->\n<pre>${escaped}</pre>`
}

export function createFrame({
  source,
  html,
  title,
  fields = [],
  initial = {},
  id = crypto.randomUUID(),
  revision = 1,
  created = Date.now(),
  isolated = false,
  closed = false
}) {
  if (source !== undefined) {
    check(!closed && (source.format === 'html' || fields.length === 0))
    html = sourceBody(source)
  }
  check(typeof html === 'string' && html.trim() && !html.startsWith(marker))
  const manifest = { id, revision, created, title, fields, closed, initial }
  check(typeof isolated === 'boolean')
  if (isolated) {
    manifest.isolated = true
  }
  check(initial && typeof initial === 'object' && !Array.isArray(initial))
  for (const [k, v] of Object.entries(initial)) {
    check(token.test(k) && typeof v === 'string' && v.length <= 500)
  }
  check(
    typeof id === 'string' &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id) &&
      Number.isSafeInteger(revision) &&
      revision > 0 &&
      Number.isSafeInteger(created) &&
      /^\d{13}$/.test(String(created)) &&
      typeof closed === 'boolean'
  )
  check(label(title) && Array.isArray(fields) && fields.length <= 32)
  const keys = new Set()
  for (const f of fields) {
    check(typeof f.key === 'string' && token.test(f.key) && !keys.has(f.key) && label(f.label))
    if (f.when) {
      check(keys.has(f.when.key) && Array.isArray(f.when.in) && f.when.in.every(label))
    }
    keys.add(f.key)
    if (f.options) {
      check(Array.isArray(f.options) && f.options.length > 0 && f.options.length <= 256)
      const ids = new Set()
      for (const option of f.options) {
        check(
          token.test(option.id) &&
            label(option.id) &&
            !ids.has(option.id) &&
            label(option.label) &&
            label(option.value)
        )
        ids.add(option.id)
      }
    } else {
      check(token.test(f.id) && label(f.id))
      if (f.min !== undefined || f.max !== undefined) {
        check(Number.isSafeInteger(f.min) && Number.isSafeInteger(f.max) && f.min <= f.max)
      }
    }
  }
  const bytes = new TextEncoder().encode(JSON.stringify(manifest))
  check(bytes.length <= 48000)
  return `${marker + btoa(String.fromCharCode(...bytes))}-->\n${html}`
}

export function parseFrame(source) {
  if (typeof source !== 'string' || !source.startsWith(marker)) {
    return null
  }
  const end = source.indexOf('-->', marker.length)
  if (end === -1 || end > 65000) {
    return null
  }
  try {
    const payload = atob(source.slice(marker.length, end))
    const manifest = JSON.parse(
      new TextDecoder().decode(Uint8Array.from(payload, (c) => c.charCodeAt(0)))
    )
    const html = source.slice(end + 3).trimStart()
    check(!Object.hasOwn(manifest, 'source'))
    const frame = { ...manifest, html }
    if (html.startsWith(sourceMarker)) {
      const stop = html.indexOf('-->', sourceMarker.length)
      check(stop > 0 && stop < 1000000)
      const binary = atob(html.slice(sourceMarker.length, stop))
      frame.source = JSON.parse(
        new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)))
      )
      check(frame.source.format !== 'html' && sourceBody(frame.source) === html)
    }
    if (
      ['id', 'revision', 'created', 'title', 'fields', 'closed'].some(
        (k) => !Object.hasOwn(manifest, k)
      )
    ) {
      return null
    }
    createFrame(frame)
    return frame
  } catch {
    return null
  }
}

// The iframe supplies control ids and values only. Labels, rules and message shape are host-owned.
export function feedback(frame, state) {
  const values = Object.create(null),
    parts = []
  for (const f of frame.fields) {
    if (f.when && !f.when.in.includes(values[f.when.key])) {
      continue
    }
    const value = state[f.key]
    if (typeof value !== 'string' || !value.trim() || value.length > 500 || unsafeText(value)) {
      return null
    }
    const option = f.options?.find((o) => o.id === value)
    if (f.options && !option) {
      return null
    }
    if (
      f.min !== undefined &&
      (!/^-?\d+$/.test(value) || Number(value) < f.min || Number(value) > f.max)
    ) {
      return null
    }
    values[f.key] = option?.value ?? value
    parts.push(`${f.label} · ${option?.label ?? value}`)
  }
  const summary = `已确认「${frame.title}」 ${parts.join(' / ')}`
  const text = `${summary}\n${JSON.stringify({
    type: 'frame.submit',
    frameId: frame.id,
    revision: frame.revision,
    values
  })}`
  return { summary, values, text }
}

// Host bootstrap only. Untrusted documents cannot call send or name a destination.
export function restoreFields(fields, initial) {
  const byId = (id) => document.getElementById(id)
  for (const f of fields) {
    const value = initial[f.key]
    if (typeof value !== 'string') {
      continue
    }
    if (f.options) {
      const option = f.options.find((o) => o.id === value)
      if (option && byId(option.id)) {
        byId(option.id).checked = true
      }
    } else if (byId(f.id)) {
      byId(f.id).value = value
    }
  }
}

function controls(channel, fields, initial, seek, restore) {
  const byId = (id) => document.getElementById(id)
  const post = (state) => parent.postMessage({ channel, type: 'thinkgs-frame-state', state }, '*')
  const sample = () => {
    const state = Object.create(null)
    for (const f of fields) {
      const value = f.options ? f.options.find((o) => byId(o.id)?.checked)?.id : byId(f.id)?.value
      if (typeof value === 'string' && value.length <= 500) {
        state[f.key] = value
      }
    }
    post(state)
  }
  addEventListener('DOMContentLoaded', () => {
    restore(fields, initial)
    addEventListener('input', sample, true)
    addEventListener('change', sample, true)
    addEventListener('message', (event) => {
      if (
        event.source === parent &&
        event.data?.channel === channel &&
        Number.isFinite(event.data.seconds)
      ) {
        seek(event.data.seconds, document.getAnimations())
      }
    })
    addEventListener('load', sample, { once: true })
    sample()
  })
}

// Only the host builds this script. Document parameters are escaped JSON, never nonce-bearing code.
export function frameControlScript(channel, fields, initial) {
  const args = JSON.stringify([channel, fields, initial]).replace(/</g, '\\u003c')
  return `(${controls.toString()})(...${args},(${seekMedia.toString()}),(${restoreFields.toString()}))`
}

// Scripts share the sandbox with the controls. Treat every state report as untrusted.
function declaredState(fields, raw) {
  const next = Object.create(null)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return next
  }
  for (const f of fields) {
    const value = raw[f.key]
    if (
      typeof value === 'string' &&
      value.length <= 500 &&
      (!f.options || f.options.some((o) => o.id === value))
    ) {
      next[f.key] = value
    }
  }
  return next
}

// State is scoped by the host, never by a session named in the HTML. A durable receipt is
// authoritative over local state. Unknown outcomes are never sent again automatically.
export function createInteraction(frame, host, render) {
  let status = frame.closed ? 'expired' : 'checking',
    state = frame.initial ?? {},
    active = true,
    version = 0
  const key = host.key
  function read() {
    try {
      return JSON.parse(localStorage.getItem(key))
    } catch {
      return null
    }
  }
  const terminal = ['recorded', 'cancelled', 'sending', 'unconfirmed', 'expired']
  const saved = read()
  state = declaredState(frame.fields, saved?.state ?? state)
  const initial = state
  function publish() {
    if (active) {
      render({ status, reply: feedback(frame, state), state })
    }
  }
  function save(next) {
    // Another mounted copy may have taken the request while this tab was editing.
    const stored = read()
    if (['ready', 'offline', 'cancelled'].includes(next) && terminal.includes(stored?.status)) {
      status = stored.status === 'sending' ? 'unconfirmed' : stored.status
      state = stored.state
      return publish()
    }
    status = next
    try {
      localStorage.setItem(key, JSON.stringify({ state, status }))
    } catch {
      if (next === 'sending') {
        status = 'storage'
      }
    }
    publish()
  }
  function receive(raw) {
    if (
      !active ||
      !frame.fields.length ||
      !['ready', 'returned', 'checking', 'offline'].includes(status)
    ) {
      return
    }
    const next = declaredState(frame.fields, raw)
    if (JSON.stringify(next) === JSON.stringify(state)) {
      return
    }
    state = next
    if (status === 'checking') {
      publish()
    } else {
      save(status === 'offline' ? 'offline' : 'ready')
    }
  }
  async function verify(submit = false) {
    const ticket = ++version
    const reply = feedback(frame, state)
    status = 'checking'
    publish()
    let result
    try {
      result = await host.verify()
    } catch {
      result = 'offline'
    }
    if (!active || ticket !== version) {
      return
    }
    const previous = read()
    if (previous?.status === 'recorded' || result === 'recorded') {
      return save('recorded')
    }
    if (result === 'expired') {
      return save('expired')
    }
    if (previous?.status === 'cancelled') {
      return save('cancelled')
    }
    if (previous?.status === 'sending' || previous?.status === 'unconfirmed') {
      status = 'unconfirmed'
      return publish()
    }
    if (result !== 'ready') {
      status = 'offline'
      return publish()
    }
    if (!submit || !reply || reply.text !== feedback(frame, state)?.text) {
      return save('ready')
    }
    save('sending')
    if (status !== 'sending') {
      return
    }
    try {
      result = await host.submit(reply.text)
    } catch {
      result = 'unconfirmed'
    }
    save(result === 'recorded' || result === 'returned' ? result : 'unconfirmed')
  }
  function changed(event) {
    if (event.key !== key || status === 'sending') {
      return
    }
    const current = read()
    if (terminal.includes(current?.status)) {
      version++
      status = current.status === 'sending' ? 'unconfirmed' : current.status
      state = current.state
      publish()
    }
  }
  window.addEventListener('storage', changed)
  if (frame.closed || !frame.fields.length) {
    status = 'expired'
    publish()
  } else {
    void verify()
  }
  return {
    initial,
    receive,
    confirm() {
      if (['ready', 'returned'].includes(status)) {
        return verify(true)
      }
    },
    cancel() {
      if (['ready', 'returned', 'offline'].includes(status)) {
        version++
        save('cancelled')
      }
    },
    refresh() {
      if (['offline', 'unconfirmed', 'storage'].includes(status)) {
        return verify()
      }
    },
    dispose() {
      active = false
      version++
      window.removeEventListener('storage', changed)
    }
  }
}
