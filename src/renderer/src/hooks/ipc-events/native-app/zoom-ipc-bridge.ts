import { writeNativeChatFontSize } from '@/components/native-chat/appearance/native-chat-font-size-write'
import { applyUIZoom } from '@/app-shell/chrome/ui-zoom'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import {
  zoomLevelToPercent,
  stepUIZoomLevel
} from '../../../../../shared/app-lifecycle/windows/ui-zoom-level'
import { dispatchZoomLevelChanged } from '@/app-shell/chrome/zoom-events'
import { applyEditorFontZoom } from '@/lib/editor/appearance/apply-editor-font-zoom'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { keybindingMatchesAction } from '../../../../../shared/keybindings/matching'
import type { EditorZoomDirection } from '../../../../../shared/editor/editor-font-zoom'

import { useAppStore } from '../../../store/index'
import {
  focusedBrowserPageId,
  resolveZoomTarget
} from '../../../app-shell/chrome/resolve-zoom-target'
import { dispatchBrowserPageZoom } from '@/components/browser-pane/host-guest/viewport/browser-page-zoom'
import { requestFrontDialogViewerZoom } from '@/components/editor/viewer-viewport/viewer-zoom-request'

const ZOOM_DIRECTIONS: EditorZoomDirection[] = ['in', 'out', 'reset']

function applyZoomDirection(direction: EditorZoomDirection): void {
  const store = useAppStore.getState()
  const { activeView, activeTabType } = store
  const target = resolveZoomTarget({
    activeView,
    activeTabType,
    activeElement: document.activeElement
  })
  if (target === 'chat') {
    void writeNativeChatFontSize(
      direction === 'in' ? 'increase' : direction === 'out' ? 'decrease' : 'reset'
    )
    return
  }
  if (target === 'terminal') {
    return
  }
  if (target === 'browser') {
    const browserPageId = focusedBrowserPageId(document.activeElement)
    if (browserPageId) {
      dispatchBrowserPageZoom({ browserPageId, direction })
    }
    return
  }
  if (target === 'editor') {
    applyEditorFontZoom(direction)
    return
  }
  // Why: viewer dialogs are portaled outside every pane, so only the editor branch above reached them.
  if (requestFrontDialogViewerZoom(direction)) {
    return
  }

  const current = window.api.ui.getZoomLevel()
  const next = stepUIZoomLevel(current, direction)

  applyUIZoom(next)
  void window.api.ui.set({ uiZoomLevel: next })

  dispatchZoomLevelChanged('ui', zoomLevelToPercent(next))
}

export function registerZoomIpcBridge(unsubs: (() => void)[]): void {
  unsubs.push(window.api.ui.onTerminalZoom(applyZoomDirection))

  // Why: the paired web client never receives Electron zoom IPC, so editor chords must run in-page.
  if (!isWebClientLocation()) {
    return
  }
  const platform = getShortcutPlatform()
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
      return
    }
    const { keybindings, settings } = useAppStore.getState()
    const direction = ZOOM_DIRECTIONS.find((action) =>
      keybindingMatchesAction(`zoom.${action}`, event, platform, keybindings, {
        context: 'app',
        terminalShortcutPolicy: settings?.terminalShortcutPolicy
      })
    )
    if (!direction) {
      return
    }
    const target = resolveZoomTarget({
      activeView: useAppStore.getState().activeView,
      activeTabType: useAppStore.getState().activeTabType,
      activeElement: document.activeElement
    })
    if (target !== 'editor') {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    applyZoomDirection(direction)
  }
  addAppKeyListener('keydown', onKeyDown)
  unsubs.push(() => removeAppKeyListener('keydown', onKeyDown))
}
