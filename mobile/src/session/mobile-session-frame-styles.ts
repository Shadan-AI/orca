import { worldPalette } from '../theme/world-palette'
import { StyleSheet } from 'react-native'

import { themedStyleSheet } from '../theme/themed-styles'

export const mobileSessionFrameStylesSheet = themedStyleSheet((colors, scheme) => ({
  // Session chrome follows the tab bar. Documents and terminal panes own their surfaces.
  container: {
    flex: 1,
    backgroundColor: worldPalette(scheme).groupedPage
  },
  kavInner: {
    flex: 1
  },
  sessionContentRow: {
    flex: 1,
    flexDirection: 'row'
  },
  sessionContentMain: {
    flex: 1,
    minWidth: 0
  },
  sessionChrome: {
    backgroundColor: worldPalette(scheme).groupedPage,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: worldPalette(scheme).borderSubtle
  },
  contentFrame: {
    flex: 1,
    minHeight: 0
  },
  terminalFrame: {
    flex: 1,
    minHeight: 0,
    position: 'relative',
    overflow: 'hidden'
  },
  terminalPane: {
    ...StyleSheet.absoluteFill
  },
  terminalPaneHidden: {
    opacity: 0
  },
  terminalWebView: {
    flex: 1
  },
  markdownFrame: {
    flex: 1,
    minHeight: 0,
    backgroundColor: colors.chatCanvas
  },
  browserFrame: {
    flex: 1,
    minHeight: 0,
    backgroundColor: colors.chatCanvas
  },
  markdownEditor: {
    flex: 1,
    position: 'relative'
  }
}))
