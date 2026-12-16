// FB4600 section B: made-up OLDER data on top of seed variant s. A supplier payment stored before the 2026-12-14 ruling that put 4,000 of
// Beta Metals (supb) money on ORD-X1, whose only part x1 is an outsourcing part with no supplier (a "partly paid" supplier-less part).
// usage: node seedB.mjs <db.json>   (private throwaway copy only)
import fs from 'fs';
const f = process.argv[2]; const db = JSON.parse(fs.readFileSync(f, 'utf8'));
db.supplierPayments = db.supplierPayments || [];
db.supplierPayments.push({ id: 'sp_x1old', supplierId: 'supb', supplierName: 'Beta Metals', amount: 4000, date: '2026-12-01T10:00:00.000Z', moneyAccount: 'ma_bank',
  user: 'fin1', unallocatedAdvance: 0, allocations: [{ orderId: 'ox1', orderNumber: 'ORD-X1', componentId: 'x1', amount: 4000 }] });
fs.writeFileSync(f, JSON.stringify(db, null, 2));
