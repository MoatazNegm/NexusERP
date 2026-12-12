// FB3690 screen harness: the real Finance Operations module (relative imports); every /api call is passed by ui.py to one private
// test server (made-up data). The user comes from localStorage nexus_user (set by ui.py).
import React from 'react';
import { createRoot } from 'react-dom/client';
import { FinanceModule } from '../../components/FinanceModule';
import { INITIAL_CONFIG } from '../../constants';
const user = JSON.parse(localStorage.getItem('nexus_user') || '{}');
const cfg: any = { ...INITIAL_CONFIG, modules: { ...(INITIAL_CONFIG as any).modules } };
(window as any).alert = (m: any) => { (window as any).__alerts = [...((window as any).__alerts || []), String(m)]; };
createRoot(document.getElementById('root')!).render(<FinanceModule config={cfg} refreshKey={0} currentUser={user} />);
