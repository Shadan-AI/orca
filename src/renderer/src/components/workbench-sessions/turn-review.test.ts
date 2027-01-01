import { expect, it } from 'vitest'
import { reviewCompletedTurn } from './turn-review'

it('keeps a result through native acknowledgement and backgrounding until its own pane was seen and left', () => {
  const pending = reviewCompletedTurn({ at: 10, phase: 'running' }, 20, false, 'other')
  expect(pending?.phase).toBe('pending')
  const viewed = reviewCompletedTurn(pending, 20, false, 'target')
  expect(viewed?.phase).toBe('viewing')
  const hidden = reviewCompletedTurn(viewed, 20, false, 'hidden')
  expect(hidden?.phase).toBe('viewing')
  const seen = reviewCompletedTurn(hidden, 20, false, 'other')
  expect(seen?.phase).toBe('read')
  expect(reviewCompletedTurn(seen, 20, true, 'target')?.phase).toBe('read')
  expect(reviewCompletedTurn(seen, 30, true, 'other')?.phase).toBe('pending')
})
