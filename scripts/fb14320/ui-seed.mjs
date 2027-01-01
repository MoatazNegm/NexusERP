// FB14320 screens, made-up data only: ui-seed.mjs <db.json>. The users of FB12980, and for every pass its own supplier with three POs.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const out = process.argv[2]; execFileSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '../fb12980/seed.mjs'), out]);
const d = JSON.parse(fs.readFileSync(out, 'utf8')), T = '2026-12-18T10:00:00.000Z', e = d.orders.find(o => o.id === 'oearly');
const part = (s, po, id, q, c, x = {}) => ({ ...structuredClone(e.items[0].components[0]), id, description: 'part ' + id, quantity: q, unitCost: c, status: 'ORDERED', poNumber: po, supplierId: s, supplierName: d.suppliers.find(y => y.id === s).name, procurementStartedAt: T, statusUpdatedAt: T, ...x });
const o = (id, comps) => { const n = structuredClone(e); n.id = 'o' + id; n.internalOrderNumber = 'ORD-' + id.toUpperCase(); n.customerReferenceNumber = 'REF-' + id; n.status = 'WAITING_SUPPLIERS'; n.items[0].id = 'i' + id; n.items[0].components = comps; d.orders.push(n); };
for (const k of ['EN', 'AR', 'ENP', 'ARP']) {
  const s = 'sup' + k; d.suppliers.push({ id: s, name: k.startsWith('AR') ? `شركة المورد للتوريدات الهندسية وقطع الغيار ${k.length}` : `Long Supplier Name For Industrial Equipment And Spare Parts ${k}`, priceList: [], logs: [], paymentTermDays: 45 });
  o(`two${k}`, [part(s, `PO-${k}-2026-000123-LONG`, `motor${k}`, 10, 1234.57), part(s, `PO-${k}-2026-000123-LONG`, `belt${k}`, 3, 33.33, { taxPercent: 5 })]); o(`add${k}`, [part(s, `PO-${k}-ADD`, `pump${k}`, 4, 250)]); o(`adv${k}`, [part(s, `PO-${k}-ADV`, `valve${k}`, 5, 100)]);
}
o('many', [1, 2, 3, 4, 5].map(i => part('supEN', `PO-MANY-${i}00`, `many${i}`, 1, 100)));
fs.writeFileSync(out, JSON.stringify(d, null, 1));
