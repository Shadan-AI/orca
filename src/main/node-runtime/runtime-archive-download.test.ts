import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { downloadVerifiedArchive } from './runtime-archive-download'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

it('resumes a partial archive instead of discarding downloaded bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-archive-resume-'))
  dirs.push(dir)
  const destination = join(dir, 'tool.bin')
  const bytes = Buffer.from('abcdefghij')
  await writeFile(destination, bytes.subarray(0, 4))
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    expect(init?.headers).toEqual({ Range: 'bytes=4-' })
    return new Response(bytes.subarray(4), {
      status: 206,
      headers: { 'content-length': '6', 'content-range': 'bytes 4-9/10' }
    })
  })
  await downloadVerifiedArchive(
    {
      label: 'Tool',
      url: 'https://downloads.invalid/tool.bin',
      archiveSha256: createHash('sha256').update(bytes).digest('hex'),
      maxArchiveBytes: bytes.length
    },
    destination,
    fetch,
    undefined,
    []
  )
  const actual = await readFile(destination)
  expect(actual.length).toBe(bytes.length)
  expect(actual.equals(bytes)).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('downloads a large archive in parallel ranges', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-archive-parallel-'))
  dirs.push(dir)
  const destination = join(dir, 'tool.bin')
  const bytes = Buffer.alloc(4 * 1024 * 1024 + 32, 7)
  bytes.write('tail-bytes-for-parallel-download')
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get('range') ?? ''
    const match = range.match(/^bytes=(\d+)-(\d+)$/)
    expect(match).toBeTruthy()
    const start = Number(match?.[1])
    const end = Number(match?.[2])
    return new Response(bytes.subarray(start, end + 1), {
      status: 206,
      headers: {
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${bytes.length}`
      }
    })
  })
  await downloadVerifiedArchive(
    {
      label: 'Tool',
      url: 'https://downloads.invalid/tool.bin',
      archiveSha256: createHash('sha256').update(bytes).digest('hex'),
      maxArchiveBytes: bytes.length,
      archiveBytes: bytes.length
    },
    destination,
    fetch,
    undefined,
    []
  )
  const actual = await readFile(destination)
  expect(actual.length).toBe(bytes.length)
  expect(actual.equals(bytes)).toBe(true)
  expect(fetch.mock.calls.length).toBeGreaterThan(1)
})

it('falls back to a single stream when the server ignores ranges', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-archive-range-fallback-'))
  dirs.push(dir)
  const destination = join(dir, 'tool.bin')
  const bytes = Buffer.alloc(1 * 1024 * 1024 + 8, 9)
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get('range')
    if (range) {
      return new Response(bytes, {
        status: 200,
        headers: { 'content-length': String(bytes.length) }
      })
    }
    return new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length) } })
  })
  await downloadVerifiedArchive(
    {
      label: 'Tool',
      url: 'https://downloads.invalid/tool.bin',
      archiveSha256: createHash('sha256').update(bytes).digest('hex'),
      maxArchiveBytes: bytes.length,
      archiveBytes: bytes.length
    },
    destination,
    fetch,
    undefined,
    []
  )
  const actual = await readFile(destination)
  expect(actual.length).toBe(bytes.length)
  expect(actual.equals(bytes)).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)
})
