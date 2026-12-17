// FB4500 screen harness (section U): ?m=od&o=<order id> = the real Order details window (OrderDetailsModal); ?m=fac = the real Factory
// module; ?m=notice = the real unreadable-figures notice as the dashboard places it (no language given). Every /api call is passed by
// uiU.py to one private test server (made-up data). The user comes from localStorage (no sign-in).
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OrderDetailsModal } from '../../../components/OrderDetailsModal';
import { FactoryModule } from '../../../components/FactoryModule';
import { unreadableFigures, UnreadableNotice } from '../../../components/UnreadableFigures';
import { FinanceModule } from '../../../components/FinanceModule';
import { INITIAL_CONFIG } from '../../../constants';
const user = JSON.parse(localStorage.getItem('nexus_user') || '{}');
const cfg: any = { ...INITIAL_CONFIG, modules: { ...(INITIAL_CONFIG as any).modules } };
(window as any).alert = (m: any) => { (window as any).__alerts = [...((window as any).__alerts || []), String(m)]; };
const q = new URLSearchParams(location.search);
const Orders: React.FC<{ render: (orders: any[]) => any }> = ({ render }) => {
  const [orders, setOrders] = useState<any[] | null>(null);
  useEffect(() => { fetch('/api/v1/orders', { headers: { 'x-user': user.username || '' } }).then(r => r.json()).then(j => setOrders(Array.isArray(j) ? j : (j.orders || []))); }, []);
  return orders ? render(orders) : null;
};
const root = createRoot(document.getElementById('root')!);
const m = q.get('m');
if (m === 'od') root.render(<Orders render={(os) => <OrderDetailsModal order={os.find(o => o.id === q.get('o'))} onClose={() => { (window as any).__closed = true; }} config={cfg} />} />);
else if (m === 'fin') root.render(<FinanceModule config={cfg} refreshKey={0} currentUser={user} />);
else if (m === 'fac') root.render(<FactoryModule config={cfg} refreshKey={0} currentUser={user} />);
else root.render(<Orders render={(os) => <div id="dash"><UnreadableNotice entries={unreadableFigures(q.get('o') ? os.filter(o => o.id === q.get('o')) : os)} /><span id="ready">ready</span></div>} />);
