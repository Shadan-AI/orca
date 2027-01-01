import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, parse, relative } from 'node:path'

export const documentTool = 'workbench_read_document'
export type ReadRoot = { path: string; device: string; inode: string }
const unavailable = (): never => {
  throw new Error('DOCUMENT_FORBIDDEN')
}
const bytes = 256 * 1024
const visible = (part: string) =>
  Boolean(part) &&
  part.length <= 255 &&
  !part.startsWith('.') &&
  !/[ .]$/.test(part) &&
  !Array.from(part).some((character) => character.charCodeAt(0) < 32) &&
  !/[\\/:*?"<>|]/.test(part) &&
  !/^(?:node_modules|credentials?|secrets?|id_rsa|id_ed25519|auth|tokens?|private-key|passwords?|keychains?|con|prn|aux|nul|com\d|lpt\d)(?:\.|$)|\.(?:key|pem|p12|pfx|kdbx|keystore|sqlite|db)$/i.test(
    part
  )

/** This root is only available to the host reader. It is never passed as a
 * provider working directory, an MCP root or an instruction to run a shell. */
export async function bindDocumentRoot(value: string): Promise<ReadRoot> {
  if (!isAbsolute(value) || /[\0\n\r]/.test(value) || value.split(/[\\/]/).includes('..')) {
    return unavailable()
  }
  try {
    const path = await realpath(value)
    const base = parse(path).root
    const home = await realpath(homedir())
    const toHome = relative(path, home)
    if (
      path === base ||
      !toHome ||
      (!toHome.startsWith('..') && !isAbsolute(toHome)) ||
      relative(base, path)
        .split(/[\\/]/)
        .some((part) => !visible(part)) ||
      (await lstat(value)).isSymbolicLink()
    ) {
      return unavailable()
    }
    const stat = await lstat(path, { bigint: true })
    if (!stat.isDirectory() || stat.ino === 0n) {
      return unavailable()
    }
    return { path, device: String(stat.dev), inode: String(stat.ino) }
  } catch {
    return unavailable()
  }
}

export async function ensureDocumentRoot(root: ReadRoot) {
  const current = await bindDocumentRoot(root.path)
  if (
    root.path !== current.path ||
    root.device !== current.device ||
    root.inode !== current.inode
  ) {
    unavailable()
  }
}

async function resolveDocument(root: ReadRoot, parts: string[]) {
  await ensureDocumentRoot(root)
  let path = root.path
  for (const part of parts) {
    path = join(path, part)
    const stat = await lstat(path, { bigint: true })
    if (
      stat.isSymbolicLink() ||
      String(stat.dev) !== root.device ||
      (await realpath(path)) !== path
    ) {
      return unavailable()
    }
  }
  return path
}

async function read(root: ReadRoot, args: Record<string, unknown>) {
  const input = args.path
  if (
    Object.keys(args).length !== 1 ||
    typeof input !== 'string' ||
    input.length > 1024 ||
    isAbsolute(input)
  ) {
    return unavailable()
  }
  const parts = input === '' ? [] : input.split('/')
  if (!parts.every(visible)) {
    return unavailable()
  }
  const path = await resolveDocument(root, parts)
  const before = await lstat(path, { bigint: true })
  if (before.isDirectory()) {
    const entries = (await readdir(path, { withFileTypes: true }))
      .filter((entry) => visible(entry.name) && (entry.isFile() || entry.isDirectory()))
      .map((entry) => entry.name + (entry.isDirectory() ? '/' : ''))
      .sort()
    const after = await lstat(await resolveDocument(root, parts), { bigint: true })
    if (before.ino !== after.ino || before.dev !== after.dev || before.ctimeNs !== after.ctimeNs) {
      return unavailable()
    }
    return { entries: entries.slice(0, 200), truncated: entries.length > 200 }
  }
  if (
    !before.isFile() ||
    before.nlink !== 1n ||
    before.size > BigInt(bytes) ||
    !visible(basename(path))
  ) {
    return unavailable()
  }
  const fd = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0)
  )
  try {
    const verify = async () => {
      for (const stat of [
        await fd.stat({ bigint: true }),
        await lstat(await resolveDocument(root, parts), { bigint: true })
      ]) {
        if (
          !stat.isFile() ||
          stat.dev !== before.dev ||
          stat.ino !== before.ino ||
          stat.nlink !== 1n ||
          stat.size !== before.size ||
          stat.ctimeNs !== before.ctimeNs
        ) {
          return unavailable()
        }
      }
    }
    await verify()
    const content = Buffer.alloc(Number(before.size))
    let read = 0
    while (read < content.length) {
      const { bytesRead: n } = await fd.read(content, read, content.length - read, read)
      if (!n) {
        return unavailable()
      }
      read += n
    }
    await verify()
    if (content.includes(0)) {
      return unavailable()
    }
    return {
      path: input,
      text: new TextDecoder('utf-8', { fatal: true }).decode(content),
      sha256: createHash('sha256').update(content).digest('hex')
    }
  } finally {
    await fd.close()
  }
}

export async function readDocument(root: ReadRoot, args: Record<string, unknown>) {
  try {
    return await read(root, args)
  } catch {
    return unavailable()
  }
}

/** Explicit local operator grants, scoped to one supervised server lifetime.
 * A remote selection may name an existing grant, never create one. */
export class DocumentAccess {
  private roots: ReadRoot[] = []
  static async create(grants?: string) {
    const access = new DocumentAccess()
    try {
      const paths: unknown = JSON.parse(grants || '[]')
      if (Array.isArray(paths) && paths.length <= 128) {
        access.roots = await Promise.all(paths.map(bindDocumentRoot))
      }
    } catch {
      return access
    }
    return access
  }
  get enabled() {
    return this.roots.length > 0
  }
  async require(path: string) {
    const current = await bindDocumentRoot(path)
    if (
      !this.roots.some(
        (root) =>
          root.path === current.path &&
          root.device === current.device &&
          root.inode === current.inode
      )
    ) {
      return unavailable()
    }
    return current
  }
}
