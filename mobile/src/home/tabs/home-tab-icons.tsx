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

export const HOME_TAB_ICONS = {
  messages: tabIcon(
    'M12 3C6.35 3 2 6.7 2 11.5c0 2.54 1.3 4.8 3.5 6.4L4.6 21.5l4.2-2.08c1 .31 2.08.48 3.2.48 5.65 0 10-3.69 10-8.4S17.65 3 12 3Z'
  ),
  contacts: tabIcon(
    'M12.4 8a3.8 3.8 0 1 1-7.6 0 3.8 3.8 0 1 1 7.6 0Z' +
      'M2 20c0-3.55 2.9-5.8 6.6-5.8s6.6 2.25 6.6 5.8Z' +
      'M15 4.8a3.55 3.55 0 1 1 0 6.4 6 6 0 0 0 0-6.4Z' +
      'M15 13.8c4-.3 7 2.2 7 5.8h-4.2a8 8 0 0 0-2.8-5.8Z'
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
