import { Smartphone } from 'lucide-react-native'
import { useState } from 'react'
import { Modal, Platform, Pressable, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { allowsWorldNavigation, worldEntry } from './world-navigation'

export function WorldWorkspaceButton() {
  const t = useMobileTranslation()
  const [visible, setVisible] = useState(false)
  const [failed, setFailed] = useState(false)
  const styles = useThemedStyles(stylesSheet)
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    return null
  }

  function close() {
    setVisible(false)
    setFailed(false)
  }

  return (
    <>
      <SheetPrimaryButton
        icon={Smartphone}
        label={t('worldWorkspace.signIn', 'Sign in with phone number')}
        onPress={() => setVisible(true)}
      />
      {visible && (
        <Modal animationType="slide" onRequestClose={close}>
          <SafeAreaView style={styles.screen}>
            <View style={styles.bar}>
              <Text style={styles.title}>{t('worldWorkspace.title', 'Cogniton World')}</Text>
              <Pressable accessibilityRole="button" onPress={close} hitSlop={spacing.sm}>
                <Text style={styles.close}>{t('common.close', 'Close')}</Text>
              </Pressable>
            </View>
            {failed ? (
              <View style={styles.failure}>
                <Text style={styles.message}>
                  {t(
                    'worldWorkspace.unavailable',
                    'Could not open the workspace. Check your connection and try again.'
                  )}
                </Text>
                <SheetPrimaryButton
                  label={t('common.retry', 'Retry')}
                  onPress={() => setFailed(false)}
                />
              </View>
            ) : (
              <WebView
                source={{ uri: worldEntry }}
                applicationNameForUserAgent={
                  Platform.OS === 'ios' ? 'CognitonWorldiOS/1' : 'CognitonWorldAndroid/1'
                }
                // Handle every scheme here. WebView otherwise opens non-whitelisted URLs externally.
                originWhitelist={['*']}
                onShouldStartLoadWithRequest={({ url }) => allowsWorldNavigation(url)}
                allowFileAccess={false}
                mixedContentMode="never"
                thirdPartyCookiesEnabled={false}
                javaScriptCanOpenWindowsAutomatically={false}
                onOpenWindow={() => undefined}
                onError={() => setFailed(true)}
                onRenderProcessGone={() => setFailed(true)}
                startInLoadingState
              />
            )}
          </SafeAreaView>
        </Modal>
      )}
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bgBase },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md
  },
  title: { ...type.navTitle, color: colors.textPrimary },
  close: { ...type.navAction, color: colors.textPrimary },
  failure: { flex: 1, justifyContent: 'center', gap: spacing.lg, padding: spacing.lg },
  message: { ...type.body, textAlign: 'center', color: colors.textSecondary }
}))
