import { ChevronLeft } from 'lucide-react-native'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useOpenMobileAccounts } from '../accounts/use-open-mobile-accounts'
import { useOpenMobileAutomations } from '../automations/use-open-mobile-automations'
import { spacing } from '../theme/mobile-theme'
import { MobileHomeAutomationsTab } from './tabs/MobileHomeAutomationsTab'
import { MobileHomeUsageTab } from './tabs/MobileHomeUsageTab'
import { useCallback } from 'react'
import type { MobileHomeData } from './use-mobile-home-data'
export function AccountTools({
  data,
  active,
  subpage,
  back,
  automationsBottomInset,
  onHostChange
}: {
  data: MobileHomeData
  active: boolean
  subpage: 'usage' | 'automations'
  back: () => void
  automationsBottomInset: number
  onHostChange: (id: string | null) => void
}) {
  const t = useMobileTranslation()
  const openMobileAccounts = useOpenMobileAccounts()
  const openMobileAutomations = useOpenMobileAutomations()
  const openAutomations = useCallback(
    (hostId: string) => openMobileAutomations(hostId),
    [openMobileAutomations]
  )

  return (
    <>
      <NavBarButton
        icon={ChevronLeft}
        accessibilityLabel={t('inbox.me', 'Me')}
        onPress={() => back()}
      />
      {subpage === 'usage' ? (
        <MobileHomeUsageTab
          active={active}
          hosts={data.sortedHosts}
          connectedHosts={data.connectedHosts}
          hostCatalog={data.hostCatalog}
          hostCatalogLoaded={data.hostCatalogLoaded}
          hostCatalogAuthoritative={data.hostCatalogAuthoritative}
          hostStates={data.hostStates}
          accountsByHost={data.accountsByHost}
          stats={data.stats}
          bottomInset={spacing.xl}
          onOpenAccounts={openMobileAccounts}
        />
      ) : (
        <MobileHomeAutomationsTab
          active={active}
          hosts={data.sortedHosts}
          connectedHosts={data.connectedHosts}
          hostCatalog={data.hostCatalog}
          hostCatalogLoaded={data.hostCatalogLoaded}
          hostCatalogAuthoritative={data.hostCatalogAuthoritative}
          hostStates={data.hostStates}
          bottomInset={automationsBottomInset}
          onOpenAutomations={openAutomations}
          onHostChange={onHostChange}
        />
      )}
    </>
  )
}
