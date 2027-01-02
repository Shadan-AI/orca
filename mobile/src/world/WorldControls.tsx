import { MobilePendingButton } from '../components/controls/MobilePendingButton'
import { worldPalette, useWorldColors, worldType } from './world-theme'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { TextInput, Pressable, StyleSheet, Text, View } from 'react-native'
import { Search, X, ChevronRight, type LucideIcon } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { radii, spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'

export function WorldRow({
  icon: Icon,
  label,
  detail,
  action,
  disabled
}: {
  icon: LucideIcon
  label: string
  detail?: string
  action: () => void
  disabled?: boolean
}) {
  const s = useThemedStyles(worldStyles)
  const colors = useWorldColors()
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      onPress={action}
      style={({ pressed }) => [s.row, (pressed || disabled) && s.dim]}
    >
      <Icon size={24} strokeWidth={1.75} color={colors.textPrimary} />
      <Text numberOfLines={1} style={[s.fill, s.text]}>
        {label}
      </Text>
      {detail ? (
        <Text style={s.secondary} numberOfLines={1}>
          {detail}
        </Text>
      ) : null}
      <ChevronRight size={16} strokeWidth={1.75} color={colors.textMuted} />
    </Pressable>
  )
}
export function WorldHeader({ title, children }: { title: string; children?: ReactNode }) {
  const s = useThemedStyles(worldStyles)
  return (
    <View style={s.header}>
      <Text accessibilityRole="header" numberOfLines={1} style={[s.heading, s.fill]}>
        {title}
      </Text>
      {children}
    </View>
  )
}
export function WorldTitle({
  title,
  leading,
  action
}: {
  title: string
  leading?: ReactNode
  action?: ReactNode
}) {
  const s = useThemedStyles(worldStyles)
  return (
    <View style={s.titleStrip}>
      {leading ? <View style={s.titleLeading}>{leading}</View> : null}
      <Text accessibilityRole="header" numberOfLines={1} style={s.tabTitle}>
        {title}
      </Text>
      {action ? <View style={s.titleActions}>{action}</View> : null}
    </View>
  )
}

export const worldStyles = themedStyleSheet((_, scheme) => {
  const colors = worldPalette(scheme)
  return {
    fill: { flex: 1, minWidth: 0 },
    page: { flex: 1, backgroundColor: colors.bgBase },
    row: {
      flexDirection: 'row',
      backgroundColor: colors.bgBase,
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      gap: spacing.md,
      minHeight: 54,
      borderBottomColor: colors.borderSubtle,
      borderBottomWidth: StyleSheet.hairlineWidth
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      minHeight: 56,
      gap: spacing.sm
    },
    heading: { ...worldType.title, fontSize: 20, lineHeight: 28, color: colors.textPrimary },
    text: { ...worldType.body, color: colors.textPrimary },
    name: { ...worldType.body, fontSize: 17, lineHeight: 24, color: colors.textPrimary },
    tabTitle: { ...worldType.title, fontSize: 17, fontWeight: '600', color: colors.textPrimary },
    secondary: { ...worldType.caption, color: colors.textSecondary },
    link: { ...worldType.body, color: colors.textPrimary },
    pad: { padding: spacing.lg, gap: spacing.md },
    group: { marginTop: spacing.lg },
    dim: { opacity: 0.55 },
    inline: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    field: {
      ...worldType.body,
      backgroundColor: colors.groupedPage,
      borderRadius: radii.control,
      color: colors.textPrimary,
      padding: spacing.md
    },
    avatar: {
      width: 48,
      height: 48,
      borderRadius: 6,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.groupedPage
    },
    empty: {
      flexGrow: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
      gap: spacing.md
    },
    badge: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.unread,
      position: 'absolute',
      right: -2,
      top: -2
    },
    line: { marginTop: spacing.xs },
    pinned: { backgroundColor: colors.groupedPage },
    identity: { gap: spacing.lg },
    portrait: {
      width: 60,
      height: 60,
      borderRadius: radii.control,
      backgroundColor: colors.accent
    },
    initial: { ...worldType.title, fontSize: 24, lineHeight: 30, color: colors.accentText },

    searchBar: {
      marginHorizontal: spacing.lg,
      marginVertical: spacing.sm,
      backgroundColor: colors.search,
      borderRadius: 6,
      paddingHorizontal: spacing.md,
      height: 36,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm
    },
    searchInput: {
      ...worldType.body,
      flex: 1,
      height: 36,
      paddingVertical: 0,
      color: colors.textPrimary
    },
    searchHint: {
      ...StyleSheet.absoluteFill,
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: spacing.xs
    },
    listHead: { backgroundColor: colors.groupedPage },
    searchLabel: { ...worldType.body, color: colors.hint },
    manage: { height: 46, backgroundColor: colors.bgBase },
    grow: { flexGrow: 1 },
    titleStrip: {
      backgroundColor: colors.groupedPage,
      paddingHorizontal: 56,
      minHeight: 44,
      justifyContent: 'center',
      alignItems: 'center'
    },
    titleLeading: { position: 'absolute', left: spacing.sm },
    titleActions: { position: 'absolute', right: spacing.sm, flexDirection: 'row' },
    conversation: {
      backgroundColor: colors.bgBase,
      paddingLeft: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md
    },
    summary: {
      flex: 1,
      minWidth: 0,
      minHeight: 72,
      paddingRight: spacing.lg,
      justifyContent: 'center',
      borderBottomColor: colors.borderSubtle,
      borderBottomWidth: StyleSheet.hairlineWidth,
      paddingVertical: spacing.sm
    },
    preview: { ...worldType.caption, fontSize: 14, color: colors.textMuted },
    timestamp: { ...worldType.caption, fontSize: 12, color: colors.hint },
    note: { padding: spacing.lg, ...worldType.caption, color: colors.textSecondary },
    prompt: { minHeight: 112, textAlignVertical: 'top' },
    center: { alignItems: 'center', justifyContent: 'center' }
  }
})

