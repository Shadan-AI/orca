import { useEffect, type RefObject } from 'react'
import {
  computeEditorFontSize,
  stepEditorFontZoomByFactor
} from '../../../../../shared/editor/editor-font-zoom'
import { resolveEditorBaseFontSize } from '../../../../../shared/editor/editor-typography'
import { setEditorFontZoomLevelAndNotify } from '@/lib/editor/appearance/apply-editor-font-zoom'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { useAppStore } from '@/store/index'
import { bindTerminalZoomGestures } from '../../terminal-pane/appearance/terminal-zoom-gestures'

export function useEditorFontZoom(containerRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    let pendingSize: number | undefined
    const unbindGestures = bindTerminalZoomGestures(
      container,
      getShortcutPlatform(),
      (_target, factor) => {
        const { editorFontZoomLevel, settings } = useAppStore.getState()
        const baseFontSize = resolveEditorBaseFontSize(settings)
        const stepped = stepEditorFontZoomByFactor(
          editorFontZoomLevel,
          baseFontSize,
          pendingSize,
          factor
        )
        pendingSize = stepped.pendingSize
        if (stepped.nextLevel !== editorFontZoomLevel) {
          setEditorFontZoomLevelAndNotify(stepped.nextLevel)
          pendingSize = computeEditorFontSize(baseFontSize, stepped.nextLevel)
        }
        return true
      }
    )
    return () => {
      unbindGestures()
    }
  }, [containerRef])
}
