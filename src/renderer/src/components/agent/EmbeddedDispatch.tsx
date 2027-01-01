import { useEffect, useRef } from 'react'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'

import { useAppStore } from '@/store'
import { readBots } from '@/lib/bot-catalog'
import { findBotByWorkspace } from '@/components/bots/bot-workspace'
import { embeddedEnvironmentId } from '@/web/pairing/embedded-scope'
import { toRuntimeExecutionHostId } from '../../../../shared/execution-host/execution-host'

// Resolve the actual chat tab, never the most recently used bot on this device.
function chatBot(sessionId?: string) {
  if (!sessionId || !embeddedEnvironmentId) {
    return
  }
  const state = useAppStore.getState()
  const workspace = state.activeWorktreeId
  const host = toRuntimeExecutionHostId(embeddedEnvironmentId)
  if (
    !workspace ||
    (state.activeWorkspaceExecutionHostId && state.activeWorkspaceExecutionHostId !== host)
  ) {
    return
  }
  const tab = state.unifiedTabsByWorktree[workspace]?.find(
    (t) =>
      t.contentType === 'agent-session' &&
      t.entityId === sessionId &&
      (!t.executionHostId || t.executionHostId === host)
  )
  return tab ? findBotByWorkspace(readBots(), workspace, host)?.id : undefined
}

export function dispatchFrame() {
  const host = window.frameElement
  return host?.getAttribute('data-dispatch') === '1' ? host : null
}

export type DispatchPick = {
  agent: string
  model?: string
  effort?: string
  modelKey: string
}

type Props = {
  sessionId?: string
  agent?: string
  model?: string
  effort?: string
  modelKey?: string
  entries: AgentPickerEntry[]
  allowed?: string
  disabled?: boolean
  browse?: (agent: AgentPickerEntry['agent']) => void
  pick: (choice: DispatchPick) => Promise<boolean>
  close: () => void
}

export function EmbeddedDispatch(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })
  const { sessionId, agent, model, effort, modelKey, allowed } = props
  useEffect(() => {
    const element = container.current
    const frame = dispatchFrame()
    if (!frame || !element) {
      return
    }
    const controller = new AbortController()
    const detail = {
      container: element,
      botId: chatBot(sessionId),
      sessionId,
      agent,
      model,
      effort,
      modelKey,
      allowed,
      signal: controller.signal,
      browse: (id: string) => {
        const entry = latest.current.entries.find((row) => row.agent === id)
        if (entry) {
          latest.current.browse?.(entry.agent)
        }
      },
      local: () =>
        latest.current.entries.flatMap((entry) =>
          entry.catalog.origin === 'probe'
            ? entry.catalog.models.map((m) => ({
                agent: entry.agent,
                model: m.id,
                label: m.label,
                efforts: m.efforts?.map((e) => e.value)
              }))
            : []
        ),
      pick: (choice: DispatchPick) =>
        latest.current.disabled ? Promise.resolve(false) : latest.current.pick(choice),
      close: () => latest.current.close()
    }
    frame.dispatchEvent(new CustomEvent('cogniton-dispatch', { detail }))
    return () => controller.abort()
  }, [sessionId, agent, model, effort, modelKey, allowed])
  return <div className="flex min-h-0 w-full flex-col overflow-hidden" ref={container} />
}
