import { randomUUID } from 'node:crypto'
import { worldInstructions, worldArgs, worldReadName } from './world-tool'
import type {
  AgentJournalMessageItem,
  AgentJournalSubmission
} from '../../../shared/agent-session/journal/agent-session-journal-types'
import { workbenchLease, isManagedSession } from './managed-session'
import type { ManagedCheck } from './managed-bot-host'

type WorldReader = {
  hostId: string
  check: ManagedCheck
  privateSession: (sessionId: string) => boolean
}
type Grant = {
  operationId: string
  device: { kind: 'paired-device'; deviceId: string }
  leaseId: string
  worldVersion: number
}
const grants = new Map<string, Grant>()
export function worldAvailable(sessionId: string) {
  return !!reader && !isManagedSession(sessionId) && reader.privateSession(sessionId)
}

export async function queryWorkbench(
  sessionId: string,
  operationId: string,
  turnId: string,
  callId: string,
  args: unknown
) {
  const source = reader
  const grant = grants.get(sessionId)
  if (!source || !grant || grant.operationId !== operationId) {
    throw new Error('TOOL_EXPIRED')
  }
  const valid = () =>
    reader === source &&
    grants.get(sessionId) === grant &&
    source.privateSession(sessionId) &&
    workbenchLease(grant.device) === grant.leaseId
  if (!valid()) {
    throw new Error('TOOL_EXPIRED')
  }
  const decision = await source.check({
    action: 'world-query',
    tool: 'thinkgs_world_query',
    hostId: source.hostId,
    leaseId: grant.leaseId,
    sessionId,
    operationId,
    turnId,
    callId,
    worldVersion: grant.worldVersion,
    arguments: args
  })
  if (!valid() || !decision.allowed) {
    throw new Error('TOOL_EXPIRED')
  }
  return decision.result
}
let reader: WorldReader | undefined
export function superviseWorkbenchWorld(next: WorldReader) {
  grants.clear()
  reader = next
  return () => {
    if (reader === next) {
      grants.clear()
      reader = undefined
    }
  }
}

// Only an authenticated workbench device can request personal data. A CLI,
// connector, teammate, or an abandoned queued turn cannot inherit that device.
export async function workbenchWorld(
  sessionId: string,
  body: AgentJournalMessageItem,
  submission: AgentJournalSubmission
) {
  const operationId = submission.queuedMessageId ?? submission.clientMessageId
  grants.delete(sessionId)
  const source = reader
  const typed = body.typedBy
  if (!source || isManagedSession(sessionId) || typed?.by !== 'device') {
    return
  }
  const device = { kind: 'paired-device' as const, deviceId: typed.deviceId }
  const leaseId = workbenchLease(device)
  if (!leaseId || !source.privateSession(sessionId)) {
    return
  }
  const decision = await source.check({
    action: 'world-context',
    query: true,
    hostId: source.hostId,
    sessionId,
    leaseId
  })
  if (
    source !== reader ||
    leaseId !== workbenchLease(device) ||
    !source.privateSession(sessionId)
  ) {
    return
  }
  const result = decision.result
  if (
    decision.allowed &&
    result &&
    typeof result === 'object' &&
    'context' in result &&
    typeof result.context === 'string' &&
    result.context.length <= 12000 &&
    'worldVersion' in result &&
    typeof result.worldVersion === 'number' &&
    Number.isSafeInteger(result.worldVersion)
  ) {
    grants.set(sessionId, { operationId, device, leaseId, worldVersion: result.worldVersion })
    if (grants.size > 4096) {
      grants.delete(grants.keys().next().value!)
    }
    return worldInstructions(result.context)
  }
  if (decision.allowed && typeof decision.result === 'string' && decision.result.length <= 12000) {
    return worldInstructions(decision.result)
  }
  return '这是智元世界工作台对话。本轮未取得世界模型快照，不能声称已读取任何实例、项目或权限。请检查当前工作台连接，编辑器登录与此无关，无需另行扫码。'
}

// Pin the visible world at prompt time, even when the first query comes later.
// This preflight sends identifiers only and does not fetch a world snapshot.
export async function terminalWorldVersion(leaseId: string, sessionId: string, turnId: string) {
  const source = reader
  if (!source) {
    return
  }
  const reply = await source.check({
    action: 'terminal-turn',
    hostId: source.hostId,
    leaseId,
    sessionId,
    turnId,
    operationId: turnId
  })
  const data = reply.result
  if (
    reader === source &&
    reply.allowed &&
    data &&
    typeof data === 'object' &&
    'worldVersion' in data &&
    typeof data.worldVersion === 'number' &&
    Number.isSafeInteger(data.worldVersion)
  ) {
    return data.worldVersion
  }
  return undefined
}

export async function readTerminalWorld(
  leaseId: string,
  sessionId: string,
  turn: { id: string; version: number },
  args: unknown,
  current: () => boolean
) {
  const source = reader
  if (!source || !current()) {
    throw new Error('SCP_EXPIRED')
  }
  const valid = () => reader === source && current()
  const identity = {
    hostId: source.hostId,
    leaseId,
    sessionId,
    operationId: turn.id,
    turnId: turn.id,
    callId: randomUUID()
  }
  const approval = await source.check({ ...identity, action: 'terminal-context' })
  const data = approval.result
  if (
    !approval.allowed ||
    !valid() ||
    !data ||
    typeof data !== 'object' ||
    !('worldVersion' in data) ||
    typeof data.worldVersion !== 'number' ||
    !Number.isSafeInteger(data.worldVersion)
  ) {
    throw new Error('SCP_FORBIDDEN')
  }
  if (turn.version !== data.worldVersion) {
    throw new Error('WORLD_SCOPE_CHANGED')
  }
  const reply = await source.check({
    ...identity,
    action: 'terminal-query',
    tool: worldReadName,
    worldVersion: turn.version,
    arguments: worldArgs(args)
  })
  if (!valid() || !reply.allowed) {
    throw new Error('SCP_FORBIDDEN')
  }
  return reply.result
}
