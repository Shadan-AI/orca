import { describe, expect, it } from 'vitest'
import type { Binding, ManagedSend } from './managed-binding-store'
import {
  approvedTurn,
  includesTool,
  localProvider,
  modelTools,
  sessionInstructions,
  worldProvider
} from './managed-turn-tools'

const read = { name: 'read', description: 'read', inputSchema: { type: 'object' } }
const write = { name: 'write', description: 'write', inputSchema: { type: 'object' } }
const binding: Binding = {
  purpose: 'project',
  turnProtocol: 'bot-turn-tools/v2',
  hostId: 'local',
  botId: 'partner',
  sessionId: 'session',
  scope: 'project',
  agent: 'codex',
  bindingId: 'binding',
  tools: [read, write],
  instructions: 'SESSION-WIDE-WRITE'
}
const grant = {
  protocol: 'bot-turn-tools/v2',
  manifest: 'a'.repeat(64),
  instructions: 'current turn',
  tools: [read]
}

describe('per-turn authoring permission', () => {
  it('does not inherit a wider session policy or a previous turn', () => {
    const current = approvedTurn(binding, { allowed: true, result: grant })
    expect(current?.context).toBe('current turn')
    const row: ManagedSend = {
      sessionId: 'session',
      operationId: 'op',
      source: 'control',
      fingerprint: 'input',
      state: 'authorized',
      authorization: current?.authorization
    }
    expect(includesTool(binding, row, 'read')).toBe(true)
    expect(includesTool(binding, row, 'write')).toBe(false)
    expect(includesTool(binding, { ...row, authorization: undefined }, 'read')).toBe(false)
    expect(sessionInstructions(binding)).not.toContain('SESSION-WIDE-WRITE')
  })
  it('returns complete Codex tool receipts without widening the next grant', () => {
    const instructions = sessionInstructions(binding)
    expect(instructions).toContain('text(await tools.')
    expect(instructions).toContain('没有本轮清单时停止')
    expect(instructions).not.toContain(write.name)
    expect(sessionInstructions({ ...binding, agent: 'claude' })).not.toContain('text(await tools.')
    expect(approvedTurn(binding, { allowed: true, result: grant })?.authorization?.tools).toEqual([
      read.name
    ])
  })
  it('never grants project tools to a compact command', () => {
    const decision = { allowed: true, result: grant }
    expect(approvedTurn(binding, decision, 'compact')).toBeUndefined()
    const empty = { allowed: true, result: { ...grant, tools: [] } }
    expect(approvedTurn(binding, empty, 'compact')?.authorization?.tools).toEqual([])
  })
  it('rejects partial, altered, repeated and unbound declarations before handover', () => {
    expect(approvedTurn(binding, { allowed: false, result: grant })).toBeUndefined()
    expect(
      approvedTurn({ ...binding, turnProtocol: undefined }, { allowed: true, result: grant })
    ).toBeUndefined()
    for (const result of [
      undefined,
      'old approval',
      { ...grant, manifest: 'invalid' },
      { ...grant, tools: [read, read] },
      { ...grant, tools: [{ ...read, inputSchema: {} }] },
      { ...grant, tools: [{ ...read, name: 'publish' }] },
      { ...grant, tools: [{ ...read, description: 'write' }] },
      { ...grant, instructions: 'a'.repeat(120001) }
    ]) {
      expect(approvedTurn(binding, { allowed: true, result })).toBeUndefined()
    }
  })
})

it('requires both owner tools on every owner-space turn, even after a previous approval', () => {
  const tools = ['thinkgs_world_query', 'thinkgs_world_send_file'].map((name) => ({
    ...read,
    name
  }))
  const owner = { ...binding, ownerNative: true as const, tools }
  expect(
    approvedTurn(owner, { allowed: true, result: { ...grant, tools } })?.authorization?.tools
  ).toHaveLength(2)
  for (const tool of tools) {
    expect(
      approvedTurn(owner, { allowed: true, result: { ...grant, tools: [tool] } })
    ).toBeUndefined()
  }
  expect(approvedTurn(binding, { allowed: true, result: { ...grant, tools } })).toBeUndefined()
})

it('separates private provider grants from the model surface on controlled SCP turns', () => {
  const tools = [
    'thinkgs_scp_read',
    'thinkgs_scp_write',
    'thinkgs_world_send_file',
    'thinkgs_world_database_read'
  ].map((name) => ({ ...read, name }))
  const owner = { ...binding, ownerNative: true as const, tools }
  expect(modelTools(owner).map((t) => t.name)).toEqual(['thinkgs_scp_read', 'thinkgs_scp_write'])
  expect(
    approvedTurn(owner, { allowed: true, result: { ...grant, tools: tools.slice(0, 1) } })
      ?.authorization?.tools
  ).toEqual(['thinkgs_scp_read'])
  expect(
    approvedTurn(owner, { allowed: true, result: { ...grant, tools: tools.slice(1) } })
  ).toBeUndefined()
  expect(localProvider('thinkgs_scp_read', { path: '/local/file' })).toBeUndefined()
  expect(
    localProvider('thinkgs_scp_read', { path: '/local/database', describe: true })
  ).toBeUndefined()
  expect(localProvider('thinkgs_scp_write', { path: '/local/file' })).toBe(
    'thinkgs_world_send_file'
  )
})

it('routes old signed world grants through a single, path-limited Read', () => {
  const legacy = { ...binding, tools: [{ ...read, name: 'thinkgs_world_query' }] }
  const input = { path: '/world/query', args: { source: 'types' } }
  const name = 'thinkgs_scp_read'
  expect(modelTools(legacy).map((t) => t.name)).toEqual([name])
  expect(worldProvider(legacy, name, input)).toEqual({
    tool: 'thinkgs_world_query',
    arguments: input.args
  })
  expect(() => worldProvider(legacy, name, { ...input, path: '/local/database' })).toThrow()
  expect(() => worldProvider(legacy, name, { ...input, world: 'another' })).toThrow()
  const current = { ...legacy, tools: [...legacy.tools, { ...read, name }] }
  expect(modelTools(current).map((t) => t.name)).toEqual([name])
  expect(worldProvider(current, name, input)).toEqual({ tool: name, arguments: input })
})
