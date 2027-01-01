import { Suspense, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { resolvePaneAgentSessionId } from '@/lib/agent-session/identity/pane-agent-session-id'
import { useAppStore } from '@/store'
import { makePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import {
  NATIVE_CHAT_MESSAGES_CHANGED_EVENT,
  requestNativeChatMessageReveal
} from '../../../native-chat/composer/reply/native-chat-reply-context'
import type { TerminalPaneController } from '../../controller/use-terminal-pane-controller'

const TerminalMessageRail = lazy(() => import('./TerminalMessageRail'))

type ChatJump = { leafId: string; sessionId: string; messageId: string }

export function TerminalPaneMessageRails({
  controller
}: {
  controller: TerminalPaneController
}): React.JSX.Element | null {
  const { chatPane, isRendererVisible, managedPanes, expandedPaneId, tabId } = controller
  const pending = useRef<ChatJump | null>(null)

  // A fullscreen CLI owns its own history. Reveal unavailable lines in the same pane's chat.
  useLayoutEffect(() => {
    const jump = pending.current
    if (!jump || !chatPane || chatPane.leafId !== jump.leafId) {
      pending.current = null
      return
    }
    const container = chatPane.container
    const paneKey = makePaneKey(tabId, chatPane.leafId)
    const reveal = (): void => {
      if (
        resolvePaneAgentSessionId(useAppStore.getState(), paneKey) !== jump.sessionId ||
        requestNativeChatMessageReveal(
          container.querySelector('[data-native-chat-root]'),
          { messageId: jump.messageId },
          { probe: false }
        )
      ) {
        pending.current = null
        container.removeEventListener(NATIVE_CHAT_MESSAGES_CHANGED_EVENT, reveal, true)
      }
    }
    container.addEventListener(NATIVE_CHAT_MESSAGES_CHANGED_EVENT, reveal, true)
    reveal()
    return () => container.removeEventListener(NATIVE_CHAT_MESSAGES_CHANGED_EVENT, reveal, true)
  }, [chatPane, tabId])

  if (!isRendererVisible) {
    return null
  }
  return (
    <>
      {managedPanes.map((pane) => {
        if (
          pane === chatPane ||
          (expandedPaneId !== null && expandedPaneId !== pane.id) ||
          !controller.isChatEligibleForLeaf(pane.leafId)
        ) {
          return null
        }
        const agent = controller.resolveAgentForLeaf(pane.leafId)
        if (!agent) {
          return null
        }
        const paneKey = makePaneKey(tabId, pane.leafId)
        return createPortal(
          <Suspense fallback={null}>
            <TerminalMessageRail
              pane={pane}
              paneKey={paneKey}
              tabId={tabId}
              agent={agent}
              onOpenInChat={(sessionId, messageId) => {
                pending.current = { leafId: pane.leafId, sessionId, messageId }
                controller.toggleNativeChatForLeaf(pane.leafId)
              }}
            />
          </Suspense>,
          pane.container,
          paneKey
        )
      })}
    </>
  )
}
