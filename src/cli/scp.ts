import type { CommandSpec } from './discovery/command-spec'
import catalog from './scp-actions.json'

type Action = {
  type: string
  method: string
  path: string
  uri: string
  spec: CommandSpec
}

const declarations: Record<string, string[]> = catalog

// This is a local command provider. It never grants a model access to a terminal.
// Target flags and session identity are checked by the ordinary CLI dispatcher.
export function cliActions(specs: CommandSpec[]): Action[] {
  return specs.flatMap((spec) => {
    const path = `/orca/${spec.path.join('/')}`
    const entry = declarations[path]
    if (!entry || spec.hidden || spec.argumentMode === 'passthrough') {
      return []
    }
    const [type, method] = entry
    const uri = `cogniton://local/cognitons/orca/actions/cli.${spec.path.join('.')}`
    return [{ type, method, path, uri, spec }]
  })
}

type Resolution = { output: unknown } | { argv: string[]; action: Action }

export function resolveScp(argv: string[], specs: CommandSpec[]): Resolution {
  const [method, path, ...args] = argv
  const actions = cliActions(specs)
  if (method === 'read' && path === '/') {
    const options = args.filter((arg) => arg !== '--json')
    if (options.some((arg) => !/^--(intent=.+|offset=\d+)$/.test(arg))) {
      throw new Error('Use orca read / [--intent=bot] [--offset=0]')
    }
    const intent = options
      .find((arg) => arg.startsWith('--intent='))
      ?.slice(9)
      .toLowerCase()
    const offset = Number(options.find((arg) => arg.startsWith('--offset='))?.slice(9) ?? 0)
    const matches = actions.filter(
      (a) => !intent || `${a.path} ${a.spec.summary}`.toLowerCase().includes(intent)
    )
    if (intent) {
      const score = (a: Action) =>
        a.path.startsWith(`/orca/${intent}/`) ? 2 : Number(a.path.includes(`/${intent}`))
      matches.sort((a, b) => score(b) - score(a))
    }
    return {
      output: {
        provider: 'local-cli',
        actions: matches
          .slice(offset, offset + 8)
          .map(({ path, method, type }) => ({ path, method, type })),
        nextOffset: offset + 8 < matches.length ? offset + 8 : undefined
      }
    }
  }
  const action = actions.find((a) => path === a.path || path === a.uri)
  if (!action) {
    throw new Error('SCP_UNAVAILABLE')
  }
  if (
    method === 'read' &&
    (action.method === 'write' || path === action.uri || args.includes('--describe'))
  ) {
    const { spec, ...contract } = action
    return {
      output: {
        ...contract,
        summary: spec.summary,
        usage: spec.usage,
        flags: spec.allowedFlags,
        writeFlags: spec.allowedFlags.includes('download') ? ['download', 'out'] : undefined
      }
    }
  }
  // The connector read commands also have a file-producing mode. Never permit
  // downloads via the read primitive, even with the --flag=value syntax.
  const download =
    action.spec.allowedFlags.includes('download') &&
    args.some((arg) => /^--(?:download|out)(?:=|$)/.test(arg))
  const required = download ? 'write' : action.method
  if (method !== required || args.includes('--describe')) {
    throw new Error('SCP_METHOD_DENIED')
  }
  return { argv: [...action.spec.path, ...args], action: { ...action, method: required } }
}
