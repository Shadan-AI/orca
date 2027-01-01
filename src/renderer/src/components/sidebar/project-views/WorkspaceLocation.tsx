import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { RemoteFileBrowser } from '../host-path-browser/RemoteFileBrowser'

export function WorkspaceLocation({
  environmentId,
  base,
  locations,
  busy,
  onChange,
  browsing,
  setBrowsing
}: {
  environmentId: string
  base: string
  locations: string[]
  busy: boolean
  browsing: boolean
  setBrowsing: (next: boolean) => void
  onChange: (path: string) => void
}) {
  const t = useTranslate()
  const detected = locations.length === 1 && locations[0] === base
  const label = t('sidebar.projectView.base', 'Project file location')
  if (browsing) {
    return (
      <RemoteFileBrowser
        runtimeEnvironmentId={environmentId}
        initialPath={base || '~'}
        onSelect={(path) => {
          setBrowsing(false)
          onChange(path)
        }}
        onCancel={() => setBrowsing(false)}
      />
    )
  }
  if (base) {
    return (
      <div className="flex min-w-0 items-center gap-2 text-xs">
        <span className="shrink-0 text-muted-foreground">
          {detected ? t('sidebar.projectView.located', 'Detected folder') : label}
        </span>
        <span className="min-w-0 flex-1 break-all">{base}</span>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setBrowsing(true)}>
          {t('sidebar.projectView.change', 'Change')}
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-1 text-xs">
      {locations.length > 1 && (
        <div className="flex flex-col items-start gap-1">
          <p className="text-muted-foreground">
            {t(
              'sidebar.projectView.multiple',
              'Multiple folders contain this filename. Choose one.'
            )}
          </p>
          {locations.map((path) => (
            <Button
              key={path}
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => onChange(path)}
            >
              {path}
            </Button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button variant="outline" disabled={busy} onClick={() => setBrowsing(true)}>
          {t('sidebar.projectView.browse', 'Browse…')}
        </Button>
      </div>
      {locations.length === 0 && (
        <p className="text-muted-foreground">
          {t(
            'sidebar.projectView.manual',
            'Could not verify the location. Choose the folder containing the file on this device.'
          )}
        </p>
      )}
    </div>
  )
}
