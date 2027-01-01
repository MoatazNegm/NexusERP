// FB13700 (t224 follow-ups) made-up data only: the data of sheet FB12980 and the orders of this sheet. usage: node seed.mjs <db.json>
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const file = process.argv[2];
execFileSync(process.execPath, [fileURLToPath(new URL('../fb12980/seed.mjs', import.meta.url)), file]);
const db = JSON.parse(fs.readFileSync(file, 'utf8')), now = '2026-12-18T10:00:00.000Z';
const line = (k, n, more = {}) => ({ id: 'i' + k, description: 'widget ' + k, quantity: n, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING', isAccepted: true, components: [], ...more });
const bare = (k, n, more = {}) => { const l = line(k, n, more); delete l.taxPercent; return l; };
const order = (k, status, items, more = {}) => db.orders.push({ id: 'o' + k, internalOrderNumber: 'NEW-' + k.toUpperCase(), customerName: 'Alpha Trading', customerReferenceNumber: 'REF-N-' + k, status, orderDate: now, logs: [], items, ...more });
const invoiced = (n, net, vat) => ({ invoiceNumber: 'INV-261201-' + n, invoiceCurrency: 'L.E.', invoiceRate: 1, invoiceNetLE: net, invoiceVatLE: vat, invoiceGrossLE: net + vat });
const usd = { currency: 'USD', conversionRate: 47.123 };
order('tax', 'LOGGED', [line('tax', 2)]);
order('fx', 'LOGGED', [line('fx', 3, { pricePerUnit: 2.033 })], usd);
order('fx2', 'LOGGED', [line('fx2', 3, { pricePerUnit: 2.033 })], usd);
order('fxgone', 'HUB_RELEASED', [line('fxgone', 3, { pricePerUnit: 2.033 })], usd);
order('empty', 'LOGGED', [line('empty', 3)]);
order('hubx', 'IN_PRODUCT_HUB', [line('hubx', 3, { hubReceivedQty: 3 }), line('hubx2', 2, { hubReceivedQty: 2 })]);
order('lowx', 'IN_PRODUCT_HUB', [line('lowx', 5, { hubReceivedQty: 5 })]);
order('svcx', 'IN_PRODUCT_HUB', [line('svcx', 10, { productionType: 'OUTSOURCING' })]);
// contracts, each customer its own
const call = (k, root, customerName) => order(k, 'DELIVERED', [line(k, 3)], { customerName, blanketContractId: 'o' + root });
order('root', 'LOGGED', [line('root', 10)], { customerName: 'Delta Trading', blanketOrder: true }); call('rcall', 'root', 'Delta Trading');
order('rold', 'INVOICED', [line('rold', 10)], { customerName: 'Epsilon Trading', blanketOrder: true, ...invoiced(501, 1000, 140) }); call('ocall', 'rold', 'Epsilon Trading');
// older orders with a line without a tax percent
const older = { customerName: 'Zeta Trading' };
order('nt', 'WAITING_SUPPLIERS', [bare('nt', 10), line('nt0', 5, { taxPercent: 0 })], older);
order('ntsave', 'DELIVERED', [bare('ntsave', 10), line('ntsave0', 5, { taxPercent: 0 })], { ...older, ...invoiced(502, 1500, 0) });
order('ntopen', 'DELIVERED', [bare('ntopen', 10)], older);
order('ntfix', 'DELIVERED', [bare('ntfix', 10)], { ...older, ...invoiced(503, 1000, 0) });
[['d', 'Delta'], ['e', 'Epsilon'], ['z', 'Zeta']].forEach(([id, n]) => db.customers.push({ id: 'c_' + id, name: n + ' Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, minimumMarginPct: -99, logs: [] }));
fs.writeFileSync(file, JSON.stringify(db));
console.log('seeded', db.orders.length, 'orders');
