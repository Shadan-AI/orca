import { useReduceMotion } from '../platform/accessibility/use-reduced-motion'
import { type ReactNode, useEffect, useState } from 'react'
import {
  Animated,
  Easing,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { worldPalette, worldType, useWorldColors } from './world-theme'
import { Check, Monitor, RefreshCw, ScanLine, Settings } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { MobileHomeData } from '../home/use-mobile-home-data'
import type { HostCatalogEntry } from '../host-catalog/host-profile'
import { spacing } from '../theme/mobile-theme'
import type { WorldDirectory } from './use-world-directory'
import { worldStyles } from './WorldControls'
import { AccountIdentity } from './WorldAccount'
import { WorldWorkspaceButton } from './WorldWorkspaceButton'
import { isWorldHostId, nodeProfile } from './world-host'

function Computer({
  name,
  status,
  connected,
  disabled,
  press
}: {
  name: string
  status: string
  connected: boolean
  disabled?: boolean
  press: () => void
}) {
  const d = useThemedStyles(drawerStyles)
  const c = useWorldColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: connected, disabled }}
      disabled={disabled}
      onPress={press}
      style={({ pressed }) => [d.computer, connected && d.active, (disabled || pressed) && d.dim]}
    >
      <View style={[d.tile, connected && d.checked]}>
        <Monitor size={24} strokeWidth={1.75} color={connected ? c.accentText : c.textPrimary} />
      </View>
      <Text style={[d.label, d.name]} numberOfLines={1}>
        {name}
      </Text>
      <Text style={d.detail}>{status}</Text>
      {connected ? <Check size={24} strokeWidth={1.75} color={c.statusGreen} /> : null}
    </Pressable>
  )
}

