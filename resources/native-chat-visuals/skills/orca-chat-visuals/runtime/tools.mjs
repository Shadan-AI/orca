// Tool handlers for the host's existing command runner. No server, session secret or model needed.
import { readFileSync, writeFileSync, linkSync, unlinkSync, lstatSync } from 'node:fs'
import { bindActions } from './scp.mjs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createFrame, parseFrame, sourceFormats } from './frame.mjs'

export function capabilities(dir) {
  try {
    const path = join(dir, '.thinkgs-frame-v1')
    if (lstatSync(path).isFile() && readFileSync(path, 'utf8') === 'frame.v1\n') {
      return {
        protocol: 'frame.v1',
        templates: true,
        sourceFormats: Object.keys(sourceFormats),
        inline: true,
        feedback: 'session.user',
        tools: ['frame.present', 'frame.inspect', 'frame.update', 'frame.close', 'frame.capture']
      }
    }
  } catch {
    /* An older host can still display HTML. */
  }
  return { protocol: 'html', feedback: 'manual' }
}

function fileOf(frame) {
  return `frame-${frame.id}-${frame.revision}.frame.html`
}
function render(input) {
  if (input.template === undefined) {
    return input.html
  }
  if (typeof input.template !== 'string' || input.html !== undefined) {
    throw new Error('Choose template or html')
  }
  return input.template.replace(/\{\{([A-Za-z][\w-]*)\}\}/g, (_, k) => {
    if (!Object.hasOwn(input.data ?? {}, k)) {
      throw new Error('Missing template value '.concat(k))
    }
    return String(input.data[k]).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    )
  })
}

export function callFrame(dir, method, input = {}) {
  const host = capabilities(dir)
  const providers = new Map(
    ['frame.capabilities', ...(host.tools ?? [])].map((name) => [
      name,
      {
        method: ['frame.present', 'frame.update', 'frame.close'].includes(name) ? 'write' : 'read',
        contract:
          name === 'frame.present'
            ? ['title', 'source | html | template']
            : name === 'frame.capabilities'
              ? []
              : name === 'frame.update'
                ? ['file', 'source | html | template | title']
                : ['file']
      }
    ])
  )
  const key = createHash('sha256')
    .update(dir ? resolve(dir) : 'manual')
    .digest('hex')
  const actions = bindActions(['platform_frame'], key, 'frame', providers)
  const legacy = actions.rows.find((a) => a.provider === method)
  const call = legacy
    ? actions.resolve(legacy.method, { path: legacy.path, args: input })
    : actions.resolve(method, input)
  if (!call.provider) {
    return call.result
  }
  return execute(dir, call.provider, call.args)
}

function execute(dir, method, input) {
  if (method === 'frame.capabilities') {
    return capabilities(dir)
  }
  if (!dir) {
    throw new Error('Missing host output directory')
  }
  let previous
  if (method !== 'frame.present') {
    if (!/^frame-[a-f0-9-]{36}-\d+\.frame\.html$/.test(input.file)) {
      throw new Error('Invalid Frame filename')
    }
    const path = join(dir, input.file)
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.size > 524288) {
      throw new Error('Invalid Frame source')
    }
    const source = readFileSync(path, 'utf8')
    previous = parseFrame(source)
    if (!previous || fileOf(previous) !== input.file) {
      throw new Error('Invalid Frame source')
    }
    if (method === 'frame.capture') {
      return { file: input.file, source }
    }
    if (method === 'frame.inspect') {
      const { html: _html, ...metadata } = previous
      return metadata
    }
    if (!['frame.close', 'frame.update'].includes(method) || previous.closed) {
      throw new Error('Unsupported Frame operation')
    }
  }
  const closed = method === 'frame.close'
  if (input.source !== undefined && (input.html !== undefined || input.template !== undefined)) {
    throw new Error('Choose source, html or template')
  }
  const body = closed ? '<p>此交互已关闭</p>' : render(input)
  const source = createFrame({
    source: closed
      ? undefined
      : (input.source ?? (body === undefined ? previous?.source : undefined)),
    id: previous?.id,
    revision: (previous?.revision ?? 0) + 1,
    closed,
    title: closed ? previous.title : (input.title ?? previous?.title),
    fields: closed ? [] : (input.fields ?? previous?.fields),
    html: body ?? previous?.html
  })
  if (Buffer.byteLength(source) > 524288) {
    throw new Error('Frame exceeds the 512 KiB chat budget')
  }
  const frame = parseFrame(source)
  const file = fileOf(frame)
  const temporary = join(dir, `.${crypto.randomUUID()}.tmp`)
  writeFileSync(temporary, source, { flag: 'wx', mode: 0o600 })
  try {
    linkSync(temporary, join(dir, file))
  } finally {
    unlinkSync(temporary)
  }
  return {
    file,
    id: frame.id,
    revision: frame.revision,
    status: closed ? 'closed' : frame.fields.length ? 'awaiting_user' : 'presented',
    directive: `::orca-visual{file="${file}"}`
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , method, ...args] = process.argv
  const index = args.indexOf('--out')
  const dir = index === -1 ? process.env.ORCA_CHAT_SCRATCH_DIR : args[index + 1]
  const input = method === 'frame.capabilities' ? {} : JSON.parse(readFileSync(0, 'utf8'))
  console.log(JSON.stringify(callFrame(dir, method, input)))
}
