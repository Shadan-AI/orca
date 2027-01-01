import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { managedClaudeAccountEnv } from './claude-managed-account-env'

describe('managed Claude account isolation', () => {
  let home: string
  let base: Record<string, string>
  const route = {
    ANTHROPIC_BASE_URL: 'https://gateway.example.invalid/v1',
    ANTHROPIC_API_KEY: 'test-key'
  }
  async function save(env: Record<string, unknown>) {
    await writeFile(
      join(home, 'settings.json'),
      JSON.stringify({
        permissions: { defaultMode: 'bypassPermissions' },
        hooks: {},
        apiKeyHelper: 'do-not-run',
        env
      }),
      { mode: 0o600 }
    )
  }
  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'managed-claude-settings-'))
    base = { CLAUDE_CONFIG_DIR: home }
  })
  afterEach(async () => rm(home, { recursive: true, force: true }))
  it('loads only a pinned provider and model without enabling user hooks or overriding the selected model', async () => {
    await save({
      ...route,
      ANTHROPIC_MODEL: 'local',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'alias',
      NODE_OPTIONS: 'unsafe',
      CLAUDE_CONFIG_DIR: 'other',
      PATH: 'other',
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: '0'
    })
    const env = { ...base, ANTHROPIC_MODEL: 'explicit', CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1' }
    expect(await managedClaudeAccountEnv(env, home)).toEqual({
      ...env,
      ...route,
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'alias'
    })
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
    expect(await managedClaudeAccountEnv(base, undefined)).toBe(base)
    expect(
      await managedClaudeAccountEnv({ ...base, CLAUDE_CONFIG_DIR: join(home, 'other') }, home)
    ).not.toHaveProperty('ANTHROPIC_API_KEY')
  })
  it('keeps only the local Magpie marker when the system settings also contain an API key', async () => {
    const gateway = {
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:3425',
      ANTHROPIC_AUTH_TOKEN: 'magpie'
    }
    const settings = { ...route, ...gateway }
    await save(settings)
    expect(await managedClaudeAccountEnv(base, home)).toEqual({ ...base, ...gateway })
    for (const change of [
      { ANTHROPIC_BASE_URL: route.ANTHROPIC_BASE_URL },
      { ANTHROPIC_BASE_URL: 'http://127.0.0.1:3426' },
      { ANTHROPIC_AUTH_TOKEN: 'other' },
      { CLAUDE_CODE_OAUTH_TOKEN: 'other' }
    ]) {
      await save({ ...settings, ...change })
      expect(await managedClaudeAccountEnv(base, home)).toBe(base)
    }
  })
  it('never mixes accounts or fills one half of a route', async () => {
    await save(route)
    for (const key of [
      'ANTHROPIC_BASE_URL',
      'CLAUDE_CODE_OAUTH_TOKEN',
      'anthropic_api_key',
      'ANTHROPIC_CUSTOM_HEADERS',
      'CLAUDE_CODE_USE_BEDROCK'
    ]) {
      const env = { ...base, [key]: 'different' }
      expect(await managedClaudeAccountEnv(env, home)).toBe(env)
      expect(await managedClaudeAccountEnv(base, home, [key])).toBe(base)
    }
    for (const env of [
      { ANTHROPIC_BASE_URL: route.ANTHROPIC_BASE_URL },
      { ...route, ANTHROPIC_AUTH_TOKEN: 'second' },
      { ...route, ANTHROPIC_BASE_URL: 'http://gateway.example.invalid/' },
      { ...route, ANTHROPIC_BASE_URL: 'https://name:secret@gateway.example.invalid/' },
      { ...route, ANTHROPIC_API_KEY: 'untrusted\nline' },
      { ...route, ANTHROPIC_CUSTOM_HEADERS: 'secret' }
    ]) {
      await save(env)
      expect(await managedClaudeAccountEnv(base, home)).toBe(base)
    }
  })
})
