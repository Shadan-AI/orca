import {
  computeEditorFontSize,
  nextEditorFontZoomLevel,
  type EditorZoomDirection
} from '../../../../../shared/editor/editor-font-zoom'
import { resolveEditorBaseFontSize } from '../../../../../shared/editor/editor-typography'
import { dispatchZoomLevelChanged } from '@/app-shell/chrome/zoom-events'
import { requestViewerZoom } from '@/components/editor/viewer-viewport/viewer-zoom-request'
import { useAppStore } from '@/store/index'

export function setEditorFontZoomLevelAndNotify(level: number): void {
  const { setEditorFontZoomLevel, settings } = useAppStore.getState()
  setEditorFontZoomLevel(level)
  void window.api.ui.set({ editorFontZoomLevel: level })
  const baseFontSize = resolveEditorBaseFontSize(settings)
  const actual = computeEditorFontSize(baseFontSize, level)
  dispatchZoomLevelChanged('editor', Math.round((actual / baseFontSize) * 100))
}

export function applyEditorFontZoom(direction: EditorZoomDirection): void {
  // Why: a PDF or image owns its zoom; editor font zoom would change nothing visible.
  if (requestViewerZoom(direction)) {
    return
  }
  const next = nextEditorFontZoomLevel(useAppStore.getState().editorFontZoomLevel, direction)
  setEditorFontZoomLevelAndNotify(next)
}
