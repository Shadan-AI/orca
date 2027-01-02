import { worldPalette } from '../world/world-theme'
import { AccountTools } from './AccountTools'
import { WorldMessages } from '../world/WorldMessages'
import { messages } from '../world/inbox'
import { SlidePage } from '../world/WorldPanel'
import { NodeDrawer } from '../world/NodeDrawer'
import { WorldAccount } from '../world/WorldAccount'
import { WorldSurface } from '../world/WorldSurface'
import { NewAgentTask } from '../world/NewAgentTask'
import { worldNode } from '../world/world-host'
import { useWorldDirectory } from '../world/use-world-directory'
import { useFocusEffect } from 'expo-router'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, BackHandler, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import { ConfirmModal } from '../components/sheets/ConfirmModal'
import { getHostListActionSheetActions } from '../host-list-action-sheet-actions'
import { triggerError, triggerMediumImpact } from '../platform/haptics/haptics'
import { useSoftKeyboard } from '../platform/keyboard/keyboard-occlusion'
import { useMobileDictationClearance } from '../dictation/mobile-dictation-host-context'
import { useAgentListRowActions } from '../agents/use-agent-list-row-actions'
import { AgentSpinnerActiveContext } from '../agents/presentation/agent-spinner-visibility'
import { useOpenMobileAutomations } from '../automations/use-open-mobile-automations'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import {
  useDisconnectHostClient,
  useForceReconnect,
  useForgetHostClient
} from '../transport/connection/host-client-hooks'
import { hostEndpointLabel } from '../transport/hosts/host-endpoint-label'
import { resolveHomeHostConnectionState } from '../transport/hosts/home-host-auto-connect'
import { removeHostAndCloseClient } from '../host-catalog/host-removal-lifecycle'
import { loadHostCatalog } from '../host-catalog/host-store'
import type { HostCatalogEntry, HostProfile } from '../host-catalog/host-profile'
import { useOpenMobileHostEdit } from '../host-screen/identity/use-open-mobile-host-edit'
import { mobileConnectionPathLabel } from '../transport/connection/mobile-connection-path-label'
import { useMobileHomeData } from './use-mobile-home-data'
import { useHomeSparePage } from './use-home-spare-page'
import { HOME_TABS, type HomeTabId } from './tabs/home-tabs'
import { MobileHomeBotsTab } from './tabs/MobileHomeBotsTab'
import { HomeNewBotSheet } from './bots/HomeNewBotSheet'
import { homeNewBotComputers, type HomeBotRow } from './bots/home-bot-rows'
import { botGroupRouteHref } from '../bots/bot-group-room-host'
import { useOpenBotHome } from '../bots/use-open-bot-home'
import { MobileHomeFab } from './tabs/MobileHomeFab'
import { MobileHomeTabBar } from './tabs/MobileHomeTabBar'

// Floating button height (56), gap above the tab bar, hitSlop (6), and breathing room for trailing controls.
const FAB_CLEARANCE = 56 + spacing.lg + 6 + spacing.md

