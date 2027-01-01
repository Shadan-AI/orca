import { detectImageFileSignature } from '../../../shared/file-content/image-file-signature'
import { formatNativeChatFileReference } from '../../../shared/native-chat/input/composer/agent-image-paste'
import { getAgentSessionAttachmentStore } from '../../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import { botMessageBody } from '../bot-run-message-body'

export function chatFilesAvailable() {
  return !!getAgentSessionAttachmentStore()
}

export async function managedMessage(
  sessionId: string,
  callerKey: string,
  text: string,
  files?: { name: string; base64: string }[]
) {
  if (!files?.length) {
    return botMessageBody(text)
  }
  const store = getAgentSessionAttachmentStore()
  if (
    !store ||
    files.reduce((size, file) => size + file.base64.length, 0) > 16 * 1024 * 1024 + 32
  ) {
    throw new Error('CHAT_FILES_UNAVAILABLE')
  }
  const images: { path: string }[] = []
  const references: string[] = []
  let total = 0
  for (const file of files) {
    const bytes = Buffer.from(file.base64, 'base64')
    total += bytes.length
    if (!bytes.length || total > 12 * 1024 * 1024 || bytes.toString('base64') !== file.base64) {
      throw new Error('CHAT_FILE_INVALID')
    }
    const image = detectImageFileSignature(bytes)
    const name = image ? `image-${images.length + 1}.${image.extension}` : file.name
    const upload = await store.startUpload({ callerKey, sessionId, name, byteLength: bytes.length })
    const owner = { ...upload, callerKey }
    try {
      await store.appendBytes(owner, 0, bytes)
      const { path } = await store.commitUpload(owner)
      if (image) {
        images.push({ path })
        references.push(`[Image #${images.length}]`)
      } else {
        references.push(formatNativeChatFileReference(path))
      }
    } catch (error) {
      await store.abortUpload(owner).catch(() => {})
      throw error
    }
  }
  return botMessageBody(`${references.join(' ')}\n${text}`, { images })
}
