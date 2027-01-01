export function modelArgument(arg: string, codex: boolean) {
  if (arg === '--model' || (codex && arg === '-m')) {
    return null
  }
  if (arg.startsWith('--model=')) {
    return arg.slice(8)
  }
  if (codex && arg.startsWith('-m')) {
    return arg.replace(/^-m=?/, '')
  }
  return undefined
}

// The gateway selects a provider and catalog at launch, before Codex parses argv.
export function terminalModel(args: string[], agent: string) {
  for (const [index, arg] of args.entries()) {
    if (arg === '--') {
      break
    }
    const value = modelArgument(arg, agent === 'codex')
    if (value === undefined) {
      continue
    }
    const model = value ?? args[index + 1]
    if (agent === 'claude') {
      return model
    }
    return model && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,126}$/.test(model) ? model : undefined
  }
  return undefined
}
