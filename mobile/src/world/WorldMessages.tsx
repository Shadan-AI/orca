import { useState, useMemo, useEffect } from 'react'
import { Alert, FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native'
import {
  BellOff,
  Bot,
  MessageCircle,
  Monitor,
  Plus,
  Search,
  Terminal,
  X
} from 'lucide-react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as z from 'zod'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { AgentListRowHandlers } from '../agents/MobileAgentListRows'
import type { HomeBotRow } from '../home/bots/home-bot-rows'
import type { MobileHomeData } from '../home/use-mobile-home-data'
import { formatTimeAgo } from '../worktree/agent-lineage/agent-row-display'
import { WorldHeader, worldStyles } from './WorldControls'
import { WorldWorkspaceButton } from './WorldWorkspaceButton'
import { ObservedConversation } from './ObservedConversation'
import type { Observation } from './world-history'
import type { Message } from './inbox'
import type { WorldDirectory } from './use-world-directory'

const prefs = z.record(
  z.string(),
  z.object({ pinned: z.boolean().optional(), quiet: z.boolean().optional() })
)
export function WorldMessages({
  data,
  directory,
  items,
  handlers,
  onBot,
  onNodes,
  onCreate,
  onScan,
  badge
}: {
  data: MobileHomeData
  directory: WorldDirectory
  items: Message[]
  handlers: AgentListRowHandlers
  onBot: (row: HomeBotRow, pane?: string) => void
  onNodes: () => void
  onCreate: () => void
  onScan: () => void
  badge: (n: number) => void
}) {
  const t = useMobileTranslation()
  const s = useThemedStyles(worldStyles)
  const colors = useMobileColors()
  const [search, setSearch] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const [selected, setSelected] = useState<string>()
  const [observed, setObserved] = useState<Observation>()
  const [flags, setFlags] = useState<z.infer<typeof prefs>>({})
  const [refreshing, setRefreshing] = useState(false)
  const storage = 'world:message-flags:' + JSON.stringify(directory.user?.uid ?? null)
  useEffect(() => {
    let stale = false
    void AsyncStorage.getItem(storage)
      .then((raw) => {
        if (raw && !stale) {
          setFlags(prefs.parse(JSON.parse(raw)))
        }
      })
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [storage])
  useEffect(() => {
    badge(items.filter((row) => row.unread && !flags[row.key]?.quiet).length)
  }, [items, badge, flags])
  const target = items.find((row) => row.key === selected)
  const sources = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) {
      counts.set(item.title, (counts.get(item.title) ?? 0) + 1)
    }
    const result = new Map<string, string>()
    for (const item of items) {
      if ((counts.get(item.title) ?? 0) < 2) {
        continue
      }
      const host = item.agent?.hostId ?? item.bot?.pairedHostId
      const node = directory.nodes.find((n) => n.nodeId === item.history?.nodeId)
      const label =
        data.sortedHostCatalog.find((h) => h.id === host)?.name || node?.displayName || node?.name
      if (label) {
        result.set(item.key, label)
      }
    }
    return result
  }, [items, data.sortedHostCatalog, directory.nodes])
  const visible = useMemo(() => {
    const query = search?.trim().toLocaleLowerCase()
    return items
      .filter(
        (row) =>
          !query ||
          (row.title + ' ' + row.preview + ' ' + (sources.get(row.key) ?? ''))
            .toLocaleLowerCase()
            .includes(query)
      )
      .sort((a, b) => Number(!!flags[b.key]?.pinned) - Number(!!flags[a.key]?.pinned))
  }, [flags, items, search, sources])
  const edit = (key: 'pinned' | 'quiet') => {
    if (!target) {
      return
    }
    const next = {
      ...flags,
      [target.key]: { ...flags[target.key], [key]: !flags[target.key]?.[key] }
    }
    setFlags(next)
    void AsyncStorage.setItem(storage, JSON.stringify(next)).catch(() => {})
  }
  function open(row: Message) {
    if (row.agent && !row.agent.offline) {
      handlers.onOpen(row.agent)
      return
    }
    if (row.bot) {
      onBot(row.bot, row.pane)
      return
    }
    if (row.history) {
      setObserved(row.history)
      return
    }
    Alert.alert(t('inbox.offline', 'Node offline. Reconnect to continue.'), undefined, [
      { text: t('common.cancel', 'Cancel'), style: 'cancel' },
      { text: t('inbox.nodes', 'Work nodes'), onPress: onNodes }
    ])
  }
  const reload = async () => {
    setRefreshing(true)
    try {
      await Promise.all([directory.refresh(), data.refreshAgents()])
    } finally {
      setRefreshing(false)
    }
  }
  const login = !directory.user && !data.hostCatalog.length
  return (
    <View style={s.page}>
      <WorldHeader title={t('inbox.messages', 'Messages')}>
        <NavBarButton
          icon={search === null ? Search : X}
          accessibilityLabel={t('inbox.search', 'Search conversations')}
          onPress={() => setSearch(search === null ? '' : null)}
        />
        <NavBarButton
          icon={Plus}
          accessibilityLabel={t('inbox.new', 'New')}
          onPress={() => setMenu(true)}
        />
        <NavBarButton
          icon={Monitor}
          accessibilityLabel={t('inbox.nodes', 'Work nodes')}
          onPress={onNodes}
        />
      </WorldHeader>
      {search !== null ? (
        <View style={s.pad}>
          <TextInput
            autoFocus
            value={search}
            onChangeText={setSearch}
            style={s.field}
            placeholderTextColor={colors.textMuted}
            placeholder={t('inbox.search', 'Search conversations')}
          />
        </View>
      ) : null}
      {directory.error ? (
        <Pressable onPress={() => void reload()}>
          <Text style={s.note}>
            {t('inbox.partial', 'Some sources are unavailable. Tap to refresh.')}
          </Text>
        </Pressable>
      ) : null}
      <FlatList
        data={visible}
        keyExtractor={(row) => row.key}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}
        contentContainerStyle={visible.length ? undefined : s.empty}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={s.pad}>
            <View style={s.center}>
              <MessageCircle color={colors.textMuted} size={36} />
            </View>
            <Text style={s.secondary}>
              {search
                ? t('inbox.noResults', 'No matching conversations')
                : directory.busy || !data.hostCatalogLoaded
                  ? t('inbox.loading', 'Syncing conversations…')
                  : t('inbox.empty', 'No conversations yet')}
            </Text>
            {login && !directory.busy ? (
              <WorldWorkspaceButton onSignedIn={() => void directory.refresh()} />
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const Icon =
            item.agent?.entry.bot || item.bot
              ? Bot
              : item.chat || (item.history && !item.agent)
                ? MessageCircle
                : Terminal
          const flag = flags[item.key]
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => open(item)}
              onLongPress={() => setSelected(item.key)}
              style={({ pressed }) => [s.row, flag?.pinned && s.pinned, pressed && s.dim]}
            >
              <View style={s.avatar}>
                <Icon
                  size={26}
                  color={item.agent?.offline ? colors.textMuted : colors.statusGreen}
                />
                {item.unread ? <View style={s.badge} /> : null}
              </View>
              <View style={s.fill}>
                <View style={s.inline}>
                  <Text style={[s.fill, s.name]} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={s.secondary}>
                    {item.time ? formatTimeAgo(item.time, data.agentList.now, t) : ''}
                  </Text>
                </View>
                <View style={[s.inline, s.line]}>
                  <Text numberOfLines={1} style={[s.fill, s.secondary]}>
                    {sources.has(item.key) ? sources.get(item.key) + ' · ' : ''}
                    {item.preview}
                  </Text>
                  {flag?.quiet ? <BellOff size={15} color={colors.textMuted} /> : null}
                </View>
              </View>
            </Pressable>
          )
        }}
      />
      <ActionSheetModal
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          {
            id: 'task',
            closeBeforePress: true,
            label: t('inbox.create', 'New agent task'),
            onPress: onCreate
          },
          {
            id: 'scan',
            closeBeforePress: true,
            label: t('inbox.scan', 'Scan pairing code'),
            onPress: onScan
          }
        ]}
      />
      <ActionSheetModal
        visible={!!target}
        onClose={() => setSelected(undefined)}
        title={target?.title}
        actions={
          target
            ? [
                {
                  id: 'pin',
                  label: flags[target.key]?.pinned
                    ? t('inbox.unpin', 'Unpin')
                    : t('inbox.pin', 'Pin'),
                  onPress: () => edit('pinned')
                },
                {
                  id: 'quiet',
                  label: flags[target.key]?.quiet
                    ? t('inbox.unmute', 'Include in badge')
                    : t('inbox.mute', 'Mute badge'),
                  onPress: () => edit('quiet')
                },
                ...(target.agent?.unread !== undefined
                  ? [
                      {
                        id: 'unread',
                        label: target.unread
                          ? t('inbox.read', 'Mark read')
                          : t('inbox.unread', 'Mark unread'),
                        onPress: () => {
                          if (target.agent) {
                            handlers.onSetRead([target.agent], target.unread)
                          }
                        }
                      }
                    ]
                  : [])
              ]
            : []
        }
      />
      {observed &&
      directory.user &&
      items.some(
        (i) =>
          i.history?.nodeId === observed.nodeId &&
          i.history.runtimeId === observed.runtimeId &&
          i.history.id === observed.id
      ) ? (
        <ObservedConversation
          user={directory.user}
          item={observed}
          close={() => setObserved(undefined)}
        />
      ) : null}
    </View>
  )
}
