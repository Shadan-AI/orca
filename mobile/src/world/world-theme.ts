import { Platform } from 'react-native'
import { worldPalette } from '../theme/world-palette'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'

export { worldPalette } from '../theme/world-palette'
export const useWorldColors = () => worldPalette(useMobileColorScheme())
const fontFamily = Platform.select({
  android: 'sans-serif',
  ios: 'PingFang SC',
  default: 'Inter, "Noto Sans CJK SC", Arial, sans-serif'
})
export const worldType = {
  title: { fontFamily, fontSize: 16, lineHeight: 26, fontWeight: '700' },
  body: { fontFamily, fontSize: 16, lineHeight: 26, fontWeight: '400' },
  caption: { fontFamily, fontSize: 13, lineHeight: 20, fontWeight: '400' }
} as const
