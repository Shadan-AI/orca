import { expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { pairedWorkbench, revokeWorkbenchLease } from '../bots/managed/managed-session'
import {
  beginTerminalSession,
  registerTerminal,
  terminalScope,
  terminalRead,
  terminalBoundary
} from './terminal-scope'
import type { AgentHookEventPayload } from '../../shared/agent-hook-listener/listener-event'

it('limits world access to a live private pairing and one live user turn in its pane', async () => {
  const deviceId = randomUUID()
  const lease = randomUUID()
  pairedWorkbench(deviceId, lease)
  const device = { kind: 'paired-device', deviceId } as const
  const terminal = registerTerminal('owned', device)
  const other = registerTerminal('untrusted', { ...device, agent: true })
  const scope = terminalScope(terminal.ticket)!
  const id = randomUUID()
  const prompt: AgentHookEventPayload = {
    paneKey: 'owned',
    source: 'claude',
    hookEventName: 'UserPromptSubmit',
    connectionId: null,
    payload: { state: 'working', prompt: 'read' }
  }
  const denied = () => expect(terminalRead(id, {})).rejects.toThrow('SCP_TURN_REQUIRED')
  try {
    expect(terminalScope(other.ticket)).toBeUndefined()
    expect(beginTerminalSession(scope, 'claude', null, id)).toBe(id)
    for (const overrides of [
      { isReplay: true },
      { connectionId: 'remote' },
      { paneKey: 'other' },
      { toolAgentId: 'child' },
      { source: 'codex' as const }
    ]) {
      terminalBoundary({ ...prompt, ...overrides })
      await denied()
    }
    terminalBoundary(prompt)
    expect(scope.turn?.id).toBeTruthy()
    terminalBoundary({ ...prompt, hookEventName: 'Stop' })
    await denied()
    terminalBoundary(prompt)
    revokeWorkbenchLease(lease, () => {})
    expect(terminalScope(terminal.ticket)).toBeUndefined()
    await expect(terminalRead(id, {})).rejects.toThrow('SCP_EXPIRED')
  } finally {
    terminal.close()
    other.close()
    revokeWorkbenchLease(lease, () => {})
  }
  await denied()
})
