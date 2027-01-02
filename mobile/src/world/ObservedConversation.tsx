import { useEffect, useRef, useState } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { X } from 'lucide-react-native'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { SheetSecondaryButton } from '../components/sheets/SheetSecondaryButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import type { Account } from './world-api'
import { type Observation, readTurns, readAnswer } from './world-history'
import { worldStyles, WorldHeader } from './WorldControls'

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
  const t = useMobileTranslation()
  const [turns, setTurns] = useState<Awaited<ReturnType<typeof readTurns>>['turns']>([])
  const [more, setMore] = useState<number | null>(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const active = useRef<AbortController | null>(null)
  async function load(id?: string) {
    if (active.current) {
      return
    }
    const controller = new AbortController()
    active.current = controller
    setPending(true)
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
      setError(true)
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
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
    <Modal visible onRequestClose={close} animationType="slide">
      <SafeAreaView style={s.page}>
        <WorldHeader title={item.source}>
          <NavBarButton icon={X} accessibilityLabel={t('common.close', 'Close')} onPress={close} />
        </WorldHeader>
        <Text style={s.note}>
          {t('inbox.readOnly', 'Read-only history · Open the original session to continue')}
        </Text>
        {error ? (
          <Text style={s.note}>{t('inbox.unavailable', 'Could not load. Please retry.')}</Text>
        ) : null}
        <ScrollView contentContainerStyle={s.pad}>
          {turns.map((turn) => (
            <View key={turn.id} style={s.group}>
              <Text style={s.secondary}>{new Date(turn.startedAt).toLocaleString()}</Text>
              <Text selectable style={s.text}>
                {turn.intent}
              </Text>
              {answers[turn.id] ? (
                <Text selectable style={[s.text, s.field]}>
                  {answers[turn.id]}
                </Text>
              ) : (
                <SheetSecondaryButton
                  disabled={pending}
                  label={t('inbox.showReply', 'View reply')}
                  onPress={() => void load(turn.id)}
                />
              )}
            </View>
          ))}
          {more !== null ? (
            <SheetSecondaryButton
              busy={pending}
              label={t('inbox.load', 'Load more')}
              onPress={() => void load()}
            />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  )
}
