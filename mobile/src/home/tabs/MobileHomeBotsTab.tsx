import { Bot, CirclePlus } from 'lucide-react-native'
import { useCallback, useMemo, useState } from 'react'
import { ActivityIndicator, ScrollView, View } from 'react-native'
import { MobileBotsListEnd } from '../../bots/MobileBotsSectionHeader'
import { pairedHostIdOfBotsKey } from '../../bots/host-bots-read'
import { ListGroup } from '../../components/list/ListGroup'
import { HostUpdateNotice } from '../../host-update-notice/HostUpdateNotice'
import { MobileNoMatchState } from '../../components/feedback/MobileStateView'
import { WorldMenu } from '../../world/WorldPanel'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useResponsiveLayout } from '../../layout/responsive-layout'
import { layout, spacing } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import type { HomeBotRow, HomeBots, HomeBotsUnavailable } from '../bots/home-bot-rows'
import type { Translate } from '../../i18n/mobile-i18n'
import { ContactRows } from '../../world/ContactRows'
import {
  WorldTitle,
  WorldIconButton,
  DirectorySearch,
  worldStyles
} from '../../world/WorldControls'
import { useWorldColors } from '../../world/world-theme'
import { useHomeNewGroup } from '../bots/use-home-new-group'
import {
  MobileSharedAgentRequestRows,
  useSharedAgentRequests
} from '../bots/MobileSharedAgentRequestRows'
import type { MobileHomeData } from '../use-mobile-home-data'
import {
  DEFAULT_HOME_BOTS_FILTER,
  filterHomeBotRows,
  homeBotsFilterCount,
  ContactManagement
} from './MobileHomeBotsBottomBar'
import { MobileHomeTabEmpty } from './MobileHomeTabEmpty'

