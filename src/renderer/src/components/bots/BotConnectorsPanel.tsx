import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { BotConnectorsSection } from '../settings/bots/BotConnectorsSection'
import { useBotForWorkspace } from './bot-workspace'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { useBotHostHas } from '@/lib/bot-host-status'
import { BOTS_SHARE_CONNECTOR_ACTIONS_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import { botRefKey, botCreationHostId, ownBotHost } from '@/lib/bot-hosts'
import { useSharedBotHostOf } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import type { Bot } from '../../../../shared/bot-types'

/** The bot page's Connectors tab: the same list as Settings › Bots › Connectors. */
export default function BotConnectorsPanel(): React.JSX.Element | null {
  const workspaceId = useAppStore((s) => s.activeWorktreeId)
  const bot = useBotForWorkspace(workspaceId)
  return bot ? <BotConnectorsPanelBody key={botRefKey(bot)} bot={bot} /> : null
}

function BotConnectorsPanelBody({ bot }: { bot: Bot }): React.JSX.Element {
  // Its server is down: the list stays as last read, with its actions off until it's back. A teammate
  // changes a shared agent's connectors as its owner does, unless its host is too old to let them.
  const offline = useBotHostOffline(bot.hostId)
  const t = useTranslate()
  const frame = window.frameElement
  const [status, setStatus] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!frame) {
      return
    }
    const refresh = (): void => {
      const matches =
        frame.getAttribute('data-companion-id') === bot.id &&
        bot.hostId === botCreationHostId(ownBotHost().hostId)
      setStatus(matches ? frame.getAttribute('data-companion-status') : null)
    }
    const observer = new MutationObserver(refresh)
    observer.observe(frame, { attributeFilter: ['data-companion-id', 'data-companion-status'] })
    refresh()
    return () => observer.disconnect()
  }, [frame, bot.hostId, bot.id])
  const actionsAllowed = useBotHostHas(bot.hostId, BOTS_SHARE_CONNECTOR_ACTIONS_CAPABILITY)
  const readOnly = useSharedBotHostOf(bot.hostId) !== null && !actionsAllowed
  return (
    <div className="scrollbar-sleek @container/connectors-panel flex min-h-0 flex-1 flex-col overflow-y-auto px-2 py-3">
      {status && !readOnly && (
        <section className="mx-2 mb-3 rounded-lg border bg-muted/30 p-3 text-sm">
          <div className="font-medium">
            {t('bots.companion.title', 'Cogniton World · Platform connector')}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{status}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t(
              'bots.companion.description',
              'Automatically sync devices, agents, bots and deployments without calling a model.'
            )}
          </p>
          <button
            type="button"
            className="mt-2 text-xs font-medium text-primary hover:underline"
            onClick={() => frame?.dispatchEvent(new CustomEvent('cogniton-open-platform'))}
          >
            {t('bots.companion.open', 'View personal world model')}
          </button>
        </section>
      )}
      <fieldset disabled={offline || readOnly} className="contents">
        <BotConnectorsSection bot={bot} readOnly={readOnly} />
      </fieldset>
    </div>
  )
}
