import { matchesSettingsSearch } from '../search/settings-search'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { Button } from '../../ui/button'

// Only the embedding workspace knows the signed-in principal. Orca renders the entry,
// and the workspace handles the secret form without crossing the runtime RPC bridge.
export function renderEmbeddedModelGateway(searchQuery: string) {
  const host = window.frameElement
  const gateway = host?.getAttribute('data-model-gateway')
  return host &&
    gateway &&
    matchesSettingsSearch(searchQuery, {
      title: gateway,
      keywords: ['Magpie', 'Codex', 'Claude Code']
    }) ? (
    <SettingsGroup key="model-gateway">
      <SettingsRow
        label={gateway}
        description={host.getAttribute('data-model-gateway-description') ?? undefined}
        control={
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-haspopup="dialog"
            onClick={({ currentTarget }) =>
              host.dispatchEvent(
                new CustomEvent('cogniton-model-gateway', { detail: currentTarget })
              )
            }
          >
            {host.getAttribute('data-model-gateway-action')}
          </Button>
        }
      />
    </SettingsGroup>
  ) : null
}
