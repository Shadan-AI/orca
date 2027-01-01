import { getWheelScrollDeltaY } from '@/lib/wheel-scroll-delta'

const WHEEL_SENSITIVITY = 600
const PINCH_SENSITIVITY = 100
const MAX_WHEEL_STEP = 1 / 6

export function bindTerminalZoomGestures(
  container: HTMLElement,
  platform: NodeJS.Platform,
  zoom: (target: EventTarget | null, factor: number) => boolean
): () => void {
  const onWheel = (event: WheelEvent): void => {
    // Chromium and Firefox report trackpad pinch as Ctrl+wheel, including on macOS.
    const modified = event.ctrlKey || (platform === 'darwin' && event.metaKey)
    if (!modified || event.altKey || event.shiftKey || event.defaultPrevented || !event.deltaY) {
      return
    }
    // Chromium sends -100 * log(scale) for pinch. Limit coarse Ctrl+wheel notches independently.
    const pinch = event.ctrlKey && event.deltaMode === WheelEvent.DOM_DELTA_PIXEL
    const step =
      -getWheelScrollDeltaY(event, window.innerHeight) /
      (pinch ? PINCH_SENSITIVITY : WHEEL_SENSITIVITY)
    const factor = Math.exp(Math.max(-MAX_WHEEL_STEP, Math.min(MAX_WHEEL_STEP, step)))
    if (zoom(event.target, factor)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  // WebKit reports cumulative scale from the start of each trackpad gesture.
  let lastScale: number | undefined
  const onGesture = (event: Event): void => {
    if (event.type === 'gesturestart') {
      lastScale = undefined
    } else if (lastScale === undefined) {
      return
    }
    if (
      event.defaultPrevented ||
      !('scale' in event) ||
      typeof event.scale !== 'number' ||
      !Number.isFinite(event.scale) ||
      event.scale <= 0
    ) {
      return
    }
    const factor = lastScale === undefined ? 1 : event.scale / lastScale
    if (zoom(event.target, factor)) {
      lastScale = event.type === 'gestureend' ? undefined : event.scale
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const controller = new AbortController()
  const options = { capture: true, passive: false, signal: controller.signal }
  container.addEventListener('wheel', onWheel, options)
  container.addEventListener('gesturestart', onGesture, options)
  container.addEventListener('gesturechange', onGesture, options)
  container.addEventListener('gestureend', onGesture, options)
  return () => controller.abort()
}
