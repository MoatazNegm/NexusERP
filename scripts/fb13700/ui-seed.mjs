// FB13709 and FB13710 made-up data only: the data of seed.mjs, orders with many lines to print and an older one without a tax percent. usage: node ui-seed.mjs <db.json> <out dir>
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const [, , file, out] = process.argv;
execFileSync(process.execPath, [fileURLToPath(new URL('./seed.mjs', import.meta.url)), file]);
const db = JSON.parse(fs.readFileSync(file, 'utf8')), base = db.orders.find(o => o.id === 'otax'), names = [];
const add = (k, n, more = {}) => { const o = JSON.parse(JSON.stringify(base)); Object.assign(o, { id: 'o' + k, internalOrderNumber: 'NEW-' + k.toUpperCase(), customerReferenceNumber: 'REF-N-' + k, orderDate: '2026-12-28T10:00:00.000Z', ...more });
  o.items = Array.from({ length: n }, (_, i) => ({ ...base.items[0], id: n === 1 ? 'i' + k : `${k}_${i}`, description: i % 9 === 4 ? `صنف رقم ${i + 1} بوصف أطول قليلاً made-up long name AB-1234567890 number ${i + 1}` : 'made-up part ' + (i + 1), quantity: 3, pricePerUnit: 10.005 + i, taxPercent: i % 5 === 3 ? 0 : 14 })); db.orders.push(o); return o; };
for (const n of [26, 5, 6, 7, 8, 9, 10, 11, 12]) { add('p' + n, n); names.push('op' + n); }
delete add('nttype', 1).items[0].taxPercent; Object.assign(db.orders.at(-1).items[0], { quantity: 10, pricePerUnit: 100 });
fs.writeFileSync(file, JSON.stringify(db)); fs.writeFileSync(out + '/prints.txt', names.join(' '));
