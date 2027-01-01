import { createContext, useContext, useLayoutEffect, type SyntheticEvent } from 'react'
export { isManagedSession } from '../../../../shared/bots/managed-session-identity'

export const ManagedChatContext = createContext(false)
export const useManagedChat = () => useContext(ManagedChatContext)

// Compose and edit normally. A transcript, including one rendered into a
// dialog portal, must never be the source of a clipboard or file handoff.
export function protectTranscript(event: SyntheticEvent): void {
  const target = event.target
  if (
    target instanceof Element &&
    target.closest('textarea:not([readonly]),input:not([readonly]),[contenteditable="true"]')
  ) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
}

// The target of Ctrl-C can be the body when a selection crosses a pane.
function guardSelection(event: Event) {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed) {
    return
  }
  const messages = document.querySelectorAll('[data-managed-chat="true"]')
  for (let index = 0; index < selection.rangeCount; index++) {
    const range = selection.getRangeAt(index)
    const ancestor = range.commonAncestorContainer
    const parent = ancestor instanceof Element ? ancestor : ancestor.parentElement
    if (
      parent?.closest('input:not([readonly]),textarea:not([readonly]),[contenteditable="true"]')
    ) {
      continue
    }
    if (Array.from(messages).some((message) => range.intersectsNode(message))) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
  }
}
export function useManagedSelection(managed: boolean): void {
  useLayoutEffect(() => {
    if (!managed) {
      return
    }
    // A distinct listener per mounted view keeps overlapping views guarded.
    const listener = (event: Event) => guardSelection(event)
    window.addEventListener('copy', listener, true)
    window.addEventListener('cut', listener, true)
    window.addEventListener('dragstart', listener, true)
    return () => {
      window.removeEventListener('copy', listener, true)
      window.removeEventListener('cut', listener, true)
      window.removeEventListener('dragstart', listener, true)
    }
  }, [managed])
}
