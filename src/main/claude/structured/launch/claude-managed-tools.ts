import { worldAvailable } from '../../../bots/managed/workbench-world'
import { worldTool } from '../../../bots/managed/world-tool'
import { databaseConfigured, databaseTool } from '../../../bots/managed/database-tool'
import type { ClaudeLaunchFlags } from './claude-structured-launch-flags'
import type {
  ClaudeStructuredSdkOptions,
  ClaudeStructuredLaunch
} from './claude-structured-launch-types'
import { withClaudeConfigDirEnv } from './claude-config-dir-pin'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { managedMcpServer } from '../../../bots/managed/managed-mcp'
import {
  managedSupervisor,
  isManagedSession,
  ownerNative
} from '../../../bots/managed/managed-session'

export type ClaudeManagedTurn = {
  sessionId: string
  provider: string
  fence: number
  systemHome?: string
}

// In-process only. The provider gets the frozen JSON schemas without a port,
// a bearer credential or a second translation of the editor's contract.
export async function claudeManagedTools(
  { sessionId, provider, fence }: ClaudeManagedTurn,
  original: Options
) {
  const supervisor = managedSupervisor()
  const tools = supervisor.tools(sessionId)
  const native = ownerNative(sessionId)
  if (native && original.mcpServers?.cogniton) {
    throw new Error('MCP_CONFLICT')
  }
  const restricted = native
    ? {}
    : ({
        settings: { disableAllHooks: true },
        settingSources: [],
        strictMcpConfig: true,
        tools: [],
        permissionMode: 'dontAsk',
        persistSession: true,
        promptSuggestions: false
      } satisfies Options)
  if (!tools.length) {
    return restricted
  }
  const instance = await managedMcpServer(tools, async (params) => {
    const callId = params._meta?.['claudecode/toolUseId']
    if (typeof callId !== 'string' || !callId || supervisor !== managedSupervisor()) {
      throw new Error('TOOL_FORBIDDEN')
    }
    return supervisor.tool(sessionId, provider, fence, {
      threadId: provider,
      callId,
      tool: params.name,
      arguments: params.arguments ?? {}
    })
  })
  return {
    ...restricted,
    allowedTools: [
      ...(native ? (original.allowedTools ?? []) : []),
      ...tools.map((t) => `mcp__cogniton__${t.name}`)
    ],
    mcpServers: {
      ...(native ? original.mcpServers : {}),
      cogniton: { type: 'sdk', name: 'cogniton', instance }
    },
    mcpServersDelivery: 'initialize'
  } satisfies Options
}

export async function claudeDatabaseTools(
  { sessionId, provider, fence }: ClaudeManagedTurn,
  servers: Options['mcpServers']
) {
  if (servers && 'cogniton' in servers) {
    return {}
  }
  const { nativeDatabaseRead } = await import('../../../bots/managed/native-database')
  const tools = [
    ...(worldAvailable(sessionId) ? [worldTool] : []),
    ...((await databaseConfigured(sessionId)) ? [databaseTool] : [])
  ]
  const instance = await managedMcpServer(tools, async (params) => {
    const read =
      params.name === worldTool.name
        ? (await import('../../../bots/managed/native-world')).nativeWorldRead
        : nativeDatabaseRead
    return read('claude', sessionId, provider, fence, {
      threadId: provider,
      callId: params._meta?.['claudecode/toolUseId'],
      tool: params.name,
      arguments: params.arguments ?? {}
    })
  })
  return {
    allowedTools: tools.map((t) => `mcp__cogniton__${t.name}`),
    mcpServers: { ...servers, cogniton: { type: 'sdk', name: 'cogniton', instance } }
  } satisfies Options
}

export function supervisedClaudeOptions(
  sessionId: string,
  bot: string | null | undefined,
  base: ClaudeStructuredSdkOptions['extraArgs']
) {
  return {
    systemPrompt: [
      bot,
      managedSupervisor().instructions(sessionId),
      '仅能使用本轮许可的工具。签发的工具名前缀为 mcp__cogniton__。'
    ]
      .filter(Boolean)
      .join('\n\n'),
    settingSources: [],
    tools: [],
    strictMcpConfig: true,
    persistSession: true,
    permissionMode: 'dontAsk' as const,
    settings: { disableAllHooks: true },
    promptSuggestions: false,
    extraArgs: {
      ...base,
      'disable-slash-commands': null,
      'no-chrome': null
    }
  }
}

export function claudeConnectionInput(
  launch: ClaudeStructuredLaunch,
  sessionId: string,
  fence: number
) {
  return {
    pathToClaudeCodeExecutable: launch.pathToClaudeCodeExecutable,
    prefixArgs: launch.prefixArgs,
    options: launch.options,
    ...(isManagedSession(sessionId)
      ? {
          managed: {
            sessionId,
            provider: launch.providerSessionId,
            fence,
            ...(launch.accountRecipe?.route === 'system' && !launch.configuredProgram
              ? { systemHome: launch.accountRecipe.home }
              : {})
          }
        }
      : {}),
    ...(launch.database
      ? { database: { sessionId, provider: launch.providerSessionId, fence } }
      : {}),
    cwd: launch.cwd,
    env: withClaudeConfigDirEnv(launch.env, launch.claudeConfigDir),
    ...(launch.beforeSpawn ? { beforeSpawn: launch.beforeSpawn } : {}),
    ...(launch.envToDelete ? { envToDelete: launch.envToDelete } : {})
  }
}

export function supervisedClaudeSession(sessionId: string, readOnly: unknown) {
  const managed = isManagedSession(sessionId)
  if (
    managed &&
    ((ownerNative(sessionId) ? !!readOnly : readOnly !== 'reply-only') ||
      process.env.ORCA_SUPERVISED_CLAUDE !== '1')
  ) {
    throw new Error('AGENT_UNAVAILABLE')
  }
  return managed
}

export function offerDatabase(
  sessionId: string,
  basis: { readOnly?: unknown; toolFree?: boolean },
  flags: ClaudeLaunchFlags
) {
  return (
    !basis.readOnly &&
    !basis.toolFree &&
    !flags.refused.mcpConfig &&
    (worldAvailable(sessionId) || databaseConfigured(sessionId))
  )
}

export const restrictedClaudeEnv = {
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1'
}
