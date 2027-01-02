import { WorldPanel } from './WorldPanel'
import { useEffect, useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ChevronLeft } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { conversationStyles } from './conversation-styles'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import type { Account } from './world-api'
import { type Observation, readTurns, readAnswer } from './world-history'
import { WorldButton, worldStyles, WorldTitle, WorldIconButton } from './WorldControls'

export function ObservedConversation({
  user,
  item,
  close
}: {
  user: Account
  item: Observation
  close: () => void
}) {
  const s = useThemedStyles(worldStyles)
  const c = useThemedStyles(historyStyles)
  const t = useMobileTranslation()
  const [turns, setTurns] = useState<Awaited<ReturnType<typeof readTurns>>['turns']>([])
  const [more, setMore] = useState<number | null>(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [pending, setPending] = useState<{ turn?: string } | null>(null)
  const [error, setError] = useState(false)
  const active = useRef<AbortController | null>(null)
  async function load(id?: string) {
    if (active.current) {
      return
    }
    const controller = new AbortController()
    active.current = controller
    setPending({ turn: id })
    setError(false)
    try {
      if (id) {
        const answer = await readAnswer(user, item, id, controller.signal)
        setAnswers((previous) => ({
          ...previous,
          [id]: answer || t('inbox.noAnswer', 'No reply recorded')
        }))
      } else if (more !== null) {
        const page = await readTurns(user, item, more, controller.signal)
        setTurns((old) => [
          ...old,
          ...page.turns.filter((row) => !old.some((entry) => entry.id === row.id))
        ])
        setMore(page.nextOffset)
      }
    } catch {
      if (active.current === controller) {
        setError(true)
      }
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(null)
      }
    }
  }
  useEffect(() => {
    void load()
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [])
  return (
    <WorldPanel visible onRequestClose={close}>
      <SafeAreaView style={[s.page, s.listHead]}>
        <WorldTitle
          title={item.title.trim() || item.source}
          leading={
            <WorldIconButton
              icon={ChevronLeft}
              accessibilityLabel={t('common.close', 'Close')}
              onPress={close}
            />
          }
        />
        <Text style={[s.timestamp, c.notice]}>
          {t('inbox.readOnly', 'Read-only history · Open the original session to continue')}
        </Text>
        {error ? (
          <Text style={s.note}>{t('inbox.unavailable', 'Could not load. Please retry.')}</Text>
        ) : null}
        <ScrollView contentContainerStyle={s.pad}>
          {turns.map((turn) => (
            <View key={turn.id} style={c.turn}>
              <Text style={[s.timestamp, c.time]}>{new Date(turn.startedAt).toLocaleString()}</Text>
              <Text selectable style={[s.text, c.userBubble]}>
                {turn.intent}
              </Text>
              {answers[turn.id] ? (
                <Text selectable style={[s.text, c.replyBubble]}>
                  {answers[turn.id]}
                </Text>
              ) : (
                <WorldButton
                  secondary
                  busy={pending?.turn === turn.id}
                  disabled={!!pending}
                  label={t('inbox.showReply', 'View reply')}
                  onPress={() => void load(turn.id)}
                />
              )}
            </View>
          ))}
          {more !== null ? (
            <WorldButton
              secondary
              busy={!!pending && !pending.turn}
              disabled={!!pending}
              label={t('inbox.load', 'Load more')}
              onPress={() => void load()}
            />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </WorldPanel>
  )
}

const historyStyles = themedStyleSheet((_, scheme) => ({
  ...conversationStyles(scheme),
  turn: { gap: spacing.md },
  time: { textAlign: 'center' },
  notice: { textAlign: 'center', paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }
}))
