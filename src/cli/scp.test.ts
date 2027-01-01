import { expect, test } from 'vitest'
import { resolveScp } from './scp'
import { COMMAND_SPECS } from './specs'

test('a read of a mutating action never reaches the command dispatcher', () => {
  const result = resolveScp(['read', '/orca/bot/set', '--bot', 'x'], COMMAND_SPECS)
  expect(result).toMatchObject({ output: { method: 'write', type: 'platform_bot' } })
  expect(result).not.toHaveProperty('argv')
  expect(() => resolveScp(['write', '/orca/bot/list'], COMMAND_SPECS)).toThrow('SCP_METHOD_DENIED')
  expect(() =>
    resolveScp(['write', 'cogniton://elsewhere/cognitons/orca/actions/cli.bot.set'], COMMAND_SPECS)
  ).toThrow('SCP_UNAVAILABLE')
  expect(() => resolveScp(['write', '/orca/mcp/exec'], COMMAND_SPECS)).toThrow('SCP_UNAVAILABLE')
})

test('saving files cannot be smuggled through a connector read', () => {
  for (const flag of ['--download', '--download=id', '--out=file']) {
    expect(() => resolveScp(['read', '/orca/drive/read', flag], COMMAND_SPECS)).toThrow(
      'SCP_METHOD_DENIED'
    )
  }
  expect(resolveScp(['read', '/orca/plugin/types'], COMMAND_SPECS)).not.toHaveProperty('argv')
})
