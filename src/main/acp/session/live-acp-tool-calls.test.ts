import { expect, it } from 'vitest'
import { cursorToolInput } from '../../cursor/cursor-managed-tools'
import { liveAcpToolCalls } from './live-acp-tool-calls'

it('does not reuse a declined or consumed ACP identity when the same arguments recur', async () => {
  const toolName = 'thinkgs_world_query'
  const args = { source: 'types' }
  const calls = liveAcpToolCalls([toolName], cursorToolInput)
  function start(toolCallId: string) {
    calls.observe('thread', 5, {
      sessionUpdate: 'tool_call',
      toolCallId,
      status: 'in_progress',
      rawInput: { providerIdentifier: 'cogniton', toolName, args }
    })
  }
  start('declined')
  calls.exclude('declined')
  start('declined')
  start('first')
  expect(await calls.take(toolName, args)).toMatchObject({
    thread: 'thread',
    fence: 5,
    callId: 'first'
  })
  start('first')
  start('second')
  start('third')
  await expect(calls.take(toolName, args)).rejects.toThrow('TOOL_FORBIDDEN')
  calls.observe('thread', 5, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'third',
    status: 'completed'
  })
  expect((await calls.take(toolName, args)).callId).toBe('second')
})
