import { requireOptionalNativeModule } from 'expo-modules-core'
import * as Linking from 'expo-linking'
import { useEffect, useRef, useState } from 'react'
import { AppState, Modal, ScrollView, Text, View } from 'react-native'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { SheetSecondaryButton } from '../components/sheets/SheetSecondaryButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { undismissedAppUpdate, updateId } from './app-update-checker'
import {
  appUpdateChecker,
  installedAppVersion,
  installedBuild,
  useAppUpdateState
} from './app-update-runtime'
import type { WorldManifest } from './world-update-source'

type Failure = 'network' | 'storage' | 'invalid' | 'installer'
type Phase = 'offer' | 'download' | 'permission' | 'ready' | 'launched' | Failure

const updater = requireOptionalNativeModule<{
  prepare(
    version: string,
    code: number,
    size: number,
    digest: string
  ): Promise<'ready' | 'cancelled' | 'busy' | Failure>
  install(): Promise<'launched' | 'installer' | 'permission' | 'retry'>
  permission(): Promise<boolean>
  progress(): number
  cancel(): void
}>('CognitonUpdater')

export function WorldUpdateDialog() {
  const update = undismissedAppUpdate(useAppUpdateState())
  if (!update?.apk) {
    return null
  }
  const id = updateId(update)
  return (
    <Offer
      key={id}
      apk={update.apk}
      url={update.url}
      dismiss={() => appUpdateChecker.dismiss(id)}
    />
  )
}

function Offer({ apk, url, dismiss }: { apk: WorldManifest; url: string; dismiss: () => void }) {
  const styles = useThemedStyles(sheet)
  const t = useMobileTranslation()
  const [phase, setPhase] = useState<Phase>('offer')
  const [bytes, setBytes] = useState(0)
  const busy = useRef(false)
  const active = useRef(true)
  const downloading = phase === 'download'
  const percent = Math.min(100, Math.floor((bytes * 100) / apk.bytes))
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      if (busy.current) {
        updater?.cancel()
      }
    }
  }, [])
  useEffect(() => {
    if (!downloading) {
      return
    }
    const timer = setInterval(() => setBytes(updater?.progress() ?? 0), 200)
    return () => clearInterval(timer)
  }, [downloading])

  const close = () => {
    active.current = false
    if (busy.current) {
      updater?.cancel()
    }
    dismiss()
  }

  async function proceed() {
    if (busy.current || !active.current) {
      return
    }
    busy.current = true
    try {
      if (!updater) {
        setPhase('installer')
        return
      }
      if (phase === 'permission') {
        setPhase((await updater.permission()) ? 'ready' : 'installer')
        return
      }
      // Recheck the cached file after returning from Settings or cancelling the system installer.
      setBytes(0)
      setPhase('download')
      const status = await updater.prepare(apk.version, apk.versionCode, apk.bytes, apk.sha256)
      if (!active.current) {
        return
      }
      if (status !== 'ready') {
        setPhase(status === 'busy' || status === 'cancelled' ? 'offer' : status)
        return
      }
      if (AppState.currentState !== 'active') {
        setPhase('ready')
        return
      }
      const result = await updater.install()
      setPhase(result === 'retry' ? 'ready' : result)
    } catch {
      setPhase('installer')
    } finally {
      busy.current = false
    }
  }

  const messages = {
    offer: t('worldUpdate.confirm', 'Confirm the update in Android to keep your data.'),
    download: percent === 100 ? t('worldUpdate.verify', 'Verifying package…') : percent + '%',
    permission: t('worldUpdate.permission', 'Allow installs from this app, then return here.'),
    ready: t('worldUpdate.ready', 'Package verified. Continue to Android to install.'),
    launched: t('worldUpdate.launched', 'If you cancelled installation, you can try again.'),
    network: t('worldUpdate.network', 'Download interrupted. Check your connection.'),
    invalid: t('worldUpdate.invalid', 'Package verification failed. The file was discarded.'),
    storage: t('worldUpdate.storage', 'Free up storage and try again.'),
    installer: t('worldUpdate.installer', 'Cannot open the installer. Try the official download.')
  }
  const failed =
    phase === 'network' || phase === 'invalid' || phase === 'storage' || phase === 'installer'
  const action =
    phase === 'permission'
      ? t('worldUpdate.settings', 'Open settings')
      : phase === 'offer'
        ? t('worldUpdate.update', 'Update now')
        : failed
          ? t('worldUpdate.retry', 'Try again')
          : t('worldUpdate.install', 'Continue installation')
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.heading} accessibilityRole="header">
            {t('worldUpdate.title', 'New version {{version}}', { version: apk.version })}
          </Text>
          <Text style={styles.meta}>
            {installedAppVersion} ({installedBuild}) → {apk.version} ({apk.versionCode}) ·{' '}
            {t('files.filePreviewResponse.megabytes', '{{size}} MB', {
              size: (apk.bytes / 1048576).toFixed(1)
            })}
          </Text>
          <ScrollView style={styles.notes}>
            {apk.notes.map((note) => (
              <Text key={note} style={styles.note}>
                • {note}
              </Text>
            ))}
          </ScrollView>
          {downloading ? (
            <View
              style={styles.track}
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: percent }}
            >
              <View style={[styles.fill, { width: `${percent}%` }]} />
            </View>
          ) : null}
          <Text style={styles.meta} accessibilityLiveRegion="polite">
            {messages[phase]}
          </Text>
          {!downloading ? (
            <SheetPrimaryButton label={action} onPress={() => void proceed()} />
          ) : null}
          {failed ? (
            <SheetSecondaryButton
              label={t('worldUpdate.website', 'Download from website')}
              onPress={() => void Linking.openURL(url).catch(() => {})}
            />
          ) : null}
          <SheetSecondaryButton
            label={
              downloading
                ? t('worldUpdate.cancel', 'Cancel download')
                : t('worldUpdate.later', 'Later')
            }
            onPress={close}
          />
        </View>
      </View>
    </Modal>
  )
}

const sheet = themedStyleSheet((colors) => ({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl
  },
  card: {
    backgroundColor: colors.bgRaised,
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
    borderRadius: radii.surface,
    padding: spacing.xl,
    gap: spacing.md
  },
  heading: { ...type.navTitle, fontSize: 20, lineHeight: 26, color: colors.textPrimary },
  meta: { ...type.rowSubtitle, color: colors.textSecondary },
  notes: { flexShrink: 1 },
  note: { ...type.body, color: colors.textPrimary, marginVertical: spacing.xs },
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: colors.translucentFill
  },
  fill: { height: 6, backgroundColor: colors.accentBlue }
}))
