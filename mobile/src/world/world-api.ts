import { z } from 'zod'
import { decodePairingUrl } from '../pairing/pairing'
import type { HostProfile } from '../host-catalog/host-profile'

const origin = 'https://cogniton.shadanai.com'
const issuer = 'https://auth.service.thinkgs.cn'
const sms = issuer + '/auth/login/sms/app/'
const profileSchema = z.object({
  kind: z.literal('web'),
  uid: z.string().min(1),
  displayName: z.string().nullish(),
  nickname: z.string().nullish(),
  avatar: z.string().nullish(),
  worldEnabled: z.boolean().optional(),
  username: z.string().nullish(),
  csrfToken: z.string().min(1)
})
const devicesSchema = z.object({
  uid: z.string(),
  devices: z.array(
    z.object({
      nodeId: z.string().min(1),
      partners: z
        .array(z.object({ partner: z.string().min(1), botId: z.string().min(1) }))
        .optional(),
      name: z.string().min(1),
      displayName: z.string().optional(),
      online: z.boolean(),
      enabled: z.boolean()
    })
  )
})
export type Account = z.infer<typeof profileSchema>
export type WorldDevice = z.infer<typeof devicesSchema>['devices'][number]
export type Challenge = {
  phone: string
  csrf: string
  redirect: string
  id: string
  retryAt: number
  expiresAt: number
}
export class WorldError extends Error {}

