import { createHash } from 'node:crypto'
import { mkdir, readdir, lstat, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { AcpLoadHistoryFrame } from '../history/acp-history-replay'
import type { StructuredAgentLaunchPartResolver } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import { managedSupervisor } from '../../bots/managed/managed-session'
import { managedWorkBuddyCli, workBuddyTools } from '../../codebuddy/managed-workbuddy'
import { resolveAcpLaunchResume } from '../session/start/acp-session-reopen-failure'
import type {
  AcpLaunchInvocation,
  AcpStructuredLaunch,
  AcpStructuredLaunchPartDeps
} from './acp-structured-launch-resolution'

export async function launchManagedWorkBuddy(
  basis: Parameters<StructuredAgentLaunchPartResolver<AcpStructuredLaunch>>[0],
  sessionId: string,
  invocation: AcpLaunchInvocation,
  accountHome: AcpStructuredLaunch['accountHome'],
  deps: AcpStructuredLaunchPartDeps
) {
  const { record } = basis
  const { env, envToDelete, command, prefixArgs, spec } = invocation
  if (
    spec.agent !== 'codebuddy' ||
    !basis.toolFree ||
    !prefixArgs[0] ||
    prefixArgs[0] !== (await managedWorkBuddyCli())
  ) {
    throw new Error('AGENT_UNAVAILABLE')
  }
  const resume = await resolveAcpLaunchResume({
    agent: spec.agent,
    sessionId,
    dialect: spec.dialect,
    providerHandleChain: record.providerHandleChain,
    savedSession: deps.savedSession
  })
  const instructions = [
    await basis.instructions(null),
    managedSupervisor().instructions(sessionId),
    '只使用本轮授予的工具。工具名前加 mcp__cogniton__。以 ToolSearch 的 tool_names 参数精确查询，以 DeferExecuteTool 的 toolName 和 params 调用。'
  ]
    .filter(Boolean)
    .join('\n\n')
  const model = record.options?.model
  const relay = await workBuddyTools(sessionId)
  const args = [
    ...prefixArgs,
    '--serve',
    '--host',
    '127.0.0.1',
    '--acp',
    '--setting-sources=',
    '--settings',
    '{"disableAllHooks":true}',
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--permission-mode',
    'default',
    '--tools',
    relay.servers.length ? 'ToolSearch,DeferExecuteTool' : '',
    '--system-prompt',
    instructions,
    ...(model ? ['--model', model] : [])
  ]
  return {
    launch: {
      spec,
      sessionId,
      dataDirectory: deps.dataDirectory,
      accountHome,
      command,
      prefixArgs,
      args,
      fullAccess: false as const,
      allowUserOverrides: false,
      appBoundGrants: true as const,
      botScopedMcp: true as const,
      supervised: relay.access,
      release: relay.release,
      mcpServers: relay.servers,
      ...(model ? { launchModel: model, intendedOptions: { model } } : {}),
      resume
    },
    env: { ...env, CODEBUDDY_FORCE_LITE_WB_BUNDLE: '1' },
    inheritedEnvToDelete: envToDelete
  }
}

/** WorkBuddy indexes its history by both cwd and conversation id. A new temporary
 * path can load an empty conversation with the old id and no error. Keep the
 * name stable, but never reuse a folder containing files or follow a link. */
export async function workBuddyEmptyFolder(data: string, sessionId: string) {
  const path = join(data, `workbuddy-${createHash('sha256').update(sessionId).digest('hex')}`)
  try {
    await mkdir(path, { mode: 0o700 })
  } catch (error) {
    if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'EEXIST') {
      throw error
    }
  }
  const info = await lstat(path)
  const user = process.getuid?.()
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (user !== undefined && (info.uid !== user || (info.mode & 0o077) !== 0)) ||
    (await readdir(path)).length
  ) {
    throw new Error('MANAGED_SANDBOX_UNVERIFIED')
  }
  return {
    path,
    remove: async () => {
      // Never erase content a child left here. A non-empty folder blocks the next launch.
      await rmdir(path).catch(() => undefined)
    }
  }
}
const replayedMessage = lazyZodSchema(() =>
  z.object({
    sessionId: z.string(),
    update: z.object({
      sessionUpdate: z.literal('user_message_chunk'),
      messageId: z.string().min(1).optional()
    })
  })
)

export async function requireManagedAcpReplay(
  sessionId: string,
  resume: NonNullable<AcpStructuredLaunch['resume']>,
  started: { sessionId: string; kind: string } | null,
  frames: AcpLoadHistoryFrame[] | null,
  agent: string
) {
  if (started?.kind !== 'load' || started.sessionId !== resume.sessionId) {
    await managedSupervisor().missingHistory(sessionId)
  }
  if (
    !frames?.some(({ method, params }) => {
      if (method !== 'session/update') {
        return false
      }
      const frame = replayedMessage.safeParse(params).data
      return (
        frame?.sessionId === resume.sessionId && (agent === 'cursor' || !!frame.update.messageId)
      )
    }) &&
    !(await resume.mayBeUnsaved())
  ) {
    await managedSupervisor().missingHistory(sessionId)
  }
}
