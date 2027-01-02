import { afterEach, expect, it, vi } from 'vitest'
import { readAnswer, historyPages, readTurns } from './world-history'
import { api, type Account } from './world-api'

vi.mock('./world-api', () => ({ api: vi.fn() }))
const viewer: Account = { uid: 'viewer', kind: 'web', csrfToken: 'demo' }
const signal = new AbortController().signal
const row = {
  nodeId: 'mine',
  runtimeId: 'tool',
  id: 'session',
  updatedAt: '2026-01-01T00:00:00Z',
  title: 'example',
  source: 'cli'
}
afterEach(() => vi.resetAllMocks())

it('follows page offsets only inside an authorized node and drops foreign rows', async () => {
  const runtimes = [{ id: 'tool', type: 'cli' }]
  vi.mocked(api)
    .mockResolvedValueOnce(
      Response.json([
        { nodeId: 'mine', runtimes },
        { nodeId: 'another', runtimes }
      ])
    )
    .mockResolvedValueOnce(
      Response.json({ sessions: [row, { ...row, nodeId: 'another' }], nextOffset: 2 })
    )
    .mockResolvedValueOnce(
      Response.json({
        sessions: [
          { ...row, id: 'next' },
          { ...row, runtimeId: 'other' }
        ],
        nextOffset: null
      })
    )
  const pages = await historyPages(viewer, new Set(['mine']), signal)
  const first = pages.next()
  expect(await pages.next()).toBeUndefined()
  expect((await first)?.rows.map((s) => s.id)).toEqual(['session'])
  expect(pages.more).toBe(true)
  expect((await pages.next())?.rows.map((s) => s.id)).toEqual(['next'])
  expect(pages.more).toBe(false)
  expect(vi.mocked(api).mock.calls.map((call) => call[1])).toEqual([
    '/api/runtime/nodes',
    '/api/runtime/nodes/mine/runtimes/tool/sessions?offset=0',
    '/api/runtime/nodes/mine/runtimes/tool/sessions?offset=2'
  ])
})
it('rejects turn and answer responses from a different session or runtime', async () => {
  const turn = {
    id: 'turn',
    nodeId: 'mine',
    runtimeId: 'tool',
    sessionId: 'session',
    intent: 'question',
    startedAt: row.updatedAt,
    status: 'completed'
  }
  vi.mocked(api)
    .mockResolvedValueOnce(
      Response.json({ turns: [{ ...turn, sessionId: 'other' }], nextOffset: null })
    )
    .mockResolvedValueOnce(
      Response.json({ ...turn, runtimeId: 'other', result: { output: 'private' } })
    )
    .mockResolvedValueOnce(Response.json({ ...turn, result: { output: 'answer' } }))
  await expect(readTurns(viewer, row, 0, signal)).rejects.toThrow('Unexpected session')
  await expect(readAnswer(viewer, row, 'turn', signal)).rejects.toThrow('Unexpected turn')
  expect(await readAnswer(viewer, row, 'turn', signal)).toBe('answer')
})
