import { View } from 'react-native'
import { Terminal } from 'lucide-react-native'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import { MobileBotAvatar } from '../bots/MobileBotAvatar'
import { mobileBotAvatarSource } from '../bots/host-bot-row-facts'
import { useThemedStyles } from '../theme/themed-styles'
import { worldStyles } from './WorldControls'
import type { Message } from './inbox'

export function ConversationAvatar({ item }: { item: Message }) {
  const s = useThemedStyles(worldStyles)
  const bot = item.agent?.entry.bot ?? (item.bot?.kind === 'bot' ? item.bot.bot : undefined)
  const agent = item.agent?.entry.agent.agentType || item.history?.source
  return (
    <View>
      <View style={s.avatar}>
        {bot ? (
          <MobileBotAvatar avatar={mobileBotAvatarSource(bot)} size={48} />
        ) : agent ? (
          <MobileAgentIcon agentId={agent.toLowerCase()} size={30} />
        ) : (
          <Terminal size={24} strokeWidth={1.75} color={s.name.color} />
        )}
      </View>
      {item.unread ? <View style={s.badge} /> : null}
    </View>
  )
}
