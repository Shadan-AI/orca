import { isAbsolute } from 'node:path'
import { isLegacyAgentSessionAccountHome } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { Bot } from '../../shared/bot-types'
import { overlayEnvironmentVariables } from '../../shared/shell/launch/environment-overlay'
import { botsRootFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { trustBotHome, type BotHomeTrust } from '../bots/bot-home-trust'
import { withClaudeConfigDirEnv } from '../claude/structured/launch/claude-config-dir-pin'
import { resolveHostStructuredAgentLaunchEnvironment } from './agent-session/launch/structured-agent-launch-support'
import { OrcaRuntimeWithBotTeamShare } from './orca-runtime-bot-team-share'
import type { OrcaRuntimeWithStructuredSessionAccountHome as AccountHost } from './session-tabs/chat/structured-session-account-home'

export abstract class OrcaRuntimeWithBotHomes extends OrcaRuntimeWithBotTeamShare {
  abstract resolveStructuredAgentAccountHome(
    ...args: Parameters<AccountHost['resolveStructuredAgentAccountHome']>
  ): ReturnType<AccountHost['resolveStructuredAgentAccountHome']>
  abstract resolveStructuredAgentLaunchAccountHome(
    ...args: Parameters<AccountHost['resolveStructuredAgentLaunchAccountHome']>
  ): ReturnType<AccountHost['resolveStructuredAgentLaunchAccountHome']>

  protected botHomeDependencies() {
    const trustHome: BotHomeTrust = (bot, launch) =>
      trustBotHome(
        bot,
        botsRootFolder(),
        () => this.homeTrustEnvironment(bot, launch?.record),
        launch
      )
    return { botsRoot: botsRootFolder, filesystem: localBotHomeFilesystem, trustHome }
  }

  /** Only the host's launch settings and selected account can direct trust writes. */
  private async homeTrustEnvironment(bot: Bot, record?: AgentSessionRecord) {
    const env = await resolveHostStructuredAgentLaunchEnvironment(
      bot.agent,
      this.requireStore().getSettings()
    )
    if (bot.agent === 'cursor') {
      return env
    }
    const account = record
      ? ((await this.resolveStructuredAgentLaunchAccountHome(record)) ?? record.accountHome)
      : await this.resolveStructuredAgentAccountHome(bot.agent, 'read', {
          permissionMode: bot.permissionMode
        })
    if (!isLegacyAgentSessionAccountHome(account) || !isAbsolute(account.path)) {
      return null
    }
    if (bot.agent === 'claude') {
      return withClaudeConfigDirEnv(env, account.path)
    }
    if (bot.agent === 'antigravity' && account.variable !== 'GEMINI_HOME') {
      return null
    }
    return overlayEnvironmentVariables(env, { [account.variable]: account.path }, process.platform)
  }
}
