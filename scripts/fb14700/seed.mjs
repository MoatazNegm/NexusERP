// FB14700 (t270, tabs in the side menu): the made-up data of FB14600 and a few orders for the counts and the order rows; node seed.mjs <db.json> <schema version>.
import fs from 'node:fs'; import { makeDb, order, day } from '../fb14600/seed.mjs';
export * from '../fb14600/seed.mjs';
const db = makeDb(Number(process.argv[3]));
db.orders.push(
  order('full', { status: 'INVOICED', invoiceNumber: 'TAX-777', payments: [{ id: 'pay_full', amount: 321, date: day(3) + 'T10:00:00.000Z', memo: '', user: 'fin2' }] }),
  order('held', { status: 'IN_HOLD', statusBeforeHold: 'LOGGED', holdReason: 'Waiting for the bank letter', holdKind: 'strategic' }),
  order('loss', { status: 'NEGATIVE_MARGIN' }, { m: { productionType: 'MANUFACTURING', components: [{ id: 'c_loss', componentNumber: 'N-loss', description: 'dear part', quantity: 10, unit: 'pcs', unitCost: 500, taxPercent: 14, source: 'PROCUREMENT', status: 'NEW', receivedQty: 0 }] } }),
  order('ship1', { status: 'HUB_RELEASED' }, { m: { dispatchedQty: 10, shippedQty: 0, deliveredQty: 0 } }), order('ship2', { status: 'HUB_RELEASED' }, { m: { dispatchedQty: 10, shippedQty: 0, deliveredQty: 0 } }),
  order('ship3', { status: 'IN_TRANSIT' }, { m: { dispatchedQty: 10, shippedQty: 10, deliveredQty: 0 } }));
db.suppliers.push({ id: 'sdel', name: 'Deleted Suppliers', isDeletedSupplier: true, logs: [], priceList: [1, 2, 3].map(n => ({ id: 'dp' + n, partNumber: 'DP-' + n, description: 'gone part ' + n, price: n, currency: 'L.E.' })) });
for (const u of db.users) if (u.username === 'r_sourcing') u.groupIds = [];
fs.writeFileSync(process.argv[2], JSON.stringify(db, null, 1));
