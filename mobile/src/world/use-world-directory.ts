import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'
import { loadHostCatalog } from '../host-catalog/host-store'
import type { MobileHomeData } from '../home/use-mobile-home-data'
import { useRpcClientContext } from '../transport/connection/client-context'
import { account, devices, logout, type Account, type WorldDevice } from './world-api'
import { readHistory, type Observation } from './world-history'
import { nodeProfile, removeWorldHost, worldExpired, worldNode, worldProfiles } from './world-host'
import { openWorldHost, disconnectWorld } from './open-world-host'

export type WorldDirectory = ReturnType<typeof useWorldDirectory>

export function useWorldDirectory(data: MobileHomeData, focused: boolean) {
  const ctx = useRpcClientContext()
  const [user, setUser] = useState<Account | null>(null)
  const [nodes, setNodes] = useState<WorldDevice[]>([])
  const [history, setHistory] = useState<Observation[]>([])
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [paused, setPaused] = useState<Set<string>>(new Set())
  const active = useRef<AbortController | null>(null)
  const owner = useRef<string | undefined>(undefined)
  const { setHostCatalog } = data
  const states = useRef(data.hostStates)
  useEffect(() => {
    states.current = data.hostStates
  }, [data.hostStates])
  const refresh = useCallback(
    async (override?: Set<string>) => {
      if (active.current || Platform.OS === 'web') {
        return
      }
      const control = new AbortController()
      const signal = control.signal
      active.current = control
      setBusy(true)
      setError(false)
      try {
        const who = await account()
        if (signal.aborted) {
          return
        }
        if ((owner.current && owner.current !== who?.uid) || worldExpired(who?.uid)) {
          setUser(null)
          setNodes([])
          setHistory([])
          setPaused(new Set())
          override = new Set()
          const releasing = disconnectWorld(ctx)
          await Promise.all([
            releasing,
            loadHostCatalog().then((catalog) => {
              if (!signal.aborted) {
                setHostCatalog(catalog)
              }
            })
          ])
          if (signal.aborted) {
            return
          }
        }
        if (signal.aborted) {
          return
        }
        owner.current = who?.uid
        setUser(who)
        if (!who) {
          return
        }
        const list = await devices(who)
        if (signal.aborted) {
          return
        }
        setNodes(list)
        const allowed = new Set(list.map((n) => n.nodeId))
        setHistory((prev) => prev.filter((row) => allowed.has(row.nodeId)))
        // A desktop restart invalidates its short-lived lease. Reacquire the same
        // node after a failed connection, never move a session to another host.
        const removed: Promise<void>[] = []
        for (const host of worldProfiles()) {
          const nodeId = worldNode(host.id)
          const state = states.current[host.id]
          if (
            !nodeId ||
            !allowed.has(nodeId) ||
            state === 'auth-failed' ||
            state === 'disconnected'
          ) {
            ctx.forgetHostClient(host.id)
            removed.push(removeWorldHost(host.id))
          }
        }
        const reload = async () => {
          const catalog = await loadHostCatalog()
          if (!signal.aborted) {
            setHostCatalog(catalog)
          }
        }
        await Promise.all([reload(), ...removed])
        if (signal.aborted) {
          return
        }
        const records: Observation[] = []
        const historyRead = readHistory(who, allowed, signal, (page) => {
          if (signal.aborted) {
            return
          }
          records.push(...page)
        })
          .then(() => {
            if (!signal.aborted) {
              setHistory(records)
            }
          })
          .catch(() => {
            if (!signal.aborted) {
              setHistory(records)
              setError(true)
            }
          })
        const queue = list.filter(
          (node) =>
            node.enabled &&
            node.online &&
            !(override ?? paused).has(node.nodeId) &&
            !nodeProfile(node.nodeId)
        )
        const connect = async () => {
          while (!signal.aborted) {
            const node = queue.shift()
            if (!node) {
              return
            }
            try {
              await openWorldHost(ctx, who, node, signal)
              await reload()
            } catch {
              if (!signal.aborted) {
                setError(true)
              }
            }
          }
        }
        await Promise.all([connect(), connect(), historyRead])
      } catch {
        if (!signal.aborted) {
          setError(true)
        }
      } finally {
        if (active.current === control) {
          active.current = null
          setBusy(false)
        }
      }
    },
    [ctx, paused, setHostCatalog]
  )
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    []
  )
  useEffect(() => {
    if (!focused) {
      return
    }
    void refresh()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh()
      }
    })
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void refresh()
      }
    }, 120000)
    return () => {
      subscription.remove()
      clearInterval(timer)
    }
  }, [refresh, focused])
  async function toggle(node: WorldDevice) {
    if (active.current) {
      return
    }
    const lock = new AbortController()
    active.current = lock
    setBusy(true)
    try {
      const profile = nodeProfile(node.nodeId)
      const next = new Set(paused)
      if (profile) {
        next.add(node.nodeId)
        ctx.forgetHostClient(profile.id)
        const released = removeWorldHost(profile.id)
        setHostCatalog(await loadHostCatalog())
        await released
      } else {
        next.delete(node.nodeId)
      }
      if (!lock.signal.aborted) {
        setPaused(next)
      }
    } catch {
      if (!lock.signal.aborted) {
        setError(true)
      }
    } finally {
      if (active.current === lock) {
        active.current = null
        setBusy(false)
      }
    }
  }
  async function signOut() {
    if (!user) {
      return
    }
    active.current?.abort()
    const lock = new AbortController()
    active.current = lock
    setBusy(true)
    try {
      await logout(user)
      setUser(null)
      setNodes([])
      setHistory([])
      owner.current = undefined
      setPaused(new Set())
      const releasing = disconnectWorld(ctx)
      setHostCatalog(await loadHostCatalog())
      await releasing
    } finally {
      if (active.current === lock) {
        active.current = null
        setBusy(false)
      }
    }
  }
  return { user, nodes, history, busy, error, refresh, toggle, signOut }
}
