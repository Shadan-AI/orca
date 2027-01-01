import {
  SendParams,
  ConversationCommandParams
} from '../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { Bot } from '../../../shared/bot-types'
import { finishedListingIds } from '../../../shared/agent-session/options/model-catalog/structured-agent-session-listing-verified-ids'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { botWorkspaceSelector } from '../bot-chat-replacement'
import { gatewayCatalog, gatewaySupervised } from './model-gateway'
import { digest, type Binding } from './managed-binding-store'

const publicId = (id: string) => !!id && id.length <= 256 && !/\p{Cc}/u.test(id)

export function managedLaunchDigest(bot: Bot) {
  return digest([bot.agent, bot.folderWorkspaceId, bot.permissionMode, bot.launch])
}

// Do not expose account identifiers, paths, arbitrary provider descriptions or
// static menu seeds. A digest excludes order and timestamps of repeated probes.
export async function managedModels(runtime: OrcaRuntimeService, bot: Bot, local = false) {
  if (!local && bot.agent !== 'codex') {
    throw new Error('MODEL_LIST_UNSUPPORTED')
  }
  const allowed = local ? null : await gatewayCatalog(bot.agent)
  if (allowed) {
    const profile = managedLaunchDigest(bot)
    return { profile, revision: digest([profile, allowed]), models: allowed }
  }
  const workspacePath = await runtime.resolveStructuredAgentCatalogWorkspacePath(
    botWorkspaceSelector(bot)
  )
  const catalog = await runtime.structuredAgentModelCatalog()
  if (!catalog || !workspacePath) {
    throw new Error('MODEL_LIST_UNAVAILABLE')
  }
  // A progressive picker may return on the first page, before account/read finishes.
  // Allow the 15s provider probe to finish within the editor's 25s request.
  const deadline = Date.now() + 20_000
  const listing = await catalog.read({
    agent: 'codex',
    workspacePath,
    verifiedOnly: true,
    waitForListing: true,
    progress: false,
    relist: true,
    deadline
  })
  if (
    Date.now() >= deadline ||
    listing.origin === 'unknown' ||
    listing.waitExpired ||
    !finishedListingIds(listing)
  ) {
    throw new Error('MODEL_LIST_UNVERIFIED')
  }
  const models = listing.models
    .filter((row) => publicId(row.id) && row.id !== 'configured-default')
    .map((row) => ({
      id: row.id,
      efforts:
        row.effortsKnown === false || row.levelVariants
          ? []
          : [
              ...new Set(
                [...(row.efforts ?? []), ...(row.chatEfforts ?? [])]
                  .map((o) => o.value)
                  .filter((v) => publicId(v) && v.length <= 64)
              )
            ].sort()
    }))
    .sort((a, b) => a.id.localeCompare(b.id))
  if (
    !models.length ||
    models.length > 512 ||
    new Set(models.map((row) => row.id)).size !== models.length
  ) {
    throw new Error('MODEL_LIST_UNVERIFIED')
  }
  const profile = managedLaunchDigest(bot)
  return { profile, revision: digest([profile, models]), models }
}

type Launch = Pick<Binding, 'agent' | 'model' | 'profile' | 'choice' | 'accountId'>
export function sameLaunch(bot: Bot, binding: Launch) {
  return (
    (binding.choice?.target
      ? !binding.accountId &&
        !!binding.profile &&
        binding.choice.target.agent === binding.agent &&
        bot.agent !== 'cursor'
      : bot.agent === binding.agent) &&
    bot.launch?.model === binding.model &&
    (!binding.profile || managedLaunchDigest(bot) === binding.profile)
  )
}

export const frozenOptions = (binding: Launch) => {
  const choice = binding.choice
  return choice?.model
    ? { model: choice.model, ...(choice.effort ? { effort: choice.effort } : {}) }
    : undefined
}

