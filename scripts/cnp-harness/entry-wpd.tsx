// R48 release 2 (WP-D) harness: the real Ledger "Add entry" popup (#add) and the real Edit CnP window (#edit=<ledger row id>), relative
// imports only; every /api call is passed by wpd.py to one private test server (made-up data). The Edit window gets its tags and
// values the way FinanceModule gives them (GET /finance/cnp/ledger-tags, /finance/cnp-accounts?kinds=all).
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LedgerEntryModal } from '../../components/LedgerEntryModal';
import { CnpEntryEditModal } from '../../components/CnpEntryEditModal';
import { dataService } from '../../services/dataService';
const w = window as any;
w.__done = 0; w.__closed = 0;
const Edit: React.FC<{ id: string }> = ({ id }) => {
  const [p, setP] = useState<any>(null);
  useEffect(() => {
    Promise.all([dataService.getCnpLedgerTags(localStorage.getItem('nexus_lang_global') === 'ar' ? 'ar' : 'en'), dataService.getCnpDimensionValues(true)]).then(([t, v]: any[]) => {
      const tg = t.rows[id];
      const accounts = [...(v.accounts || []), ...(v.values || []).filter((x: any) => ['CUSTOMER', 'SUPPLIER', 'MONEY', 'LEDGER', 'TAX', 'USER'].includes(x.kind) && x.id !== 'MONEY:UNASSIGNED')];
      setP({ tg, accounts });
    });
  }, [id]);
  if (!p) return <div data-testid="harness-loading">loading</div>;
  if (!p.tg) return <div data-testid="harness-no-row">no row</div>;
  return <CnpEntryEditModal ledgerId={p.tg.editId || id} amount={p.tg.amount} description="made-up" nature={p.tg.nature} lines={p.tg.lines} derived={p.tg.derived}
    accounts={p.accounts} tags={p.tg.tags} locked={p.tg.locked} onClose={() => { w.__closed += 1; }} onDone={() => { w.__done += 1; }} />;
};
const h = location.hash;
const App = () => h.startsWith('#edit=') ? <Edit id={decodeURIComponent(h.slice(6))} /> : <LedgerEntryModal onClose={() => { w.__closed += 1; }} onDone={() => { w.__done += 1; }} />;
createRoot(document.getElementById('root')!).render(<App />);
