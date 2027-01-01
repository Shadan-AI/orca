import { gatewayAgent, gatewaySupervised } from '../bots/managed/model-gateway'
import { terminalLauncher } from './terminal-gateway'
import { randomUUID } from 'node:crypto'
import { link, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { ManagedAgentCliId } from './managed-agent-cli-registry'

const pending = new Map<string, Promise<void>>()

// Only the one-click installer creates this directory. Never adopt another profile's command.
export async function syncTerminalCommand(
  profile: string,
  agent: ManagedAgentCliId,
  executable: string | null
): Promise<void> {
  const root = join(homedir(), '.cogniton')
  const owner = basename(profile)
  if (dirname(profile) !== join(root, 'orca') || !/^[a-f0-9]{20}$/.test(owner)) {
    return
  }
  const windows = process.platform === 'win32'
  const name = agent === 'cursor' ? 'cursor-agent' : agent
  const file = join(root, 'agents', 'bin', windows ? `${name}.cmd` : name)
  const marker = `${windows ? '@echo off\r\nrem ' : '#!/bin/sh\n# '}Cogniton ${
    owner
  }${windows ? '\r\n' : '\n'}`
  const update = async () => {
    const old = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') {
        throw error
      }
      return null
    })
    if (old !== null && !old.startsWith(marker)) {
      return
    }
    if (!executable) {
      if (old !== null) {
        await unlink(file)
      }
      return
    }
    const managed = gatewayAgent(agent) && gatewaySupervised()
    const launcher = join(profile, 'terminal-gateway.cjs')
    if (managed && (await readFile(launcher, 'utf8').catch(() => '')) !== terminalLauncher) {
      const next = `${launcher}.${randomUUID()}`
      await writeFile(next, terminalLauncher, { mode: 0o600, flag: 'wx' })
      await rename(next, launcher)
    }
    const program = managed ? [process.execPath, launcher, agent, executable] : [executable]
    const contents =
      marker +
      (windows
        ? `setlocal DisableDelayedExpansion\r\nchcp 65001 >nul\r\n${program
            .map((v) => `"${v.replaceAll('%', '%%')}"`)
            .join(' ')} %*\r\n`
        : `exec ${program.map((v) => `'${v.replaceAll("'", "'\\''")}'`).join(' ')} "$@"\n`)
    if (old === contents) {
      return
    }
    const temp = `${file}.${randomUUID()}`
    try {
      await writeFile(temp, contents, { flag: 'wx', mode: 0o700 })
      await (old === null ? link(temp, file) : rename(temp, file))
    } finally {
      await unlink(temp).catch(() => undefined)
    }
  }
  const task = (pending.get(file) ?? Promise.resolve())
    .then(update)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') {
        console.warn('[managed-runtime] terminal command unavailable', agent, error.code)
      }
    })
  pending.set(file, task)
  await task
  if (pending.get(file) === task) {
    pending.delete(file)
  }
}
