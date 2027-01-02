import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ChevronRight, type LucideIcon } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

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
  const colors = useMobileColors()
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      onPress={action}
      style={({ pressed }) => [s.row, (pressed || disabled) && s.dim]}
    >
      <Icon size={21} color={colors.textSecondary} />
      <Text numberOfLines={1} style={[s.fill, s.text]}>
        {label}
      </Text>
      {detail ? (
        <Text style={s.secondary} numberOfLines={1}>
          {detail}
        </Text>
      ) : null}
      <ChevronRight size={16} color={colors.textMuted} />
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
export const worldStyles = themedStyleSheet((colors) => ({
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
  heading: { ...type.navTitle, fontSize: 22, lineHeight: 28, color: colors.textPrimary },
  text: { ...type.body, color: colors.textPrimary },
  name: { ...type.navTitle, color: colors.textPrimary },
  secondary: { ...type.rowSubtitle, color: colors.textSecondary },
  link: { ...type.body, color: colors.statusGreen },
  pad: { padding: spacing.lg, gap: spacing.md },
  group: { marginTop: spacing.lg },
  dim: { opacity: 0.55 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  field: {
    ...type.body,
    backgroundColor: colors.groupedPage,
    borderRadius: radii.control,
    color: colors.textPrimary,
    padding: spacing.md
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radii.control,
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
    backgroundColor: colors.statusRed,
    position: 'absolute',
    right: -2,
    top: -2
  },
  line: { marginTop: spacing.xs },
  pinned: { backgroundColor: colors.groupedPage },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    flexDirection: 'row',
    justifyContent: 'flex-end'
  },
  drawer: { width: '85%', maxWidth: 400, backgroundColor: colors.groupedPage },
  note: { padding: spacing.lg, ...type.rowSubtitle, color: colors.textSecondary },
  prompt: { minHeight: 112, textAlignVertical: 'top' },
  center: { alignItems: 'center', justifyContent: 'center' }
}))
