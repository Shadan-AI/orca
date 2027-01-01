import '../../memory/host-malloc-tunables-claim'
import '../../ipc/pty/host-env/inherited-orca-identity-claim'
import '../../layout-owner/server-layout-owner-claim'
import { installFatalSignalListenerGuard } from '../../crash-reporting/fatal-signal-listener-guard'
import { ORCAD_PROFILE_PREFLIGHT_FLAG } from '../../../shared/remote-runtime/orcad-distribution/orcad-profile-preflight'
import { ORCAD_STARTUP_FAILURE_PREFIX } from '../../../shared/remote-runtime/orcad-lifecycle/orcad-startup-failure'
import { resolveOrcadExitCode } from '../serve-startup/orcad-exit-code'
import { runOrcadProfilePreflight } from './orcad-profile-preflight'

// A fatal V8 trap must crash, never spin on a JS fault-signal listener.
installFatalSignalListenerGuard()

export function failStartup(error: unknown): never {
  console.error(ORCAD_STARTUP_FAILURE_PREFIX, error)
  process.exit(resolveOrcadExitCode(error))
}

export function runOrcadPreflightCommand(): void {
  void runOrcadProfilePreflight(process.argv[3], {
    nativeFeatures: process.argv[2] === ORCAD_PROFILE_PREFLIGHT_FLAG,
    servedUserDataPath: process.argv[4]
  })
    // The owner reads EOF; lingering native handles must not keep this probe alive.
    .then(() => process.stdout.write('', () => process.exit(0)))
    .catch(failStartup)
}
