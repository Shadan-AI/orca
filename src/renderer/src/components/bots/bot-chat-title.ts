import type { Translate } from '@/i18n/use-translate'
import type { BotChatTreeChat } from '../../../../shared/bots/bot-chat-tree'
import { HOME_CHAT_TITLE } from '../../../../shared/bots/bot-chat-tree-homes'

export function botChatTitle(
  t: Translate,
  chat: Pick<BotChatTreeChat, 'origin' | 'title'>
): string {
  // Shared workspaces can supply a person's name instead of the default Home title.
  if (
    chat.origin === 'home' &&
    (!chat.title || chat.title.trim().toLowerCase() === HOME_CHAT_TITLE.toLowerCase())
  ) {
    return t('bots.chats.home', 'Home Chat')
  }
  return chat.title || t('bots.chats.untitled', 'New chat')
}
