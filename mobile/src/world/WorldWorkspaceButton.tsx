import { WorldButton } from './WorldControls'
import { worldPalette, worldType } from './world-theme'
import { WorldPanel } from './WorldPanel'
import { worldExpired } from './world-host'
import { Smartphone } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useRpcClientContext } from '../transport/connection/client-context'
import { disconnectWorld, openWorldHost } from './open-world-host'
import {
  account,
  devices,
  login,
  logout,
  sendSms,
  WorldError,
  type Account,
  type Challenge,
  type WorldDevice
} from './world-api'

export function WorldWorkspaceButton({ onSignedIn }: { onSignedIn?: () => void }) {
  const t = useMobileTranslation()
  const [visible, setVisible] = useState(false)
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    return null
  }
  return (
    <>
      <WorldButton
        icon={Smartphone}
        label={t('worldWorkspace.signIn', 'Sign in with phone number')}
        onPress={() => setVisible(true)}
      />
      {visible && <WorldSignIn onSignedIn={onSignedIn} close={() => setVisible(false)} />}
    </>
  )
}

function WorldSignIn({ close, onSignedIn }: { close: () => void; onSignedIn?: () => void }) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const ctx = useRpcClientContext()
  const router = useRouter()
  const [user, setUser] = useState<Account | null>(null)
  const [nodes, setNodes] = useState<WorldDevice[]>([])
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [challenge, setChallenge] = useState<Challenge>()
  const [seconds, setSeconds] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  function run(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (active.current) {
      return
    }
    const controller = new AbortController()
    active.current = controller
    setError('')
    setBusy(label)
    void work(controller.signal)
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e instanceof WorldError ? e.message : '请求未完成，请检查网络或刷新后重试。')
        }
      })
      .finally(() => {
        if (active.current === controller) {
          active.current = null
          setBusy('')
        }
      })
  }
  async function refresh(next: Account | null) {
    if (!active.current || active.current.signal.aborted) {
      return
    }
    if (next && onSignedIn) {
      close()
      onSignedIn()
      return
    }
    if (worldExpired(next?.uid)) {
      await disconnectWorld(ctx)
    }
    setUser(next)
    setNodes([])
    setChallenge(undefined)
    setCode('')
    if (next) {
      setNodes(await devices(next))
    }
  }
  useEffect(() => {
    run('正在检查登录状态', async () => refresh(await account()))
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [])
  useEffect(() => {
    if (!challenge) {
      setSeconds(0)
      return
    }
    const update = () => setSeconds(Math.max(0, Math.ceil((challenge.retryAt - Date.now()) / 1000)))
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [challenge])
  function send() {
    run('正在发送', async () => {
      const result = await sendSms(phone)
      if ('uid' in result) {
        return refresh(result)
      }
      setCode('')
      setChallenge(result)
    })
  }
  const working = !!busy
  return (
    <WorldPanel onRequestClose={close}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.row}>
          <Text style={styles.title}>
            {user
              ? t('worldWorkspace.nodes', 'My work nodes')
              : t('worldWorkspace.phoneTitle', 'Phone sign-in')}
          </Text>
          <Pressable accessibilityRole="button" hitSlop={12} onPress={close}>
            <Text style={styles.action}>{t('common.close', 'Close')}</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          {user ? (
            <>
              <Text style={styles.hint}>
                {t(
                  'worldWorkspace.relay',
                  'Choose an online computer. Cogniton can connect devices on different networks.'
                )}
              </Text>
              {nodes.map((node) => (
                <Pressable
                  accessibilityRole="button"
                  style={styles.node}
                  key={node.nodeId}
                  disabled={working || !node.enabled || !node.online}
                  onPress={() =>
                    run('正在连接 ' + node.name, async (signal) => {
                      const id = await openWorldHost(ctx, user, node, signal)
                      if (!signal.aborted) {
                        close()
                        router.push(`/h/${id}`)
                      }
                    })
                  }
                >
                  <Text style={styles.name}>{node.displayName || node.name}</Text>
                  <Text style={styles.hint}>
                    {!node.online
                      ? t('worldWorkspace.offline', 'Offline')
                      : node.enabled
                        ? t('worldWorkspace.dial', 'Connect ›')
                        : t('worldWorkspace.unavailable', 'Unavailable')}
                  </Text>
                </Pressable>
              ))}
              {!working && !error && !nodes.length && (
                <Text style={styles.hint}>
                  {t(
                    'worldWorkspace.empty',
                    'No work nodes. Sign in with the same account on your computer.'
                  )}
                </Text>
              )}
              <WorldButton
                secondary
                label={t('worldWorkspace.refresh', 'Refresh nodes')}
                disabled={working}
                onPress={() => run('正在刷新', async () => refresh(await account()))}
              />
              <WorldButton
                secondary
                label={t('worldWorkspace.logout', 'Sign out of Cogniton')}
                disabled={working}
                onPress={() =>
                  run('正在退出', async () => {
                    await disconnectWorld(ctx)
                    await logout(user)
                    await refresh(null)
                    setPhone('')
                  })
                }
              />
            </>
          ) : (
            <>
              <Text style={styles.hint}>
                {t(
                  'worldWorkspace.intro',
                  'First sign in with WeChat on your computer and link your phone number.'
                )}
              </Text>
              <Text style={styles.label}>{t('worldWorkspace.phone', 'Phone number')}</Text>
              <TextInput
                accessibilityLabel={t('worldWorkspace.phone', 'Phone number')}
                autoComplete="tel"
                style={styles.input}
                keyboardType="phone-pad"
                maxLength={11}
                editable={!working}
                value={phone}
                onChangeText={(text) => {
                  setPhone(text.replace(/\D/g, ''))
                  setCode('')
                  setChallenge(undefined)
                  setError('')
                }}
              />
              <Text style={styles.label}>{t('worldWorkspace.code', 'SMS code')}</Text>
              <View style={styles.codeRow}>
                <TextInput
                  accessibilityLabel={t('worldWorkspace.code', 'SMS code')}
                  autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
                  keyboardType="number-pad"
                  style={[styles.input, styles.grow]}
                  maxLength={6}
                  editable={!working}
                  value={code}
                  onChangeText={(text) => setCode(text.replace(/\D/g, ''))}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={working || seconds > 0}
                  onPress={send}
                >
                  <Text style={styles.action}>
                    {seconds > 0
                      ? t('worldWorkspace.resend', 'Resend in {{seconds}} s', { seconds })
                      : t('worldWorkspace.send', 'Get code')}
                  </Text>
                </Pressable>
              </View>
              {challenge && !error && (
                <Text style={styles.hint}>
                  {t('worldWorkspace.sent', 'Check your text messages for the code.')}
                </Text>
              )}
              <WorldButton
                label={t('worldWorkspace.submit', 'Sign in')}
                disabled={working || !challenge || code.length !== 6}
                onPress={() =>
                  challenge && run('正在登录', async () => refresh(await login(challenge, code)))
                }
              />
            </>
          )}
          {!!busy && (
            <Text accessibilityLiveRegion="polite" style={styles.hint}>
              {busy}…
            </Text>
          )}
          {!!error && (
            <Text accessibilityRole="alert" style={styles.label}>
              {error}
            </Text>
          )}
        </ScrollView>
      </SafeAreaView>
    </WorldPanel>
  )
}

const stylesSheet = themedStyleSheet((_, scheme) => {
  const colors = worldPalette(scheme)
  return {
    screen: { flex: 1, backgroundColor: colors.bgBase },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: spacing.lg
    },
    title: { ...worldType.title, color: colors.textPrimary },
    action: { ...type.navAction, color: colors.textPrimary, paddingVertical: spacing.sm },
    form: { padding: spacing.xl, gap: spacing.lg },
    hint: { ...worldType.body, color: colors.textSecondary },
    label: { ...worldType.body, color: colors.textPrimary },
    name: { ...worldType.title, color: colors.textPrimary, flex: 1 },
    codeRow: { flexDirection: 'row', gap: spacing.lg, alignItems: 'center' },
    grow: { flex: 1 },
    node: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: spacing.lg,
      gap: spacing.md,
      borderRadius: radii.surface,
      backgroundColor: colors.bgRaised
    },
    input: {
      ...worldType.body,
      padding: spacing.md,
      color: colors.textPrimary,
      backgroundColor: colors.bgRaised,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.inputBorder
    }
  }
})
