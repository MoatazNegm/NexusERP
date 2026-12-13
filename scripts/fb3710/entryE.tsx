// FB3710 section E1 screen harness: the real client Profitability screen (components/ProfitabilityReport.tsx, relative imports) with the
// orders of ONE private test server (made-up data); every /api call is passed by uiE.py to that server. The user comes from localStorage
// nexus_user (set by uiE.py).
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ProfitabilityReport } from '../../components/ProfitabilityReport';
import { INITIAL_CONFIG } from '../../constants';
const user = JSON.parse(localStorage.getItem('nexus_user') || '{}');
const App = () => {
  const [o, setO] = useState<any[] | null>(null);
  useEffect(() => { fetch('/api/v1/orders', { headers: { 'x-user': user.username || 'fin1' } }).then(r => r.json()).then(setO); }, []);
  return o ? <ProfitabilityReport orders={o} config={INITIAL_CONFIG as any} printedBy={user.username || 'fin1'} /> : <div>loading</div>;
};
createRoot(document.getElementById('root')!).render(<App />);
