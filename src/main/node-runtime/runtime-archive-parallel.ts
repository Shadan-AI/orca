import { createHash } from 'node:crypto'
import { mkdir, open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { waitForPromiseWithSignal } from '../../shared/concurrency/abort-signal-reason'
import type { MainHttpClient } from '../network/http-client'
import type { HttpStatusError } from '../network/transient-download-error'
import type { VerifiedArchive } from './runtime-archive-download'
import {
  partialBytes,
  writeAt,
  RangeUnsupportedError,
  ReleaseMismatchError,
  DOWNLOAD_STALL_MS
} from './runtime-archive-file'
const PARALLEL_CHUNK_BYTES = 4 * 1024 * 1024
const PARALLEL_CONCURRENCY = 6

export async function downloadVerifiedArchiveParallel(
  archive: VerifiedArchive,
  destination: string,
  fetcher: MainHttpClient['fetch'],
  signal?: AbortSignal,
  onBytes?: (bytes: number) => void,
  connectTimeoutMs?: number
): Promise<void> {
  const { label, url } = archive
  const total = archive.archiveBytes
  if (total === undefined) {
    throw new RangeUnsupportedError(`${label} download size is unknown`)
  }
  const [algorithm, expected] =
    'archiveSha512' in archive
      ? ['sha512', archive.archiveSha512]
      : ['sha256', archive.archiveSha256]
  const probe = await fetchArchiveRange(label, url, fetcher, signal, 0, 0, connectTimeoutMs)
  if (probe.status !== 206) {
    await probe.body?.cancel().catch(() => undefined)
    throw new RangeUnsupportedError(`${label} download does not support ranges`)
  }
  const rangedTotal = contentRangeTotal(probe.headers.get('content-range'))
  await probe.body?.cancel().catch(() => undefined)
  if (rangedTotal !== total) {
    throw new ReleaseMismatchError(`${label} download exceeded the archive size limit`)
  }
  const partsDir = `${destination}.parts`
  await mkdir(partsDir, { recursive: true })
  const chunks = parallelChunks(total)
  const group = new AbortController()
  const groupSignal = signal ? AbortSignal.any([signal, group.signal]) : group.signal
  let next = 0
  let downloaded = 0
  const report = (delta: number) => {
    downloaded += delta
    onBytes?.(downloaded)
  }
  const worker = async () => {
    for (;;) {
      groupSignal.throwIfAborted()
      const index = next
      next += 1
      const chunk = chunks[index]
      if (!chunk) {
        return
      }
      const part = join(partsDir, String(chunk.index))
      const expectedBytes = chunk.end - chunk.start + 1
      const existing = await partialBytes(part, expectedBytes)
      if (existing === expectedBytes) {
        report(expectedBytes)
        continue
      }
      if (existing > 0) {
        report(existing)
      }
      await downloadArchivePart(
        label,
        url,
        part,
        fetcher,
        groupSignal,
        chunk.start,
        chunk.end,
        connectTimeoutMs,
        (bytes) => report(bytes)
      )
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(PARALLEL_CONCURRENCY, chunks.length) }, worker))
  } catch (error) {
    group.abort(error)
    throw error
  }
  const handle = await open(destination, 'w', 0o600)
  const hash = createHash(algorithm)
  try {
    for (const chunk of chunks) {
      const part = join(partsDir, String(chunk.index))
      const bytes = await readWholeFile(part, chunk.end - chunk.start + 1)
      hash.update(bytes)
      await writeAt(handle, bytes, chunk.start)
    }
  } finally {
    await handle.close()
  }
  const actual = hash.digest('hex')
  if (actual !== expected) {
    throw new ReleaseMismatchError(
      `${label} archive checksum mismatch: expected ${expected}, got ${actual}`
    )
  }
  await rm(partsDir, { recursive: true, force: true })
}

function parallelChunks(total: number): { index: number; start: number; end: number }[] {
  const chunks: { index: number; start: number; end: number }[] = []
  for (let start = 0, index = 0; start < total; start += PARALLEL_CHUNK_BYTES, index += 1) {
    chunks.push({
      index,
      start,
      end: Math.min(start + PARALLEL_CHUNK_BYTES, total) - 1
    })
  }
  return chunks
}

function contentRangeTotal(value: string | null): number | null {
  const match = value?.match(/\/(\d+)\s*$/)
  return match ? Number(match[1]) : null
}

