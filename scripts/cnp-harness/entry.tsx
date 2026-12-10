// R48 CnP tab harness: the real CnpPositionsView (relative imports); every /api call is passed by run.py to one private test server
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CnpPositionsView } from '../../components/CnpPositionsView';
(window as any).__openLedger = [];
const App = () => <CnpPositionsView refreshKey={0} companyName="Made Up Trading" printedBy="mu_fin" onOpenLedger={(id) => (window as any).__openLedger.push(id)} />;
createRoot(document.getElementById('root')!).render(<App />);
