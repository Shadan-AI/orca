import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { ORCAD_SERVER_ENTRY_FILENAME } from '../../shared/remote-runtime/orcad-distribution/orcad-artifacts'
import {
  assertOrcadServerRuntime,
  handoffToBundledOrcad
} from './runtime-launch/orcad-bundled-runtime'
import { ORCAD_EXIT_CONFIGURATION } from './serve-startup/orcad-configuration-exit'
import { enableManagedOrcadCompileCache } from './runtime-launch/orcad-compile-cache'

declare const ORCAD_SERVER_SHA256: string
declare const ORCAD_STARTUP_PREFLIGHT_FLAG: string

function failLaunch(error: unknown): never {
  console.error('orcad: failed to launch:', error)
  process.exit(ORCAD_EXIT_CONFIGURATION)
}

let loadServer: (() => void) | undefined

try {
  if (!handoffToBundledOrcad()) {
    assertOrcadServerRuntime()
    const entry = realpathSync(process.argv[1] ?? __filename)
    const server = join(dirname(entry), ORCAD_SERVER_ENTRY_FILENAME)
    if (createHash('sha256').update(readFileSync(server)).digest('hex') !== ORCAD_SERVER_SHA256) {
      throw new Error('The Orca server does not match its launcher')
    }
    loadServer = () => {
      enableManagedOrcadCompileCache(dirname(entry))
      // Run the same probe in its verified slot without loading the entire server twice.
      if (process.argv[2] === ORCAD_STARTUP_PREFLIGHT_FLAG && process.argv.length === 4) {
        void import('./runtime-launch/orcad-process-entry').then(
          ({ runOrcadPreflightCommand }) => runOrcadPreflightCommand(),
          failLaunch
        )
        return
      }
      createRequire(entry)(server)
    }
  }
} catch (error) {
  failLaunch(error)
}

loadServer?.()