export function NodeDrawer({
  open,
  close,
  directory,
  data,
  manage,
  children
}: {
  open: boolean
  close: () => void
  directory: WorldDirectory
  data: MobileHomeData
  manage: (host: HostCatalogEntry) => void
  children: ReactNode
}) {
  const t = useMobileTranslation()
  const d = useThemedStyles(drawerStyles)
  const c = useWorldColors()
  const s = useThemedStyles(worldStyles)
  const reduceMotion = useReduceMotion()
  const { width } = useWindowDimensions()
  const panelWidth = Math.min(width * 0.88, 430)
  const [progress] = useState(() => new Animated.Value(0))
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (open) {
      Keyboard.dismiss()
      setLeaving(true)
    }
    const motion = Animated.timing(progress, {
      toValue: open ? 1 : 0,
      easing: Easing.bezier(0.2, 0.8, 0.2, 1),
      duration: reduceMotion ? 0 : open ? 320 : 200,
      useNativeDriver: true
    })
    motion.start(({ finished }) => {
      if (finished && !open) {
        setLeaving(false)
      }
    })
    return () => motion.stop()
  }, [open, progress, reduceMotion])
  const visible = open || leaving
  const { user, nodes, busy } = directory
  return (
    <View style={s.fill}>
      {visible ? (
        <View
          style={[StyleSheet.absoluteFill, { backgroundColor: c.groupedPage }]}
          accessibilityViewIsModal
        >
          <SafeAreaView style={{ width: panelWidth, flex: 1 }}>
            <ScrollView contentContainerStyle={d.content}>
              <View style={d.identity}>
                {user ? (
                  <AccountIdentity user={user} />
                ) : (
                  <WorldWorkspaceButton onSignedIn={() => void directory.refresh()} />
                )}
              </View>
              <View style={d.tools}>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={d.tool}
                  onPress={() => void directory.refresh()}
                >
                  <RefreshCw size={24} strokeWidth={1.75} color={c.textPrimary} />
                  <Text style={d.action}>{t('worldWorkspace.refresh', 'Refresh nodes')}</Text>
                </Pressable>
                <View style={d.separator} />
                <Pressable
                  accessibilityRole="button"
                  style={d.tool}
                  onPress={() => {
                    close()
                    data.router.push('/pair-scan')
                  }}
                >
                  <ScanLine size={24} strokeWidth={1.75} color={c.textPrimary} />
                  <Text style={d.action}>{t('inbox.scan', 'Scan pairing code')}</Text>
                </Pressable>
              </View>
              <Text style={d.section}>{t('inbox.nodes', 'Work nodes')}</Text>
              {nodes.map((node) => {
                const profile = nodeProfile(node.nodeId)
                const connected = !!profile && data.hostStates[profile.id] === 'connected'
                const available = node.online && node.enabled
                const status = profile
                  ? connected
                    ? t('inbox.disconnect', 'Disconnect')
                    : t('inbox.release', 'Release')
                  : available
                    ? t('inbox.connect', 'Connect')
                    : t('worldWorkspace.offline', 'Offline')
                return (
                  <Computer
                    key={node.nodeId}
                    name={node.displayName || node.name}
                    status={
                      profile && !connected
                        ? t('session.routeHelpers.reconnecting', 'Reconnecting') + ' · ' + status
                        : status
                    }
                    connected={connected}
                    disabled={busy || (!profile && !available)}
                    press={() => void directory.toggle(node)}
                  />
                )
              })}
              {data.sortedHostCatalog
                .filter((h) => !isWorldHostId(h.id))
                .map((h) => {
                  const online = data.hostStates[h.id] === 'connected'
                  return (
                    <Computer
                      key={h.id}
                      name={h.name}
                      connected={online}
                      status={
                        online
                          ? t('inbox.online', 'Online')
                          : t('worldWorkspace.offline', 'Offline')
                      }
                      press={() => {
                        close()
                        manage(h)
                      }}
                    />
                  )
                })}
              {directory.error || busy ? (
                <Text style={d.section}>
                  {busy
                    ? t('inbox.sync', 'Refreshing nodes…')
                    : t('inbox.unavailable', 'Could not load. Please retry.')}
                </Text>
              ) : null}
              <View style={s.fill} />
              <Pressable
                accessibilityRole="button"
                style={d.settings}
                onPress={() => {
                  close()
                  data.router.push('/settings')
                }}
              >
                <Settings strokeWidth={1.75} color={c.textPrimary} size={24} />
                <Text style={d.label}>{t('inbox.settings', 'Settings')}</Text>
              </Pressable>
            </ScrollView>
          </SafeAreaView>
        </View>
      ) : null}
      <Animated.View
        accessibilityElementsHidden={visible}
        importantForAccessibility={visible ? 'no-hide-descendants' : 'auto'}
        style={[
          s.fill,
          visible && d.front,
          {
            transform: [
              {
                translateX: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, panelWidth]
                })
              }
            ]
          }
        ]}
      >
        <View style={s.fill} pointerEvents={visible ? 'none' : 'auto'}>
          {children}
        </View>
        {visible ? (
          <Pressable
            style={d.cover}
            accessibilityRole="button"
            accessibilityLabel={t('common.close', 'Close')}
            onPress={close}
          />
        ) : null}
      </Animated.View>
    </View>
  )
}
const drawerStyles = themedStyleSheet((_, scheme) => {
  const c = worldPalette(scheme)
  return {
    content: { flexGrow: 1, paddingBottom: spacing.lg },
    front: { borderRadius: 14, overflow: 'hidden' },
    cover: { ...StyleSheet.absoluteFill, backgroundColor: c.scrim },
    identity: { paddingHorizontal: 22, paddingTop: 38, paddingBottom: spacing.xl },
    tools: {
      marginHorizontal: 20,
      alignItems: 'center',
      flexDirection: 'row',
      borderColor: c.borderSubtle,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth
    },
    tool: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 52,
      gap: spacing.sm
    },
    separator: { height: 20, width: StyleSheet.hairlineWidth, backgroundColor: c.borderSubtle },
    action: { ...worldType.body, color: c.textPrimary, flexShrink: 1 },
    section: {
      ...worldType.caption,
      color: c.textMuted,
      marginHorizontal: 22,
      marginVertical: spacing.md
    },
    computer: {
      minHeight: 64,
      paddingHorizontal: 20,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm
    },
    active: { backgroundColor: c.translucentFill },
    tile: {
      width: 34,
      height: 34,
      borderRadius: 7,
      backgroundColor: c.bgBase,
      alignItems: 'center',
      justifyContent: 'center'
    },
    checked: { backgroundColor: c.accent },
    label: { ...worldType.title, color: c.textPrimary },
    name: { flex: 1 },
    detail: { ...worldType.caption, color: c.textSecondary, maxWidth: '42%' },
    dim: { opacity: 0.58 },
    settings: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: 22,
      gap: spacing.md,
      minHeight: 54,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.borderSubtle
    }
  }
})
