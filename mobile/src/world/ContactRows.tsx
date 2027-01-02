import { useMemo, useState } from 'react'
import { View, Text, Pressable, StyleSheet } from 'react-native'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { MobileBotAvatar } from '../bots/MobileBotAvatar'
import { MobileBotFaceStack } from '../bots/MobileBotFaceStack'
import { mobileBotAvatarSource } from '../bots/host-bot-row-facts'
import type { HomeBotRow } from '../home/bots/home-bot-rows'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { worldStyles } from './WorldControls'
import { useWorldColors } from './world-theme'

export function ContactRows({
  rows,
  onOpen,
  searching
}: {
  rows: readonly HomeBotRow[]
  onOpen: (row: HomeBotRow) => void
  searching: boolean
}) {
  const [collapsed, setCollapsed] = useState(false)
  const s = useThemedStyles(worldStyles)
  const t = useMobileTranslation()
  const c = useWorldColors()
  const groups = useMemo(() => {
    const byPlace = new Map<string, HomeBotRow[]>()
    for (const row of rows) {
      const section = byPlace.get(row.placeKey)
      if (section) {
        section.push(row)
      } else {
        byPlace.set(row.placeKey, [row])
      }
    }
    return Array.from(byPlace.entries())
  }, [rows])
  const expanded = searching || !collapsed
  const Chevron = expanded ? ChevronDown : ChevronRight
  return (
    <View>
      <Pressable
        style={[s.inline, styles.toggle]}
        accessibilityRole="button"
        disabled={searching}
        accessibilityState={{ expanded }}
        onPress={() => setCollapsed(!collapsed)}
      >
        <Text style={s.name}>{t('inbox.partners', 'AI partners')}</Text>
        <Text style={[s.fill, s.preview]}>{rows.length}</Text>
        {!searching ? <Chevron size={24} strokeWidth={1.75} color={c.textPrimary} /> : null}
      </Pressable>
      {expanded
        ? groups.map(([key, contacts]) => (
            <View key={key}>
              <Text style={[s.preview, styles.group]} numberOfLines={1}>
                {contacts[0]?.hostLabel}
              </Text>
              {contacts.map((row) => (
                <Pressable
                  key={row.key}
                  style={({ pressed }) => [
                    s.inline,
                    styles.contact,
                    { backgroundColor: c.bgBase },
                    (pressed || row.offline) && s.dim
                  ]}
                  accessibilityRole="button"
                  onPress={() => onOpen(row)}
                >
                  {row.kind === 'group' ? (
                    <MobileBotFaceStack faces={row.faces} slot={36} ringColor={c.groupedPage} />
                  ) : (
                    <MobileBotAvatar
                      size={36}
                      avatar={row.kind === 'shared' ? row.avatar : mobileBotAvatarSource(row.bot)}
                    />
                  )}
                  <View
                    style={[s.fill, s.inline, styles.info, { borderBottomColor: c.borderSubtle }]}
                  >
                    <Text style={[s.text, styles.title]} numberOfLines={1}>
                      {row.title}
                    </Text>
                    {row.hostLabel ? (
                      <Text style={[s.preview, styles.host]} numberOfLines={1}>
                        @{row.hostLabel}
                      </Text>
                    ) : null}
                    {row.offline ? (
                      <Text style={s.preview}>{t('worldWorkspace.offline', 'Offline')}</Text>
                    ) : null}
                    {row.needsYou > 0 ? <Text style={s.name}>{row.needsYou}</Text> : null}
                  </View>
                </Pressable>
              ))}
            </View>
          ))
        : null}
    </View>
  )
}
const styles = StyleSheet.create({
  toggle: { minHeight: 52 },
  group: { paddingTop: 12, paddingBottom: 4 },
  contact: { gap: 12, marginHorizontal: -16, paddingLeft: 16 },
  info: { minHeight: 58, paddingRight: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flexShrink: 1 },
  host: { maxWidth: '40%' }
})
