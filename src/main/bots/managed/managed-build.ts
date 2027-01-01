import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, parse, relative, sep } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { planBuildCommand, runBuildCommand, sandboxAvailable } from './managed-build-sandbox'

export const localBuildTool = 'thinkgs_local_build'
export const buildInput = lazyZodSchema(() =>
  z.strictObject({
    command: z
      .string()
      .min(1)
      .max(16000)
      .refine((v) => v.trim().length > 0 && !v.includes('\0'))
  })
)
type Folder = { path: string; device: string; inode: string }
export type BuildScope = { project: string; network: boolean }
export type BuildRoot = BuildScope & { folder: Folder }
export type BuildReceipt = {
  callId: string
  request: string
  state: 'started' | 'succeeded' | 'failed' | 'unknown'
  files?: number
  digest?: string
}

async function folder(value: string): Promise<Folder> {
  const path = await realpath(value)
  const stat = await lstat(value, { bigint: true })
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    !stat.ino ||
    stat.uid !== BigInt(process.getuid?.() ?? -1) ||
    (stat.mode & 0o022n) !== 0n
  ) {
    throw new Error('BUILD_DIRECTORY_UNSAFE')
  }
  return { path, device: String(stat.dev), inode: String(stat.ino) }
}
async function requireFolder(expected: Folder) {
  const actual = await folder(expected.path)
  if (
    expected.device !== actual.device ||
    expected.inode !== actual.inode ||
    expected.path !== actual.path
  ) {
    throw new Error('BUILD_DIRECTORY_CHANGED')
  }
}
const key = (project: string) => createHash('sha256').update(project).digest('hex')
const outside = (root: string, path: string) => {
  const name = relative(root, path)
  return isAbsolute(name) || name === '..' || name.startsWith(`..${sep}`)
}

async function buildFiles(root: Folder, report: boolean) {
  const hash = createHash('sha256')
  let total = 0,
    files = 0,
    scanned = 0
  async function inspect(dir: string, include: boolean) {
    for (const entry of (await readdir(dir)).sort()) {
      if (++scanned > 60000) {
        throw new Error('BUILD_FILES_LIMIT')
      }
      const path = join(dir, entry)
      const stat = await lstat(path)
      if (stat.isSymbolicLink()) {
        if (outside(root.path, await realpath(path))) {
          throw new Error('BUILD_LINK_OUTSIDE')
        }
      } else if (stat.isDirectory()) {
        await inspect(path, include && entry !== 'node_modules' && !entry.startsWith('.'))
      } else {
        if (!stat.isFile() || stat.nlink !== 1) {
          throw new Error('BUILD_FILE_UNSAFE')
        }
        if (!include || entry.startsWith('.')) {
          continue
        }
        files++
        if ((total += stat.size) > 256 * 1024 * 1024) {
          throw new Error('BUILD_FILES_LIMIT')
        }
        const handle = await open(
          path,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
        )
        try {
          const locked = await handle.stat()
          if (
            !locked.isFile() ||
            locked.nlink !== 1 ||
            stat.dev !== locked.dev ||
            stat.ino !== locked.ino ||
            stat.size !== locked.size ||
            (await realpath(path)) !== path
          ) {
            throw new Error('BUILD_FILE_CHANGED')
          }
          const digest = createHash('sha256')
          for await (const chunk of handle.createReadStream({ autoClose: false, end: stat.size })) {
            digest.update(chunk)
          }
          hash.update(JSON.stringify([relative(root.path, path), digest.digest('hex')]))
        } finally {
          await handle.close()
        }
      }
    }
  }
  await requireFolder(root)
  await inspect(root.path, report)
  await requireFolder(root)
  return { files, digest: hash.digest('hex') }
}

/** An operator chooses one private root. Only the server derives a child
 * path, with the same project hash as existing editor build directories. */
export class BuildAccess {
  private base?: Folder
  private busy = new Set<string>()
  private network = false
  static async create(path?: string, network = false) {
    const builds = new BuildAccess()
    await builds.prepare(path, network)
    return builds
  }
  private async prepare(path: string | undefined, network: boolean) {
    if (!path || !isAbsolute(path) || path.includes('\0')) {
      return
    }
    try {
      await mkdir(path, { recursive: true, mode: 0o700 })
      const root = await folder(path)
      if (
        root.path === parse(root.path).root ||
        !outside(root.path, homedir()) ||
        !(await sandboxAvailable(root.path, network))
      ) {
        return
      }
      await requireFolder(root)
      this.network = network
      this.base = root
    } catch {
      /* Fail closed without disabling unrelated conversations. */
    }
  }
  get capability() {
    return this.base ? (this.network ? 'local-build-network' : 'local-build-offline') : undefined
  }
  async bind(input: BuildScope): Promise<BuildRoot> {
    if (
      !this.base ||
      !/^project:[a-f0-9]{32}$/.test(input.project) ||
      this.network !== input.network
    ) {
      throw new Error('BUILD_NOT_APPROVED')
    }
    await requireFolder(this.base)
    const cwd = join(this.base.path, key(input.project))
    await mkdir(cwd, { recursive: true, mode: 0o700 })
    const child = await folder(cwd)
    if (child.path !== cwd) {
      throw new Error('BUILD_DIRECTORY_CHANGED')
    }
    return { ...input, folder: child }
  }
  async require(input: BuildRoot) {
    if (
      !this.base ||
      input.network !== this.network ||
      input.folder.path !== join(this.base.path, key(input.project))
    ) {
      throw new Error('BUILD_NOT_APPROVED')
    }
    await requireFolder(this.base)
    await requireFolder(input.folder)
  }
  async run(input: BuildRoot, command: string, current: () => Promise<boolean>) {
    await this.require(input)
    const path = input.folder.path
    if (this.busy.has(path)) {
      throw new Error('BUILD_BUSY')
    }
    this.busy.add(path)
    try {
      await buildFiles(input.folder, false)
      const plan = await planBuildCommand(path, input.network, command)
      if (!(await current())) {
        throw new Error('BUILD_EXPIRED')
      }
      await this.require(input)
      const run = await runBuildCommand(path, plan, current)
      const summary = await buildFiles(input.folder, true)
      if (!(await current())) {
        throw new Error('BUILD_EXPIRED')
      }
      return { ...run, ...summary, ok: run.exitCode === 0 && !run.aborted, saved: false }
    } finally {
      this.busy.delete(path)
    }
  }
}