export function DirectorySearch({
  value,
  change,
  label
}: {
  value: string
  change: (text: string) => void
  label: string
}) {
  const s = useThemedStyles(worldStyles)
  const colors = useWorldColors()
  const t = useMobileTranslation()
  return (
    <View style={s.searchBar}>
      <TextInput
        accessibilityLabel={label}
        style={s.searchInput}
        value={value}
        onChangeText={change}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {value ? (
        <Pressable
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t('inbox.clear', 'Clear search')}
          onPress={() => change('')}
        >
          <X size={18} color={colors.textMuted} />
        </Pressable>
      ) : (
        <View pointerEvents="none" style={s.searchHint}>
          <Search size={18} strokeWidth={1.6} color={colors.hint} />
          <Text style={s.searchLabel}>{t('inbox.searchItems', 'Search')}</Text>
        </View>
      )}
    </View>
  )
}

export function WorldIconButton({
  icon: Icon,
  onPress,
  accessibilityLabel,
  active,
  disabled
}: {
  icon: LucideIcon
  onPress: () => void
  accessibilityLabel: string
  active?: boolean
  disabled?: boolean
}) {
  const c = useWorldColors()
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 8,
        backgroundColor: pressed || active ? c.translucentFill : 'transparent',
        opacity: disabled ? 0.5 : 1
      })}
    >
      <Icon size={24} color={c.textPrimary} strokeWidth={1.75} />
    </Pressable>
  )
}

export function WorldButton({
  label,
  icon: Icon,
  disabled,
  busy,
  secondary,
  onPress
}: {
  label: string
  icon?: LucideIcon
  disabled?: boolean
  busy?: boolean
  secondary?: boolean
  onPress: () => void
}) {
  const c = useWorldColors()
  const color = secondary ? c.textPrimary : c.onSelected
  return (
    <MobilePendingButton
      label={label}
      style={{
        minHeight: 48,
        paddingHorizontal: 16,
        backgroundColor: secondary ? c.bgRaised : c.selected,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8
      }}
      labelStyle={[worldType.title, { color }]}
      icon={Icon ? <Icon size={24} color={color} strokeWidth={1.75} /> : undefined}
      spinnerColor={color}
      pending={busy}
      disabled={disabled}
      onPress={onPress}
    />
  )
}
