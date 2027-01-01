import type { Bot } from '../../shared/bot-types'
import type { Repo } from '../../shared/repository/repo-types'
import { botLinkedSkillsFolder, linkedSkillProjects } from './bot-skill-projects'
import {
  getBotProjectDisabledSkills,
  mergeBotEffectiveSkillRepoIds,
  type BotProjectRuntimeEnvStore
} from './bot-project-runtime-env'

export function scrubInstalledBotTools(deps: {
  scrubToolSecrets?: (bot: Bot) => Promise<void>
  botsAtInstall?: readonly Bot[]
}) {
  // The host's bots at install move their saved values out now, not when each next launches.
  const scrub = deps.scrubToolSecrets
  if (scrub) {
    void Promise.allSettled((deps.botsAtInstall ?? []).map((bot) => scrub(bot))).then((results) => {
      for (const result of results) {
        if (result.status === 'rejected') {
          console.warn(
            "[bots] moving a bot's saved tool values failed; its next launch retries",
            result.reason
          )
        }
      }
    })
  }
}
/** The bot's linked-skills folder brought up to date; rejects when it can't be. */
export async function syncBotLinkedSkills(
  bot: Bot,
  store: BotProjectRuntimeEnvStore & { getRepos: () => readonly Repo[] }
) {
  const ids = mergeBotEffectiveSkillRepoIds(bot, store)
  const disabled = getBotProjectDisabledSkills(bot, store)
  const linked = await linkedSkillProjects(
    { ...bot, skillProjects: ids },
    store.getRepos(),
    botLinkedSkillsFolder(bot.id),
    disabled
  )
  return { linked, ids, disabled }
}
