import { hostRepoCatalogSnapshotRead } from '../host-screen/host-screen-operations'
import {
  hostStatusProbe,
  readProbedHostStatus
} from '../transport/connection/host-status-probe-operations'
import type { RpcClientContextValue } from '../transport/connection/rpc-client-context-contract'
import { lease, WorldError, type Account, type WorldDevice } from './world-api'
import { registerWorldHost, removeWorldHost, worldHost, worldProfiles } from './world-host'

export async function disconnectWorld(ctx: RpcClientContextValue) {
  await Promise.all(
    worldProfiles().map(async (host) => {
      ctx.forgetHostClient(host.id)
      await removeWorldHost(host.id)
    })
  )
}

export async function openWorldHost(
  ctx: RpcClientContextValue,
  user: Account,
  device: WorldDevice,
  signal: AbortSignal
) {
  const value = await lease(user, device)
  const { profile } = value
  const id = profile.id
  const holder = {}
  let registered = false
  let acquired = false
  const check = () => {
    if (signal.aborted) {
      throw new WorldError('连接已取消。')
    }
  }
  try {
    check()
    if (worldHost(id)) {
      ctx.forgetHostClient(id)
      await removeWorldHost(id)
      check()
    }
    registerWorldHost(value)
    registered = true
    const immediate = ctx.acquire(id, holder, profile)
    acquired = true
    const client =
      immediate ??
      (await new Promise<NonNullable<ReturnType<RpcClientContextValue['acquire']>>>(
        (resolve, reject) => {
          const stop = () => {
            clearTimeout(timer)
            unsub()
            signal.removeEventListener('abort', cancel)
          }
          const cancel = () => {
            stop()
            reject(new WorldError('连接超时，请重试。'))
          }
          const timer = setTimeout(cancel, 18000)
          const ready = () => {
            const found = ctx.getAllClients().find((entry) => entry.hostId === id)
            if (found) {
              stop()
              resolve(found.client)
            }
          }
          const unsub = ctx.subscribeHostState(id, ready)
          signal.addEventListener('abort', cancel)
          ready()
        }
      ))
    check()
    const options = { timeoutMs: 18000, budgetSpansConnect: true, signal }
    const status = readProbedHostStatus(
      await hostStatusProbe.request(client, undefined, options)
    )?.status
    if (status?.deviceScope !== 'runtime' || status.agentSessionsHidden === true) {
      throw new WorldError('当前节点无法提供聊天，请检查电脑客户端版本。')
    }
    check()
    const catalog = hostRepoCatalogSnapshotRead.interpret(
      await hostRepoCatalogSnapshotRead.request(client, { afterSnapshotId: null }, options)
    )
    if (!catalog.accepted) {
      throw new WorldError('无法读取项目列表，请重新连接。')
    }
    check()
    return id
  } catch (error) {
    if (registered && worldHost(id) === profile) {
      ctx.forgetHostClient(id)
      await removeWorldHost(id)
    } else {
      await value.release()
    }
    throw error
  } finally {
    if (acquired) {
      ctx.release(id, holder)
    }
  }
}
