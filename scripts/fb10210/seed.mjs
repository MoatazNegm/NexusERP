// FB10210 (critical t158: ERP-OUTSOURCING-NEEDS-OFFER) made-up data only. usage: node seed.mjs <db.json>
// The made-up users, settings and supplier of scripts/fb5500/seed.mjs, plus the orders below (all LOGGED, lines not yet accepted).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const [, , dbPath] = process.argv;
const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync(process.execPath, [path.join(here, '../fb5500/seed.mjs'), dbPath], { stdio: 'inherit' });
const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
const now = '2026-12-18T10:00:00.000Z';
const part = (id, status, extra = {}) => ({ id, componentNumber: 'CMP-' + id, description: 'part ' + id, quantity: 2, unit: 'pcs', unitCost: 10, taxPercent: 14, source: 'PROCUREMENT', status, statusUpdatedAt: now, ...extra });
const line = (id, productionType, components) => ({ id, description: 'widget ' + id, quantity: 2, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType, isAccepted: false, components });
const order = (k, items) => ({ id: 'o' + k, internalOrderNumber: 'ORD-' + k.toUpperCase(), customerName: 'Alpha Trading', customerReferenceNumber: 'REF-' + k, status: 'LOGGED', orderDate: now, dataEntryTimestamp: now, logs: [], items });
const con = (k, x = {}) => part('p' + k, 'NEW', { noRfpNeeded: true, contractNumber: 'CON-' + k, ...x });
const stock = (k) => part('s' + k, 'RESERVED', { source: 'STOCK', inventoryItemId: 'invA' });
const mixed = (k, x) => order(k, [line('i' + k + '0', 'OUTSOURCING', [con(k, x)]), line('i' + k + '1', 'MANUFACTURING', [stock(k)])]);
const pure = (k, x) => order(k, [line('i' + k + '0', 'OUTSOURCING', [con(k, x)])]);
db.orders.push(mixed('m1'), mixed('m2'), pure('q1'), pure('q2'), pure('q3'),
  mixed('m3', { noRfpNeeded: null }), pure('q4', { noRfpNeeded: false, procurementStartedAt: '2026-12-01T00:00:00.000Z' }),
  order('q5', [line('iq50', 'OUTSOURCING', [con('q5', { noRfpNeeded: false }), part('rq5', 'RFP_SENT', { noRfpNeeded: false }), part('cq5', 'CANCELLED', { noRfpNeeded: false }), { ...stock('q5'), noRfpNeeded: false }]),
    line('iq51', 'MANUFACTURING', [con('f5', { noRfpNeeded: false })])]));
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded FB10210 orders', db.orders.length);
