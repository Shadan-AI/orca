import type {
  AgentJournalMessageItem,
  AgentJournalSubmission
} from '../../../shared/agent-session/journal/agent-session-journal-types'
import type { RpcCallerIdentity } from '../../runtime/rpc/callers/rpc-caller-identity'

import { isManagedSession } from '../../../shared/bots/managed-session-identity'
export {
  isManagedSession,
  managedSessionPrefix
} from '../../../shared/bots/managed-session-identity'

// A transport response can carry a rejected project operation. Preserve the
// structured reason, but never mark such a call as a successful tool result.
export function managedToolFailed(result: unknown): boolean {
  return result !== null && typeof result === 'object' && 'ok' in result && result.ok === false
}

export type ManagedOperation = {
  sessionId: string
  clientOperationId: string
  expectedRuntimeFence: number | null
  payloadFingerprint: string
}
export type ManagedTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}
export type ManagedSessionSupervisor = {
  ownerNative?: (sessionId: string) => boolean
  databaseBot?: (sessionId: string) => string | undefined
  register: (
    envelope: ManagedOperation,
    deviceId: string,
    kind: string,
    input: unknown
  ) => Promise<void>
  authorize: (
    sessionId: string,
    submission: AgentJournalSubmission,
    body: AgentJournalMessageItem,
    fence: number
  ) => Promise<boolean | string>
  missingHistory: (sessionId: string) => Promise<never>
  protectsProvider: (id: string) => boolean
  readable: (sessionId: string) => boolean
  instructions: (sessionId: string) => string | undefined
  tools: (sessionId: string) => ManagedTool[]
  tool: (sessionId: string, threadId: string, fence: number, params: unknown) => Promise<unknown>
}

let supervisor: ManagedSessionSupervisor | null = null
const owners = new Map<string, string>()

export function superviseManagedSessions(next: ManagedSessionSupervisor): () => void {
  if (supervisor) {
    throw new Error('Already supervising Bot conversations')
  }
  supervisor = next
  return () => {
    if (supervisor === next) {
      supervisor = null
      owners.clear()
    }
  }
}

export function ownerNative(sessionId: string) {
  return isManagedSession(sessionId) && supervisor?.ownerNative?.(sessionId) === true
}

export function restrictedSession(sessionId: string) {
  return isManagedSession(sessionId) && !ownerNative(sessionId)
}

export function databaseBot(sessionId: string) {
  return isManagedSession(sessionId) ? undefined : supervisor?.databaseBot?.(sessionId)
}

export function workbenchLease(caller: RpcCallerIdentity | undefined) {
  return caller?.kind === 'paired-device' && !caller.agent ? owners.get(caller.deviceId) : undefined
}

export function pairedWorkbench(deviceId: string, lease: string): void {
  owners.set(deviceId, lease)
}

// A browser proves a new key against this exact pairing. Only the registry that
// verified the proof can extend the lease. Never take either identity from RPC params.
export function inheritWorkbenchLease(parent: string, child: string): void {
  const lease = owners.get(parent)
  if (lease) {
    owners.set(child, lease)
  }
}

export function revokeWorkbenchLease(lease: string, revoke: (device: string) => void): void {
  for (const [device, id] of owners) {
    if (id === lease) {
      owners.delete(device)
      revoke(device)
    }
  }
}

export function managedSupervisor(): ManagedSessionSupervisor {
  if (!supervisor) {
    throw new Error('智元世界授权连接不可用。请保留草稿，重新连接后核对。')
  }
  return supervisor
}

export async function registerManagedInput(
  envelope: ManagedOperation,
  caller: RpcCallerIdentity | undefined,
  kind: string,
  input: unknown
): Promise<void> {
  if (!isManagedSession(envelope.sessionId)) {
    return
  }
  if (caller?.kind !== 'paired-device' || caller.agent || !owners.has(caller.deviceId)) {
    throw new Error('请在已授权的智元世界专业模式中继续这项工作。')
  }
  const lease = owners.get(caller.deviceId)
  if (!lease) {
    throw new Error('授权已失效')
  }
  await managedSupervisor().register(envelope, lease, kind, input)
  if (owners.get(caller.deviceId) !== lease) {
    throw new Error('此连接的授权已失效。')
  }
}

