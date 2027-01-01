const EDITOR_FONT_ZOOM_MIN = -6
const EDITOR_FONT_ZOOM_MAX = 18
const EDITOR_FONT_ZOOM_STEP = 1

export type EditorZoomDirection = 'in' | 'out' | 'reset'

export function clampEditorFontZoomLevel(level: number): number {
  return Math.max(EDITOR_FONT_ZOOM_MIN, Math.min(EDITOR_FONT_ZOOM_MAX, level))
}

export function nextEditorFontZoomLevel(current: number, direction: EditorZoomDirection): number {
  if (direction === 'reset') {
    return 0
  }
  if (direction === 'in') {
    return clampEditorFontZoomLevel(current + EDITOR_FONT_ZOOM_STEP)
  }
  return clampEditorFontZoomLevel(current - EDITOR_FONT_ZOOM_STEP)
}

export function computeEditorFontSize(baseFontSize: number, zoomLevel: number): number {
  // Clamp after zoom so editor/markdown surfaces stay readable regardless of base size.
  return Math.max(8, Math.min(32, baseFontSize + zoomLevel))
}

export function computeDiffEditorFontSize(baseFontSize: number, zoomLevel: number): number {
  // Dense diff gutters/decorations need smaller defaults than terminal text to fit app chrome.
  return computeEditorFontSize(baseFontSize - 0.5, zoomLevel)
}

export function nearestEditorFontZoomLevel(baseFontSize: number, fontSize: number): number {
  let nearest = 0
  let nearestDelta = Number.POSITIVE_INFINITY
  for (let level = EDITOR_FONT_ZOOM_MIN; level <= EDITOR_FONT_ZOOM_MAX; level += 1) {
    const delta = Math.abs(computeEditorFontSize(baseFontSize, level) - fontSize)
    if (delta < nearestDelta) {
      nearest = level
      nearestDelta = delta
    }
  }
  return nearest
}

export function stepEditorFontZoomByFactor(
  currentLevel: number,
  baseFontSize: number,
  pendingSize: number | undefined,
  factor: number
): { pendingSize: number; nextLevel: number } {
  const minSize = computeEditorFontSize(baseFontSize, EDITOR_FONT_ZOOM_MIN)
  const maxSize = computeEditorFontSize(baseFontSize, EDITOR_FONT_ZOOM_MAX)
  const nextPending = Math.max(
    minSize,
    Math.min(maxSize, (pendingSize ?? computeEditorFontSize(baseFontSize, currentLevel)) * factor)
  )
  return {
    pendingSize: nextPending,
    nextLevel: nearestEditorFontZoomLevel(baseFontSize, nextPending)
  }
}
