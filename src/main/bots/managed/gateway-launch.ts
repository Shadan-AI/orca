import { isCodexIdentitySetting } from '../../../shared/shell/launch/agents/codex-shell-function'
import { modelArgument, terminalModel } from './terminal-model-argument'
import {
  gatewayAgent,
  gatewayCatalog,
  gatewayLaunch,
  pinGateway,
  refuseGateway,
  type GatewayAccess
} from './model-gateway'
import { claudeToolSearchEnv } from '../../claude/structured/launch/claude-managed-account-env'
import { parseTomlKeyPath } from '../../codex/configuration/toml/config-toml-key-path'
import {
  quoteStartupArg,
  tokenizeStartupCommand,
  type AgentStartupShell
} from '../../../shared/agent-launch/startup/tui-agent-startup-shell'

const codexSecrets = [
  'OPENAI_API_KEY',
  'OPENAI_AUTH_TOKEN',
  'OPENAI_API_BASE',
  'CODEX_OSS_BASE_URL',
  'CODEX_OSS_PORT',
  'OPENAI_BASE_URL',
  'CODEX_API_KEY',
  'CODEX_ACCESS_TOKEN',
  'OPENAI_ORG_ID',
  'OPENAI_PROJECT_ID'
]
const claudeSecrets = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_FOUNDRY_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR',
  'CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL'
]

type Environment = { env: Record<string, string>; envToDelete?: string[] }

function environment(launch: Environment, access: GatewayAccess) {
  const { agent, gateway, key, model } = access
  const clean = [...codexSecrets, ...claudeSecrets, 'MAGPIE_ADMIN_KEY', 'MAGPIE_KEY']
  const patch: Record<string, string> = { MAGPIE_KEY: key }
  if (gateway.startsWith('http://')) {
    const previous =
      launch.env.no_proxy ?? launch.env.NO_PROXY ?? process.env.no_proxy ?? process.env.NO_PROXY
    const bypass = [previous, new URL(gateway).hostname].filter(Boolean).join(',')
    patch.NO_PROXY = bypass
    patch.no_proxy = bypass
  }
  if (agent === 'claude') {
    Object.assign(patch, {
      // Keep Claude's user/project settings from replacing the gateway or adding credentials.
      CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: '1',
      ANTHROPIC_BASE_URL: gateway,
      ANTHROPIC_AUTH_TOKEN: key,
      ANTHROPIC_MODEL: model,
      ANTHROPIC_SMALL_FAST_MODEL: model,
      ANTHROPIC_DEFAULT_FABLE_MODEL: model,
      ANTHROPIC_DEFAULT_OPUS_MODEL: model,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
      ANTHROPIC_DEFAULT_SONNET_MODEL: model,
      CLAUDE_CODE_SUBAGENT_MODEL: model,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
    })
  }
  if (access.issuerFile) {
    patch[agent === 'claude' ? 'NODE_EXTRA_CA_CERTS' : 'CODEX_CA_CERTIFICATE'] = access.issuerFile
  }
  const env = { ...launch.env }
  const envToDelete = new Set([...(launch.envToDelete ?? []), ...clean])
  for (const name of Object.keys(env)) {
    const normalized = name.toUpperCase()
    if (clean.includes(normalized) || normalized in patch) {
      delete env[name]
      envToDelete.add(name)
    }
  }
  return {
    env: { ...env, ...patch },
    envToDelete: [...envToDelete].filter((name) => !Object.hasOwn(patch, name.toUpperCase()))
  }
}

export function codexGatewayArgs(access: GatewayAccess) {
  const provider = {
    name: 'magpie',
    base_url: `${access.gateway}/v1`,
    wire_api: 'responses',
    env_key: 'MAGPIE_KEY',
    requires_openai_auth: false
  }
  const overrides = [
    ...(access.catalogFile ? [`model_catalog_json=${JSON.stringify(access.catalogFile)}`] : []),
    'model_provider="magpie"',
    `model=${JSON.stringify(access.model)}`,
    ...Object.entries(provider).map(
      ([key, value]) => `model_providers.magpie.${key}=${JSON.stringify(value)}`
    ),
    'model_providers.magpie.http_headers.x-openai-actor-authorization="magpie"',
    // Apply Codex's built-in secret filter without replacing any user-defined filters.
    'shell_environment_policy.ignore_default_excludes=false'
  ]
  return overrides.flatMap((value) => ['-c', value])
}

// Preserve Orca's own hooks, permissions and MCP arguments. Refuse an alternate
// endpoint or credential source, including compact -c and --config= spellings.
function checkGatewayArgs(args: string[], access: GatewayAccess) {
  const unavailable = () => refuseGateway('GATEWAY_LAUNCH')
  const codex = access.agent === 'codex'
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!
    if (
      /^--(?:settings|profile|remote|remote-auth-token-env|oss|local-provider|fallback-model)(?:=|$)/.test(
        arg
      ) ||
      (codex && arg.startsWith('-p'))
    ) {
      return unavailable()
    }
    const model = modelArgument(arg, codex)
    if (model !== undefined) {
      const value = model ?? args[++index]
      if (!value || !access.models.includes(value) || (codex && value !== access.model)) {
        return refuseGateway('GATEWAY_MODELS')
      }
    }
    if (codex && (/^--config(?:=|$)/.test(arg) || arg.startsWith('-c'))) {
      const value = arg.replace(/^(?:--config|-c)=?/, '') || args[++index]
      if (value && isCodexIdentitySetting(value)) {
        continue
      }
      const root = value && parseTomlKeyPath(value)?.segments[0]
      if (
        !root ||
        [
          'model',
          'model_provider',
          'model_catalog_json',
          'model_providers',
          'openai_base_url',
          'profile',
          'profiles',
          'shell_environment_policy'
        ].includes(root)
      ) {
        return unavailable()
      }
    }
  }
}