async function request(url: string, init: RequestInit = {}, timeout = 16000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetch(url, {
      ...init,
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal
    })
    const destination = new URL(response.url)
    if (destination.origin !== origin && destination.origin !== issuer) {
      throw new WorldError('认证地址无效，请重新登录。')
    }
    return response
  } finally {
    clearTimeout(timer)
  }
}
export async function account(): Promise<Account | null> {
  const r = await request(origin + '/auth/profile')
  if (r.status === 401) {
    return null
  }
  if (!r.ok) {
    throw new WorldError('无法查询登录状态，请重试。')
  }
  return profileSchema.parse(await r.json())
}
export function smsToken(html: string) {
  const form = html.match(/<form\b[^>]*\bid="sms-form"[^>]*>[\s\S]*?<\/form>/i)?.[0]
  const token = form?.match(
    /<input\b[^>]*\bname="_csrf"[^>]*\bvalue="([a-zA-Z0-9_+=/-]{16,512})"/
  )?.[1]
  if (!token || !form?.includes('action="/auth/login/sms/app/complete"')) {
    throw new WorldError('短信登录暂不可用，请稍后重试。')
  }
  const redirect = form
    ?.match(/<input\b[^>]*\bname="redirect"[^>]*\bvalue="([^"]+)"/)?.[1]
    ?.replace(/&amp;|&#38;|&#x26;/gi, '&')
  if (
    !redirect?.startsWith('/auth/oauth/authorize?') ||
    new URL(redirect, issuer).searchParams.get('redirect_uri') !== origin + '/auth/callback'
  ) {
    throw new WorldError('认证回调无效，请重新登录。')
  }
  return { csrf: token, redirect }
}
function submit(action: 'challenges' | 'complete', csrf: string, params: Record<string, string>) {
  return request(sms + action, {
    method: 'POST',
    headers: { Origin: issuer, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, _csrf: csrf }).toString()
  })
}
export async function sendSms(phone: string): Promise<Challenge | Account> {
  if (!/^1[3-9]\d{9}$/.test(phone)) {
    throw new WorldError('请输入 11 位手机号。')
  }
  // Bootstrap the OAuth cookie and CSRF token. Only native controls collect credentials.
  const page = await request(origin + '/auth/login?phone=1&return=%2Fauth%2Fprofile')
  const target = new URL(page.url)
  if (target.origin === origin && target.pathname === '/auth/profile') {
    return profileSchema.parse(await page.json())
  }
  if (!page.ok || target.origin !== issuer || target.pathname !== '/auth/login') {
    throw new WorldError('无法启动登录，请稍后重试。')
  }
  const { csrf, redirect } = smsToken(await page.text())
  const result = await submit('challenges', csrf, { phone })
  if (result.status === 429) {
    throw new WorldError('发送过于频繁，请一分钟后重试。')
  }
  if (!result.ok || result.url !== sms + 'challenges') {
    throw new WorldError('短信发送失败，请稍后再试。')
  }
  const data = z
    .object({
      id: z.string().regex(/^[a-f0-9]{32}$/),
      retryAfter: z.number().positive(),
      expiresIn: z.number().positive()
    })
    .parse(await result.json())
  return {
    phone,
    csrf,
    redirect,
    id: data.id,
    retryAt: Date.now() + 1000 * data.retryAfter,
    expiresAt: Date.now() + 1000 * data.expiresIn
  }
}
export async function login(challenge: Challenge, code: string) {
  if (challenge.expiresAt <= Date.now()) {
    throw new WorldError('验证码已过期，请重新获取。')
  }
  const r = await submit('complete', challenge.csrf, {
    redirect: challenge.redirect,
    id: challenge.id,
    phone: challenge.phone,
    code
  })
  const target = new URL(r.url)
  if (target.searchParams.get('smsError') === 'unbound') {
    throw new WorldError('请先在电脑用微信登录智元世界，并绑定这个手机号。')
  }
  if (!r.ok || target.origin !== origin || target.pathname !== '/auth/profile') {
    throw new WorldError('登录未完成，请检查验证码或重新获取。')
  }
  return profileSchema.parse(await r.json())
}
export function api(user: Account, path: string, method = 'GET', body?: string) {
  return request(
    origin + path,
    {
      method,
      headers: {
        Origin: origin,
        'X-CSRF-Token': user.csrfToken,
        'Content-Type': 'application/json'
      },
      body
    },
    35000
  )
}
export async function logout(user: Account) {
  const r = await api(user, '/auth/logout', 'POST')
  if (!r.ok && r.status !== 401) {
    throw new WorldError('退出未完成，请重试。')
  }
}
export async function devices(user: Account) {
  const r = await api(user, '/api/orca/devices?mobile=1')
  if (!r.ok) {
    throw new WorldError('无法读取工作节点，请刷新或重新登录。')
  }
  const list = devicesSchema.parse(await r.json())
  if (list.uid !== user.uid) {
    throw new WorldError('登录账号已变化，请刷新。')
  }
  return list.devices
}
const sessionPath = '/api/orca/sessions'
const leaseSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/),
  scope: z.string().regex(/^[a-f0-9]{64}$/),
  pairing: z.string()
})
export type WorldLease = {
  nodeId: string
  uid: string
  profile: HostProfile
  release: () => Promise<void>
}
export function runtimeProfile(value: unknown, device: WorldDevice): HostProfile {
  const { id, scope, pairing } = leaseSchema.parse(value)
  const offer = decodePairingUrl(pairing)
  if (!offer || offer.scope !== 'runtime' || offer.relay) {
    throw new WorldError('工作节点返回了不兼容的连接，请更新电脑客户端。')
  }
  return {
    id: 'world-' + scope,
    name: device.displayName || device.name,
    endpoint: 'wss://cogniton.shadanai.com/ws/orca/' + id,
    deviceToken: offer.deviceToken,
    publicKeyB64: offer.publicKeyB64,
    lastConnected: Date.now(),
    directEndpointOrigin: 'manual'
  }
}
export async function lease(user: Account, device: WorldDevice): Promise<WorldLease> {
  if (!device.enabled || !device.online) {
    throw new WorldError('节点暂不可用，请刷新。')
  }
  const result = await api(user, sessionPath, 'POST', JSON.stringify({ nodeId: device.nodeId }))
  if (result.status !== 201) {
    throw new WorldError(
      result.status === 409
        ? '工作节点忙或暂不可用，请稍后重试。'
        : '连接未获批准，请刷新节点或重新登录。'
    )
  }
  const value = leaseSchema.parse(await result.json())
  const release = async () => {
    await api(user, sessionPath + '/' + value.id, 'DELETE').catch(() => undefined)
  }
  try {
    return { nodeId: device.nodeId, uid: user.uid, profile: runtimeProfile(value, device), release }
  } catch (error) {
    await release()
    throw error
  }
}

export async function renewWorldLease(old: WorldLease): Promise<WorldLease> {
  const viewer = await account()
  if (!viewer || viewer.uid !== old.uid) {
    throw new WorldError('登录状态已变化。')
  }
  const node = (await devices(viewer)).find((item) => item.nodeId === old.nodeId)
  if (!node) {
    throw new WorldError('节点已不可用。')
  }
  return lease(viewer, node)
}