/** Every bot on every paired computer and the servers they relay, needs-you first. */
export function MobileHomeBotsTab(props: {
  data: MobileHomeData
  bottomInset: number
  active: boolean
  /** Absent when no connected computer takes a new bot. */
  onNewBot?: () => void
  onOpenBot: (row: HomeBotRow, paneKey?: string) => void
}) {
  const colors = useWorldColors()
  const styles = useThemedStyles(stylesSheet)
  const s = useThemedStyles(worldStyles)
  const t = useMobileTranslation()
  const { isWideLayout, contentMaxWidth } = useResponsiveLayout()
  const { data } = props
  const title = t('inbox.contacts', 'Contacts')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(DEFAULT_HOME_BOTS_FILTER)
  const [menuOpen, setMenuOpen] = useState(false)
  const { allClients } = data
  const clientOf = useCallback(
    (hostId: string) => allClients.find((entry) => entry.hostId === hostId)?.client ?? null,
    [allClients]
  )
  const newGroup = useHomeNewGroup({
    hosts: data.sortedHosts,
    bots: data.bots,
    hostStates: data.hostStates,
    clientOf,
    router: data.router,
    active: props.active
  })
  const newActions = [
    ...(props.onNewBot
      ? [
          {
            id: 'new-bot',
            label: t('bots.section.newBot', 'New bot'),
            closeBeforePress: true,
            onPress: props.onNewBot
          }
        ]
      : []),
    ...(newGroup.available
      ? [
          {
            id: 'new-group',
            label: t('bots.groups.newGroup', 'New group'),
            closeBeforePress: true,
            onPress: newGroup.start
          }
        ]
      : [])
  ]
  // Home has no manual order, so Reorder… stays on the computer's page.
  const header = (
    <WorldTitle
      title={title}
      action={
        newActions.length > 0 ? (
          <WorldIconButton
            icon={CirclePlus}
            accessibilityLabel={
              newActions.length === 1 ? newActions[0].label : t('home.bots.new', 'New bot or group')
            }
            active={menuOpen}
            // With one choice, + opens it straight away instead of a one-row menu.
            onPress={newActions.length === 1 ? newActions[0].onPress : () => setMenuOpen(true)}
          />
        ) : null
      }
    />
  )
  const tools = (
    <View style={s.listHead}>
      <DirectorySearch
        label={t('home.bots.search', 'Search bots')}
        value={query}
        change={setQuery}
      />
      <ContactManagement filter={filter} onFilterChange={setFilter} />
    </View>
  )
  const chrome = (
    <>
      <WorldMenu visible={menuOpen} actions={newActions} onClose={() => setMenuOpen(false)} />
      {newGroup.sheets}
    </>
  )
  const hostIds = useMemo(() => data.hostCatalog.map((host) => host.id), [data.hostCatalog])
  const requests = useSharedAgentRequests(hostIds)
  const listed = requests.length > 0
  const notice = useMemo(() => homeBotsNotice(data.bots, t, listed), [data.bots, t, listed])
  const { rows } = data.bots
  const listedRows = useWhileActive(rows, props.active)
  const shown = useMemo(
    () => filterHomeBotRows(listedRows, query, filter),
    [listedRows, query, filter]
  )
  if (!data.hostCatalogLoaded) {
    return (
      <>
        {header}
        {tools}
      </>
    )
  }
  if (data.hostCatalog.length === 0) {
    return (
      <>
        {header}
        {tools}
        <MobileHomeTabEmpty
          icon={Bot}
          title={t('home.bots.noBotsTitle', 'No bots yet')}
          message={t('home.bots.pairComputer', 'Pair a computer to see its bots here.')}
        />
      </>
    )
  }
  const narrowed = query.trim() !== '' || homeBotsFilterCount(filter) > 0
  const listStyle = [
    { paddingBottom: props.bottomInset },
    isWideLayout && {
      maxWidth: contentMaxWidth,
      width: '100%' as const,
      alignSelf: 'center' as const
    }
  ]
  return (
    <>
      {header}
      {notice.kind === 'empty' || (notice.kind === 'update' && notice.entries.length === 1)
        ? tools
        : null}
      {notice.kind === 'empty' ? (
        <MobileHomeTabEmpty icon={Bot} title={notice.title} message={notice.message} />
      ) : notice.kind === 'update' && notice.entries.length === 1 && notice.entries[0] ? (
        <HostUpdateNotice
          variant="screen"
          feature={t('home.bots.needsNewerOrca', 'Bots need a newer version.')}
          {...homeBotsUpdateTarget(notice.entries[0])}
          bottomInset={props.bottomInset}
        />
      ) : notice.kind === 'update' ? (
        <ScrollView contentContainerStyle={listStyle}>
          {tools}
          <View style={styles.content}>
            <HomeBotsUpdateRows entries={notice.entries} />
          </View>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={listStyle}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {tools}
          <View style={styles.content}>
            <MobileSharedAgentRequestRows requests={requests} />
            {shown.length === 0 && narrowed ? (
              <MobileNoMatchState
                onClear={() => {
                  setQuery('')
                  setFilter(DEFAULT_HOME_BOTS_FILTER)
                }}
                clearLabel={
                  homeBotsFilterCount(filter) > 0
                    ? t('home.bots.clearSearchAndFilters', 'Clear search and filters')
                    : undefined
                }
              />
            ) : shown.length > 0 ? (
              <ContactRows rows={shown} searching={!!query.trim()} onOpen={props.onOpenBot} />
            ) : null}
            {narrowed ? null : notice.kind === 'waiting' ? (
              <View style={styles.connecting}>
                <ActivityIndicator size="small" color={colors.textSecondary} />
              </View>
            ) : (
              <>
                {notice.lines.length > 0 ? (
                  <MobileBotsListEnd lines={notice.lines} underRows={rows.length > 0} />
                ) : null}
                {notice.updates.length > 0 ? <HomeBotsUpdateRows entries={notice.updates} /> : null}
              </>
            )}
          </View>
        </ScrollView>
      )}
      {chrome}
    </>
  )
}

/** `value` while `active`; hidden, the last shown one, so a hidden tab's search and grouping stay idle. */
function useWhileActive<T>(value: T, active: boolean): T {
  const [kept, setKept] = useState(value)
  if (active && kept !== value) {
    setKept(value)
  }
  return active ? value : kept
}

type HomeBotsNotice =
  | { kind: 'waiting' }
  | { kind: 'empty'; title: string; message: string }
  /** Every computer is too old to list bots: the update notice for each. */
  | { kind: 'update'; entries: readonly HomeBotsUnavailable[] }
  | {
      kind: 'lines'
      lines: { key: string; text: string }[]
      /** Computers too old to list bots, each shown as the update notice under the rows. */
      updates: readonly HomeBotsUnavailable[]
    }

/** What the tab says beside its rows: a wait for a first answer, one empty state when every computer
 *  is too old or switched off, else a quiet line per computer it can't list. */
