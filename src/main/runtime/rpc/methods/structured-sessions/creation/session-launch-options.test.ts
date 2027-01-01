import { expect, it } from 'vitest'
import { superviseModelGateway } from '../../../../../bots/managed/model-gateway'
import { sessionLaunchOptions } from './session-launch-options'

it('seeds only fresh unpinned chats from the gateway, keeping permission mode', async () => {
  const inherited = { model: 'official', effort: 'high', permissionMode: 'ask' }
  const launch = (options: Record<string, string> = {}, extra = {}, replay = false, id = 'owner') =>
    sessionLaunchOptions({ agent: 'claude', ...extra, options }, inherited, true, replay, id)
  expect(await launch()).toEqual(inherited)
  const stop = superviseModelGateway({
    hostId: 'host',
    store: {
      lookup: () => {
        throw new Error('unexpected lookup')
      }
    },
    check: async () => ({
      allowed: true,
      result: { mode: 'magpie', models: ['selected', 'second'] }
    })
  })
  try {
    expect(await launch()).toEqual({ model: 'selected', permissionMode: 'ask' })
    expect((await launch({ model: 'explicit' }))?.model).toBe('explicit')
    expect(await launch({}, { resumeFrom: {} })).toEqual(inherited)
    expect(await launch({}, { forkFrom: {} })).toEqual(inherited)
    expect(await launch({}, {}, true)).toEqual(inherited)
    expect(await launch({}, {}, false, 'cogniton_managed')).toEqual(inherited)
  } finally {
    stop()
  }
})
