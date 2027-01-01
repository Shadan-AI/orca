import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { cancelDeferredScrollRestore } from '@/lib/pane-manager/terminal-scroll/pane-scroll'
import {
  markTerminalPinnedViewport,
  syncTerminalScrollIntentFromViewport
} from '@/lib/pane-manager/terminal-scroll/terminal-scroll-intent'
import type { NativeChatRailItem } from '../../../native-chat/viewport/rail/native-chat-message-rail-items'
import { NATIVE_CHAT_RAIL_IDLE_MS } from '../../../native-chat/viewport/rail/use-native-chat-message-rail'
import {
  findTerminalMessageLine,
  terminalRailPrompts,
  visibleTerminalMessage
} from './terminal-message-lines'

type Highlight = { left: number; top: number; width: number; height: number }
type RailPosition = { id: string; latest: string | null }

export function useTerminalRailNavigation(
  { terminal }: ManagedPane,
  items: readonly NativeChatRailItem[],
  scrollRef: RefObject<HTMLDivElement | null>
) {
  const prompts = useMemo(() => terminalRailPrompts(items), [items])
  const latest = prompts.at(-1)?.id ?? null
  const picked = useRef<RailPosition | null>(null)
  const [position, setPosition] = useState<(RailPosition & { highlight?: Highlight }) | null>(null)
  // A new prompt takes over immediately, before xterm paints the next screen.
  const current = position?.latest === latest ? position : null
  const highlight = current?.highlight
  const clearHighlight = useCallback(() => {
    setPosition((last) => (last?.highlight ? { id: last.id, latest: last.latest } : last))
  }, [])

  useEffect(() => {
    if (!highlight) {
      return
    }
    const timer = window.setTimeout(clearHighlight, 1500)
    return () => window.clearTimeout(timer)
  }, [highlight, clearHighlight])

  useEffect(() => {
    const container = scrollRef.current
    const element = terminal.element
    if (!container || !element || !latest) {
      return
    }
    let timer: number | undefined
    const read = (): void => {
      timer = undefined
      const selected = picked.current?.latest === latest ? picked.current.id : null
      const id = visibleTerminalMessage(terminal, prompts, selected)
      if (id) {
        setPosition((last) => (last?.id === id && last.latest === latest ? last : { id, latest }))
      }
    }
    const schedule = (): void => {
      window.clearTimeout(timer)
      timer = window.setTimeout(read, NATIVE_CHAT_RAIL_IDLE_MS)
    }
    const moved = (): void => {
      picked.current = null
      clearHighlight()
      schedule()
    }
    const scroll = terminal.onScroll(moved)
    const resize = terminal.onResize(moved)
    const change = terminal.buffer.onBufferChange(moved)
    // Fullscreen agents scroll by repainting the alternate screen, without moving viewportY.
    const write = terminal.onWriteParsed(() => {
      if (terminal.buffer.active.type === 'alternate') {
        schedule()
      }
    })
    const forward = (event: WheelEvent): void => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-native-chat-rail]')) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      const screen = element.querySelector('.xterm-screen') ?? element
      screen.dispatchEvent(new WheelEvent('wheel', event))
    }
    container.addEventListener('wheel', forward, { passive: false })
    element.addEventListener('wheel', moved, { passive: true })
    read()
    return () => {
      window.clearTimeout(timer)
      element.removeEventListener('wheel', moved)
      container.removeEventListener('wheel', forward)
      scroll.dispose()
      resize.dispose()
      change.dispose()
      write.dispose()
    }
  }, [clearHighlight, latest, prompts, scrollRef, terminal])

  const select = useCallback(
    (id: string): boolean => {
      const line = findTerminalMessageLine(terminal, prompts, id)
      const screen = terminal.element?.querySelector('.xterm-screen')
      const container = scrollRef.current
      if (line === null || !screen || !container) {
        return false
      }
      const buffer = terminal.buffer.active
      if (buffer.type === 'normal') {
        cancelDeferredScrollRestore(terminal)
        markTerminalPinnedViewport(terminal)
        terminal.scrollToLine(Math.min(line, buffer.baseY))
        syncTerminalScrollIntentFromViewport(terminal)
      }
      picked.current = { id, latest }
      const rect = screen.getBoundingClientRect()
      const origin = container.getBoundingClientRect()
      const height = rect.height / terminal.rows
      setPosition({
        id,
        latest,
        highlight: {
          top: rect.top - origin.top + (line - buffer.viewportY) * height,
          left: rect.left - origin.left,
          width: rect.width,
          height
        }
      })
      terminal.focus()
      return true
    },
    [latest, prompts, scrollRef, terminal]
  )

  return { activeId: current?.id ?? latest, select, highlight }
}
