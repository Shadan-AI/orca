import { createHash } from 'node:crypto'
import { open, rm } from 'node:fs/promises'
import { runProcess } from '@orca/process-host'
import type { ProcessResult } from '@orca/process-host/process-spec'
import { waitForPromiseWithSignal } from '../../shared/concurrency/abort-signal-reason'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { getTarProgram, getZipExtractorCommand } from '../../shared/archives/zip-extractor-command'
import type { MainHttpClient } from '../network/http-client'
import { isRetryableDownloadError, type HttpStatusError } from '../network/transient-download-error'
import type { PinnedRuntimeArchive, PinnedRuntimeExecutable } from './pinned-runtime-materializer'
import { downloadVerifiedArchiveParallel } from './runtime-archive-parallel'
import {
  partialBytes,
  writeAt,
  hashFilePrefix,
  RangeUnsupportedError,
  ReleaseMismatchError,
  DOWNLOAD_STALL_MS
} from './runtime-archive-file'
export { ReleaseMismatchError } from './runtime-archive-file'

/** Hex digest of a download; npm publishes only a sha512 (its `dist.integrity`). */
export type ArchiveDigest = { archiveSha256: string } | { archiveSha512: string }

export type VerifiedArchive = Omit<PinnedRuntimeArchive, 'archiveSha256'> &
  ArchiveDigest & { archiveBytes?: number }

const MAX_RUNTIME_ARCHIVE_BYTES = 200 * 1024 * 1024
export const RUNTIME_ARCHIVE_RETRY_DELAYS_MS = [1_000, 3_000, 9_000]
const PARALLEL_MIN_BYTES = 1 * 1024 * 1024

/** Missing/misconfigured extractors need actionable errors; unset cwd means ENOENT/ENOTDIR identifies the program. */
/** Without `member`, a tar.gz extracts whole. */
export async function extractRuntimeArchive(
  runtime: Pick<PinnedRuntimeExecutable, 'label'> & { member?: string },
  archivePath: string,
  extractDir: string,
  signal?: AbortSignal,
  timeoutMs = 120_000
): Promise<ProcessResult> {
  const { label } = runtime
  const command = archivePath.endsWith('.zip')
    ? getZipExtractorCommand(archivePath, extractDir)
    : {
        file: getTarProgram(),
        args: ['-xzf', archivePath, '-C', extractDir, ...(runtime.member ? [runtime.member] : [])],
        label: 'tar'
      }
  try {
    return await runProcess({
      program: command.file,
      args: command.args,
      timeoutMs,
      signal
    })
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      const override = archivePath.endsWith('.zip')
        ? ', or set ORCA_UNZIP_BIN to an unzip-compatible extractor.'
        : '.'
      throw new Error(
        `${label} archive extraction could not run ${command.file}: install ${command.label}${override}`,
        { cause: error }
      )
    }
    throw error
  }
}

/** Proven asset mismatch cannot recover through network retries. */

/** Blame the release only for proven mismatch; transport failures remain network errors. */
export function downloadFailureMessage(label: string, error: unknown): string {
  return error instanceof ReleaseMismatchError
    ? `The ${label} download didn't match the release Orca expects, so nothing was installed. Updating Orca may fix this.`
    : `Couldn't download ${label}. Check your network connection or proxy, then try again.`
}

export async function downloadVerifiedArchive(
  archive: VerifiedArchive,
  destination: string,
  fetcher: MainHttpClient['fetch'],
  signal?: AbortSignal,
  retryDelaysMs: readonly number[] = RUNTIME_ARCHIVE_RETRY_DELAYS_MS,
  onBytes?: (bytes: number) => void,
  connectTimeoutMs?: number
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await downloadVerifiedArchiveOnce(
        archive,
        destination,
        fetcher,
        signal,
        onBytes,
        connectTimeoutMs
      )
      return
    } catch (error) {
      const delay =
        retryDelaysMs[attempt] ??
        (signal && retryDelaysMs.length > 0 ? retryDelaysMs.at(-1) : undefined)
      if (delay === undefined || signal?.aborted || !isRetryableDownloadError(error)) {
        throw error
      }
      console.warn(
        `[ssh] ${archive.label} download failed; retrying in ${delay}ms (attempt ${attempt + 2}):`,
        error instanceof Error ? error.message : error
      )
      await waitForPromiseWithSignal(new Promise((resolve) => setTimeout(resolve, delay)), signal)
    }
  }
}

async function downloadVerifiedArchiveOnce(
  archive: VerifiedArchive,
  destination: string,
  fetcher: MainHttpClient['fetch'],
  signal?: AbortSignal,
  onBytes?: (bytes: number) => void,
  connectTimeoutMs?: number
): Promise<void> {
  const maxBytes = archive.maxArchiveBytes ?? MAX_RUNTIME_ARCHIVE_BYTES
  const existing = await partialBytes(destination, maxBytes)
  if (
    existing === 0 &&
    archive.archiveBytes !== undefined &&
    archive.archiveBytes >= PARALLEL_MIN_BYTES
  ) {
    try {
      await downloadVerifiedArchiveParallel(
        archive,
        destination,
        fetcher,
        signal,
        onBytes,
        connectTimeoutMs
      )
      return
    } catch (error) {
      if (!(error instanceof RangeUnsupportedError)) {
        throw error
      }
    }
  }
  await downloadVerifiedArchiveSequential(
    archive,
    destination,
    fetcher,
    signal,
    onBytes,
    connectTimeoutMs
  )
}

