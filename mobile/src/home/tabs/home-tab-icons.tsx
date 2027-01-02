import { MessagesSquare, ContactRound, Orbit, Compass, UserRound } from 'lucide-react-native'
import type { HomeTabId } from './home-tabs'

export type HomeTabIconProps = { size: number; color: string; active: boolean }

export const HOME_TAB_ICONS: Record<HomeTabId, (props: HomeTabIconProps) => React.JSX.Element> = {
  messages: ({ active, ...props }) => (
    <MessagesSquare {...props} strokeWidth={active ? 2.4 : 1.8} />
  ),
  contacts: ({ active, ...props }) => <ContactRound {...props} strokeWidth={active ? 2.4 : 1.8} />,
  space: ({ active, ...props }) => <Orbit {...props} strokeWidth={active ? 2.4 : 1.8} />,
  discover: ({ active, ...props }) => <Compass {...props} strokeWidth={active ? 2.4 : 1.8} />,
  me: ({ active, ...props }) => <UserRound {...props} strokeWidth={active ? 2.4 : 1.8} />
}
