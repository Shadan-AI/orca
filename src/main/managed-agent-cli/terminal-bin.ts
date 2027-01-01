import { installedManagedAgentCommand } from './managed-agent-cli-registry'
import { lstat, mkdir, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { terminalMcp, terminalMcpFile } from './terminal-mcp'

import { gatewayAgents } from '../bots/managed/model-gateway'
let active: { bin: string; launcher: string } | undefined
export const terminalBin = () => active

export async function installTerminalBin(profile: string, contents: string) {
  const bin = join(profile, 'terminal-bin')
  const launcher = join(profile, 'terminal-entry.cjs')
  await mkdir(bin, { recursive: true, mode: 0o700 })
  if (!(await lstat(bin)).isDirectory()) {
    throw new Error('Invalid terminal directory')
  }
  async function save(file: string, body: string) {
    const temp = `${file}.${randomUUID()}`
    await writeFile(temp, body, { mode: 0o700, flag: 'wx' })
    await rename(temp, file)
  }
  await save(launcher, contents)
  await save(join(profile, terminalMcpFile), terminalMcp)
  for (const agent of [...gatewayAgents, 'orca-switch-model']) {
    const argv = [process.execPath, launcher, agent, '@path']
    const win = process.platform === 'win32'
    const body = win
      ? `@echo off\r\nsetlocal DisableDelayedExpansion\r\n${argv.map((v) => `"${v.replaceAll('%', '%%')}"`).join(' ')} %*\r\n`
      : `#!/bin/sh\nexec ${argv.map((v) => `'${v.replaceAll("'", "'\\''")}'`).join(' ')} "$@"\n`
    await save(join(bin, win ? `${agent}.cmd` : agent), body)
  }
  const instance = { bin, launcher }
  active = instance
  return () => {
    if (active === instance) {
      active = undefined
    }
  }
}

export function terminalPrograms() {
  return Object.fromEntries(
    gatewayAgents.flatMap((agent) => {
      const program = installedManagedAgentCommand(agent)
      return program ? [[`ORCA_TERMINAL_PROGRAM_${agent.toUpperCase()}`, program]] : []
    })
  )
}
