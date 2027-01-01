import type { createHash } from 'node:crypto'
import type { FileHandle } from 'node:fs/promises'
import { lstat, rm } from 'node:fs/promises'

export const DOWNLOAD_STALL_MS = 45_000
export class ReleaseMismatchError extends Error {}
export class RangeUnsupportedError extends Error {}
export async function partialBytes(destination: string, maxBytes: number): Promise<number> {
  const file = await lstat(destination).catch(() => null)
  if (!file?.isFile() || file.size <= 0) {
    return 0
  }
  if (file.size > maxBytes) {
    await rm(destination, { force: true })
    return 0
  }
  return file.size
}

export async function hashFilePrefix(
  handle: FileHandle,
  hash: ReturnType<typeof createHash>,
  bytes: number
): Promise<void> {
  const buffer = Buffer.alloc(Math.min(bytes, 1024 * 1024))
  let offset = 0
  while (offset < bytes) {
    const { bytesRead } = await handle.read(
      buffer,
      0,
      Math.min(buffer.length, bytes - offset),
      offset
    )
    if (bytesRead === 0) {
      throw new Error('Runtime archive resume could not read the partial download')
    }
    hash.update(buffer.subarray(0, bytesRead))
    offset += bytesRead
  }
}

export async function writeAt(
  handle: FileHandle,
  bytes: Uint8Array,
  position: number
): Promise<void> {
  let offset = 0
  while (offset < bytes.byteLength) {
    const { bytesWritten } = await handle.write(
      bytes,
      offset,
      bytes.byteLength - offset,
      position + offset
    )
    if (bytesWritten === 0) {
      throw new Error('Runtime archive write made no progress')
    }
    offset += bytesWritten
  }
}
