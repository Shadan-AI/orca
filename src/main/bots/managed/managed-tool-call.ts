import { matchesCursorTool } from '../../cursor/cursor-managed-tools'
import { ownerFile } from './owner-file'
import { BotDatabases } from './bot-databases'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { setTimeout as delay } from 'node:timers/promises'
import { botGroupTurnOperation, indexBotGroupJournal } from '../../../shared/bots/bot-group-journal'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { ManagedCheck } from './managed-bot-host'
import { type BuildAccess, buildInput, localBuildTool } from './managed-build'
import { includesTool, localProvider, modelTools, worldProvider } from './managed-turn-tools'
import { documentTool, readDocument } from './managed-workspace'
import { digest, type Binding, type ManagedBindingStore } from './managed-binding-store'

export const callSchema = lazyZodSchema(() =>
  z.object({
    threadId: z.string().min(1),
    turnId: z.string().min(1),
    callId: z.string().min(1).max(512),
    tool: z.string().min(1),
    arguments: z.record(z.string(), z.unknown())
  })
)

// MCP providers give the provider's tool call id but no turn
// id. Demand the exact row, name and arguments in the active native turn.
// The SDK and journal consume separate streams, so either can arrive first.
export async function mcpCall(
  host: StructuredAgentSessionHost,
  { sessionId, agent }: Pick<Binding, 'sessionId' | 'agent'>,
  params: unknown
) {
  const data = callSchema.omit({ turnId: true }).parse(params)
  const reads = await host.journalReads(sessionId)
  for (const ms of [0, 10, 25, 50, 100, 200, 400, 800]) {
    if (ms) {
      await delay(ms)
    }
    await host.flushStreamedEvents(sessionId, true)
    const live = await reads.runningTurn({ root: true })
    if (!live) {
      continue
    }
    const { snapshot } = await reads.operationWindow({
      turnIds: [live.turnId],
      withoutToolOutput: true,
      anchorsOnly: true,
      withoutTurnAhead: true
    })
    const operation = botGroupTurnOperation(snapshot, live.item.itemId)
    if (!operation) {
      continue
    }
    const matches = indexBotGroupJournal(snapshot)(operation).filter(
      (item) => item.body.kind === 'tool-call' && item.body.callId === data.callId
    )
    if (!matches.length) {
      continue
    }
    const call = matches[0].body
    if (matches.length !== 1 || call.kind !== 'tool-call' || call.state !== 'running') {
      throw new Error('TOOL_FORBIDDEN')
    }
    const name = `mcp__cogniton__${data.tool}`
    if (agent === 'cursor') {
      if (!matchesCursorTool(call.input, data.tool, data.arguments)) {
        throw new Error('TOOL_FORBIDDEN')
      }
    } else if (agent === 'codebuddy' && call.name === 'DeferExecuteTool') {
      if (digest(call.input) !== digest({ toolName: name, params: data.arguments })) {
        throw new Error('TOOL_FORBIDDEN')
      }
    } else if (call.name !== name || digest(call.input) !== digest(data.arguments)) {
      throw new Error('TOOL_FORBIDDEN')
    }
    return { ...data, turnId: live.turnId }
  }
  throw new Error('TOOL_EXPIRED')
}

