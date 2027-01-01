import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { trustBotHome } from './bot-home-trust'

const bot = {
  id: 'bot-1',
  agent: 'cursor',
  hostId: 'local',
  folder: 'reader',
  folderWorkspaceId: 'home-1'
} as const
const record = {
  provider: 'cursor',
  sessionId: 'owner-chat',
  location: {
    workspaceId: 'folder:home-1',
    workspaceKind: 'folder',
    executionHostId: 'local',
    wslDistro: null
  }
} as const

let base: string
let root: string
let home: string
let data: string
const environment = async () => ({
  HOME: base,
  USERPROFILE: base,
  CURSOR_CONFIG_DIR: join(base, 'config'),
  CURSOR_DATA_DIR: data
})

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'orca-home-trust-')))
  root = join(base, 'bots')
  home = join(root, 'reader')
  data = join(base, 'data')
  await mkdir(home, { recursive: true })
  await writeFile(join(home, 'bot.json'), '{"id":"bot-1"}')
})

afterEach(async () => {
  await rm(base, { recursive: true, force: true })
})

it('trusts only the owned home in Cursor data and preserves an existing grant on retry', async () => {
  await trustBotHome(bot, root, environment)
  const projects = join(data, 'projects')
  const entries = await readdir(projects)
  expect(entries).toHaveLength(1)
  const marker = join(projects, entries[0], '.workspace-trusted')
  expect(JSON.parse(await readFile(marker, 'utf8')).workspacePath).toBe(home)
  expect((await readdir(base)).sort()).toEqual(['bots', 'data'])
  const previous = JSON.stringify({
    workspacePath: home,
    trustedAt: '2026-01-01',
    source: 'manual'
  })
  await writeFile(marker, previous)
  await trustBotHome(bot, root, environment, { record, directory: home })
  expect(await readFile(marker, 'utf8')).toBe(previous)
  await rm(marker)
  await trustBotHome(bot, root, environment, { record, directory: home })
  expect(JSON.parse(await readFile(marker, 'utf8')).workspacePath).toBe(home)
})

it('does not grant a different Cursor project through a redirected marker directory', async () => {
  await trustBotHome(bot, root, environment)
  const projects = join(data, 'projects')
  const original = join(projects, (await readdir(projects))[0])
  const other = join(projects, 'other-project')
  await rm(original, { recursive: true })
  await mkdir(other)
  await symlink(other, original, 'junction')
  await trustBotHome(bot, root, environment, { record, directory: home })
  expect(await readdir(other)).toEqual([])
})

it('rejects another workspace, managed work, redirected folders and another bot’s metadata', async () => {
  const project = join(base, 'other')
  await mkdir(project)
  await writeFile(join(project, 'bot.json'), '{"id":"bot-1"}')
  await trustBotHome(bot, root, environment, { record, directory: project })
  await trustBotHome(bot, root, environment, {
    record: { ...record, location: { ...record.location, workspaceId: 'folder:other' } },
    directory: home
  })
  await trustBotHome(bot, root, environment, {
    record: { ...record, sessionId: 'cogniton_managed' },
    directory: home
  })
  await trustBotHome(bot, root, environment, {
    record: { ...record, location: { ...record.location, executionHostId: 'ssh:other' } },
    directory: home
  })
  await trustBotHome({ ...bot, folder: '../other' }, root, environment)
  const redirected = join(base, 'redirected')
  await symlink(root, redirected, 'junction')
  await trustBotHome(bot, redirected, environment)
  await writeFile(join(home, 'bot.json'), '{')
  await trustBotHome(bot, root, environment)
  await writeFile(join(home, 'bot.json'), '{"id":"bot-2"}')
  await trustBotHome(bot, root, environment)
  await rename(home, join(root, 'saved'))
  await symlink(project, home, 'junction')
  await trustBotHome(bot, root, environment)
  expect((await readdir(base)).sort()).toEqual(['bots', 'other', 'redirected'])
})

it('keeps the surrounding Git repository out of Claude’s grant', async () => {
  await mkdir(join(base, '.git', 'objects'), { recursive: true })
  await writeFile(join(base, '.git', 'HEAD'), 'ref: refs/heads/main\n')
  const config = join(base, '.claude.json')
  await writeFile(config, '{"projects":{},"other":1}')
  await trustBotHome({ ...bot, agent: 'claude' }, root, environment)
  expect(JSON.parse(await readFile(config, 'utf8'))).toEqual({
    projects: { [home.normalize('NFC').replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } },
    other: 1
  })
})
