// For the screen harnesses that show Finance Operations without the app around it (fb3650, fb3690, fb4200): the tabs, which stand in the
// side menu of the app (t270), as plain buttons above the screen.
import React, { useState } from 'react';
import { FinanceModule, FinanceTab, visibleFinanceTabs } from '../components/FinanceModule';
export const FinanceWithTabs = (props: React.ComponentProps<typeof FinanceModule>) => {
  const [requestedTab, setRequestedTab] = useState<{ tab: FinanceTab; n: number } | undefined>();
  return (
    <>
      <nav>{visibleFinanceTabs((props.currentUser as any)?.roles || [], props.config.settings).map(tab => (
        <button key={tab} data-testid={`finance-tab-${tab}`} onClick={() => setRequestedTab(r => ({ tab, n: (r?.n || 0) + 1 }))}>{tab}</button>
      ))}</nav>
      <FinanceModule {...props} requestedTab={requestedTab} />
    </>
  );
};
