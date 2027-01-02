import { useWorldColors } from './world-theme'
import { useRef, useState, useMemo, useEffect } from 'react'
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
  ActivityIndicator
} from 'react-native'
import { BellOff, MessageCircle, Monitor, CirclePlus } from 'lucide-react-native'
import { ConversationAvatar } from './ConversationAvatar'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as z from 'zod'
import { WorldMenu } from './WorldPanel'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import type { AgentListRowHandlers } from '../agents/MobileAgentListRows'
import type { HomeBotRow } from '../home/bots/home-bot-rows'
import type { MobileHomeData } from '../home/use-mobile-home-data'
import { formatTimeAgo } from '../worktree/agent-lineage/agent-row-display'
import { WorldTitle, WorldIconButton, DirectorySearch, worldStyles } from './WorldControls'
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
  const colors = useWorldColors()
  const [search, setSearch] = useState('')
  const scrolled = useRef(false)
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
  const unread = useMemo(
    () => items.filter((row) => row.unread && !flags[row.key]?.quiet).length,
    [items, flags]
  )
  useEffect(() => {
    badge(unread)
  }, [unread, badge])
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
          (
            row.title +
            ' ' +
            (row.agent?.title ?? '') +
            ' ' +
            row.preview +
            ' ' +
            (sources.get(row.key) ?? '')
          )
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
    if (refreshing || directory.busy) {
      return
    }
    setRefreshing(true)
    try {
      await Promise.all([directory.refresh(), data.refreshAgents()])
    } finally {
      setRefreshing(false)
    }
  }
  const login = !directory.user && !data.hostCatalog.length
  return (
    <View style={[s.page, s.listHead]}>
      <WorldTitle
        title={t('inbox.messages', 'Messages') + (unread ? ' (' + unread + ')' : '')}
        leading={
          <WorldIconButton
            icon={Monitor}
            accessibilityLabel={t('inbox.nodes', 'Work nodes')}
            onPress={onNodes}
          />
        }
        action={
          <WorldIconButton
            icon={CirclePlus}
            accessibilityLabel={t('inbox.new', 'New')}
            onPress={() => setMenu(true)}
          />
        }
      />
      <FlatList
        keyboardDismissMode="on-drag"
        ListHeaderComponent={
          <View style={s.listHead}>
            <DirectorySearch
              value={search}
              change={setSearch}
              label={t('inbox.search', 'Search conversations')}
            />

            {directory.error ? (
              <Pressable onPress={() => void reload()}>
                <Text style={s.note}>
                  {t('inbox.partial', 'Some sources are unavailable. Tap to refresh.')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
        data={visible}
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={7}
        updateCellsBatchingPeriod={64}
        onScrollBeginDrag={() => {
          scrolled.current = true
        }}
        onEndReachedThreshold={0.45}
        onEndReached={() => {
          if (scrolled.current && directory.more && !directory.loadingMore) {
            scrolled.current = false
            void directory.loadMore()
          }
        }}
        ListFooterComponent={
          directory.loadingMore ? (
            <ActivityIndicator style={s.pad} />
          ) : directory.more ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void directory.loadMore()}
              style={[s.center, s.pad]}
            >
              <Text style={s.secondary}>{t('inbox.load', 'Load more')}</Text>
            </Pressable>
          ) : undefined
        }

        keyExtractor={(row) => row.key}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}
        contentContainerStyle={visible.length ? undefined : s.grow}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={s.empty}>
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
          const flag = flags[item.key]
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => open(item)}
              onLongPress={() => setSelected(item.key)}
              style={({ pressed }) => [s.conversation, flag?.pinned && s.pinned, pressed && s.dim]}
            >
              <ConversationAvatar item={item} />
              <View style={s.summary}>
                <View style={s.inline}>
                  <Text style={[s.fill, s.name]} numberOfLines={1}>
                    {item.title}
                  </Text>
                  {sources.get(item.key) ? (
                    <Text numberOfLines={1} style={[s.timestamp, { maxWidth: '32%' }]}>
                      {sources.get(item.key)}
                    </Text>
                  ) : null}
                  <Text style={s.timestamp}>
                    {item.time ? formatTimeAgo(item.time, data.agentList.now, t) : ''}
                  </Text>
                </View>
                <View style={[s.inline, s.line]}>
                  <Text numberOfLines={1} style={[s.fill, s.preview]}>
                    {item.preview}
                  </Text>
                  {flag?.quiet ? <BellOff size={15} color={colors.textMuted} /> : null}
                </View>
              </View>
            </Pressable>
          )
        }}
      />
      <WorldMenu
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
      <WorldMenu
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
