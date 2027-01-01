import { afterEach, describe, expect, it } from 'vitest'
import { homedir, tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import {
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
import { DocumentAccess, readDocument } from './managed-workspace'

describe('local document authority', () => {
  const homes: string[] = []
  afterEach(() => {
    for (const home of homes.splice(0)) {
      rmSync(home, { recursive: true, force: true })
    }
  })
  async function setup() {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'orca-read-')))
    homes.push(home)
    const root = join(home, '资料')
    mkdirSync(root)
    mkdirSync(join(root, 'docs'))
    writeFileSync(join(root, 'docs', 'sample.txt'), 'hello')
    writeFileSync(join(home, 'outside.txt'), 'private')
    const access = await DocumentAccess.create(JSON.stringify([root]))
    return { home, root, access }
  }

  it('grants exactly the named directory and pins its identity across calls', async () => {
    const { root, home, access } = await setup()
    const binding = await access.require(root)
    expect(await readDocument(binding, { path: 'docs/sample.txt' })).toEqual({
      path: 'docs/sample.txt',
      text: 'hello',
      sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    })
    await expect(new DocumentAccess().require(root)).rejects.toThrow('DOCUMENT_FORBIDDEN')
    await expect(access.require(home)).rejects.toThrow('DOCUMENT_FORBIDDEN')
    await expect(access.require(join(root, 'docs'))).rejects.toThrow('DOCUMENT_FORBIDDEN')
    for (const reserved of [parse(home).root, homedir()]) {
      await expect(
        (await DocumentAccess.create(JSON.stringify([reserved]))).require(reserved)
      ).rejects.toThrow('DOCUMENT_FORBIDDEN')
    }
    renameSync(root, `${root}-old`)
    mkdirSync(root)
    writeFileSync(join(root, 'replacement.txt'), 'outside')
    await expect(access.require(root)).rejects.toThrow('DOCUMENT_FORBIDDEN')
    await expect(readDocument(binding, { path: 'replacement.txt' })).rejects.toThrow(
      'DOCUMENT_FORBIDDEN'
    )
  })

  it('does not cross the root through links, names or an additional operation', async () => {
    const { root, home, access } = await setup()
    const outside = join(home, 'outside.txt'),
      binding = await access.require(root)
    linkSync(outside, join(root, 'report.txt'))
    symlinkSync(home, join(root, 'archive'), process.platform === 'win32' ? 'junction' : 'dir')
    for (const name of ['.env', 'credentials.txt', 'id_rsa', 'client.pem']) {
      writeFileSync(join(root, name), 'private')
    }
    writeFileSync(join(root, 'binary.txt'), new Uint8Array([255, 0, 1]))
    writeFileSync(join(root, 'large.txt'), Buffer.alloc(256 * 1024 + 1, 'a'))
    for (const path of [
      '../outside.txt',
      'docs/../../outside.txt',
      'archive/outside.txt',
      'archive',
      'report.txt',
      outside,
      'docs\\sample.txt',
      '.env',
      'credentials.txt',
      'id_rsa',
      'client.pem',
      'binary.txt',
      'large.txt'
    ]) {
      await expect(readDocument(binding, { path })).rejects.toThrow('DOCUMENT_FORBIDDEN')
    }
    await expect(
      readDocument(binding, { path: 'docs/sample.txt', write: 'alter' })
    ).rejects.toThrow('DOCUMENT_FORBIDDEN')
    expect(readFileSync(outside, 'utf8')).toBe('private')
    expect(readFileSync(join(root, 'docs', 'sample.txt'), 'utf8')).toBe('hello')
  })
})
