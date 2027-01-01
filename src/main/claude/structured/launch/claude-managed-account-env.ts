import { constants, type Stats } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { isRecord } from '../../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { overlayEnvironmentVariables } from '../../../../shared/shell/launch/environment-overlay'
import { CLAUDE_AUTH_ENV_VARS } from '../../../claude-accounts/runtime-auth/environment'
import { withoutRejectedClaudeApiKey } from '../../configuration/claude-rejected-api-key'
import { buildClaudeChildProcessEnv } from '../../child-process/claude-child-process-environment'
import { defaultClaudeConfigDir, withoutInheritedClaudeConfigDir } from './claude-config-dir-pin'

const credentials = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']
const routeKeys = new Set([
  ...CLAUDE_AUTH_ENV_VARS,
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_CUSTOM_HEADERS',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY'
])
const models = [
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL'
]

function privateToAccount(stat: Stats): boolean {
  return (
    process.platform === 'win32' || (stat.uid === process.getuid?.() && (stat.mode & 0o022) === 0)
  )
}

async function accountSettings(home: string) {
  const directory = await lstat(home)
  if (!directory.isDirectory() || !privateToAccount(directory)) {
    return
  }
  const file = join(home, 'settings.json')
  const entry = await lstat(file)
  if (!entry.isFile() || !privateToAccount(entry) || entry.size > 1024 * 1024) {
    return
  }
  const flags =
    process.platform === 'win32'
      ? constants.O_RDONLY
      : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  const handle = await open(file, flags)
  try {
    const stat = await handle.stat()
    if (
      !stat.isFile() ||
      stat.dev !== entry.dev ||
      stat.ino !== entry.ino ||
      stat.size !== entry.size ||
      !privateToAccount(stat)
    ) {
      return
    }
    const bytes = Buffer.alloc(stat.size + 1)
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
    if (bytesRead !== stat.size) {
      return
    }
    const settings: unknown = JSON.parse(bytes.toString('utf8', 0, bytesRead))
    return isRecord(settings) && isRecord(settings.env) ? settings.env : undefined
  } finally {
    await handle.close()
  }
}

function endpointAllowed(value: string): boolean {
  const url = URL.parse(value)
  return (
    !!url &&
    !url.username &&
    !url.password &&
    !url.hash &&
    !url.search &&
    (url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
  )
}

function plain(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 8192 &&
    !/[\s\p{Cc}]/u.test(value) &&
    !value.includes('${')
  )
}

// The managed CLI cannot enable user settings wholesale. Keep one account's route and key together.
export async function managedClaudeAccountEnv(
  env: Record<string, string>,
  home: string | undefined,
  excluded: readonly string[] = []
): Promise<Record<string, string>> {
  if (!home || !isAbsolute(home) || resolve(defaultClaudeConfigDir(env)) !== resolve(home)) {
    return env
  }
  const existing = new Set([...Object.keys(env), ...excluded].map((k) => k.toUpperCase()))
  if ([...existing].some((k) => routeKeys.has(k))) {
    return env
  }
  const source = await accountSettings(home).catch(() => undefined)
  if (
    !source ||
    Object.keys(source).some(
      (k) =>
        routeKeys.has(k.toUpperCase()) && !(credentials.includes(k) || k === 'ANTHROPIC_BASE_URL')
    )
  ) {
    return env
  }
  // Local Magpie sets a fixed bearer marker and can leave a previous provider's API key behind.
  const localMagpie =
    source.ANTHROPIC_AUTH_TOKEN === 'magpie' &&
    (source.ANTHROPIC_BASE_URL === 'http://127.0.0.1:3425' ||
      source.ANTHROPIC_BASE_URL === 'http://127.0.0.1:3425/')
  const active = credentials.filter(
    (k) => Object.hasOwn(source, k) && !(localMagpie && k === 'ANTHROPIC_API_KEY')
  )
  if (active.length !== 1) {
    return env
  }
  const key = active[0]
  const value = source[key]
  if (!plain(value)) {
    return env
  }
  const provider: Record<string, string> = { [key]: value }
  if (Object.hasOwn(source, 'ANTHROPIC_BASE_URL')) {
    const endpoint = source.ANTHROPIC_BASE_URL
    if (key === 'CLAUDE_CODE_OAUTH_TOKEN' || !plain(endpoint) || !endpointAllowed(endpoint)) {
      return env
    }
    provider.ANTHROPIC_BASE_URL = endpoint
  }
  for (const name of models) {
    const model = source[name]
    if (!existing.has(name) && plain(model) && model.length <= 256) {
      provider[name] = model
    }
  }
  return overlayEnvironmentVariables(env, provider, process.platform)
}

// GLM receives every MCP schema up front unless Claude Code enables its native ToolSearch.
export async function claudeToolSearchEnv(
  env: Record<string, string>,
  selected?: string,
  excluded: readonly string[] = []
) {
  if (
    env.ENABLE_TOOL_SEARCH !== undefined ||
    process.env.ENABLE_TOOL_SEARCH !== undefined ||
    excluded.includes('ENABLE_TOOL_SEARCH')
  ) {
    return env
  }
  const home = defaultClaudeConfigDir(env)
  if (!isAbsolute(home)) {
    return env
  }
  const account = await accountSettings(home).catch(() => undefined)
  const model = selected ?? env.ANTHROPIC_MODEL ?? account?.ANTHROPIC_MODEL
  if (
    account?.ENABLE_TOOL_SEARCH !== undefined ||
    typeof model !== 'string' ||
    !/^(?:[a-z0-9_.-]+[/:])?glm-5(?:[.-]|$)/i.test(model)
  ) {
    return env
  }
  return { ...env, ENABLE_TOOL_SEARCH: 'true' }
}

export async function claudeConnectionEnv(launch: {
  env?: Record<string, string>
  envToDelete?: readonly string[]
  managed?: { systemHome?: string }
}) {
  // Always supply scrubbed env to prevent ambient auth leaks; only launch.env may pin CLAUDE_CONFIG_DIR.
  const inheritedEnv = withoutInheritedClaudeConfigDir(process.env)
  const configured = buildClaudeChildProcessEnv(launch.env, {
    inheritedEnv,
    envToDelete: launch.envToDelete
  })
  const candidate = launch.managed?.systemHome
    ? await managedClaudeAccountEnv(configured, launch.managed.systemHome, launch.envToDelete)
    : configured
  const apiKey = candidate.ANTHROPIC_API_KEY
  const checked = await withoutRejectedClaudeApiKey(candidate)
  // Discard the entire settings route if Claude rejected its key.
  return candidate !== configured && apiKey && !checked.ANTHROPIC_API_KEY ? configured : checked
}
