import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  bundledNodeDirectories,
  missingNodeRuntime,
  withBundledNodePath
} from './bundled-node-path'

describe('bundled Node stays on managed agent PATH', () => {
  it('puts Orca Node and the installer Node ahead of the inherited PATH', async () => {
    const home = mkdtempSync(join(tmpdir(), 'orca-node-path-'))
    const installer = join(
      home,
      '.cogniton',
      'installer',
      'runtime',
      'node-v24.24.0-linux-x64',
      'bin'
    )
    mkdirSync(installer, { recursive: true })
    writeFileSync(join(installer, 'node'), '')
    const execPath = join(home, 'orca-node', 'bin', 'node')
    const env = await withBundledNodePath(
      { PATH: ['/usr/bin', installer].join(delimiter) },
      execPath,
      home,
      'linux'
    )
    expect(env.PATH?.split(delimiter)).toEqual([
      join(home, 'orca-node', 'bin'),
      installer,
      '/usr/bin'
    ])
    expect(await bundledNodeDirectories(execPath, home, 'linux')).toEqual([
      join(home, 'orca-node', 'bin'),
      installer
    ])
  })

  it('recognizes a missing Node failure without treating other install errors as Node', () => {
    expect(missingNodeRuntime('node: not found')).toBe(true)
    expect(
      missingNodeRuntime("'node' \u4e0d\u662f\u5185\u90e8\u6216\u5916\u90e8\u547d\u4ee4")
    ).toBe(true)
    expect(missingNodeRuntime('checksum mismatch')).toBe(false)
  })
})
