import { MessagesSquare, ContactRound, Orbit, Compass, UserRound } from 'lucide-react-native'
import type { HomeTabId } from './home-tabs'

export type HomeTabIconProps = { size: number; color: string; active: boolean }

export const HOME_TAB_ICONS: Record<HomeTabId, (props: HomeTabIconProps) => React.JSX.Element> = {
  messages: ({ size, color }) => <MessagesSquare size={size} color={color} strokeWidth={1.75} />,
  contacts: ({ size, color }) => <ContactRound size={size} color={color} strokeWidth={1.75} />,
  space: ({ size, color }) => <Orbit size={size} color={color} strokeWidth={1.75} />,
  discover: ({ size, color }) => <Compass size={size} color={color} strokeWidth={1.75} />,
  me: ({ size, color }) => <UserRound size={size} color={color} strokeWidth={1.75} />
}
