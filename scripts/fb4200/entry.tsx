// FB4200 screen harness: ?m=entry = the real Ledger > Add entry window (LedgerEntryModal), ?m=fin = the real Finance Operations module
// (relative imports); every /api call is passed by ui.py to one private test server (made-up data). The user comes from localStorage.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { FinanceModule } from '../../components/FinanceModule';
import { LedgerEntryModal } from '../../components/LedgerEntryModal';
import { INITIAL_CONFIG } from '../../constants';
const user = JSON.parse(localStorage.getItem('nexus_user') || '{}');
const cfg: any = { ...INITIAL_CONFIG, modules: { ...(INITIAL_CONFIG as any).modules } };
(window as any).alert = (m: any) => { (window as any).__alerts = [...((window as any).__alerts || []), String(m)]; };
const m = new URLSearchParams(location.search).get('m');
const root = createRoot(document.getElementById('root')!);
if (m === 'entry') root.render(<LedgerEntryModal onClose={() => { (window as any).__closed = true; }} onDone={() => { (window as any).__done = ((window as any).__done || 0) + 1; }} />);
else root.render(<FinanceModule config={cfg} refreshKey={0} currentUser={user} />);