async function downloadVerifiedArchiveSequential(
  archive: VerifiedArchive,
  destination: string,
  fetcher: MainHttpClient['fetch'],
  signal?: AbortSignal,
  onBytes?: (bytes: number) => void,
  connectTimeoutMs?: number
): Promise<void> {
  const { label, url } = archive
  const [algorithm, expected] =
    'archiveSha512' in archive
      ? ['sha512', archive.archiveSha512]
      : ['sha256', archive.archiveSha256]
  const maxBytes = archive.maxArchiveBytes ?? MAX_RUNTIME_ARCHIVE_BYTES
  const stall = new AbortController()
  const downloadSignal = signal ? AbortSignal.any([signal, stall.signal]) : stall.signal
  const stalled: HttpStatusError = Object.assign(new Error(`${label} download stalled`), {
    retryable: true
  })
  const stallTimer = setTimeout(() => stall.abort(stalled), DOWNLOAD_STALL_MS)
  // A dropped connection never answers; retrying it would only repeat the wait.
  const unanswered: HttpStatusError = Object.assign(
    new Error(`${label} download got no response within ${(connectTimeoutMs ?? 0) / 1000} s`),
    { retryable: false }
  )
  const connectTimer =
    connectTimeoutMs === undefined
      ? undefined
      : setTimeout(() => stall.abort(unanswered), connectTimeoutMs)
  try {
    let existing = await partialBytes(destination, maxBytes)
    // Verified files own the cache; no-store lets Remove free space and retries refetch.
    const response = await waitForPromiseWithSignal(
      fetcher(url, {
        redirect: 'follow',
        cache: 'no-store',
        signal: downloadSignal,
        ...(existing > 0 ? { headers: { Range: `bytes=${existing}-` } } : {})
      }),
      downloadSignal
    ).finally(() => clearTimeout(connectTimer))
    if (existing > 0 && response.status === 416) {
      await response.body?.cancel().catch(() => undefined)
      await rm(destination, { force: true })
      throw Object.assign(new Error(`${label} download range was rejected`), {
        httpStatusCode: 416,
        retryable: true
      })
    }
    if (existing > 0 && response.status === 200) {
      await rm(destination, { force: true })
      existing = 0
    } else if (existing > 0 && response.status !== 206) {
      await response.body?.cancel().catch(() => undefined)
      const text = `${label} download failed: ${response.status} ${response.statusText}`
      throw Object.assign(new Error(text), { httpStatusCode: response.status })
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined)
      const text = `${label} download failed: ${response.status} ${response.statusText}`
      const missing = response.status === 404 || response.status === 410
      throw Object.assign(missing ? new ReleaseMismatchError(text) : new Error(text), {
        httpStatusCode: response.status
      })
    }
    // Content-Length may describe compressed bytes; cap/hash the decoded body separately.
    const encoding = response.headers.get('content-encoding')?.trim().toLowerCase() || 'identity'
    const declaredLength = Number(response.headers.get('content-length'))
    if (
      encoding === 'identity' &&
      Number.isFinite(declaredLength) &&
      existing + declaredLength > maxBytes
    ) {
      await response.body.cancel().catch(() => undefined)
      throw new ReleaseMismatchError(`${label} download exceeded the archive size limit`)
    }
    if (existing === 0) {
      await rm(destination, { force: true })
    }
    const handle = await open(destination, existing > 0 ? 'r+' : 'wx', 0o600).catch(
      async (error) => {
        await response.body?.cancel().catch(() => undefined)
        throw error
      }
    )
    const reader = response.body.getReader()
    const hash = createHash(algorithm)
    let total = existing
    try {
      if (existing > 0) {
        await hashFilePrefix(handle, hash, existing)
        await handle.truncate(existing)
        onBytes?.(total)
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
        total += chunk.value.byteLength
        onBytes?.(total)
        if (total > maxBytes) {
          throw new ReleaseMismatchError(`${label} download exceeded the archive size limit`)
        }
        hash.update(chunk.value)
        await writeAt(handle, chunk.value, total - chunk.value.byteLength)
      }
    } catch (error) {
      await reader.cancel().catch(() => undefined)
      throw error
    } finally {
      await handle.close()
    }
    const actual = hash.digest('hex')
    if (actual !== expected) {
      throw new ReleaseMismatchError(
        `${label} archive checksum mismatch: expected ${expected}, got ${actual}`
      )
    }
  } catch (error) {
    // Normalize fetch’s own AbortError back to our reason (stalled or unanswered) unless the caller canceled.
    const downloadError = stall.signal.aborted && !signal?.aborted ? stall.signal.reason : error
    stall.abort()
    throw downloadError
  } finally {
    clearTimeout(stallTimer)
  }
}
