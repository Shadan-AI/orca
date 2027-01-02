import { Platform } from 'react-native'
import type { MobileColorScheme } from '../theme/mobile-theme'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'

// Cogniton VI §03–04 for the app shell, World UI §3 for status and night surfaces.
const paper = {
  bgBase: '#F4F4F4',
  tabBar: '#F7F7F7',
  search: '#FFFFFF',
  hint: '#999999',
  unread: '#FA5151',
  groupedPage: '#EDEDED',
  bgRaised: '#E4E4E4',
  textPrimary: '#191919',
  textSecondary: '#565656',
  textMuted: '#787878',
  borderSubtle: '#DADADA',
  inputBorder: '#CCCCCC',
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
  tabBar: '#18191B',
  search: '#292B2F',
  hint: '#A3A6AB',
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
