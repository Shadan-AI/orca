export type TurnReview = { at: number; phase: 'running' | 'pending' | 'viewing' | 'read' }

// Focus clears Orca's unread flag before the user has left the result.
export function reviewCompletedTurn(
  previous: TurnReview | undefined,
  at: number,
  unread: boolean,
  focus: 'hidden' | 'target' | 'other'
): TurnReview | undefined {
  const same = previous?.at === at && previous.phase !== 'running'
  if (!same && !unread && (!previous || previous.at === at)) {
    return undefined
  }
  let phase: TurnReview['phase'] = same ? previous.phase : 'pending'
  if (focus === 'target' && phase !== 'read') {
    phase = 'viewing'
  } else if (focus === 'other' && phase === 'viewing') {
    phase = 'read'
  }
  return { at, phase }
}
