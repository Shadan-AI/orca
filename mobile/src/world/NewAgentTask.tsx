import { useWorldColors } from './world-theme'
import { SlidePage, WorldPanel } from './WorldPanel'
import { botHomeWorktreeId } from '../bots/host-bots-read'
import { useRef, useState } from 'react'
import { Alert, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Bot, Folder, Monitor, Plus, X, Check } from 'lucide-react-native'
import { MOBILE_AGENT_CATALOG, type MobileAgentCatalogEntry } from '../agents/mobile-agent-catalog'
import type { MobileHomeData } from '../home/use-mobile-home-data'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { newWorkspaceOverlayHref } from '../new-workspace/new-workspace-overlay-route'
import { launchAgentInExistingWorkspace } from '../session/agent-launch/mobile-existing-agent-launch'
import { promptedAgentLaunchResult } from '../session/agent-launch/mobile-prompted-agent-launch'
import { useOpenMobileSession } from '../session/use-open-mobile-session'
import { useThemedStyles } from '../theme/themed-styles'
import {
  hostStatusProbe,
  readProbedHostCapabilities
} from '../transport/connection/host-status-probe-operations'
import { WorldButton, WorldIconButton, WorldHeader, WorldRow, worldStyles } from './WorldControls'

export function NewAgentTask({
  data,
  visible,
  close,
  nodes
}: {
  data: MobileHomeData
  visible: boolean
  close: () => void
  nodes: () => void
}) {
  const t = useMobileTranslation()
  const s = useThemedStyles(worldStyles)
  const colors = useWorldColors()
  const [text, setText] = useState('')
  const [hostId, chooseHost] = useState('')
  const [project, chooseProject] = useState('')
  const [agent, chooseAgent] = useState<MobileAgentCatalogEntry>()
  const [page, setPage] = useState<'node' | 'agent' | 'project'>()
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(false)
  const sending = useRef(false)
  const [notice, setNotice] = useState('')
  const open = useOpenMobileSession()
  const host = hostId
    ? data.connectedHosts.find((h) => h.id === hostId)
    : data.connectedHosts.length === 1
      ? data.connectedHosts[0]
      : undefined
  const rows = host
    ? (data.worktreeInfo[host.id]?.rows?.filter(
        (r) =>
          !r.isArchived &&
          (!r.hostId || r.hostId === 'local') &&
          !data.bots.rows.some(
            (bot) =>
              bot.kind === 'bot' &&
              bot.pairedHostId === host.id &&
              botHomeWorktreeId(bot.bot) === r.worktreeId
          )
      ) ?? [])
    : []
  const workspace = rows.find((r) => JSON.stringify([host?.id, r.worktreeId]) === project)
  const name = workspace
    ? [workspace.repo, workspace.displayName || workspace.branch].filter(Boolean).join(' · ')
    : ''
  const back = () => {
    if (sending.current) {
      return
    }
    setQuery('')
    if (page) {
      setPage(undefined)
    } else {
      close()
    }
  }
  async function submit() {
    if (!host || !workspace || !agent || !text.trim() || sending.current) {
      return
    }
    const client = data.allClients.find((c) => c.hostId === host.id)?.client
    if (!client) {
      return
    }
    sending.current = true
    setPending(true)
    setNotice('')
    try {
      const hostCapabilities = readProbedHostCapabilities(
        await hostStatusProbe.request(client, undefined, { timeoutMs: 10000 })
      )
      const result = promptedAgentLaunchResult(
        await launchAgentInExistingWorkspace({
          client,
          hostCapabilities,
          worktreeId: workspace.worktreeId,
          agent: agent.id,
          prompt: { text: text.trim(), delivery: 'submit' },
          nativeChatDefault: true
        }),
        text
      )
      if (result.kind === 'host-update') {
        setNotice(
          t(
            'inbox.unsupported',
            'This node cannot launch tasks. Check the connection and host version.'
          )
        )
        return
      }
      if (result.kind === 'not-started' || result.kind === 'unconfirmed') {
        setNotice(result.message)
        return
      }
      if (result.kind === 'prompt-not-sent') {
        setNotice(
          t(
            'inbox.retained',
            'Agent started without the prompt. Draft retained. Check the conversation before sending.'
          )
        )
      } else {
        setText('')
      }
      close()
      open({
        hostId: host.id,
        worktreeId: result.opens.worktreeId,
        paneKey: result.opens.paneKey ?? undefined,
        name,
        standalone: true
      })
      if (result.warning || result.kind === 'prompt-not-sent') {
        Alert.alert(
          [
            result.warning,
            result.kind === 'prompt-not-sent'
              ? t('inbox.notSent', 'The prompt was not sent. Your draft is saved.')
              : null
          ]
            .filter(Boolean)
            .join('\n')
        )
      }
    } catch {
      setNotice(t('inbox.unknown', 'Launch not confirmed. Check messages before retrying.'))
    } finally {
      sending.current = false
      setPending(false)
    }
  }
  const titles = {
    agent: t('inbox.agent', 'Agent'),
    project: t('inbox.project', 'Project'),
    node: t('inbox.node', 'Work node')
  }
  const match = (v: string) => v.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  const pick = t('inbox.choose', 'Choose')
  return (
    <WorldPanel visible={visible} onRequestClose={back}>
      <SafeAreaView style={s.page}>
        <WorldHeader title={page ? titles[page] : t('inbox.create', 'New agent task')}>
          <WorldIconButton
            icon={X}
            accessibilityLabel={t('common.close', 'Close')}
            onPress={back}
          />
        </WorldHeader>
        <SlidePage key={page ?? 'task'}>
          <ScrollView keyboardShouldPersistTaps="handled">
            {page ? (
              <View style={s.pad}>
                <TextInput
                  style={s.field}
                  value={query}
                  onChangeText={setQuery}
                  placeholder={t('inbox.searchItems', 'Search')}
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            ) : null}
            {page === 'node' ? (
              data.connectedHosts
                .filter((h) => match(h.name))
                .map((h) => (
                  <WorldRow
                    key={h.id}
                    label={h.name}
                    icon={host?.id === h.id ? Check : Monitor}
                    action={() => {
                      if (h.id !== host?.id) {
                        chooseProject('')
                      }
                      chooseHost(h.id)
                      back()
                    }}
                  />
                ))
            ) : page === 'agent' ? (
              MOBILE_AGENT_CATALOG.filter((a) => match(a.label)).map((a) => (
                <WorldRow
                  key={a.id}
                  label={a.label}
                  icon={agent?.id === a.id ? Check : Bot}
                  action={() => {
                    chooseAgent(a)
                    back()
                  }}
                />
              ))
            ) : page === 'project' ? (
              <>
                {rows
                  .filter((r) => match(r.repo + ' ' + r.displayName + ' ' + r.branch))
                  .map((r) => (
                    <WorldRow
                      icon={workspace === r ? Check : Folder}
                      key={r.worktreeId}
                      label={r.repo}
                      detail={r.displayName || r.branch}
                      action={() => {
                        if (!host) {
                          return
                        }
                        chooseHost(host.id)
                        chooseProject(JSON.stringify([host.id, r.worktreeId]))
                        back()
                      }}
                    />
                  ))}
                {host ? (
                  <WorldRow
                    label={t('inbox.addProject', 'Add project or workspace')}
                    icon={Plus}
                    action={() => {
                      back()
                      close()
                      data.router.push(newWorkspaceOverlayHref([host.id]))
                    }}
                  />
                ) : null}
              </>
            ) : (
              <>
                <View style={s.pad}>
                  <TextInput
                    style={[s.field, s.prompt]}
                    multiline
                    value={text}
                    onChangeText={setText}
                    editable={!pending}
                    placeholderTextColor={colors.textMuted}
                    placeholder={t('inbox.ask', 'What should the agent do?')}
                  />
                </View>
                <WorldRow
                  label={titles.node}
                  detail={host?.name || pick}
                  disabled={pending}
                  icon={Monitor}
                  action={() => {
                    if (data.connectedHosts.length) {
                      setPage('node')
                    } else {
                      close()
                      nodes()
                    }
                  }}
                />
                <WorldRow
                  label={titles.project}
                  detail={name || pick}
                  icon={Folder}
                  action={() => setPage('project')}
                  disabled={!host || pending}
                />
                <WorldRow
                  label={titles.agent}
                  detail={agent?.label || pick}
                  icon={Bot}
                  action={() => setPage('agent')}
                  disabled={pending}
                />
                <View style={s.pad}>
                  {notice ? <Text style={s.secondary}>{notice}</Text> : null}
                  <WorldButton
                    label={t('inbox.start', 'Start')}
                    busy={pending}
                    disabled={!host || !workspace || !text.trim() || !agent}
                    onPress={() => void submit()}
                  />
                </View>
              </>
            )}
          </ScrollView>
        </SlidePage>
      </SafeAreaView>
    </WorldPanel>
  )
}
