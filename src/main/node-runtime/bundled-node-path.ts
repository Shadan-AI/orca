import { access, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

export async function bundledNodeDirectories(
  execPath = process.execPath,
  home = homedir(),
  platform: NodeJS.Platform = process.platform
): Promise<string[]> {
  const dirs = [dirname(execPath)]
  const runtime = join(home, '.cogniton', 'installer', 'runtime')
  try {
    for (const name of await readdir(runtime)) {
      const bin = platform === 'win32' ? join(runtime, name) : join(runtime, name, 'bin')
      if (
        await access(join(bin, platform === 'win32' ? 'node.exe' : 'node')).then(
          () => true,
          () => false
        )
      ) {
        dirs.push(bin)
      }
    }
  } catch {
    // Installer runtime is absent on hosts that only have Orca's Node.
  }
  return [...new Set(dirs.filter(Boolean))]
}

export async function withBundledNodePath(
  env: NodeJS.ProcessEnv = process.env,
  execPath = process.execPath,
  home = homedir(),
  platform: NodeJS.Platform = process.platform
): Promise<NodeJS.ProcessEnv> {
  const current = env.PATH ?? env.Path ?? ''
  const next = [
    ...new Set([
      ...(await bundledNodeDirectories(execPath, home, platform)),
      ...current.split(delimiter).filter(Boolean)
    ])
  ].join(delimiter)
  return { ...env, PATH: next, ...(platform === 'win32' ? { Path: next } : {}) }
}

export async function prependBundledNodePath(): Promise<void> {
  const next = await withBundledNodePath()
  process.env.PATH = next.PATH
  if (process.platform === 'win32' && next.Path) {
    process.env.Path = next.Path
  }
}

export function missingNodeRuntime(detail: string): boolean {
  return /(?:\bnode\b|\bnpm\b).*(?:not found|ENOENT|\u4e0d\u662f\u5185\u90e8\u6216\u5916\u90e8\u547d\u4ee4)|(?:not found|ENOENT|command not found).*(?:\bnode\b|\bnpm\b)/i.test(
    detail
  )
}
