import { Users } from 'lucide-react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { WorldPanel } from '../../world/WorldPanel'
import { worldStyles } from '../../world/WorldControls'
import { useThemedStyles } from '../../theme/themed-styles'
import { useState } from 'react'
import { StyleSheet, Pressable, Text, View } from 'react-native'
import { ListGroup, SectionHeader } from '../../components/list/ListGroup'
import { SheetHeader } from '../../components/nav-bar/SheetHeader'
import { SwitchRow } from '../../host-screen/workspace-options/workspace-option-rows'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { spacing } from '../../theme/mobile-theme'
import type { HomeBotRow } from '../bots/home-bot-rows'

export type HomeBotsFilter = { needsYouOnly: boolean; showPaused: boolean }

export const DEFAULT_HOME_BOTS_FILTER: HomeBotsFilter = { needsYouOnly: false, showPaused: true }

/** How many choices differ from the defaults; the filter button shows it. */
export function homeBotsFilterCount(filter: HomeBotsFilter): number {
  return [
    filter.needsYouOnly !== DEFAULT_HOME_BOTS_FILTER.needsYouOnly,
    filter.showPaused !== DEFAULT_HOME_BOTS_FILTER.showPaused
  ].filter(Boolean).length
}

/** The rows the search and filter leave: a name or its computer's name starting with the words typed. */
export function filterHomeBotRows(
  rows: readonly HomeBotRow[],
  query: string,
  filter: HomeBotsFilter
): readonly HomeBotRow[] {
  const words = query.trim().toLowerCase()
  if (words === '' && homeBotsFilterCount(filter) === 0) {
    return rows
  }
  return rows.filter(
    (row) =>
      (!filter.needsYouOnly || row.needsYou > 0) &&
      (filter.showPaused || row.kind !== 'bot' || !row.bot.paused) &&
      (words === '' ||
        row.title.toLowerCase().includes(words) ||
        row.hostLabel.toLowerCase().includes(words))
  )
}

export function ContactManagement(props: {
  filter: HomeBotsFilter
  onFilterChange: (filter: HomeBotsFilter) => void
}) {
  const t = useMobileTranslation()
  const s = useThemedStyles(worldStyles)
  const [showFilters, setShowFilters] = useState(false)
  const count = homeBotsFilterCount(props.filter)
  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => setShowFilters(true)}
        style={({ pressed }) => [s.searchBar, s.center, { height: 48 }, pressed && s.dim]}
      >
        <Users size={24} strokeWidth={1.75} color={s.text.color} />
        <Text style={s.text}>{t('inbox.manage', 'Manage contacts')}</Text>
        {count ? <Text style={s.secondary}>{count}</Text> : null}
      </Pressable>
      <WorldPanel visible={showFilters} onRequestClose={() => setShowFilters(false)}>
        <SafeAreaView style={s.page}>
          <View style={styles.header}>
            <SheetHeader
              title={t('inbox.manage', 'Manage contacts')}
              leading={{
                label: t('agents.filterSheet.reset', 'Reset'),
                onPress: () => props.onFilterChange(DEFAULT_HOME_BOTS_FILTER),
                disabled: count === 0
              }}
              trailing={{
                label: t('agents.filterSheet.done', 'Done'),
                onPress: () => setShowFilters(false)
              }}
            />
          </View>
          {/* Positive switches, on by default where nothing is hidden, as Workspace options. */}
          <SectionHeader title={t('agents.filterSheet.show', 'Show')} first />
          <ListGroup>
            <SwitchRow
              label={t('home.bots.filterNeedsYou', 'Needs you only')}
              value={props.filter.needsYouOnly}
              onChange={(needsYouOnly) => props.onFilterChange({ ...props.filter, needsYouOnly })}
            />
            <SwitchRow
              label={t('home.bots.filterPaused', 'Paused')}
              accessibilityLabel={t('home.bots.filterPausedLabel', 'Show paused bots')}
              value={props.filter.showPaused}
              onChange={(showPaused) => props.onFilterChange({ ...props.filter, showPaused })}
            />
          </ListGroup>
        </SafeAreaView>
      </WorldPanel>
    </>
  )
}

const styles = StyleSheet.create({ header: { marginBottom: spacing.xs } })