async function fetchArchiveRange(
  label: string,
  url: string,
  fetcher: MainHttpClient['fetch'],
  signal: AbortSignal | undefined,
  start: number,
  end: number,
  connectTimeoutMs?: number
): Promise<Response> {
  const stall = new AbortController()
  const downloadSignal = signal ? AbortSignal.any([signal, stall.signal]) : stall.signal
  const stalled: HttpStatusError = Object.assign(new Error(`${label} download stalled`), {
    retryable: true
  })
  const stallTimer = setTimeout(() => stall.abort(stalled), DOWNLOAD_STALL_MS)
  const unanswered: HttpStatusError = Object.assign(
    new Error(`${label} download got no response within ${(connectTimeoutMs ?? 0) / 1000} s`),
    { retryable: false }
  )
  const connectTimer =
    connectTimeoutMs === undefined
      ? undefined
      : setTimeout(() => stall.abort(unanswered), connectTimeoutMs)
  try {
    return await waitForPromiseWithSignal(
      fetcher(url, {
        redirect: 'follow',
        cache: 'no-store',
        signal: downloadSignal,
        headers: { Range: `bytes=${start}-${end}` }
      }),
      downloadSignal
    ).finally(() => clearTimeout(connectTimer))
  } catch (error) {
    const downloadError = stall.signal.aborted && !signal?.aborted ? stall.signal.reason : error
    stall.abort()
    throw downloadError
  } finally {
    clearTimeout(stallTimer)
  }
}

async function downloadArchivePart(
  label: string,
  url: string,
  destination: string,
  fetcher: MainHttpClient['fetch'],
  signal: AbortSignal | undefined,
  start: number,
  end: number,
  connectTimeoutMs: number | undefined,
  onBytes?: (bytes: number) => void
): Promise<void> {
  const expectedBytes = end - start + 1
  const stall = new AbortController()
  const downloadSignal = signal ? AbortSignal.any([signal, stall.signal]) : stall.signal
  const stalled: HttpStatusError = Object.assign(new Error(`${label} download stalled`), {
    retryable: true
  })
  const stallTimer = setTimeout(() => stall.abort(stalled), DOWNLOAD_STALL_MS)
  try {
    const existing = await partialBytes(destination, expectedBytes)
    const response = await fetchArchiveRange(
      label,
      url,
      fetcher,
      downloadSignal,
      start + existing,
      end,
      connectTimeoutMs
    )
    if (response.status !== 206 || !response.body) {
      await response.body?.cancel().catch(() => undefined)
      throw Object.assign(
        new Error(`${label} download failed: ${response.status} ${response.statusText}`),
        {
          httpStatusCode: response.status,
          retryable: response.status === 200 ? false : undefined
        }
      )
    }
    const handle = await open(destination, existing > 0 ? 'r+' : 'w', 0o600)
    const reader = response.body.getReader()
    let written = existing
    try {
      if (existing > 0) {
        await handle.truncate(existing)
      }
      const cancelOnAbort = () => {
        void reader.cancel().catch(() => undefined)
      }
      downloadSignal.addEventListener('abort', cancelOnAbort, { once: true })
      for (;;) {
        downloadSignal.throwIfAborted()
        const chunk = await waitForPromiseWithSignal(reader.read(), downloadSignal)
        if (chunk.done) {
          break
        }
        if (chunk.value.byteLength > 0) {
          stallTimer.refresh()
        }
        written += chunk.value.byteLength
        if (written > expectedBytes) {
          throw new ReleaseMismatchError(`${label} download exceeded the archive size limit`)
        }
        onBytes?.(chunk.value.byteLength)
        await writeAt(handle, chunk.value, written - chunk.value.byteLength)
      }
    } catch (error) {
      await reader.cancel().catch(() => undefined)
      throw error
    } finally {
      await handle.close()
    }
    if (written !== expectedBytes) {
      throw Object.assign(new Error(`${label} download stalled`), { retryable: true })
    }
  } catch (error) {
    const downloadError = stall.signal.aborted && !signal?.aborted ? stall.signal.reason : error
    stall.abort()
    throw downloadError
  } finally {
    clearTimeout(stallTimer)
  }
}

async function readWholeFile(path: string, expectedBytes: number): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const bytes = Buffer.alloc(expectedBytes)
    let offset = 0
    while (offset < expectedBytes) {
      const { bytesRead } = await handle.read(bytes, offset, expectedBytes - offset, offset)
      if (bytesRead === 0) {
        throw new Error('Runtime archive part ended before its expected size')
      }
      offset += bytesRead
    }
    return bytes
  } finally {
    await handle.close()
  }
}
