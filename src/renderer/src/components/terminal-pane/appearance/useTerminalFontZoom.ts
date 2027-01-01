import { useEffect } from 'react'
import { dispatchZoomLevelChanged } from '@/app-shell/chrome/zoom-events'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import type { PaneManager } from '@/lib/pane-manager/pane-manager'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import '@/lib/pane-manager/pane-layout/pane-tree-ops'
import { safeFit } from '@/lib/pane-manager/terminal-fit/pane-fit'
import { overridePendingPaneMetricOptions } from '@/lib/pane-manager/terminal-fit/pane-metric-options-deferral'
import { keybindingMatchesAction } from '../../../../../shared/keybindings/matching'
import type {
  KeybindingOverrides,
  TerminalShortcutPolicy
} from '../../../../../shared/keybindings/types'
import { getPaneOwnedActiveHelperTextarea } from '../input/focus/regular-terminal-focus-ownership'
import {
  clearTerminalFontSizeOverride,
  getTerminalFontSizeOverride,
  setTerminalFontSizeOverride
} from './terminal-font-size-overrides'
import { bindTerminalZoomGestures } from './terminal-zoom-gestures'

const MIN_FONT_SIZE = 8
const MAX_FONT_SIZE = 32
const ZOOM_DIRECTIONS = ['in', 'out', 'reset'] as const

type FontZoomDeps = {
  isVisible: boolean
  containerRef: React.RefObject<HTMLElement | null>
  manager: PaneManager | null
  settingsRef: React.RefObject<{
    terminalFontSize?: number
    terminalShortcutPolicy?: TerminalShortcutPolicy
  } | null>
  keybindings?: KeybindingOverrides
}

function clampFontSize(size: number): number {
  return Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, size))
}

function applyZoom(pane: ManagedPane, size: number | 'reset', base: number): void {
  if (size === 'reset') {
    clearTerminalFontSizeOverride(pane.leafId)
  } else {
    setTerminalFontSizeOverride(pane.leafId, size)
  }
  const fontSize = size === 'reset' ? base : size
  pane.terminal.options.fontSize = fontSize
  // Fold zoom into parked metrics before safeFit flushes them, or the captured font size overwrites it.
  overridePendingPaneMetricOptions(pane, { fontSize })
  safeFit(pane)
  dispatchZoomLevelChanged('terminal', Math.round((fontSize / base) * 100))
}

export function useTerminalFontZoom({
  isVisible,
  containerRef,
  manager,
  settingsRef,
  keybindings
}: FontZoomDeps): void {
  useEffect(() => {
    const container = containerRef.current
    if (!isVisible || !container || !manager) {
      return
    }
    const platform = getShortcutPlatform()
    const baseSize = (): number => settingsRef.current?.terminalFontSize ?? 14
    const pending = new Map<string, number>()
    let frame: number | undefined
    const currentSize = (pane: ManagedPane): number =>
      pending.get(pane.leafId) ?? getTerminalFontSizeOverride(pane.leafId) ?? baseSize()

    const paneAt = (target: EventTarget | null): ManagedPane | undefined =>
      target instanceof Node
        ? manager.getPanes().find((pane) => pane.terminal.element?.contains(target))
        : undefined

    // Refit at most once per frame, skipping splits closed during the gesture.
    const flush = (): void => {
      frame = undefined
      for (const pane of manager.getPanes()) {
        const size = pending.get(pane.leafId)
        if (size !== undefined) {
          applyZoom(pane, size, baseSize())
        }
      }
      pending.clear()
    }

    const unbindGestures = bindTerminalZoomGestures(container, platform, (target, factor) => {
      const pane = paneAt(target)
      if (!pane) {
        return false
      }
      const size = currentSize(pane)
      const next = clampFontSize(size * factor)
      if (next !== size) {
        pending.set(pane.leafId, next)
        if (frame === undefined) {
          frame = requestAnimationFrame(flush)
        }
      }
      return true
    })

    const zoomPane = (pane: ManagedPane, direction: (typeof ZOOM_DIRECTIONS)[number]): void => {
      const size = currentSize(pane)
      pending.delete(pane.leafId)
      applyZoom(
        pane,
        direction === 'reset' ? 'reset' : clampFontSize(size + (direction === 'in' ? 1 : -1)),
        baseSize()
      )
    }
    const focusedHelper = (): HTMLElement | null =>
      getPaneOwnedActiveHelperTextarea(container, document.activeElement)
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        !event.target ||
        event.target !== focusedHelper()
      ) {
        return
      }
      const direction = ZOOM_DIRECTIONS.find((action) =>
        keybindingMatchesAction(`zoom.${action}`, event, platform, keybindings, {
          context: 'terminal',
          terminalShortcutPolicy: settingsRef.current?.terminalShortcutPolicy
        })
      )
      if (!direction) {
        return
      }
      const pane = paneAt(event.target)
      if (pane) {
        event.preventDefault()
        event.stopImmediatePropagation()
        zoomPane(pane, direction)
      }
    }
    // Electron dispatches zoom from the main process. Browser shortcuts must run before xterm.
    let unsubscribe: () => void
    if (isWebClientLocation()) {
      addAppKeyListener('keydown', onKeyDown)
      unsubscribe = () => removeAppKeyListener('keydown', onKeyDown)
    } else {
      unsubscribe = window.api.ui.onTerminalZoom((direction) => {
        const pane = paneAt(focusedHelper())
        if (pane) {
          zoomPane(pane, direction)
        }
      })
    }
    return () => {
      unsubscribe()
      unbindGestures()
      if (frame !== undefined) {
        cancelAnimationFrame(frame)
      }
    }
  }, [containerRef, isVisible, manager, settingsRef, keybindings])
}
