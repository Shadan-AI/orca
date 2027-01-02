import { radii, spacing, type MobileColorScheme } from '../theme/mobile-theme'
import { worldPalette } from '../theme/world-palette'

// Both live and read-only conversations use the same sides and line lengths.
export function conversationStyles(scheme: MobileColorScheme) {
  const colors = worldPalette(scheme)
  const bubble = {
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  }
  return {
    userBubble: {
      ...bubble,
      alignSelf: 'flex-end' as const,
      maxWidth: '88%' as const,
      backgroundColor: colors.outgoing,
      borderTopRightRadius: radii.mark
    },
    replyBubble: {
      ...bubble,
      alignSelf: 'flex-start' as const,
      maxWidth: '100%' as const,
      backgroundColor: colors.bgBase,
      borderTopLeftRadius: radii.mark
    }
  }
}
