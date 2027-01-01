import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { EmbeddedRailApp, type RailApp } from '@/components/app-rail/EmbeddedRailButton'
import { EmbeddedDarkTheme, EmbeddedThemeControl } from '@/hooks/theme/use-document-dark-theme'
import { createBot } from '@/lib/bot-catalog'
import { ownBotHost } from '@/lib/bot-hosts'
import App from '../App'
import { observeEmbeddedView } from './embedded-view'
import {
  TerminalHistoryDialog,
  WorkbenchSessions
} from '@/components/workbench-sessions/WorkbenchSessions'
import { EmbeddedWorkingBots } from './EmbeddedWorkingBots'
import { useAppStore } from '../store'
import { compactWorkbench, embeddedEnvironmentId } from './pairing/embedded-scope'

type Sidebars = { sidebarOpen: boolean; rightSidebarOpen: boolean }

// Only the same-origin workbench can supply the launcher and own its floating window.
const host = window.frameElement
const imIcon = host?.getAttribute('data-im-icon')
const imLabel = host?.getAttribute('data-im-label')
const imState = () => host?.getAttribute('data-im-state')
const automaticLabel = host?.getAttribute('data-cogniton-theme-auto-label')
const botSlot = () => host?.getAttribute('data-cogniton-working-bots')
const nodeLabel = () => host?.getAttribute('data-cogniton-node-name')?.trim()
const themeMode = () => host?.getAttribute('data-cogniton-theme-mode')
const hostModes = { system: 'auto', light: 'day', dark: 'night' } as const

function embeddedDark(): boolean | undefined {
  const mode = host?.getAttribute('data-cogniton-theme')
  return mode === 'dark' || mode === 'light' ? mode === 'dark' : undefined
}

function subscribeHost(update: () => void): () => void {
  const observer = new MutationObserver(update)
  if (host) {
    observer.observe(host, {
      attributeFilter: [
        'data-im-state',
        'data-cogniton-theme',
        'data-cogniton-theme-mode',
        'data-cogniton-working-bots',
        'data-cogniton-node-name'
      ]
    })
  }
  return () => observer.disconnect()
}

// The workspace must have room for a terminal even when both desktop sidebars were open.
// Keep the original choices in this frame and let Orca's own buttons open one side at a time.
export default function EmbeddedApp(): React.JSX.Element {
  useLayoutEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-cogniton-workbench', '')
    return () => root.removeAttribute('data-cogniton-workbench')
  }, [])
  useLayoutEffect(observeEmbeddedView, [])
  const slotId = useSyncExternalStore(subscribeHost, botSlot)
  const name = useSyncExternalStore(subscribeHost, nodeLabel)
  const currentName = useAppStore(
    (state) => state.runtimeEnvironments.find((item) => item.id === embeddedEnvironmentId)?.name
  )
  useLayoutEffect(() => {
    if (embeddedEnvironmentId && name && currentName !== undefined && name !== currentName) {
      useAppStore.setState(({ runtimeEnvironments }) => ({
        runtimeEnvironments: runtimeEnvironments.map((item) =>
          item.id === embeddedEnvironmentId ? { ...item, name } : item
        )
      }))
    }
  }, [name, currentName])
  const state = useSyncExternalStore(subscribeHost, imState)
  const dark = useSyncExternalStore(subscribeHost, embeddedDark)
  const mode = useSyncExternalStore(subscribeHost, themeMode)
  const themeControl = useMemo<React.ContextType<typeof EmbeddedThemeControl>>(() => {
    if (!host || !automaticLabel || (mode !== 'auto' && mode !== 'day' && mode !== 'night')) {
      return null
    }
    return {
      value: mode === 'auto' ? 'system' : mode === 'day' ? 'light' : 'dark',
      automaticLabel,
      onChange: (theme) => {
        host.dispatchEvent(new CustomEvent('cogniton-theme-change', { detail: hostModes[theme] }))
      }
    }
  }, [mode])
  const launcher = useMemo<RailApp | null>(
    () =>
      host && imIcon && imLabel
        ? {
            label: imLabel,
            icon: imIcon,
            expanded: state === 'expanded',
            running: state === 'expanded' || state === 'minimized',
            onClick: ({ currentTarget }) => {
              host.dispatchEvent(new CustomEvent('cogniton-im-toggle', { detail: currentTarget }))
            }
          }
        : null,
    [state]
  )
  const slot = slotId && host?.ownerDocument.getElementById(slotId)
  const ready = useAppStore((state) => state.persistedUIWriteBaseline !== null)
  useLayoutEffect(() => {
    if (!ready || !host) {
      return
    }
    const create = async (agent: 'claude' | 'codex' | 'codebuddy') => {
      if (!['claude', 'codex', 'codebuddy'].includes(agent) || window.frameElement !== host) {
        throw new Error('AGENT_UNAVAILABLE')
      }
      const bot = await createBot(ownBotHost().hostId, {
        name: '小智',
        agent,
        takingOver: true,
        seed: {
          purpose: '我是智元世界的内置伙伴，帮助你理解和维护自己的世界。',
          does: '平台连接器自动核对设备、Agent、伙伴与部署关系。涉及 AI 的工作按本轮授权执行。'
        }
      })
      return bot.id
    }
    host.dispatchEvent(new CustomEvent('cogniton-workbench-ready', { detail: create }))
  }, [ready])
  useLayoutEffect(() => {
    const media = compactWorkbench
    if (!ready || !media) {
      return
    }
    let desktop: Sidebars | undefined
    const adjust = (): void => {
      if (media.matches && !desktop) {
        const { sidebarOpen, rightSidebarOpen } = useAppStore.getState()
        desktop = { sidebarOpen, rightSidebarOpen }
        useAppStore.setState({ sidebarOpen: false, rightSidebarOpen: false })
      } else if (!media.matches && desktop) {
        useAppStore.setState(desktop)
        desktop = undefined
      }
    }
    adjust()
    media.addEventListener('change', adjust)
    const unsubscribe = useAppStore.subscribe((next, previous) => {
      if (!media.matches || !next.sidebarOpen || !next.rightSidebarOpen) {
        return
      }
      if (!previous.sidebarOpen) {
        next.setRightSidebarOpen(false)
      } else {
        next.setSidebarOpen(false)
      }
    })
    return () => {
      unsubscribe()
      media.removeEventListener('change', adjust)
      if (desktop) {
        useAppStore.setState(desktop)
      }
    }
  }, [ready])
  return (
    <EmbeddedRailApp.Provider value={launcher}>
      <EmbeddedDarkTheme.Provider value={dark}>
        <EmbeddedThemeControl.Provider value={themeControl}>
          <WorkbenchSessions>
            <App>
              <TerminalHistoryDialog />
              {ready && slotId != null && <EmbeddedWorkingBots slot={slot || null} />}
            </App>
          </WorkbenchSessions>
        </EmbeddedThemeControl.Provider>
      </EmbeddedDarkTheme.Provider>
    </EmbeddedRailApp.Provider>
  )
}
