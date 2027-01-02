import { Icon, type IconNode } from 'lucide-react-native'
import type { HomeTabId } from './home-tabs'

export type HomeTabIconProps = { size: number; color: string; active: boolean }

// Closed silhouettes share the same 24-point grid and bounds in both states.
// The inner paths cut out the cube edges and compass needle in the filled state.
function tabIcon(path: string, filled = path) {
  const iconNode: IconNode = [['path', { d: path, key: 'shape' }]]
  const activeNode: IconNode = [['path', { d: filled, key: 'shape' }]]
  return function TabIcon({ size, color, active }: HomeTabIconProps) {
    return (
      <Icon
        iconNode={active ? activeNode : iconNode}
        size={size}
        color={color}
        strokeWidth={active ? 1 : 1.7}
        fillRule="evenodd"
        fill={active ? color : 'none'}
      />
    )
  }
}

// A person and a bot share a shoulder line. Keep both eyes open at tab size.
const collaborators =
  'M9.7 8a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0Z' +
  'M15.2 4.8h4.6A2.2 2.2 0 0 1 22 7v2.2a2.2 2.2 0 0 1-2.2 2.2h-4.6A2.2 2.2 0 0 1 13 9.2V7a2.2 2.2 0 0 1 2.2-2.2Z' +
  'M1.5 20.5c0-3.8 2.45-6.4 5.8-6.4 2 0 3.65.85 4.7 2.4a5.75 5.75 0 0 1 4.7-2.4c3.35 0 5.8 2.6 5.8 6.4Z'

export const HOME_TAB_ICONS = {
  messages: tabIcon(
    'M12 3C6.35 3 2 6.7 2 11.5c0 2.54 1.3 4.8 3.5 6.4L4.6 21.5l4.2-2.08c1 .31 2.08.48 3.2.48 5.65 0 10-3.69 10-8.4S17.65 3 12 3Z'
  ),
  contacts: tabIcon(
    collaborators + 'M17.5 4.8V2.5M15.8 7.8v.6M19.2 7.8v.6',
    collaborators +
      'M17 4.8V2.5h1v2.3M17.15 8.1a1.35 1.35 0 1 1-2.7 0 1.35 1.35 0 1 1 2.7 0ZM20.55 8.1a1.35 1.35 0 1 1-2.7 0 1.35 1.35 0 1 1 2.7 0Z'
  ),
  space: tabIcon(
    'M12 2 21 7v10l-9 5-9-5V7Z M3.5 7.3 12 12l8.5-4.7 M12 12v9.5',
    'M12 2 21 7v10l-9 5-9-5V7Z M4 6.4l8 4.45 8-4.45.95 1.75-7.95 4.4v8.8h-2v-8.8l-7.95-4.4Z'
  ),
  discover: tabIcon(
    'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z M17.5 6.5l-3.6 7.4-7.4 3.6 3.6-7.4Z'
  ),
  me: tabIcon(
    'M16.3 7a4.3 4.3 0 1 1-8.6 0 4.3 4.3 0 1 1 8.6 0Z M3.8 21c0-4.2 3.6-7.1 8.2-7.1s8.2 2.9 8.2 7.1Z'
  )
} satisfies Record<HomeTabId, (props: HomeTabIconProps) => React.JSX.Element>