export function managedReaderAllowed(sessionId: string, deviceId?: string): boolean {
  return (
    !isManagedSession(sessionId) ||
    (!!supervisor && !!deviceId && owners.has(deviceId) && supervisor.readable(sessionId))
  )
}

export async function approveManagedDelivery(
  sessionId: string,
  submission: AgentJournalSubmission,
  body: AgentJournalMessageItem,
  fence: number
): Promise<boolean | string> {
  if (!isManagedSession(sessionId)) {
    return true
  }
  try {
    return await managedSupervisor().authorize(sessionId, submission, body, fence)
  } catch {
    return false
  }
}

const allowedSessionReads = new Set([
  'accountUsage',
  'acknowledgeAttention',
  'agents',
  'commands',
  'conversationOutline',
  'currentRequests',
  'earlierOperations',
  'find',
  'handoffStatus',
  'history',
  'hold',
  'item',
  'liveTextShown',
  'modelCatalog',
  'options',
  'readVisual',
  'readVisualImage',
  'release',
  'reveal',
  'sendRecorded',
  'subscribe',
  'unsubscribe'
])

// Inspect identifiers on the validated RPC object. A fork or provider resume
// can put its private source under an otherwise unrelated destination. Never
// classify message text or tool payload as a session identifier.
function protectedReferences(input: object): Set<string> | null {
  const sessions = new Set<string>()
  const stack: object[] = [input]
  while (stack.length) {
    const record = stack.pop()!
    for (const [key, value] of Object.entries(record)) {
      if (
        (/^(?:providerSessionId|nativeId|threadId)$/i.test(key) ||
          (key === 'sessionId' && 'kind' in record && record.kind === 'claude')) &&
        typeof value === 'string' &&
        supervisor?.protectsProvider(value.trim())
      ) {
        return null
      }
      if (/(?:session|chat|conversation)Ids?$/i.test(key) || key === 'entityId') {
        for (const raw of Array.isArray(value) ? value : [value]) {
          if (typeof raw !== 'string') {
            continue
          }
          const id = raw.trim().replace(/^chat:/, '')
          if (isManagedSession(id)) {
            sessions.add(id)
          }
        }
      } else if (
        value &&
        typeof value === 'object' &&
        !ArrayBuffer.isView(value) &&
        !['inputSchema', 'arguments', 'metadata'].includes(key)
      ) {
        stack.push(value)
      }
    }
  }
  return sessions
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function allowManagedRpc(method: string, value: unknown, deviceId?: string): boolean {
  if (!value || typeof value !== 'object') {
    return true
  }
  const references = protectedReferences(value)
  if (!references) {
    return false
  }
  if (!references.size) {
    return true
  }
  for (const id of references) {
    if (!managedReaderAllowed(id, deviceId)) {
      return false
    }
  }
  if (method === 'bots.chats.seen') {
    return true
  }
  if (!record(value)) {
    return false
  }
  const fields = value
  const raw =
    (record(fields.envelope) ? fields.envelope.sessionId : undefined) ??
    fields.sessionId ??
    fields.chatId
  const id = typeof raw === 'string' ? raw.trim().replace(/^chat:/, '') : raw
  if (typeof id !== 'string' || references.size !== 1 || !references.has(id)) {
    return false
  }
  if (
    [
      'agentSession.queuedMessageEditHold',
      'agentSession.queuedMessageUpdate',
      'agentSession.queuedMessageMove',
      'agentSession.queuedMessageDelete'
    ].includes(method)
  ) {
    return true
  }
  if (method === 'agentSession.cancel') {
    return typeof fields.turnId === 'string' && fields.turnId.length > 0
  }
  if (method === 'agentSession.send') {
    return (
      !fields.targetSelection ||
      (record(fields.targetSelection) &&
        typeof fields.targetSelection.agent === 'string' &&
        ['codex', 'claude', 'codebuddy', 'cursor'].includes(fields.targetSelection.agent))
    )
  }
  if (method === 'agentSession.conversationCommand') {
    return fields.command === 'compact'
  }
  if (method.startsWith('agentSession.')) {
    return allowedSessionReads.has(method.slice('agentSession.'.length))
  }
  return (
    method === 'bots.chats.open' ||
    method === 'agentSessionAttachment.uploadStart' ||
    method === 'agentSessionAttachment.read' ||
    method === 'agentSessionAttachment.readTextChunk'
  )
}
