import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// A commit alone cannot distinguish two local candidates. Use one source
// inventory for every platform, including untracked implementation files.
// Generated output, native slots, dependency directories and profiles stay out.
export function orcadSourceDigest(root) {
  const inputs = [
    'src/main',
    'src/shared',
    'src/cli',
    'src/packages',
    'src/wsl-guest',
    'config/scripts/orcad-distribution',
    'native',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml'
  ]
  const names = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...inputs],
    { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  ).split('\0')
  const hash = createHash('sha256')
  let count = 0
  for (const name of [...new Set(names)].sort()) {
    if (!/\.(?:[mc]?[jt]sx?|json|ya?ml|c|cc|cpp|h|hpp|m|mm|rs|gyp|swift)$/.test(name)) {
      continue
    }
    const file = join(root, name)
    if (!existsSync(file)) {
      continue
    }
    if (!lstatSync(file).isFile()) {
      throw new Error(`Unexpected Orca source entry: ${name}`)
    }
    hash.update(
      JSON.stringify([name, createHash('sha256').update(readFileSync(file)).digest('hex')])
    )
    count++
  }
  if (!count) {
    throw new Error('No Orca source files found')
  }
  return hash.digest('hex')
}
