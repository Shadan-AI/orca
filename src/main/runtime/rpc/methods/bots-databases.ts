import { BotDatabaseManage } from '../../../../shared/rpc-contract/bot-database-params'
import { BotDatabases } from '../../../bots/managed/bot-databases'
import { workbenchLease } from '../../../bots/managed/managed-session'
import { defineMethod, InvalidArgumentError } from '../core'

export const BOT_DATABASE_METHODS = [
  defineMethod({
    name: 'bots.database.manage',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: BotDatabaseManage,
    handler: async (command, context) => {
      const { runtime, caller } = context
      const lease = workbenchLease(caller)
      const authorized = () =>
        Boolean(
          lease &&
          lease === workbenchLease(caller) &&
          !context.signal?.aborted &&
          !context.plugin &&
          !context.orchestrationCaller &&
          context.callerScope?.kind !== 'bot-share' &&
          runtime.bots.enabled() &&
          runtime.bots.list().some((bot) => bot.id === command.botId)
        )
      if (!authorized()) {
        throw new InvalidArgumentError('DATABASE_DENIED')
      }
      try {
        const sources = await new BotDatabases(command.botId).manage(command, authorized)
        if (!authorized()) {
          throw new Error('DATABASE_DENIED')
        }
        return { sources }
      } catch (error) {
        const code = error instanceof Error ? error.message : ''
        return {
          error: [
            'DATABASE_PATH',
            'DATABASE_READ_FAILED',
            'DATABASE_DUPLICATE',
            'DATABASE_DENIED'
          ].includes(code)
            ? code
            : 'DATABASE_STORAGE'
        }
      }
    }
  })
]
