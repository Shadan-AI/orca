import { useState } from 'react'
import { Alert, Image, ScrollView, Text, View } from 'react-native'
import { accountImage } from './world-navigation'
import type { Account } from './world-api'
import { ChartNoAxesColumn, Info, LogOut, Settings, Zap } from 'lucide-react-native'

import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import type { MobileHomeData } from '../home/use-mobile-home-data'
import { WorldRow, WorldTitle, worldStyles } from './WorldControls'
import { WorldWorkspaceButton } from './WorldWorkspaceButton'
import type { WorldDirectory } from './use-world-directory'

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
    <>
      <WorldTitle title={t('inbox.me', 'Me')} />
      <ScrollView style={s.listHead}>
        <View style={[s.pad, { backgroundColor: s.page.backgroundColor, marginBottom: 8 }]}>
          {user ? (
            <AccountIdentity user={user} />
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
        <View style={{ marginTop: 8 }}>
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
          <View style={{ marginTop: 8 }}>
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
    </>
  )
}

export function AccountIdentity({ user }: { user: Account }) {
  const t = useMobileTranslation()
  const s = useThemedStyles(worldStyles)
  const name =
    user.displayName?.trim() ||
    user.nickname?.trim() ||
    user.username?.trim() ||
    t('inbox.account', 'Cogniton account')
  const uri = accountImage(user.avatar)
  const [broken, setBroken] = useState<string>()
  return (
    <View style={[s.inline, s.identity]}>
      {uri && broken !== uri ? (
        <Image style={s.portrait} source={{ uri }} onError={() => setBroken(uri)} />
      ) : (
        <View style={[s.portrait, s.center]}>
          <Text style={s.initial}>{Array.from(name)[0]}</Text>
        </View>
      )}
      <View style={s.fill}>
        <Text style={s.heading} numberOfLines={1}>
          {name}
        </Text>
        {user.username && name !== user.username ? (
          <Text numberOfLines={1} style={[s.secondary, s.line]}>
            {user.username}
          </Text>
        ) : null}
      </View>
    </View>
  )
}