export async function checkedLaunch(
  runtime: OrcaRuntimeService,
  bot: Bot,
  binding: Launch
): Promise<Bot> {
  if (!sameLaunch(bot, binding)) {
    throw new Error('AGENT_CHANGED')
  }
  const choice = binding.choice
  if (!choice) {
    return bot
  }
  if (binding.accountId || !binding.profile) {
    throw new Error('BOT_FORBIDDEN')
  }
  if (choice.target) {
    const { agent, source } = choice.target
    if (!gatewaySupervised() || choice.revision !== digest(['dispatch/v1', binding.profile])) {
      throw new Error('MODEL_CHANGED')
    }
    if (source !== 'local') {
      if (agent === 'codebuddy' || !choice.model || choice.effort !== undefined) {
        throw new Error('MODEL_CHANGED')
      }
    } else if (choice.model === null) {
      if (choice.effort !== undefined) {
        throw new Error('MODEL_CHANGED')
      }
    } else if (agent === 'codex') {
      const listing = await managedModels(runtime, bot, true)
      const row = listing.models.find((m) => m.id === choice.model)
      if (!row || (choice.effort !== undefined && !row.efforts.includes(choice.effort))) {
        throw new Error('MODEL_CHANGED')
      }
    } else if (
      bot.agent !== agent ||
      bot.launch?.model !== choice.model ||
      choice.effort !== undefined
    ) {
      throw new Error('MODEL_CHANGED')
    }
    const options =
      bot.agent === agent && bot.launch?.model === choice.model && source === 'local'
        ? { ...bot.launch.options }
        : {}
    if (choice.effort) {
      options.effort = choice.effort
    }
    return { ...bot, agent, launch: choice.model ? { model: choice.model, options } : undefined }
  }
  const catalog = await managedModels(runtime, bot)
  if (binding.profile !== catalog.profile || choice.revision !== catalog.revision) {
    throw new Error('MODEL_CHANGED')
  }
  // A verified request to follow the Bot retains the listing proof but
  // never sends a synthetic model ID to the provider.
  if (choice.model === null) {
    if (binding.model || choice.effort !== undefined) {
      throw new Error('MODEL_CHANGED')
    }
    return bot
  }
  const row = catalog.models.find((m) => m.id === choice.model)
  if (!row || (choice.effort !== undefined && !row.efforts.includes(choice.effort))) {
    throw new Error('MODEL_CHANGED')
  }
  const options = { ...bot.launch?.options }
  // A different model has its own effort default. Never mutate the Bot's shared preferences.
  if (choice.effort) {
    options.effort = choice.effort
  } else if (choice.model !== bot.launch?.model) {
    delete options.effort
  }
  return { ...bot, launch: { model: choice.model, options } }
}

// The native journal freezes per-message options. Resting choices come from the
// conversation record. An explicit request cannot rely on an unknown default.
export function admittedOptions(
  binding: Launch,
  recorded?: Readonly<Record<string, string>>,
  sent?: { model?: string; effort?: string }
) {
  const model = sent?.model ?? recorded?.model
  const effort = sent?.effort ?? recorded?.effort
  const expected = binding.choice?.target
    ? binding.choice.model
    : (binding.choice?.model ?? binding.model)
  if (
    (expected && model !== expected) ||
    (binding.choice?.effort && effort !== binding.choice.effort)
  ) {
    throw new Error('MODEL_CHANGED')
  }
  return { model, effort }
}

export async function checkedComposerInput(
  binding: Binding,
  host: StructuredAgentSessionHost,
  input: unknown
) {
  if (input && typeof input === 'object' && 'command' in input) {
    const { command, instructions } = ConversationCommandParams.parse(input)
    if (command !== 'compact') {
      throw new Error('BOT_FORBIDDEN')
    }
    return { body: undefined, instructions }
  }
  const fields = SendParams.parse(input)
  const target = fields.targetSelection
  if (
    target &&
    (target.agent !== binding.agent ||
      target.permissionMode ||
      (target.options && Object.keys(target.options).length))
  ) {
    throw new Error('AGENT_CHANGED')
  }
  const explicitModels = [fields.options?.model, fields.selection?.model].filter(Boolean)
  if (explicitModels.length) {
    // An unspecified launch model follows Codex. The composer echoes the model
    // of this conversation even when the person did not ask for a switch.
    const current =
      (binding.choice?.target ? binding.choice.model : (binding.choice?.model ?? binding.model)) ??
      (await host.readOptions(binding.sessionId)).current.model
    if (!current || explicitModels.some((model) => model !== current)) {
      throw new Error('MODEL_CHANGED')
    }
  }
  const effort = binding.choice?.effort
  if (effort && [fields.options?.effort, fields.selection?.effort].some((e) => e && e !== effort)) {
    throw new Error('MODEL_CHANGED')
  }
  return { body: fields.body, instructions: undefined }
}
