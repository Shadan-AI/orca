import { useEffect, useState } from 'react'
import { Animated, Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  ChartNoAxesColumn,
  Info,
  LogOut,
  Monitor,
  RefreshCw,
  ScanLine,
  Settings,
  UserRound,
  X,
  Zap
} from 'lucide-react-native'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import type { HostCatalogEntry } from '../host-catalog/host-profile'
import type { MobileHomeData } from '../home/use-mobile-home-data'
import { WorldRow, WorldHeader, worldStyles } from './WorldControls'
import { WorldWorkspaceButton } from './WorldWorkspaceButton'
import type { WorldDirectory } from './use-world-directory'
import { nodeProfile, isWorldHostId } from './world-host'

export function WorldAccount({
  directory,
  data,
  open
}: {
  directory: WorldDirectory
  data: MobileHomeData
  open: (page: 'usage' | 'automations') => void
}) {
  const s = useThemedStyles(worldStyles)
  const t = useMobileTranslation()
  const { user } = directory
  const [working, setWorking] = useState(false)
  const signOut = async () => {
    setWorking(true)
    try {
      await directory.signOut()
    } catch {
      Alert.alert(t('inbox.logoutFailed', 'Could not sign out. Try again.'))
    } finally {
      setWorking(false)
    }
  }
  return (
    <ScrollView>
      <WorldHeader title={t('inbox.me', 'Me')} />
      <View style={s.pad}>
        {user ? (
          <View style={s.inline}>
            <View style={s.avatar}>
              <UserRound size={28} color={s.name.color} />
            </View>
            <Text style={s.heading}>
              {user.displayName || user.username || t('inbox.account', 'Cogniton account')}
            </Text>
          </View>
        ) : (
          <WorldWorkspaceButton onSignedIn={() => void directory.refresh()} />
        )}
      </View>
      <WorldRow
        label={t('home.tabs.usage', 'Usage')}
        icon={ChartNoAxesColumn}
        action={() => open('usage')}
      />
      <WorldRow
        label={t('home.tabs.automations', 'Automations')}
        icon={Zap}
        action={() => open('automations')}
      />
      <View style={s.group}>
        <WorldRow
          label={t('inbox.settings', 'Settings')}
          icon={Settings}
          action={() => data.router.push('/settings')}
        />
        <WorldRow
          label={t('inbox.about', 'About Cogniton')}
          icon={Info}
          action={() => data.router.push('/about')}
        />
      </View>
      {user ? (
        <View style={s.group}>
          <WorldRow
            label={t('worldWorkspace.logout', 'Sign out of Cogniton')}
            disabled={working}
            icon={LogOut}
            action={() =>
              Alert.alert(
                t('worldWorkspace.logout', 'Sign out of Cogniton'),
                t(
                  'inbox.logoutHint',
                  'Disconnect account nodes and keep separately paired computers.'
                ),
                [
                  { text: t('common.cancel', 'Cancel'), style: 'cancel' },
                  {
                    text: t('inbox.logout', 'Sign out'),
                    style: 'destructive',
                    onPress: () => void signOut()
                  }
                ]
              )
            }
          />
        </View>
      ) : null}
    </ScrollView>
  )
}

export function NodeDrawer({
  data,
  directory,
  manage,
  close
}: {
  data: MobileHomeData
  directory: WorldDirectory
  manage: (host: HostCatalogEntry) => void
  close: () => void
}) {
  const s = useThemedStyles(worldStyles)
  const t = useMobileTranslation()
  const { user } = directory
  const [slide] = useState(() => new Animated.Value(400))
  useEffect(() => {
    const motion = Animated.timing(slide, { toValue: 0, duration: 210, useNativeDriver: true })
    motion.start()
    return () => motion.stop()
  }, [slide])
  return (
    <Modal transparent visible animationType="fade" onRequestClose={close}>
      <View style={s.backdrop}>
        <Pressable
          style={s.fill}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel={t('common.close', 'Close')}
        />
        <Animated.View style={[s.drawer, { transform: [{ translateX: slide }] }]}>
          <SafeAreaView style={s.fill}>
            <WorldHeader title={t('inbox.nodes', 'Work nodes')}>
              <NavBarButton
                icon={RefreshCw}
                accessibilityLabel={t('worldWorkspace.refresh', 'Refresh nodes')}
                onPress={() => void directory.refresh()}
              />
              <NavBarButton
                icon={X}
                accessibilityLabel={t('common.close', 'Close')}
                onPress={close}
              />
            </WorldHeader>
            <ScrollView>
              {!user ? (
                <View style={s.pad}>
                  <WorldWorkspaceButton onSignedIn={() => void directory.refresh()} />
                </View>
              ) : null}
              {directory.nodes.map((node) => {
                const profile = nodeProfile(node.nodeId)
                const connected = profile && data.hostStates[profile.id] === 'connected'
                return (
                  <WorldRow
                    key={node.nodeId}
                    icon={Monitor}
                    label={node.displayName || node.name}
                    disabled={directory.busy || (!profile && (!node.online || !node.enabled))}
                    detail={
                      profile
                        ? connected
                          ? [t('inbox.online', 'Online'), t('inbox.disconnect', 'Disconnect')].join(
                              ' · '
                            )
                          : [
                              t('session.routeHelpers.reconnecting', 'Reconnecting'),
                              t('inbox.release', 'Release')
                            ].join(' · ')
                        : node.online && node.enabled
                          ? t('inbox.connect', 'Connect')
                          : t('worldWorkspace.offline', 'Offline')
                    }
                    action={() => void directory.toggle(node)}
                  />
                )
              })}
              {directory.error || directory.busy ? (
                <Text style={s.note}>
                  {directory.busy
                    ? t('inbox.sync', 'Refreshing nodes…')
                    : t('inbox.unavailable', 'Could not load. Please retry.')}
                </Text>
              ) : null}
              <View style={s.group}>
                {data.sortedHostCatalog
                  .filter((h) => !isWorldHostId(h.id))
                  .map((h) => (
                    <WorldRow
                      key={h.id}
                      label={h.name}
                      detail={
                        data.hostStates[h.id] === 'connected'
                          ? t('inbox.online', 'Online')
                          : t('worldWorkspace.offline', 'Offline')
                      }
                      icon={Monitor}
                      action={() => {
                        close()
                        manage(h)
                      }}
                    />
                  ))}
                <WorldRow
                  icon={ScanLine}
                  label={t('inbox.scan', 'Scan pairing code')}
                  action={() => {
                    close()
                    data.router.push('/pair-scan')
                  }}
                />
              </View>
            </ScrollView>
          </SafeAreaView>
        </Animated.View>
      </View>
    </Modal>
  )
}
