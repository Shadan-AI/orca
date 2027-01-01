import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import { createHash } from 'node:crypto'

export async function ownerFile(args: Record<string, unknown>) {
  const path = args.path
  const denied = () => new Error('FILE_NOT_AVAILABLE')
  if (
    typeof path !== 'string' ||
    Object.keys(args).length !== 1 ||
    !isAbsolute(path) ||
    path.length > 4096 ||
    Array.from(path).some((char) => char.charCodeAt(0) < 32) ||
    basename(path).length > 240 ||
    !/[.](pdf|png|jpe?g|webp|gif|heic|docx?|xlsx?|pptx?|txt|csv|zip)$/i.test(path)
  ) {
    throw denied()
  }
  const before = await lstat(path)
  if (!before.isFile() || before.size < 1 || before.size > 8 * 1024 * 1024) {
    throw denied()
  }
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const stat = await file.stat()
    if (
      !stat.isFile() ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino ||
      stat.size !== before.size
    ) {
      throw denied()
    }
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) {
        throw denied()
      }
      offset += bytesRead
    }
    const end = await file.stat()
    if (stat.ctimeMs !== end.ctimeMs || stat.size !== end.size) {
      throw denied()
    }
    return {
      name: basename(path),
      sha256: createHash('sha256').update(bytes).digest('hex'),
      data: bytes.toString('base64')
    }
  } finally {
    await file.close()
  }
}