export function homeBotsNotice(
  bots: Pick<HomeBots, 'rows' | 'unavailable' | 'listable' | 'awaiting'>,
  t: Translate,
  /** Shares offered to this account list above the rows, so the list isn't empty. */
  requests = false
): HomeBotsNotice {
  const empty = bots.rows.length === 0 && !requests
  if (empty && bots.awaiting) {
    return { kind: 'waiting' }
  }
  const reasons = bots.unavailable
  const only = reasons[0]?.reason
  if (
    empty &&
    !bots.listable &&
    (only === 'update' || only === 'off') &&
    reasons.every((entry) => entry.reason === only)
  ) {
    return emptyNotice(only, reasons, t)
  }
  const lines = [
    ...(empty ? [{ key: 'no-bots', text: t('bots.list.noBotsYet', 'No bots yet.') }] : []),
    ...reasons
      .filter((entry): entry is QuietReason => entry.reason !== 'update')
      .map((entry) => ({ key: `${entry.reason}:${entry.key}`, text: endLine(entry, t) }))
  ]
  const updates = distinct(reasons.filter((entry) => entry.reason === 'update'))
  return { kind: 'lines', lines, updates }
}

// Two computers that share a name are still two; one computer listed twice is one.
function distinct(entries: readonly HomeBotsUnavailable[]): HomeBotsUnavailable[] {
  const seen = new Set<string>()
  return entries.filter((entry) => !seen.has(entry.key) && Boolean(seen.add(entry.key)))
}

/** The paired computer, with its Update; a server is named and its computer updates it. */
function homeBotsUpdateTarget(entry: HomeBotsUnavailable) {
  const hostId = pairedHostIdOfBotsKey(entry.key)
  return entry.desktopLabel === undefined && hostId
    ? { hostId, hostName: entry.label }
    : { serverName: entry.label }
}

function HomeBotsUpdateRows(props: { entries: readonly HomeBotsUnavailable[] }) {
  const t = useMobileTranslation()
  return (
    <ListGroup>
      {props.entries.map((entry) => (
        <HostUpdateNotice
          key={entry.key}
          variant="row"
          feature={t('home.bots.needsNewerOrca', 'Bots need a newer version.')}
          {...homeBotsUpdateTarget(entry)}
        />
      ))}
    </ListGroup>
  )
}

type QuietReason = HomeBotsUnavailable & { reason: 'off' | 'unreachable' }

function endLine(entry: QuietReason, t: Translate): string {
  const host = entry.label
  switch (entry.reason) {
    case 'off':
      return t('bots.list.offEnd', 'Bots are off on {{host}}.', { host })
    case 'unreachable':
      return t('bots.list.cantReach', 'Can’t reach {{host}}. Its bots show when it’s back.', {
        host
      })
  }
}

function emptyNotice(
  reason: 'update' | 'off',
  entries: readonly HomeBotsUnavailable[],
  t: Translate
): HomeBotsNotice {
  // Two computers that share a name are still two.
  const one = new Set(entries.map((entry) => entry.key)).size === 1 ? entries[0] : undefined
  if (reason === 'update') {
    return { kind: 'update', entries: distinct(entries) }
  }
  if (!one) {
    return {
      kind: 'empty',
      title: t('home.bots.offManyTitle', 'Bots are off on your computers'),
      message: t(
        'home.bots.offManyBody',
        'To turn them on, open Orca on each computer and go to Settings › Bots › Enable bots.'
      )
    }
  }
  return {
    kind: 'empty',
    title: t('bots.new.botsOffOn', 'Bots are off on {{host}}', { host: one.label }),
    // A server's switch is in its paired computer's Settings › Bots.
    message: one.desktopLabel
      ? t(
          'home.bots.offServerBody',
          'To turn them on, open Orca on {{desktop}} and go to Settings › Bots › Enable bots on {{host}}.',
          { desktop: one.desktopLabel, host: one.label }
        )
      : t(
          'home.bots.offOneBody',
          'To turn them on, open Orca on {{host}} and go to Settings › Bots › Enable bots.',
          { host: one.label }
        )
  }
}

const stylesSheet = themedStyleSheet(() => ({
  content: { paddingHorizontal: layout.screenInset },

  connecting: { alignItems: 'center', paddingVertical: spacing.xl, marginTop: 32 }
}))
