import { runProcess, spawnProcess } from '@orca/process-host'
import { access, realpath } from 'node:fs/promises'
import { dirname, delimiter } from 'node:path'

const macProfile = String.raw`(version 1)
(deny default)
(allow process-exec process-fork)
(allow signal (target self))
(allow sysctl-read file-read-metadata)
(allow file-read* (literal "/") (subpath "/bin") (subpath "/usr/lib")
 (subpath "/System/Library") (subpath "/usr/bin") (literal (param "NODE"))
 (subpath "/usr/local/lib/node_modules/npm") (subpath "/opt/homebrew/lib/node_modules/npm")
 (literal "/usr/local/bin/npm") (literal "/usr/local/bin/npx")
 (literal "/opt/homebrew/bin/npm") (literal "/opt/homebrew/bin/npx")
 (literal "/private/var/select/sh") (subpath "/private/var/db/timezone") (literal "/private/etc/localtime"))
(allow file-read* file-write* (subpath (param "WORK")) (literal "/dev/null") (literal "/dev/zero"))
(deny file-write* (literal (param "WORK")))
(allow file-read* (literal "/dev/random") (literal "/dev/urandom"))
(allow mach-lookup (global-name "com.apple.system.logger") (global-name "com.apple.bsd.dirhelper"))`

async function platform(cwd: string, network: boolean) {
  if (process.platform === 'darwin') {
    const profile = macProfile + (network ? '\n(allow network-outbound (remote tcp))' : '')
    const node = await realpath(process.execPath)
    return {
      file: '/usr/bin/sandbox-exec',
      args: ['-D', `WORK=${cwd}`, '-D', `NODE=${node}`, '-p', profile],
      home: cwd,
      path: [dirname(node), '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', '/bin'].join(
        delimiter
      )
    }
  }
  if (process.platform === 'linux') {
    const mounts: string[] = []
    for (const path of [
      '/usr',
      '/lib',
      '/lib64',
      '/bin',
      ...(network ? ['/etc/resolv.conf', '/etc/hosts', '/etc/ssl'] : [])
    ]) {
      if (
        await access(path).then(
          () => true,
          () => false
        )
      ) {
        mounts.push('--ro-bind', path, path)
      }
    }
    return {
      file: '/usr/bin/bwrap',
      args: [
        '--die-with-parent',
        '--unshare-all',
        ...(network ? ['--share-net'] : []),
        ...mounts,
        '--dev',
        '/dev',
        '--proc',
        '/proc',
        '--bind',
        cwd,
        '/work',
        '--chdir',
        '/work',
        '--'
      ],
      home: '/work',
      path: '/usr/local/bin:/usr/bin:/bin'
    }
  }
  throw new Error('BUILD_SANDBOX_UNAVAILABLE')
}

export async function planBuildCommand(cwd: string, network: boolean, command: string) {
  const { file, args, home, path } = await platform(cwd, network)
  // The child cannot inherit a terminal environment or editor, provider,
  // pairing or project credentials. No login shell and no automatic npm fetch.
  return {
    file,
    args: [...args, '/bin/sh', '-c', command],
    env: {
      PATH: path,
      HOME: home,
      TMPDIR: home,
      LANG: 'en_US.UTF-8',
      CI: '1',
      npm_config_cache: `${home}/.build-cache`,
      npm_config_audit: 'false',
      npm_config_fund: 'false',
      npm_config_update_notifier: 'false',
      ...(network ? {} : { npm_config_offline: 'true' })
    }
  }
}

export async function sandboxAvailable(cwd: string, network: boolean) {
  try {
    const { file, args, env } = await planBuildCommand(cwd, network, 'printf ready')
    await access(file)
    const result = await runProcess({ program: file, args, cwd, env, timeoutMs: 3000 })
    return !result.timedOut && result.code === 0 && result.stdout === 'ready'
  } catch {
    return false
  }
}

export function runBuildCommand(
  cwd: string,
  { file, args, env }: Awaited<ReturnType<typeof planBuildCommand>>,
  current: () => Promise<boolean>
) {
  return new Promise<{
    exitCode: number | null
    output: string
    aborted: boolean
    truncated: boolean
  }>((resolve, reject) => {
    const child = spawnProcess({
      program: file,
      args,
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true
    })
    let bytes = 0,
      aborted = false,
      finished = false
    const chunks: Buffer[] = []
    const collect = (chunk: Buffer) => {
      if (bytes < 65536) {
        chunks.push(chunk.subarray(0, 65536 - bytes))
      }
      bytes += chunk.length
    }
    const endGroup = () => {
      if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          /* exited */
        }
      }
    }
    const abort = () => {
      if (!finished) {
        aborted = true
        endGroup()
      }
    }
    for (const stream of [child.stdout, child.stderr]) {
      stream?.on('data', collect)
      stream?.on('error', abort)
    }
    const timeout = setTimeout(abort, 60000)
    // Keep at most one grant check in flight. The command deadline also bounds a stalled check.
    let delay = 500
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      try {
        if (!(await current())) {
          abort()
        }
      } catch {
        abort()
      }
      if (!finished && !aborted) {
        delay = Math.min(1500, delay * 2)
        timer = setTimeout(check, delay)
      }
    }
    timer = setTimeout(check, delay)
    const dispose = () => {
      finished = true
      clearTimeout(timeout)
      clearTimeout(timer)
      process.removeListener('exit', abort)
      process.removeListener('disconnect', abort)
    }
    process.once('exit', abort)
    process.once('disconnect', abort)
    child.once('error', () => {
      dispose()
      reject(new Error('BUILD_NOT_STARTED'))
    })
    child.once('exit', () => {
      dispose()
      endGroup()
    })
    child.once('close', (exitCode) => {
      dispose()
      resolve({
        exitCode,
        aborted,
        truncated: bytes > 65536,
        output: Buffer.concat(chunks).toString('utf8').replaceAll(cwd, '<project>')
      })
    })
  })
}
