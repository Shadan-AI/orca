import { gatewayCodexCatalog } from './gateway-codex-catalog'
import { createHash, randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { get } from 'node:http'
import { isIPv4 } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isManagedSession } from '../../../shared/bots/managed-session-identity'
import type { ManagedBindingStore } from './managed-binding-store'
import type { ManagedCheck } from './managed-bot-host'

export const gatewayAgents = ['codex', 'claude'] as const
export type GatewayAgent = (typeof gatewayAgents)[number]
export type GatewayAccess = {
  agent: GatewayAgent
  gateway: string
  issuerFile?: string
  catalogFile?: string
  provider: string
  key: string
  keyId: string
  model: string
  models: string[]
}
type Address = {
  hostId: string
  store: Pick<ManagedBindingStore, 'lookup'>
  check: ManagedCheck
}
type Pin = Pick<GatewayAccess, 'keyId' | 'agent' | 'models'>

// Keep the scoped credential out of the pane's launch metadata and account recovery.
const panes = new Map<string, symbol>()
export const gatewayPane = (paneKey: string) => panes.has(paneKey)
export function trackGatewayPane(paneKey: string) {
  const token = Symbol()
  panes.set(paneKey, token)
  return () => {
    if (panes.get(paneKey) === token) {
      panes.delete(paneKey)
    }
  }
}

let supervisor: Address | undefined
const pins = new Map<string, Pin>()
export const gatewaySupervised = (): boolean => !!supervisor
export const gatewayActive = (sessionId: string): boolean => pins.has(sessionId)
export const gatewayKeyId = (sessionId: string): string | undefined => pins.get(sessionId)?.keyId

export function superviseModelGateway(next: Address): () => void {
  if (supervisor) {
    throw new Error('Gateway already supervised')
  }
  supervisor = next
  return () => {
    if (supervisor === next) {
      supervisor = undefined
      pins.clear()
      panes.clear()
    }
  }
}

const refusals: Record<string, string> = {
  GATEWAY_LAN_UNREACHABLE: '执行设备无法访问组织模型网关，请检查内网或 VPN 连接和模型授权。',
  GATEWAY_LAUNCH: '模型网关只支持直接启动 Codex 和 Claude Code。请检查自定义命令和提供商参数。',
  GATEWAY_RESTRICTIONS: '网关凭据或模型权限已变化。请在 AI 提供商账户中核对授权。',
  GATEWAY_REVOCATION_PENDING: '正在撤销原网关授权。请稍后重新连接。',
  GATEWAY_UNAVAILABLE: '无法核验模型网关授权。请检查网络和 AI 提供商账户。',
  GATEWAY_REVOKED: '模型网关授权已撤销。请在 AI 提供商账户中检查授权。',
  GATEWAY_BUDGET_EXHAUSTED: '模型网关额度已用尽。请检查预算和组织授权。',
  GATEWAY_RESTART: '模型网关配置已变更。请重新连接当前会话后再发送。',
  GATEWAY_MODELS: '当前模型没有网关授权。请在 AI 提供商账户中核对可用模型。',
  GATEWAY_ISOLATION_REQUIRED: '共享伙伴需要独立的执行身份和组织授权。',
  GATEWAY_PUBLIC_ONLY: '这台设备仅供获准的组织公共伙伴使用。',
  GATEWAY_MULTIPLE_ORGS: '无法确定唯一的组织，已暂停使用模型网关。'
}
export function gatewayRefusal(text: string | undefined) {
  return !!text && Object.values(refusals).includes(text)
}
export function refuseGateway(code?: unknown): never {
  const message = typeof code === 'string' && Object.hasOwn(refusals, code) ? refusals[code] : null
  throw new Error(message ?? refusals.GATEWAY_UNAVAILABLE)
}

export function gatewayAgent(agent: unknown): agent is GatewayAgent {
  return gatewayAgents.some((id) => id === agent)
}

function gatewayRecord(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === 'object' && !Array.isArray(input)
}

function validModels(models: unknown): models is string[] {
  return (
    Array.isArray(models) &&
    models.length > 0 &&
    models.length <= 100 &&
    models.every((m) => typeof m === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,126}$/.test(m))
  )
}

export function verifiedAccess(data: unknown, agent: GatewayAgent): GatewayAccess {
  if (
    !gatewayRecord(data) ||
    data.agent !== agent ||
    !validModels(data.models) ||
    typeof data.model !== 'string' ||
    !data.models.includes(data.model) ||
    typeof data.keyId !== 'string' ||
    !/^[a-z0-9_.-]{1,160}$/i.test(data.keyId) ||
    typeof data.key !== 'string' ||
    !/^sk-magpie-key-[a-z0-9_.~-]{16,256}$/i.test(data.key) ||
    typeof data.provider !== 'string' ||
    !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(data.provider) ||
    typeof data.gateway !== 'string' ||
    !URL.canParse(data.gateway)
  ) {
    return refuseGateway()
  }
  const url = new URL(data.gateway)
  const lan =
    url.protocol === 'http:' &&
    (data.source === 'organization' || data.source === 'public') &&
    isIPv4(url.hostname) &&
    /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(url.hostname)
  if (url.origin !== data.gateway || url.port === '0' || (url.protocol !== 'https:' && !lan)) {
    return refuseGateway()
  }
  const { gateway, provider, key, keyId, model, models } = data
  return { agent, gateway, provider, key, keyId, model, models }
}

