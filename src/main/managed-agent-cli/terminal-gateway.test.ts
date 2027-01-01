import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { gatewayListing, superviseModelGateway } from '../bots/managed/model-gateway'
import { bindTerminalGateway, terminalLauncher } from './terminal-gateway'

it('uses the authorized catalog and launches the managed CLI without persisting its key', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'tg-'))
  let source = 'personal'
  const key = 'sk-magpie-key-inert-test-credential'
  const stop = superviseModelGateway({
    hostId: 'host',
    store: {
      lookup: () => {
        throw new Error('unexpected lookup')
      }
    },
    check: async ({ agent }) => ({
      allowed: true,
      result: {
        mode: 'magpie',
        agent,
        models: ['glm-test'],
        model: 'glm-test',
        keyId: 'test',
        key,
        gateway: 'https://example.org',
        provider: 'test',
        source
      }
    })
  })
  const close = await bindTerminalGateway(profile)
  try {
    const file = join(profile, 'helper.cjs')
    await writeFile(file, terminalLauncher)
    const run = (...args: string[]) =>
      promisify(execFile)(process.execPath, [file, 'claude', process.execPath, ...args], {
        env: { ...process.env, ANTHROPIC_API_KEY: 'old' }
      })
    expect((await gatewayListing('claude'))?.models).toEqual([
      { id: 'glm-test', label: 'glm-test', isDefault: true, efforts: [] }
    ])
    const probe =
      'console.log(process.env.ANTHROPIC_MODEL,!!process.env.ANTHROPIC_AUTH_TOKEN,!!process.env.ANTHROPIC_API_KEY,process.argv[1])'
    expect((await run('-e', probe, 'a b')).stdout.trim()).toBe('glm-test true false a b')
    expect(await readFile(join(profile, 'terminal-gateway.json'), 'utf8')).not.toContain(key)
    expect(terminalLauncher).not.toContain(key)
    await expect(run('--model', 'other')).rejects.toThrow('授权')
    source = 'organization'
    await expect(run('-e', probe)).rejects.toThrow('授权')
  } finally {
    close()
    stop()
    await rm(profile, { force: true, recursive: true })
  }
})
