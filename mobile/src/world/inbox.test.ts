import { describe, expect, it } from 'vitest'
import type { AgentListStatus } from '../../../src/shared/agent-status/presentation/agent-list-status'
import type { RuntimeWorktreeAgentRow } from '../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import type { HomeAgentEntry } from '../worktree/catalog/home-worktree-info'
import { messages } from './inbox'
import type { Observation } from './world-history'

const NOW = 1_000_000

function entry(paneKey: string, status: AgentListStatus, childOf?: string): HomeAgentEntry {
  const agent: RuntimeWorktreeAgentRow = {
    paneKey,
    parentPaneKey: childOf ?? null,
    state: 'done',
    agentType: 'claude',
    prompt: paneKey,
    taskTitle: null,
    displayName: null,
    lastAssistantMessage: null,
    toolName: null,
    toolInput: null,
    interrupted: false,
    stateStartedAt: NOW,
    updatedAt: NOW,
    activity: {
      listed: true,
      status,
      unread: false,
      clearable: false,
      sortAt: NOW,
      title: paneKey,
      ...(childOf ? { childOf } : {})
    }
  }
  return { worktreeId: 'wt', workspaceName: 'wt', repo: 'repo', branch: 'b', agent }
}

function inbox(agents: HomeAgentEntry[], history: Observation[] = []) {
  const hosts = [{ id: 'a' }, { id: 'b' }]
  return messages(
    {
      hosts,
      hostStates: { a: 'connected', b: 'connected' },
      worktreeInfo: Object.fromEntries(
        hosts.map(({ id }) => [id, { hostId: id, totalWorktrees: 1, activeCount: 1, agents }])
      ),
      now: NOW
    },
    [],
    {},
    history,
    (id) => id
  )
}
const observed = {
  id: 'same',
  runtimeId: 'cli',
  source: 'Claude',
  nodeId: 'a',
  title: 'history',
  updatedAt: new Date(NOW + 10).toISOString()
}

describe('aggregate authorized agent sessions', () => {
  it('retains agents absent from the activity feed, excludes ordinary shells and keeps children', () => {
    const old = entry('old', 'done')
    delete old.agent.activity
    const shell = entry('shell', 'done')
    delete shell.agent.activity
    shell.agent.agentType = null
    const rows = inbox([old, shell, entry('lead', 'working'), entry('child', 'working', 'lead')])
    expect(rows.map((row) => row.agent?.entry.agent.paneKey).sort()).toEqual([
      'child',
      'child',
      'lead',
      'lead',
      'old',
      'old'
    ])
  })
  it('keeps identical pane and session IDs on different nodes distinct, attaches evidence only once', () => {
    const one = entry('first', 'working'),
      two = entry('second', 'done')
    one.agent.orcaSessionId = two.agent.orcaSessionId = 'same'
    const rows = inbox([one, two], [observed, observed])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ time: NOW + 10, agent: { hostId: 'a' }, history: observed })
    expect(rows[1]?.history).toBeUndefined()
  })
  it('does not assign native control to ambiguous runtime observations', () => {
    const one = entry('first', 'done')
    one.agent.orcaSessionId = 'same'
    const rows = inbox([one], [observed, { ...observed, runtimeId: 'other' }])
    expect(rows).toHaveLength(4)
    expect(rows.filter((row) => row.history).every((row) => !row.agent)).toBe(true)
  })
})