export async function managedToolCall(
  host: StructuredAgentSessionHost,
  store: ManagedBindingStore,
  binding: Binding,
  threadId: string,
  fence: number,
  params: unknown,
  check: ManagedCheck,
  builds: BuildAccess
) {
  const { sessionId, botId, hostId, scope, bindingId } = binding
  const request =
    binding.agent === 'codex' ? callSchema.parse(params) : await mcpCall(host, binding, params)
  if (request.threadId !== threadId || !modelTools(binding).some((t) => t.name === request.tool)) {
    throw new Error('TOOL_FORBIDDEN')
  }
  const call = { ...request, ...worldProvider(binding, request.tool, request.arguments) }
  // Codex can request a tool in the same event loop as turn/started.
  // Wait for already admitted journal rows before looking up that exact
  // turn. A missing row or a failed barrier still denies the call.
  await host.flushStreamedEvents(sessionId, true)
  const reads = await host.journalReads(sessionId)
  const { snapshot } = await reads.operationWindow({
    turnIds: [call.turnId],
    withoutToolOutput: true,
    anchorsOnly: true
  })
  const turn = snapshot.items.find(
    (item) =>
      item.body.kind === 'turn' && item.body.turnId === call.turnId && item.body.state === 'running'
  )
  const operationId = turn && botGroupTurnOperation(snapshot, turn.itemId)
  const operation = operationId && (await store.operation(operationId))
  const record = host.deps.store.requireWritableRecord(sessionId)
  if (
    !operation ||
    operation.state !== 'authorized' ||
    operation.sessionId !== sessionId ||
    operation.providerSessionId !== threadId ||
    operation.fence !== fence ||
    record.lease.runtimeFence !== fence ||
    record.providerHandleChain.at(-1)?.handle.nativeId !== threadId
  ) {
    throw new Error('TOOL_EXPIRED')
  }
  // MCP clients can cache the session's tool catalogue across turns. Report
  // the same scoped refusal as the project service without forwarding a
  // request outside this turn's grant. Stale identities still fail above.
  if (!includesTool(binding, operation, call.tool)) {
    return {
      ok: false,
      category: 'stop',
      code: 'EDITOR_RUN_REVOKED',
      message: '本轮无此操作权限。'
    }
  }
  const local = localProvider(call.tool, call.arguments)
  if (
    local &&
    (!binding.tools.some((t) => t.name === local) || !includesTool(binding, operation, local))
  ) {
    throw new Error('TOOL_FORBIDDEN')
  }
  const provider = local ?? call.tool
  const args = local ? z.record(z.string(), z.unknown()).parse(call.arguments.args) : call.arguments
  let payload = call.arguments
  if (provider === 'thinkgs_world_send_file') {
    if (
      !binding.ownerNative ||
      binding.accountId ||
      binding.shareId ||
      binding.purpose !== 'project' ||
      record.permissionMode !== 'full-access'
    ) {
      return {
        ok: false,
        code: 'FILE_PERMISSION_REQUIRED',
        message: '当前伙伴未开启完全访问，无法返回本机文件。'
      }
    }
    try {
      const file = await ownerFile(args)
      payload = local ? { ...call.arguments, args: file } : file
    } catch {
      return {
        ok: false,
        code: 'FILE_NOT_AVAILABLE',
        message: '请核对文件类型、路径、读取权限和 8 MiB 大小限制。'
      }
    }
  }
  const verify = () =>
    check({
      action: 'tool',
      sessionId,
      botId,
      hostId,
      scope,
      bindingId,
      fence,
      operationId,
      ...call,
      arguments: payload
    })
  const reply = await verify()
  if (!reply.allowed) {
    throw new Error('TOOL_DENIED')
  }
  if (provider === localBuildTool) {
    const { build } = binding
    if (!build || binding.accountId || binding.shareId || binding.purpose !== 'project') {
      throw new Error('BUILD_NOT_APPROVED')
    }
    const permits = (value: unknown) =>
      !!value &&
      typeof value === 'object' &&
      'build' in value &&
      value.build === build.project &&
      'network' in value &&
      value.network === build.network
    if (!permits(reply.result)) {
      return reply.result
    }
    const { command } = buildInput.parse(args)
    const receipt = { callId: call.callId, request: digest(call.arguments) }
    if (!(await store.beginBuild(operation.operationId, { ...receipt, state: 'started' }))) {
      throw new Error('BUILD_ALREADY_RECORDED')
    }
    try {
      const result = await builds.run(build, command, async () => {
        const decision = await verify()
        const latest = host.deps.store.requireWritableRecord(sessionId)
        return (
          decision.allowed &&
          permits(decision.result) &&
          latest.lease.runtimeFence === fence &&
          latest.providerHandleChain.at(-1)?.handle.nativeId === threadId
        )
      })
      await store.finishBuild(operation.operationId, {
        ...receipt,
        state: result.ok ? 'succeeded' : 'failed',
        files: result.files,
        digest: result.digest
      })
      return { ...result, kind: 'local-build', published: false }
    } catch {
      await store.finishBuild(operation.operationId, { ...receipt, state: 'unknown' })
      throw new Error('BUILD_REQUIRES_VERIFICATION')
    }
  }
  if (provider === 'bot_database_read' || provider === 'thinkgs_world_database_read') {
    const permitted = (decision: Awaited<ReturnType<ManagedCheck>>) =>
      decision.allowed &&
      decision.result !== null &&
      typeof decision.result === 'object' &&
      'databaseRead' in decision.result &&
      decision.result.databaseRead === true
    if (
      !permitted(reply) ||
      binding.accountId ||
      binding.shareId ||
      binding.documents ||
      !(
        (binding.ownerNative &&
          binding.purpose === 'project' &&
          provider === 'thinkgs_world_database_read') ||
        (!binding.build &&
          ['main', 'work'].includes(binding.purpose) &&
          provider === 'bot_database_read')
      )
    ) {
      throw new Error('DATABASE_DENIED')
    }
    const result = await new BotDatabases(botId).query(args).catch(() => {
      throw new Error('DATABASE_READ_FAILED')
    })
    if (!permitted(await verify())) {
      throw new Error('DATABASE_DENIED')
    }
    const latest = host.deps.store.requireWritableRecord(sessionId)
    if (
      latest.lease.runtimeFence !== fence ||
      latest.providerHandleChain.at(-1)?.handle.nativeId !== threadId
    ) {
      throw new Error('TOOL_EXPIRED')
    }
    await store.recordRead(operation.operationId, call.callId, digest([call.arguments, result]))
    return result
  }
  if (provider === documentTool) {
    if (
      !binding.documents ||
      binding.accountId ||
      typeof reply.result !== 'object' ||
      !reply.result ||
      !('read' in reply.result) ||
      reply.result.read !== true
    ) {
      throw new Error('DOCUMENT_FORBIDDEN')
    }
    const stillCurrent = () => {
      const latest = host.deps.store.requireWritableRecord(sessionId)
      if (
        latest.lease.runtimeFence !== fence ||
        latest.providerHandleChain.at(-1)?.handle.nativeId !== threadId
      ) {
        throw new Error('TOOL_EXPIRED')
      }
    }
    stillCurrent()
    const result = await readDocument(binding.documents, call.arguments)
    stillCurrent()
    await store.recordRead(operation.operationId, call.callId, digest([call.arguments, result]))
    stillCurrent()
    return result
  }
  return reply.result
}
