import { runProcess } from '@orca/process-host'
import { missingNodeRuntime, withBundledNodePath } from './bundled-node-path'
import { ManagedRuntimeStartError } from './managed-runtime-release'

const VALIDATE_TIMEOUT_MS = 60_000

/** Run `<program> --version` without user credentials; reject unless it answers `expected`. */
export async function requireRuntimeAnswersVersion(
  program: string,
  label: string,
  expected: string,
  answers: (stdout: string) => boolean,
  signal: AbortSignal,
  /** Added to the inherited environment, e.g. to keep a self-updating CLI from updating. */
  env?: Readonly<Record<string, string>>
): Promise<void> {
  const launch = async (extra?: Readonly<Record<string, string>>) =>
    runProcess({
      program,
      args: ['--version'],
      env: await withBundledNodePath({ ...process.env, ...extra }),
      timeoutMs: VALIDATE_TIMEOUT_MS,
      signal
    })
  let result: Awaited<ReturnType<typeof runProcess>> | undefined
  try {
    result = await launch(env)
    if (result.code !== 0 && missingNodeRuntime(`${result.stderr}\n${result.stdout}`)) {
      console.warn(`[managed-runtime] ${label} is retrying with the bundled Node runtime`)
      result = await launch(env)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!missingNodeRuntime(message)) {
      throw new ManagedRuntimeStartError(
        message,
        { kind: 'exit', exit: { code: null, signal: null, processless: true }, stderr: '' },
        { cause: error }
      )
    }
    console.warn(`[managed-runtime] ${label} is retrying with the bundled Node runtime`)
    try {
      result = await launch(env)
    } catch (retry) {
      const retryMessage = retry instanceof Error ? retry.message : String(retry)
      throw new ManagedRuntimeStartError(
        retryMessage,
        { kind: 'exit', exit: { code: null, signal: null, processless: true }, stderr: '' },
        { cause: retry }
      )
    }
  }
  if (!result) {
    throw new ManagedRuntimeStartError(`${label} did not answer`, {
      kind: 'timeout',
      timeoutMs: VALIDATE_TIMEOUT_MS
    })
  }
  signal.throwIfAborted()
  if (result.timedOut) {
    throw new ManagedRuntimeStartError(`${label} did not answer`, {
      kind: 'timeout',
      timeoutMs: VALIDATE_TIMEOUT_MS
    })
  }
  if (result.code !== 0) {
    throw new ManagedRuntimeStartError(`${label} exited`, {
      kind: 'exit',
      exit: { code: result.code, signal: result.signal, processless: false },
      stderr: result.stderr
    })
  }
  const answered = result.stdout.trim()
  if (!answers(answered)) {
    throw new ManagedRuntimeStartError(`${label} answered with another version`, {
      kind: 'version',
      answered,
      expected
    })
  }
}
