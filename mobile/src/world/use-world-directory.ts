import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'
import { loadHostCatalog } from '../host-catalog/host-store'
import type { MobileHomeData } from '../home/use-mobile-home-data'
import { useRpcClientContext } from '../transport/connection/client-context'
import { account, devices, logout, type Account, type WorldDevice } from './world-api'
import { historyPages, type Observation } from './world-history'
import { nodeProfile, removeWorldHost, worldExpired, worldNode, worldProfiles } from './world-host'
import { openWorldHost, disconnectWorld } from './open-world-host'

export type WorldDirectory = ReturnType<typeof useWorldDirectory>

export function useWorldDirectory(data: MobileHomeData, focused: boolean) {
  const ctx = useRpcClientContext()
  const [user, setUser] = useState<Account | null>(null)
  const [nodes, setNodes] = useState<WorldDevice[]>([])
  const [history, setHistory] = useState<Observation[]>([])
  const cursor = useRef<Awaited<ReturnType<typeof historyPages>> | undefined>(undefined)
  const historyControl = useRef<AbortController | undefined>(undefined)
  const depth = useRef(1)
  const lastLoad = useRef(0)
  const [more, setMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const stopHistory = useCallback(() => {
    historyControl.current?.abort()
    historyControl.current = undefined
    cursor.current = undefined
    setMore(false)
    setLoadingMore(false)
    lastLoad.current = 0
  }, [])
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [paused, setPaused] = useState<Set<string>>(new Set())
  const active = useRef<AbortController | null>(null)
  const owner = useRef<string | undefined>(undefined)
  const { setHostCatalog } = data
  const loadMore = useCallback(async () => {
    const pages = cursor.current
    if (active.current || !pages?.more || Date.now() - lastLoad.current < 500) {
      return
    }
    lastLoad.current = Date.now()
    setLoadingMore(true)
    try {
      const page = await pages.next()
      if (!page || cursor.current !== pages) {
        return
      }
      depth.current += 1
      setHistory((prev) => prev.concat(page.rows))
      if (page.failed) {
        setError(true)
      }
      setMore(pages.more)
    } finally {
      if (cursor.current === pages) {
        setLoadingMore(false)
      }
    }
  }, [])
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
          stopHistory()
          depth.current = 1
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
        // Only revoke hosts that lost access. The logical client handles
        // transport failures even while Home is covered by a conversation.
        const removed: Promise<void>[] = []
        for (const host of worldProfiles()) {
          const nodeId = worldNode(host.id)
          if (!nodeId || !allowed.has(nodeId)) {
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
        stopHistory()
        historyControl.current = control
        const historyRead = historyPages(who, allowed, signal)
          .then(async (pages) => {
            const records: Observation[] = []
            let failed = false
            for (let i = 0; i < depth.current && pages.more; i++) {
              const part = await pages.next()
              if (!part || signal.aborted) {
                return
              }
              records.push(...part.rows)
              failed ||= part.failed
            }
            if (signal.aborted) {
              return
            }
            cursor.current = pages
            setMore(pages.more)
            setHistory(records)
            if (failed) {
              setError(true)
            }
          })
          .catch(() => {
            if (!signal.aborted) {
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
    [ctx, paused, setHostCatalog, stopHistory]
  )
  useEffect(
    () => () => {
      active.current?.abort()
      historyControl.current?.abort()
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
      stopHistory()
      depth.current = 1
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
  return {
    user,
    nodes,
    history,
    more,
    loadingMore,
    loadMore,
    busy,
    error,
    refresh,
    toggle,
    signOut
  }
}
