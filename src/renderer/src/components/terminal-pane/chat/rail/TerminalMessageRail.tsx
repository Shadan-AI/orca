import { useMemo, useRef } from 'react'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { resolvePaneAgentSessionId } from '@/lib/agent-session/identity/pane-agent-session-id'
import { useAppStore } from '@/store'
import { useShallow } from '@/store/shallow'
import { useNativeChatTranscriptProjection } from '../../../native-chat/conversation/projection/use-native-chat-transcript-projection'
import { useNativeChatShownRows } from '../../../native-chat/conversation/slots/use-native-chat-shown-rows'
import { useNativeChatTurnMembership } from '../../../native-chat/conversation/slots/use-native-chat-turn-membership'
import { createNativeChatRuntimeSelector } from '../../../native-chat/pane/ownership/native-chat-runtime-owner'
import { useNativeChatRetainedSession } from '../../../native-chat/session/terminal/read/use-native-chat-retained-session'
import { formatNativeChatSourceKey } from '../../../native-chat/session/terminal/read/native-chat-row-updates'
import { NativeChatMessageRail } from '../../../native-chat/viewport/rail/NativeChatMessageRail'
import { buildNativeChatRailItems } from '../../../native-chat/viewport/rail/native-chat-message-rail-items'
import {
  useNativeChatRailCapacity,
  useNativeChatRailPresentation
} from '../../../native-chat/viewport/rail/use-native-chat-message-rail'
import { useTerminalRailNavigation } from './use-terminal-rail-navigation'

type TerminalRailProps = {
  pane: ManagedPane
  tabId: string
  paneKey: string
  agent: string
  onOpenInChat: (sessionId: string, messageId: string) => void
}

type TranscriptSource = {
  agent: string
  paneKey: string
  sessionId: string
  transcriptPath: string | null
  runtimeEnvironmentId: string | null
}

export default function TerminalMessageRail({
  tabId,
  paneKey,
  agent,
  pane,
  onOpenInChat
}: TerminalRailProps): React.JSX.Element | null {
  const selectOwner = useMemo(() => createNativeChatRuntimeSelector(tabId), [tabId])
  const source = useAppStore(
    useShallow((state): TranscriptSource | null => {
      const sessionId = resolvePaneAgentSessionId(state, paneKey)
      const provider = state.agentStatusByPaneKey.get(paneKey)?.providerSession
      if (!sessionId || provider?.id !== sessionId) {
        return null
      }
      return {
        agent,
        paneKey,
        sessionId,
        transcriptPath: provider.transcriptPath ?? null,
        runtimeEnvironmentId: selectOwner(state)
      }
    })
  )
  return source ? (
    <TerminalTranscriptRail
      key={formatNativeChatSourceKey(source)}
      pane={pane}
      source={source}
      onOpenInChat={onOpenInChat}
    />
  ) : null
}

function TerminalTranscriptRail({
  pane,
  source,
  onOpenInChat
}: Pick<TerminalRailProps, 'pane' | 'onOpenInChat'> & {
  source: TranscriptSource
}): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null)
  const capacity = useNativeChatRailCapacity(scrollRef, 0)
  const enabled = capacity > 0
  const session = useNativeChatRetainedSession({ ...source, enabled })
  const { messages } = useNativeChatTranscriptProjection(session, undefined, undefined)
  const turns = useNativeChatTurnMembership(messages, undefined, undefined)
  const turnRows = useNativeChatShownRows(turns)
  const rows = turnRows.structureMessages ?? turnRows.messages
  const items = useMemo(() => (enabled ? buildNativeChatRailItems(rows) : []), [enabled, rows])
  const railRef = useRef<HTMLDivElement>(null)
  const { activeId, select, highlight } = useTerminalRailNavigation(pane, items, scrollRef)
  const rail = useNativeChatRailPresentation({
    capacity,
    items,
    turnRows,
    activeId,
    onActivate: select
  })
  return (
    <div
      ref={scrollRef}
      data-terminal-message-rail={rail.visible ? '' : undefined}
      data-pane-prevent-terminal-focus
      className="pointer-events-none absolute inset-y-0 right-[var(--pane-padding-x,4px)] left-0 [&>[data-native-chat-rail]]:pointer-events-auto [&>[data-native-chat-rail-panel]]:pointer-events-auto"
    >
      <NativeChatMessageRail
        rail={rail}
        railRef={railRef}
        scrollRef={scrollRef}
        onSelect={(item) => {
          if (!select(item.id)) {
            onOpenInChat(source.sessionId, item.id)
          }
        }}
      />
      {highlight && (
        <div
          aria-hidden
          data-terminal-message-landed
          className="pointer-events-none absolute z-10 rounded-sm bg-primary/10 ring-1 ring-inset ring-primary/40"
          style={highlight}
        />
      )}
    </div>
  )
}
