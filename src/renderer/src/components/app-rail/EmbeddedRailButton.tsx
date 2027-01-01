import { createContext, type MouseEventHandler } from 'react'
import { AppRailButton, RailItem } from './AppRailButton'

export type RailApp = {
  label: string
  icon: string
  expanded: boolean
  running: boolean
  onClick: MouseEventHandler<HTMLButtonElement>
}

export const EmbeddedRailApp = createContext<RailApp | null>(null)

export function EmbeddedRailButton({
  app: embeddedApp,
  tabStop
}: {
  app: RailApp
  tabStop: boolean
}): React.JSX.Element {
  return (
    <RailItem tooltip={embeddedApp.label}>
      <AppRailButton
        itemId="embeddedApp"
        className="group/app relative aria-expanded:bg-worktree-sidebar-foreground/10"
        tabStop={tabStop}
        label={embeddedApp.label}
        aria-haspopup="dialog"
        aria-expanded={embeddedApp.expanded}
        onClick={embeddedApp.onClick}
        icon={
          <>
            <img
              alt=""
              src={embeddedApp.icon}
              draggable={false}
              className="size-5 motion-safe:transition-transform motion-safe:group-hover/app:scale-115 motion-safe:group-focus-visible/app:scale-115"
            />
            {embeddedApp.running ? (
              <span
                aria-hidden
                className="absolute -left-0.5 size-1 rounded-full bg-worktree-sidebar-foreground"
              />
            ) : null}
          </>
        }
      />
    </RailItem>
  )
}
