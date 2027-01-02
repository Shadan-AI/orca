import { useState } from 'react'
import { Text, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { SheetSecondaryButton } from '../components/sheets/SheetSecondaryButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import { WorldWorkspaceButton } from './WorldWorkspaceButton'
import { worldStyles } from './WorldControls'
import type { WorldDirectory } from './use-world-directory'

const origin = 'https://cogniton.shadanai.com'
export function allowedWorldUrl(url: string) {
  try {
    const target = new URL(url)
    return (
      target.origin === origin &&
      !target.username &&
      !target.password &&
      /^\/world\/?$/.test(target.pathname)
    )
  } catch {
    return false
  }
}
export function WorldSurface({
  directory,
  mode,
  onChat
}: {
  directory: WorldDirectory
  mode: 'space' | 'model'
  onChat: (node: string, bot: string) => void
}) {
  const s = useThemedStyles(worldStyles)
  const t = useMobileTranslation()
  const [failed, setFailed] = useState(false)
  if (!directory.user) {
    return (
      <View style={s.pad}>
        <WorldWorkspaceButton onSignedIn={() => void directory.refresh()} />
      </View>
    )
  }
  if (failed) {
    return (
      <View style={s.empty}>
        <Text style={s.secondary}>{t('inbox.unavailable', 'Could not load. Please retry.')}</Text>
        <SheetSecondaryButton
          label={t('inbox.retry', 'Retry')}
          onPress={() => {
            setFailed(false)
            void directory.refresh()
          }}
        />
      </View>
    )
  }
  const uri = origin + '/world?mobile=1#mode=' + mode + '&camera=' + mode
  return (
    <WebView
      source={{ uri }}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled={false}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(request) => {
        if (request.isTopFrame === false) {
          return true
        }
        if (allowedWorldUrl(request.url)) {
          return true
        }
        setFailed(true)
        return false
      }}
      onMessage={(event) => {
        if (!allowedWorldUrl(event.nativeEvent.url)) {
          return
        }
        try {
          const message = JSON.parse(event.nativeEvent.data)
          if (
            message?.type === 'world.openBot' &&
            message.uid === directory.user?.uid &&
            typeof message.nodeId === 'string' &&
            typeof message.partner === 'string'
          ) {
            onChat(message.nodeId, message.partner)
          }
        } catch {
          return
        }
      }}
      onError={() => setFailed(true)}
      onHttpError={(e) => {
        if (allowedWorldUrl(e.nativeEvent.url)) {
          setFailed(true)
        }
      }}
      onRenderProcessGone={() => setFailed(true)}
      onContentProcessDidTerminate={() => setFailed(true)}
      startInLoadingState
      style={s.page}
    />
  )
}
