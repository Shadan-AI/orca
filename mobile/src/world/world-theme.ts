import { Platform } from 'react-native'
import type { MobileColorScheme } from '../theme/mobile-theme'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'

// Cogniton VI §03–04 for the app shell, World UI §3 for status and night surfaces.
const paper = {
  bgBase: '#FFFFFF',
  groupedPage: '#F7F3EB',
  bgRaised: '#EFEBE3',
  textPrimary: '#00382B',
  textSecondary: '#3C3E42',
  textMuted: '#63666B',
  borderSubtle: '#E3DDD2',
  inputBorder: '#CFC8BA',
  translucentFill: 'rgba(0,56,43,0.08)',
  statusGreen: '#048D52',
  statusRed: '#CF4A24',
  live: '#2A59D9',
  selected: '#00382B',
  onSelected: '#F7F3EB',
  accent: '#B6E32F',
  accentText: '#00382B',
  scrim: 'rgba(23,24,26,0.22)'
}
const night: typeof paper = {
  ...paper,
  bgBase: '#1C1E21',
  groupedPage: '#0F1012',
  bgRaised: '#26282C',
  textPrimary: '#ECE9E2',
  textSecondary: '#CFCCC5',
  textMuted: '#A3A6AB',
  borderSubtle: '#34373C',
  inputBorder: '#4A4D53',
  translucentFill: 'rgba(255,255,255,0.10)',
  statusGreen: '#C9EE4E',
  statusRed: '#FF8463',
  live: '#86A9FF',
  selected: '#B6E32F',
  onSelected: '#00382B',
  scrim: 'rgba(15,16,18,0.54)'
}
export const worldPalette = (scheme: MobileColorScheme) => (scheme === 'dark' ? night : paper)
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
