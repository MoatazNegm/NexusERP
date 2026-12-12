// FB3610 screen harness: the real Procurement / Finance Operations modules (relative imports); every /api call is passed by ui.py
// to one private test server (made-up data). ?m=proc|fin, the user comes from localStorage nexus_user (set by ui.py).
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ProcurementModule } from '../../components/ProcurementModule';
import { FinanceModule } from '../../components/FinanceModule';
import { INITIAL_CONFIG } from '../../constants';
const q = new URLSearchParams(location.search);
const user = JSON.parse(localStorage.getItem('nexus_user') || '{}');
const cfg: any = { ...INITIAL_CONFIG, modules: { ...(INITIAL_CONFIG as any).modules } };
(window as any).__poTexts = [];
new MutationObserver(() => {
  document.querySelectorAll('.po-print-template').forEach((el: any) => {
    if (el.__seen) return; el.__seen = true;
    setTimeout(() => (window as any).__poTexts.push(el.innerText || ''), 200);
  });
}).observe(document.body, { childList: true, subtree: true });
(window as any).alert = (m: any) => { (window as any).__alerts = [...((window as any).__alerts || []), String(m)]; };
const App = () => q.get('m') === 'fin'
  ? <FinanceModule config={cfg} refreshKey={0} currentUser={user} />
  : <ProcurementModule config={cfg} refreshKey={0} currentUser={user} />;
createRoot(document.getElementById('root')!).render(<App />);
