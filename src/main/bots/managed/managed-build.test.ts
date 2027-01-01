import { afterEach, describe, expect, it } from 'vitest'
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { BuildAccess } from './managed-build'

const roots: string[] = []
const project = `project:${'a'.repeat(32)}`
const other = `project:${'b'.repeat(32)}`
const current = async () => true

async function setup() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'build-access-')))
  roots.push(dir)
  return { dir, builds: await BuildAccess.create(dir) }
}

afterEach(() => {
  for (const dir of roots.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe.skipIf(
  process.platform !== 'darwin' && !(process.platform === 'linux' && existsSync('/usr/bin/bwrap'))
)('local build boundary', () => {
  // The OS sandbox probe and two real Node launches (network denial and file write) can be slow on CI.
  it('allows the selected project only, with no login environment or local network', async () => {
    const { builds } = await setup()
    expect(builds.capability).toBe('local-build-offline')
    const input = await builds.bind({ project, network: false })
    await expect(builds.bind({ project, network: true })).rejects.toThrow()
    await expect(builds.bind({ project: '../b', network: false })).rejects.toThrow()
    await expect(new BuildAccess().require(input)).rejects.toThrow()
    const adjacent = (await builds.bind({ project: other, network: false })).folder.path
    const outside = join(adjacent, 'private.txt')
    writeFileSync(outside, 'NEVER_SHARE')
    const server = createServer().listen(0, '127.0.0.1')
    let connected = false
    server.on('connection', (s) => {
      connected = true
      s.destroy()
    })
    await once(server, 'listening')
    try {
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('no port')
      }
      const command = [
        'set -e',
        'test -z "$ORCA_USER_DATA" && test -z "$CODEX_HOME"',
        'printf "%s" bounded > own.txt',
        `if cat "${outside}"; then exit 51; fi`,
        `if (echo bad > "${outside}"); then exit 52; fi`,
        `node -e 'const c=require("node:net").connect(${
          address.port
        },"127.0.0.1");c.on("connect",()=>process.exit(53));c.on("error",()=>process.exit(0))'`,
        'node -e \'require("node:fs").writeFileSync("bundle.js","artifact")\''
      ].join('\n')
      const result = await builds.run(input, command, current)
      expect(result.output).not.toContain('NEVER_SHARE')
      expect(result).toMatchObject({ ok: true, files: 2 })
      expect(result.digest).toMatch(/^[a-f0-9]{64}$/)
      expect(connected).toBe(false)
      expect(readFileSync(outside, 'utf8')).toBe('NEVER_SHARE')
      expect(readFileSync(join(input.folder.path, 'bundle.js'), 'utf8')).toBe('artifact')
    } finally {
      server.close()
    }
  }, 20000)
  it('rejects links and a replacement directory before running', async () => {
    const { dir, builds } = await setup()
    const input = await builds.bind({ project, network: false })
    const outside = join(dir, 'original')
    writeFileSync(outside, 'keep')
    const linked = join(input.folder.path, 'alias')
    for (const link of [linkSync, symlinkSync]) {
      link(outside, linked)
      await expect(builds.run(input, 'echo no > alias', current)).rejects.toThrow()
      rmSync(linked)
    }
    expect(readFileSync(outside, 'utf8')).toBe('keep')
    renameSync(input.folder.path, `${input.folder.path}-retired`)
    mkdirSync(input.folder.path)
    await expect(builds.run(input, 'echo no > late', current)).rejects.toThrow()
    expect(existsSync(join(input.folder.path, 'late'))).toBe(false)
  })
  // Allow the real sandbox to start and the revocation check to stop and reap the child process group.
  it('rechecks during a command and stops descendants on revocation', async () => {
    const { builds } = await setup()
    const input = await builds.bind({ project, network: false })
    let checks = 0
    await expect(
      builds.run(input, 'sleep 5; echo no > late', async () => ++checks === 1)
    ).rejects.toThrow()
    expect(checks).toBeGreaterThanOrEqual(2)
    expect(existsSync(join(input.folder.path, 'late'))).toBe(false)
  }, 15000)
})