export function MobileHomeScreen() {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const data = useMobileHomeData()
  useHomeSparePage(data.hostCatalogLoaded ? data.sortedHosts.map((host) => host.id) : [])
  const insets = useSafeAreaInsets()
  const openMobileHostEdit = useOpenMobileHostEdit()
  const openMobileAutomations = useOpenMobileAutomations()

  const disconnectHostClient = useDisconnectHostClient()
  const forgetHostClient = useForgetHostClient()
  const queryClient = useQueryClient()
  const forceReconnectHost = useForceReconnect()
  const [actionTarget, setActionTarget] = useState<HostProfile | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<{ id: string; name: string } | null>(null)
  const [tab, setTab] = useState<HomeTabId>('messages')
  // A tab mounts on first visit and then stays mounted, keeping its scroll and data.
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<HomeTabId>>(
    () => new Set(['messages'])
  )
  const [automationsHostId, setAutomationsHostId] = useState<string | null>(null)
  const [newBotOpen, setNewBotOpen] = useState(false)
  const openBotHome = useOpenBotHome({ standalone: true })
  const [tabBarHeight, setTabBarHeight] = useState(0)
  const [focused, setFocused] = useState(true)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, [])
  )
  // What Home's bottom chrome covers: the tab bar, plus the Agents or Bots bar above it.
  const bottomCovered = tabBarHeight
  // The pill floats over whatever screen is on top, so only a focused Home asks it to clear Home's bars.
  useMobileDictationClearance(focused ? bottomCovered : 0)
  const agentActions = useAgentListRowActions(
    bottomCovered,
    data.sortedHosts,
    data.applyAgentActivity
  )

  const directory = useWorldDirectory(data, focused)
  const [nodes, setNodes] = useState(false)
  const [task, setTask] = useState(false)
  const [subpage, setSubpage] = useState<'usage' | 'automations'>()
  const [unread, setUnread] = useState(0)
  const inbox = useMemo(
    () =>
      messages(
        data.agentList,
        data.bots.rows,
        data.bots.ownWorkByHost,
        directory.history,
        worldNode
      ),
    [data.agentList, data.bots, directory.history]
  )
  const selectTab = useCallback((next: HomeTabId) => {
    setSubpage(undefined)
    setTab(next)
    setVisitedTabs((visited) => (visited.has(next) ? visited : new Set([...visited, next])))
  }, [])

  // Android Back from another tab returns to Messages before it leaves the app.
  useFocusEffect(
    useCallback(() => {
      if (tab === 'messages' && !nodes) {
        return undefined
      }
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (nodes) {
          setNodes(false)
          return true
        }
        selectTab(subpage ? 'me' : 'messages')
        return true
      })
      return () => subscription.remove()
    }, [selectTab, tab, subpage, nodes])
  )

  // Stable handlers keep the desktop rows from redrawing on every Home update.
  const { router } = data
  const openHostActions = useCallback((host: HostCatalogEntry) => {
    triggerMediumImpact()
    if (host.profile) {
      setActionTarget(host.profile)
    } else {
      setConfirmRemove(host)
    }
  }, [])

  async function handleRemove(): Promise<void> {
    if (!confirmRemove) {
      return
    }
    const host = confirmRemove
    try {
      await removeHostAndCloseClient(host.id, forgetHostClient, queryClient)
      setConfirmRemove(null)
      data.setHostCatalog(await loadHostCatalog())
    } catch {
      setConfirmRemove(host)
      triggerError()
      Alert.alert(
        t('home.screen.removeComputerFailed', 'Couldn’t remove computer'),
        t('home.screen.tryAgain', 'Please try again.')
      )
    }
  }

  const pairDesktop = useCallback(() => router.push('/pair-scan'), [router])
  const openBot = useCallback(
    (row: HomeBotRow, paneKey?: string) =>
      // A shared agent opens while its owner's computer is away: its page says so.
      row.kind === 'shared'
        ? router.push(
            `/h/${encodeURIComponent(row.pairedHostId)}/shared/${encodeURIComponent(row.environmentId)}`
          )
        : row.offline
          ? Alert.alert(
              t('bots.list.cantReach', 'Can’t reach {{host}}. Its bots show when it’s back.', {
                host: row.hostLabel
              })
            )
          : row.kind === 'bot'
            ? openBotHome(row, row.bot, paneKey ? { paneKey } : undefined)
            : router.push(botGroupRouteHref(row.pairedHostId, row.group.id, row.executionHost)),
    [openBotHome, router, t]
  )
  const { bots, allClients } = data
  // + shows only when a connected computer takes a new bot; the tab's lines say why not.
  const canCreateBot = useMemo(
    () => homeNewBotComputers(bots, t).some((computer) => computer.refusal === undefined),
    [bots, t]
  )
  const openNewBot = useCallback(() => setNewBotOpen(true), [])
  const clientOf = useCallback(
    (pairedHostId: string) =>
      allClients.find((entry) => entry.hostId === pairedHostId)?.client ?? null,
    [allClients]
  )
  const actionTargetPath = actionTarget ? data.hostConnections[actionTarget.id]?.path : undefined
  const actionTargetConnected =
    actionTarget != null && data.hostStates[actionTarget.id] === 'connected'

  const automationsHostConnected =
    automationsHostId != null && data.hostStates[automationsHostId] === 'connected'
  const automationsHasFab =
    tab === 'me' &&
    subpage === 'automations' &&
    automationsHostId != null &&
    automationsHostConnected
  const fab = automationsHasFab
    ? {
        label: t('home.automationsTab.newAutomation', 'New automation'),
        onPress: () => openMobileAutomations(automationsHostId, { create: true })
      }
    : null
  function openFromSpace(nodeId: string, partner: string) {
    const id = directory.nodes
      .find((n) => n.nodeId === nodeId)
      ?.partners?.find((p) => p.partner === partner)?.botId
    const rows = bots.rows.filter(
      (b) =>
        b.kind === 'bot' &&
        b.bot.id === id &&
        worldNode(b.pairedHostId) === nodeId &&
        b.executionHost === 'local'
    )
    if (rows.length === 1 && rows[0]) {
      openBot(rows[0])
    } else {
      Alert.alert(t('inbox.missing', 'This partner is unavailable. Refresh work nodes.'))
    }
  }
  const automationsBottomInset = spacing.xl + (automationsHasFab ? FAB_CLEARANCE : 0)

  return (
    // Agent rows swipe; no gesture root sits above Home.
    <GestureHandlerRootView style={styles.fill}>
      <NodeDrawer
        open={nodes}
        data={data}
        directory={directory}
        manage={openHostActions}
        close={() => setNodes(false)}
      >
        <SafeAreaView style={styles.container} edges={['top']}>
          <View style={styles.fill}>
            {HOME_TABS.map((id) =>
              visitedTabs.has(id) ? (
                <HomeTabPane key={id} visible={id === tab} spinnerActive={focused && id === tab}>
                  {id === 'messages' ? (
                    <WorldMessages
                      key={directory.user?.uid ?? 'guest'}
                      items={inbox}
                      data={data}
                      directory={directory}
                      badge={setUnread}
                      handlers={agentActions.handlers}
                      onNodes={() => setNodes(true)}
                      onScan={pairDesktop}
                      onCreate={() => setTask(true)}
                      onBot={openBot}
                    />
                  ) : id === 'contacts' ? (
                    <MobileHomeBotsTab
                      data={data}
                      bottomInset={spacing.xl}
                      active={id === tab}
                      onNewBot={canCreateBot ? openNewBot : undefined}
                      onOpenBot={openBot}
                    />
                  ) : id === 'space' || id === 'discover' ? (
                    <WorldSurface
                      key={directory.user?.uid}
                      directory={directory}
                      mode={id === 'space' ? 'space' : 'model'}
                      onChat={openFromSpace}
                    />
                  ) : !subpage ? (
                    <WorldAccount directory={directory} data={data} open={setSubpage} />
                  ) : (
                    <SlidePage>
                      <AccountTools
                        data={data}
                        active={id === tab}
                        subpage={subpage}
                        back={() => setSubpage(undefined)}
                        automationsBottomInset={automationsBottomInset}
                        onHostChange={setAutomationsHostId}
                      />
                    </SlidePage>
                  )}
                </HomeTabPane>
              ) : null
            )}
            <MobileHomeFab
              visible={fab != null}
              accessibilityLabel={fab?.label ?? ''}
              bottom={spacing.lg}
              onPress={() => fab?.onPress()}
            />
          </View>
          <View onLayout={(event) => setTabBarHeight(event.nativeEvent.layout.height)}>
            <HomeTabBarUnderKeyboard focused={focused}>
              <MobileHomeTabBar
                tabs={HOME_TABS}
                active={tab}
                bottomInset={insets.bottom}
                unread={unread}
                onSelect={selectTab}
              />
            </HomeTabBarUnderKeyboard>
          </View>
          <NewAgentTask
            key={directory.user?.uid ?? 'guest'}
            data={data}
            visible={task}
            close={() => setTask(false)}
            nodes={() => setNodes(true)}
          />
          {agentActions.sheet}
          <HomeNewBotSheet
            visible={newBotOpen}
            bots={bots}
            clientOf={clientOf}
            onClose={() => setNewBotOpen(false)}
          />
          <ActionSheetModal
            visible={actionTarget != null}
            title={actionTarget?.name}
            message={
              actionTarget
                ? [
                    [
                      actionTargetConnected && actionTargetPath
                        ? mobileConnectionPathLabel(actionTargetPath, t)
                        : null,
                      hostEndpointLabel(actionTarget.endpoint, t)
                    ]
                      .filter(Boolean)
                      .join(' · '),
                    // The why behind a row's "same Wi-Fi only".
                    actionTarget.relay
                      ? null
                      : t(
                          'home.screen.sameNetworkOnly',
                          'Connects on the same Wi-Fi or Tailscale. To connect from anywhere, sign in to Orca on your computer and pair again.'
                        )
                  ]
                    .filter(Boolean)
                    .join('\n')
                : undefined
            }
            actions={getHostListActionSheetActions({
              host: actionTarget,
              state: actionTarget
                ? resolveHomeHostConnectionState(
                    actionTarget.id,
                    data.hostStates[actionTarget.id],
                    data.autoConnectHostIds
                  )
                : 'disconnected',
              hasEverConnected: actionTarget
                ? (data.hostLastConnected[actionTarget.id] ?? null) != null
                : false,
              onDismiss: () => setActionTarget(null),
              onReconnect: (hostId) => void forceReconnectHost?.(hostId),
              onDisconnect: disconnectHostClient,
              onDiagnostics: (hostId) =>
                data.router.push({ pathname: '/connection-log', params: { hostId } }),
              onEdit: openMobileHostEdit,
              onRemove: (host) => setConfirmRemove(host),
              t
            })}
            onClose={() => setActionTarget(null)}
          />
          <ConfirmModal
            visible={confirmRemove != null}
            title={t('home.screen.removeComputerTitle', 'Remove computer')}
            message={t(
              'home.screen.removeComputerMessage',
              'Remove “{{name}}”? You can pair it again later.',
              {
                name: confirmRemove?.name
              }
            )}
            confirmLabel={t('common.remove', 'Remove')}
            destructive
            onConfirm={() => void handleRemove()}
            onCancel={() => setConfirmRemove(null)}
          />
        </SafeAreaView>
      </NodeDrawer>
    </GestureHandlerRootView>
  )
}

function HomeTabPane(props: { visible: boolean; spinnerActive: boolean; children: ReactNode }) {
  const styles = useThemedStyles(stylesSheet)
  return (
    <View style={props.visible ? styles.fill : styles.hidden}>
      <AgentSpinnerActiveContext value={props.spinnerActive}>
        {props.children}
      </AgentSpinnerActiveContext>
    </View>
  )
}

// The keyboard covers the tab bar, so it steps out and a tab's bottom search bar sits right on the keyboard.
function HomeTabBarUnderKeyboard(props: { focused: boolean; children: ReactNode }) {
  const styles = useThemedStyles(stylesSheet)
  const keyboardUp = useSoftKeyboard().visible
  // Hidden, not unmounted, so its badges don't replay their entrance; a keyboard above Home leaves it be.
  return <View style={props.focused && keyboardUp && styles.hidden}>{props.children}</View>
}

const stylesSheet = themedStyleSheet((_, scheme) => {
  const colors = worldPalette(scheme)
  return {
    // Settings' grouped grey, so Home's white groups read in light.
    container: { flex: 1, backgroundColor: colors.groupedPage },
    fill: { flex: 1 },
    hidden: { display: 'none' }
  }
})
