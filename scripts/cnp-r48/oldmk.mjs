// R48 round 2: made-up seed with hand-written OLD row shapes (rows of versions before R39 / R47: no moneyAccount, no cnp fields)
// usage: node scripts/cnp-r48/oldmk.mjs <out.json> (then oldA.mjs on a v1.0001321 server seeded with it)
import fs from 'node:fs';
import { baseDb } from './seed.mjs';
const db = baseDb();
const L = (o) => ({ user: 'mu_fin', ...o });
db.ledger.push(
  // O1: Transportation 45 on PO-101, no moneyAccount, From names Main Cash (Treasury: Main Cash by its From text)
  L({ id: 'legacy_tr', type: 'COST', amount: 45, date: '2026-11-03T10:00:00.000Z', description: 'Transportation PO-101 (old row)', category: 'Transportation', fromAccount: 'Main Cash', toAccount: 'Transportation', orderId: 'o1' }),
  // O2: old cost 30 on PO-201 from the generic 'Bank Account' (Treasury: Unassigned)
  L({ id: 'legacy_cu', type: 'COST', amount: 30, date: '2026-11-03T11:00:00.000Z', description: 'Customs PO-201 (old row)', category: 'Customs', fromAccount: 'Bank Account', toAccount: 'Customs', orderId: 'o3' }),
  // O3: R47 row (cnpVersion 1) with an order id and only a custom line: no order derived (R47 M0: stored lines only)
  L({ id: 'legacy_r47', type: 'COST', amount: 90, date: '2026-11-03T12:00:00.000Z', description: 'Fuel PO-101 (R47 row)', category: 'Fuel', fromAccount: 'Main Cash', toAccount: 'Fuel', moneyAccount: 'ma_cash', orderId: 'o1', cnpVersion: 1, nature: 'EXPENSE', cnp: [{ cnpId: 'cnp_tr', amount: 90, pct: 100 }] }),
  // O4: old cost 20 naming an order that no longer exists: no order (R47 M0: the order must exist)
  L({ id: 'legacy_gone', type: 'COST', amount: 20, date: '2026-11-03T13:00:00.000Z', description: 'Courier of a deleted PO (old row)', category: 'Courier', fromAccount: 'Main Cash', toAccount: 'Courier', orderId: 'o_gone' }),
  // O5: old cost 25 on PO-101 paid to customer Beta Ltd (counter = a customer label): CUSTOMER stays Beta Ltd, ORDER PO-101
  L({ id: 'legacy_cb', type: 'COST', amount: 25, date: '2026-11-03T14:00:00.000Z', description: 'Commission to Beta Ltd on PO-101 (old row)', category: 'Commission', fromAccount: 'Main Cash', toAccount: 'Customer Beta Ltd', orderId: 'o1' }),
  // M5: old Fuel cost 12 with no moneyAccount, From 'Bank A' (Treasury: Bank A by its From text)
  L({ id: 'legacy_fu', type: 'COST', amount: 12, date: '2026-11-03T15:00:00.000Z', description: 'Fuel (old row)', category: 'Fuel', fromAccount: 'Bank A', toAccount: 'Fuel' }),
);
fs.writeFileSync(process.argv[2], JSON.stringify(db, null, 1));
