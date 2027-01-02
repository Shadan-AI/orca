import { worldPalette, useWorldColors } from '../../world/world-theme'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useEffect, useState } from 'react'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming
} from 'react-native-reanimated'
import { pressFeedbackStyle } from '../../components/controls/press-feedback'
import { NavBarBadge } from '../../components/nav-bar/NavBarButton'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useReduceMotion } from '../../platform/accessibility/use-reduced-motion'
import { spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { HOME_TAB_ICONS, type HomeTabIconProps } from './home-tab-icons'
import { HOME_EASE_OUT, type HomeTabId } from './home-tabs'

export const HOME_TAB_BAR_HEIGHT = 52

export function MobileHomeTabBar(props: {
  tabs: readonly HomeTabId[]
  active: HomeTabId
  bottomInset: number
  unread: number
  onSelect: (tab: HomeTabId) => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const labels: Record<HomeTabId, string> = {
    messages: t('inbox.messages', 'Messages'),
    contacts: t('inbox.contacts', 'Contacts'),
    space: t('inbox.space', 'Space'),
    discover: t('inbox.discover', 'Discover'),
    me: t('inbox.me', 'Me')
  }
  const badges: Partial<Record<HomeTabId, number>> = { messages: props.unread }
  return (
    <View
      // Why lg: some Android tablets report a gesture inset smaller than the visible pill (#41969).
      style={[styles.bar, { paddingBottom: Math.max(props.bottomInset, spacing.lg) }]}
      // Android has no 'tabbar' role and crashes on mount; iOS keeps its tab-bar trait.
      accessibilityRole={Platform.OS === 'ios' ? 'tabbar' : 'tablist'}
    >
      {props.tabs.map((tab) => (
        <TabButton
          key={tab}
          icon={HOME_TAB_ICONS[tab]}
          label={labels[tab]}
          selected={tab === props.active}
          badge={badges[tab] ?? 0}
          onPress={() => props.onSelect(tab)}
        />
      ))}
    </View>
  )
}

function TabButton(props: {
  icon: (props: HomeTabIconProps) => React.JSX.Element
  label: string
  selected: boolean
  badge: number
  onPress: () => void
}) {
  const colors = useWorldColors()
  const styles = useThemedStyles(stylesSheet)
  const Icon = props.icon
  const tint = props.selected ? colors.textPrimary : colors.textMuted
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={props.badge > 0 ? `${props.label}, ${props.badge}` : props.label}
      accessibilityState={{ selected: props.selected }}
      onPress={props.onPress}
      // A tab is a button, so it dims while held; it never scales.
      style={({ pressed }) => [
        styles.tab,
        pressFeedbackStyle('button', pressed, { fill: colors.translucentFill, reduceMotion: false })
      ]}
    >
      <View style={[styles.icon, props.selected && styles.chosen]}>
        <Icon size={24} color={props.selected ? colors.accentText : tint} active={props.selected} />
        <TabBadge count={props.badge} />
      </View>
      <Text
        style={[styles.label, { color: tint, fontWeight: props.selected ? '700' : '400' }]}
        numberOfLines={1}
      >
        {props.label}
      </Text>
    </Pressable>
  )
}

const BADGE_IN_MS = 150
const BADGE_OUT_MS = 120
const BADGE_FROM_SCALE = 0.9

/**
 * Needs-you count on a tab: it fades in growing from 0.9, fades out when the count reaches 0, and
 * stays still while the count changes. Shared values, not layout animations: the tab bar hides with
 * display none under the keyboard, which a layout animation would read as an unmount and a remount.
 */
function TabBadge({ count }: { count: number }) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useWorldColors()
  // Reduce Motion keeps the fade and drops the growth.
  const reduceMotion = useReduceMotion()
  const shown = count > 0
  // The count it fades out with once it reaches 0.
  const [lastCount, setLastCount] = useState(count)
  if (shown && count !== lastCount) {
    setLastCount(count)
  }
  const progress = useSharedValue(0)
  useEffect(() => {
    progress.set(
      withTiming(shown ? 1 : 0, {
        duration: shown ? BADGE_IN_MS : BADGE_OUT_MS,
        easing: HOME_EASE_OUT,
        reduceMotion: ReduceMotion.Never
      })
    )
  }, [progress, shown])
  const style = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [
      { scale: reduceMotion ? 1 : BADGE_FROM_SCALE + (1 - BADGE_FROM_SCALE) * progress.get() }
    ]
  }))
  return (
    <Animated.View style={[styles.badgeAnchor, style]} pointerEvents="none">
      <NavBarBadge
        count={shown ? count : lastCount}
        color={colors.statusRed}
        ringColor={colors.bgBase}
        style={styles.badge}
      />
    </Animated.View>
  )
}

const stylesSheet = themedStyleSheet((_, scheme) => {
  const colors = worldPalette(scheme)
  return {
    bar: {
      flexDirection: 'row',
      paddingTop: 6,
      paddingHorizontal: spacing.xs,
      backgroundColor: colors.bgBase,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle
    },
    tab: {
      flex: 1,
      minHeight: 44,
      alignItems: 'center',
      gap: 3,
      paddingTop: 2
    },
    chosen: { backgroundColor: colors.accent, borderRadius: 10 },
    icon: {
      height: 28,
      width: 40,
      alignItems: 'center',
      justifyContent: 'center'
    },
    label: type.tabLabel,
    // Over the glyph's top-right shoulder, with room past the 30 pt icon box so "99+" never wraps.
    badgeAnchor: {
      position: 'absolute',
      top: -spacing.xs,
      left: 20,
      right: -36,
      alignItems: 'flex-start'
    },
    badge: { position: 'relative', top: 0, right: 0 }
  }
})
