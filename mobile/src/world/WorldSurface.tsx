import { useState } from 'react'
import { Text, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import { WorldWorkspaceButton } from './WorldWorkspaceButton'
import { WorldButton, WorldTitle, worldStyles } from './WorldControls'
import type { WorldDirectory } from './use-world-directory'

import { worldOrigin, worldDestination } from './world-navigation'

type Failure = 'login' | 'denied' | 'network'

type WorldSurfaceProps = {
  directory: WorldDirectory
  mode: 'space' | 'model'
  onChat: (node: string, bot: string) => void
}

export function WorldSurface(props: WorldSurfaceProps) {
  const t = useMobileTranslation()
  return (
    <>
      <WorldTitle
        title={props.mode === 'space' ? t('inbox.space', 'Space') : t('inbox.discover', 'Discover')}
      />
      <WorldContent {...props} />
    </>
  )
}

function WorldContent({ directory, mode, onChat }: WorldSurfaceProps) {
  const s = useThemedStyles(worldStyles)
  const t = useMobileTranslation()
  const [failure, setFailure] = useState<Failure>()
  const failed = directory.user?.worldEnabled === false ? 'denied' : failure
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
        <Text style={s.secondary}>
          {failed === 'login'
            ? t('inbox.webLogin', 'Session expired. Refresh your sign-in.')
            : failed === 'denied'
              ? t('inbox.webDenied', 'This account does not have space access.')
              : t('inbox.unavailable', 'Could not load. Please retry.')}
        </Text>
        <WorldButton
          secondary
          label={t('inbox.retry', 'Retry')}
          onPress={() => {
            setFailure(undefined)
            void directory.refresh()
          }}
        />
      </View>
    )
  }
  const uri = worldOrigin + '/world?mobile=1#mode=' + mode + '&camera=' + mode
  return (
    <WebView
      source={{ uri }}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled={false}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(request) => {
        const destination = worldDestination(request.url)
        // Android WebView also marks the embedded stage as a top frame.
        if (destination === 'world' || destination === 'stage') {
          return true
        }
        if (request.isTopFrame !== false && (destination === 'login' || destination === 'denied')) {
          setFailure(destination)
          if (destination === 'login') {
            void directory.refresh()
          }
        }
        return false
      }}
      onLoadStart={({ nativeEvent }) => {
        const destination = worldDestination(nativeEvent.url)
        if (
          destination !== 'world' &&
          destination !== 'stage' &&
          nativeEvent.url !== 'about:blank'
        ) {
          setFailure(destination === 'login' || destination === 'denied' ? destination : 'network')
        }
      }}
      onMessage={(event) => {
        if (worldDestination(event.nativeEvent.url) !== 'world') {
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
      onError={({ nativeEvent }) => {
        if (worldDestination(nativeEvent.url) === 'world') {
          setFailure('network')
        }
      }}
      onHttpError={(e) => {
        if (worldDestination(e.nativeEvent.url) === 'world') {
          setFailure('network')
        }
      }}
      onRenderProcessGone={() => setFailure('network')}
      onContentProcessDidTerminate={() => setFailure('network')}
      startInLoadingState
      style={s.page}
    />
  )
}