export function gatewayCliPatch(access: GatewayAccess, args: string[]) {
  checkGatewayArgs(args, access)
  return {
    ...environment({ env: {} }, access),
    args: access.agent === 'codex' ? codexGatewayArgs(access) : []
  }
}

export function withGatewayChild<L extends Environment>(launch: L, access: GatewayAccess): L {
  if (
    ('customCommand' in launch && launch.customCommand) ||
    ('configuredProgram' in launch && launch.configuredProgram)
  ) {
    return refuseGateway('GATEWAY_LAUNCH')
  }
  const child = environment(launch, access)
  if (
    access.agent === 'codex' &&
    'args' in launch &&
    Array.isArray(launch.args) &&
    launch.args.at(-1) === 'app-server'
  ) {
    checkGatewayArgs(launch.args, access)
    return {
      ...launch,
      ...child,
      customCommand: true,
      appBoundGrants: true,
      args: [...launch.args.slice(0, -1), ...codexGatewayArgs(access), 'app-server'],
      model: access.model
    }
  }
  if (
    access.agent === 'claude' &&
    'options' in launch &&
    launch.options &&
    typeof launch.options === 'object'
  ) {
    return {
      ...launch,
      ...child,
      appBoundGrants: true,
      options: { ...launch.options, model: access.model }
    }
  }
  return refuseGateway('GATEWAY_LAUNCH')
}

export async function prepareGatewayChat<L extends Environment>(
  launch: L,
  agent: string,
  sessionId: string,
  model: string | undefined,
  admit: (usingGateway: boolean) => Promise<void>
): Promise<L> {
  const access = await gatewayLaunch(agent, sessionId, model)
  const prepared = access ? withGatewayChild(launch, access) : launch
  const env =
    agent === 'claude'
      ? await claudeToolSearchEnv(prepared.env, access?.model ?? model, prepared.envToDelete)
      : prepared.env
  await admit(!!access)
  pinGateway(sessionId, access)
  return env === prepared.env ? prepared : { ...prepared, env }
}

export function terminalExecutable(command: string, shell: AgentStartupShell, agent: string) {
  const parsed = tokenizeStartupCommand(command, shell)
  if (!parsed.ok) {
    return refuseGateway('GATEWAY_LAUNCH')
  }
  const { tokens, spans } = parsed
  const index = shell === 'powershell' && tokens[0] === '&' ? 1 : 0
  const bin = tokens[index]
    ?.split(/[\\/]/)
    .at(-1)
    ?.replace(/\.(exe|cmd)$/i, '')
    .toLowerCase()
  if (
    bin !== agent ||
    !spans[index] ||
    spans.slice(index).some((s) => s.divergesFromShell || s.unquotedShellSyntax) ||
    tokens.slice(index).some((s) => /^[|;&]+/.test(s))
  ) {
    return refuseGateway('GATEWAY_LAUNCH')
  }
  return { program: tokens[index], span: spans[index], args: tokens.slice(index + 1) }
}

export function gatewayTerminalCommand(
  command: string,
  shell: AgentStartupShell,
  access: GatewayAccess
) {
  const { span, args } = terminalExecutable(command, shell, access.agent)
  checkGatewayArgs(args, access)
  const end = span.end
  if (access.agent === 'claude') {
    return command
  }
  const extra = codexGatewayArgs(access)
    .map((arg) => quoteStartupArg(arg, shell))
    .join(' ')
  return `${command.slice(0, end)} ${extra}${command.slice(end)}`
}

export async function prepareGatewayTerminal<
  L extends {
    launchAgent?: string
    command?: string
    env?: Record<string, string>
    envToDelete?: string[]
  }
>(launch: L, shell: AgentStartupShell, remote: boolean, shared = false): Promise<L> {
  if (!gatewayAgent(launch.launchAgent)) {
    return launch
  }
  if (remote || shared) {
    if (await gatewayCatalog(launch.launchAgent)) {
      if (shared) {
        throw new Error('共享终端无法使用个人模型网关。请改用独立执行身份。')
      }
      throw new Error('请在实际运行 Agent 的设备上连接智元世界后再启动。')
    }
    return launch
  }
  const parsed =
    launch.launchAgent === 'codex' && launch.command
      ? tokenizeStartupCommand(launch.command, shell)
      : undefined
  const model = parsed?.ok ? terminalModel(parsed.tokens.slice(1), launch.launchAgent) : undefined
  const access = await gatewayLaunch(launch.launchAgent, undefined, model)
  if (!access) {
    return launch
  }
  if (!launch.command) {
    throw new Error('此终端没有可用的 Agent 启动命令。')
  }
  return {
    ...launch,
    ...environment({ env: launch.env ?? {}, envToDelete: launch.envToDelete }, access),
    command: gatewayTerminalCommand(launch.command, shell, access)
  }
}
