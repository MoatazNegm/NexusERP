import React from 'react';
import { createRoot } from 'react-dom/client';
import { TreasuryBankView } from '../../components/TreasuryBankView';
import { ProfitabilityReport } from '../../components/ProfitabilityReport';
import { INITIAL_CONFIG } from '../../constants';

import { reportAoa } from '../../utils/reportExport';
(window as any).__reportAoa = reportAoa;

const q = new URLSearchParams(location.search);
const which = q.get('v') || 'treasury';
const orders: any[] = (window as any).__orders || [];
const App = () => which === 'treasury'
  ? <TreasuryBankView refreshKey={0} companyName="Made Up Co" printedBy="mu_fin" roles={['finance']} onOtherMove={() => {}} />
  : <ProfitabilityReport orders={(window as any).__ORDERS || []} config={{ ...INITIAL_CONFIG, settings: { ...INITIAL_CONFIG.settings, companyName: 'Made Up Co' } } as any} printedBy="mu_fin" />;
createRoot(document.getElementById('root')!).render(<App />);
