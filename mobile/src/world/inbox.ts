import { chatPaneKeySessionId } from '../../../src/shared/agent-session/view/structured-agent-session-projection'
import {
  everyRow,
  hostAgents,
  agentStatusGroup,
  type AgentListRow,
  type AgentListInput
} from '../agents/agent-list-rows'
import { agentListPreview } from '../agents/agent-list-row-text'
import { mobileTuiAgentLabel } from '../agents/mobile-tui-agents'
import type { HomeBotRow } from '../home/bots/home-bot-rows'
import type { HomeBotOwnWork } from '../home/bots/home-bot-own-work-query'
import type { Observation } from './world-history'

export type Message = {
  key: string
  title: string
  chat?: boolean
  preview: string
  time: number
  unread: boolean
  agent?: AgentListRow
  bot?: HomeBotRow
  pane?: string
  history?: Observation
}

export function messages(
  input: AgentListInput,
  bots: readonly HomeBotRow[],
  chats: Record<string, HomeBotOwnWork | undefined>,
  history: readonly Observation[],
  nodeFor: (host: string) => string | undefined
) {
  const byKey = new Map<string, Message>()
  const aliases = new Map<string, Message>()
  const ambiguous = new Set<string>()
  const pane = (host: string, server: string | undefined, id: string) =>
    JSON.stringify([host, server, id])
  for (const { id } of input.hosts) {
    for (const row of everyRow(hostAgents(input, id, true).roots)) {
      const { agent, bot, executionHost } = row.entry
      const label =
        bot?.name || (agent.agentType ? mobileTuiAgentLabel(agent.agentType) : row.title)
      const key = pane(id, executionHost?.id, agent.orcaSessionId || agent.paneKey)
      const message: Message = {
        key,
        title: label || row.title,
        preview: agentListPreview(agent, agentStatusGroup(row.dotState), label) || row.title,
        time: Math.max(row.timeAt, agent.updatedAt),
        unread: !!row.unread,
        chat: !!chatPaneKeySessionId(agent.paneKey),
        agent: row
      }
      const old = byKey.get(key)
      if (!old || message.time > old.time) {
        byKey.set(key, message)
      }
      aliases.set(pane(id, executionHost?.id, agent.paneKey), message)
      const node = nodeFor(id)
      if (!node || executionHost) {
        continue
      }
      for (const session of [agent.orcaSessionId, chatPaneKeySessionId(agent.paneKey)]) {
        if (!session) {
          continue
        }
        const alias = JSON.stringify([node, session])
        if (aliases.has(alias) && aliases.get(alias)?.key !== key) {
          ambiguous.add(alias)
        }
        aliases.set(alias, message)
      }
    }
  }
  for (const bot of bots) {
    if (bot.kind !== 'bot' || bot.offline || bot.executionHost !== 'local') {
      continue
    }
    for (const chat of chats[bot.pairedHostId]?.chats[bot.bot.id] ?? []) {
      const key = pane(bot.pairedHostId, undefined, chat.paneKey)
      if (aliases.has(key)) {
        continue
      }
      byKey.set(key, {
        key,
        title: bot.title,
        preview:
          (chats[bot.pairedHostId]?.chats[bot.bot.id]?.length === 1 && bot.preview) || chat.title,
        time: bot.activityAt,
        unread: bot.unread,
        bot,
        pane: chat.paneKey
      })
    }
  }
  const observations = new Map<string, Observation>()
  const owners = new Map<string, string>()
  for (const s of history) {
    const alias = JSON.stringify([s.nodeId, s.id])
    if (owners.has(alias) && owners.get(alias) !== s.runtimeId) {
      ambiguous.add(alias)
    }
    owners.set(alias, s.runtimeId)
    observations.set(JSON.stringify(['history', s.nodeId, s.runtimeId, s.id]), s)
  }
  for (const [key, s] of observations) {
    const alias = JSON.stringify([s.nodeId, s.id])
    const live = aliases.get(alias)
    const target = live && !ambiguous.has(alias) ? byKey.get(live.key) : undefined
    if (target) {
      target.history = s
      target.time = Math.max(target.time, Date.parse(s.updatedAt) || 0)
      continue
    }
    byKey.set(key, {
      key,
      title: s.source,
      preview: s.title,
      time: Date.parse(s.updatedAt) || 0,
      unread: false,
      history: s
    })
  }
  return Array.from(byKey.values()).sort((a, b) => b.time - a.time || a.key.localeCompare(b.key))
}
