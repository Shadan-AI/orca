import { terminalModel } from './terminal-model-argument'
import { expect, it } from 'vitest'
import { gatewayCliPatch, gatewayTerminalCommand, withGatewayChild } from './gateway-launch'
import { verifiedAccess, type GatewayAccess } from './model-gateway'

const access: GatewayAccess = {
  agent: 'codex',
  gateway: 'https://gateway.example.org',
  provider: 'lab',
  keyId: 'test-caller',
  key: 'sk-magpie-key-inert-disposable-test',
  model: 'one',
  models: ['one']
}

it('refuses alternate providers in compact, quoted and shell-composed terminal commands', () => {
  for (const command of [
    'codex -cmodel_provider=other',
    'codex --config=model_providers.magpie.base_url=other',
    `codex -c '"model_provider" = "other"'`,
    'codex --oss',
    'codex --remote ws://localhost',
    'codex --profile other',
    'codex --model other',
    'codex && env',
    'codex; env',
    'codex $(env)',
    'sh -c codex'
  ]) {
    expect(() => gatewayTerminalCommand(command, 'posix', access), command).toThrow()
  }
  expect(() =>
    gatewayTerminalCommand('codex.exe --config=model_provider=other', 'powershell', access)
  ).toThrow()
  expect(() => gatewayTerminalCommand('codex.cmd && set', 'cmd', access)).toThrow()
  expect(() =>
    gatewayTerminalCommand('claude --settings=elsewhere.json', 'posix', {
      ...access,
      agent: 'claude'
    })
  ).toThrow()
})

it('never serializes a model credential in a command and preserves existing hook arguments', () => {
  const args = ['-c', 'hooks.state.test.enabled=true', 'app-server']
  const env: Record<string, string> = {
    OPENAI_API_KEY: 'old',
    anthropic_auth_token: 'old',
    MAGPIE_ADMIN_KEY: 'admin',
    EXTRA: 'keep'
  }
  const next = withGatewayChild({ args, env }, verifiedAccess(access, 'codex'))
  expect(next.env).toEqual({ MAGPIE_KEY: access.key, EXTRA: 'keep' })
  expect(next.args.slice(0, 2)).toEqual(args.slice(0, 2))
  expect(next.args).toContain('model_providers.magpie.env_key="MAGPIE_KEY"')
  expect(next.args).toContain('model_providers.magpie.base_url="https://gateway.example.org/v1"')
  expect(next.args.at(-1)).toBe('app-server')
  expect(next.args.join(' ')).not.toContain(access.key)
  expect(gatewayTerminalCommand('codex resume --last', 'posix', access)).not.toContain(access.key)
  expect(() => withGatewayChild({ args, env, customCommand: true }, access)).toThrow()
  expect(() =>
    verifiedAccess({ ...access, gateway: 'http://gateway.example.org' }, 'codex')
  ).toThrow()
  expect(() =>
    verifiedAccess({ ...access, gateway: 'https://gateway.example.org@other.example.org' }, 'codex')
  ).toThrow()
  expect(() => verifiedAccess(access, 'claude')).toThrow()
})

it('keeps a resumed Codex terminal on the model authorized for this launch', () => {
  const grant = { ...access, models: ['one', 'glm-5.4'], model: 'glm-5.4' }
  for (const flags of [['-m', 'glm-5.4'], ['--model=glm-5.4'], ['-mglm-5.4']]) {
    expect(terminalModel(['resume', '--last', ...flags], 'codex')).toBe('glm-5.4')
  }
  expect(terminalModel(['--', '-m', 'one'], 'codex')).toBeUndefined()
  expect(() =>
    gatewayTerminalCommand('codex resume --last -m glm-5.4 --model=one', 'posix', grant)
  ).toThrow()
})

it('restricts plaintext model traffic to private organization IPv4 origins and bypasses proxies', () => {
  const lan = { ...access, gateway: 'http://192.168.1.1:13425', source: 'organization' }
  const granted = verifiedAccess(lan, 'codex')
  const next = withGatewayChild({ env: { NO_PROXY: 'localhost' }, args: ['app-server'] }, granted)
  expect(next.env.NO_PROXY).toBe('localhost,192.168.1.1')
  expect(next.args).toContain('model_providers.magpie.base_url="http://192.168.1.1:13425/v1"')
  expect(verifiedAccess({ ...lan, agent: 'claude', source: 'public' }, 'claude').gateway).toBe(
    lan.gateway
  )
  for (const source of ['personal', undefined]) {
    expect(() => verifiedAccess({ ...lan, source }, 'codex')).toThrow()
  }
  for (const host of [
    'localhost',
    '127.0.0.1',
    '169.254.169.254',
    '172.32.1.1',
    '8.8.8.8',
    '10.0.0.1/path',
    '10.0.0.1:0',
    '0xa000001',
    'x@10.1.1.1'
  ]) {
    expect(() => verifiedAccess({ ...lan, gateway: `http://${host}` }, 'codex')).toThrow()
  }
})

it('pins Claude provider settings in both chat and CLI without giving the key to argv', () => {
  const grant = { ...access, agent: 'claude' as const }
  const chat = withGatewayChild(
    {
      options: { settingSources: ['user', 'project', 'local'] },
      env: { ANTHROPIC_API_KEY: 'personal', CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: '0' }
    },
    grant
  )
  const cli = gatewayCliPatch(grant, [])
  for (const env of [chat.env, cli.env]) {
    expect(env).toMatchObject({
      CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: '1',
      ANTHROPIC_BASE_URL: 'https://gateway.example.org',
      ANTHROPIC_AUTH_TOKEN: access.key
    })
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
  }
  expect(JSON.stringify([chat.options, cli.args])).not.toContain(access.key)
})

it('allows Codex pane identity without opening up general shell policy overrides', () => {
  const option = (value: string) =>
    gatewayCliPatch(access, ['-c', `shell_environment_policy.${value}`, 'exec'])
  expect(() => option("set.ORCA_PANE_KEY='tab:leaf'")).not.toThrow()
  expect(() => option("set.SSH_CONNECTION=''")).not.toThrow()
  for (const setting of [
    "set.MAGPIE_KEY='other'",
    'ignore_default_excludes=true',
    "set.ORCA_PANE_KEY='test'\nmodel_provider='custom'",
    "set.SSH_CONNECTION='other'"
  ]) {
    expect(() => option(setting)).toThrow()
  }
})