// Probe from the execution host, without proxying, following redirects or sending a prompt.
async function checkLanGateway(access: GatewayAccess) {
  const ready = await new Promise<boolean>((resolve) => {
    const req = get(
      `${access.gateway}/v1/models`,
      {
        agent: false,
        signal: AbortSignal.timeout(5000),
        headers: { authorization: `Bearer ${access.key}` }
      },
      (res) => {
        resolve(res.statusCode === 200)
        res.destroy()
      }
    )
    req.on('error', () => resolve(false))
  })
  if (!ready) {
    return refuseGateway('GATEWAY_LAN_UNREACHABLE')
  }
}

async function decide(
  address: Address,
  phase: 'catalog' | 'launch' | 'turn',
  agent: GatewayAgent,
  sessionId: string,
  model?: string
) {
  const { hostId, store, check } = address
  const binding = isManagedSession(sessionId) ? store.lookup(sessionId) : undefined
  if (binding && (binding.agent !== agent || binding.hostId !== hostId)) {
    return refuseGateway()
  }
  const result = await check({
    action: 'gateway',
    phase,
    hostId,
    agent,
    sessionId,
    ...(binding
      ? { bindingId: binding.bindingId, scope: binding.scope, botId: binding.botId }
      : {}),
    ...(model ? { model } : {}),
    ...(phase === 'turn' ? { keyId: gatewayKeyId(sessionId) } : {})
  })
  const value = gatewayRecord(result.result) ? result.result : undefined
  if (!result.allowed || supervisor !== address) {
    return refuseGateway(value?.code)
  }
  if (phase === 'turn' || value?.mode === 'direct') {
    return null
  }
  if (value?.mode !== 'magpie') {
    return refuseGateway()
  }
  return value
}

export async function bindGatewaySetup(
  agent: string,
  sessionId: string,
  modelKey: string,
  model?: string
) {
  const address = supervisor
  if (!address || isManagedSession(sessionId)) {
    return refuseGateway()
  }
  const result = await address.check({
    action: 'gateway',
    phase: 'setup',
    hostId: address.hostId,
    sessionId,
    agent,
    modelKey,
    model
  })
  if (!result.allowed || supervisor !== address) {
    return refuseGateway('GATEWAY_REVOKED')
  }
}

export async function gatewayCatalog(agent: string, sessionId = 'catalog') {
  if (!supervisor || !gatewayAgent(agent)) {
    return null
  }
  const value = await decide(supervisor, 'catalog', agent, sessionId)
  if (!value) {
    return null
  }
  if (!validModels(value.models)) {
    return refuseGateway()
  }
  return value.models.map((id): { id: string; efforts: string[] } => ({ id, efforts: [] }))
}

export async function gatewayListing(agent: string, sessionId?: string) {
  const catalog = await gatewayCatalog(agent, sessionId)
  if (!catalog) {
    return null
  }
  return {
    origin: 'probe' as const,
    fetchedAt: Date.now(),
    listingNamesConfiguredModel: true,
    defaultHoldsInEveryWorkspace: true as const,
    models: catalog.map(({ id }, i) => ({ id, label: id, isDefault: i === 0, efforts: [] }))
  }
}

export async function gatewayLaunch(
  agent: string,
  sessionId?: string,
  model?: string,
  personalOnly = false
) {
  if (!supervisor || !gatewayAgent(agent)) {
    return null
  }
  const current = supervisor
  const result = await decide(current, 'launch', agent, sessionId ?? randomUUID(), model)
  if (result && personalOnly && (result.source !== 'personal' || result.fallback)) {
    return refuseGateway('GATEWAY_RESTRICTIONS')
  }
  const access = result ? verifiedAccess(result, agent) : null
  if (model && access && access.model !== model) {
    return refuseGateway('GATEWAY_MODELS')
  }
  if (access) {
    if (access.gateway.startsWith('http://')) {
      await checkLanGateway(access)
    } else {
      // Trust files are chosen locally, never by a path supplied over IPC.
      const name = createHash('sha256').update(access.gateway).digest('hex')
      const issuer = join(homedir(), '.cogniton', 'gateway', `${name}.pem`)
      const file = await stat(issuer).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') {
          return refuseGateway()
        }
        return null
      })
      if (file?.isFile()) {
        access.issuerFile = issuer
      }
    }
    if (agent === 'codex') {
      const catalog = await gatewayCodexCatalog(access.models, access.model)
      if (catalog) {
        access.catalogFile = catalog
      }
    }
    if (current !== supervisor) {
      return refuseGateway()
    }
  }
  return access
}

// Commit only after the launch is admitted. Never retain the key itself in session state.
export function pinGateway(sessionId: string, access: GatewayAccess | null) {
  if (access) {
    if (!supervisor) {
      return refuseGateway()
    }
    const { agent, keyId, models } = access
    pins.set(sessionId, { agent, keyId, models })
  } else {
    pins.delete(sessionId)
  }
}

export async function authorizeGatewayTurn(sessionId: string, agent: string, model?: string) {
  if (!supervisor || !gatewayAgent(agent)) {
    return
  }
  const pin = pins.get(sessionId)
  if (pin && (pin.agent !== agent || (model && !pin.models.includes(model)))) {
    return refuseGateway('GATEWAY_MODELS')
  }
  await decide(supervisor, 'turn', agent, sessionId, model)
}
