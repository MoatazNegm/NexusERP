#!/usr/bin/env node
// R47 M1 (design erp-cnp-design.md section 2): dry run of the CnP read-time derivation on a COPY of a database file.
// R48: also the analysis tags per kind (design erp-cnp-r48-design.md 3.3).
// Usage: node scripts/cnp_dryrun.cjs <path-to-a-copy-of-db.json>
// Reads the file only, never writes. Refuses the database path the server uses (DB_PATH, default <repo>/db.json) and any file not
// ending in .json. Prints counts only (no names, no amounts per party) and the CnP position totals over all time.
'use strict';
const fs = require('fs');
const path = require('path');

const main = async () => {
  const arg = process.argv[2];
  if (!arg) { console.error('Usage: node scripts/cnp_dryrun.cjs <path-to-a-copy-of-db.json>'); process.exit(2); }
  const file = path.resolve(arg);
  if (!file.toLowerCase().endsWith('.json')) { console.error('Refused: the file must end in .json.'); process.exit(2); }
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const live = [process.env.DB_PATH, path.join(__dirname, '..', 'db.json')].filter(Boolean).map(real);
  if (live.includes(real(file))) { console.error('Refused: this is the database file the server uses; run the dry run on a copy.'); process.exit(2); }
  const db = JSON.parse(fs.readFileSync(file, 'utf8'));
  const cnp = await import(path.join(__dirname, '..', 'shared', 'cnp.js'));
  const ops = await import(path.join(__dirname, '..', 'shared', 'operationsLog.js'));
  const ledger = Array.isArray(db.ledger) ? db.ledger : [];
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const byId = new Map(orders.filter((o) => o && o.id).map((o) => [o.id, o]));
  const counts = { ledgerRows: ledger.length, explicit: 0, derivedOrder: 0, derivedEmpty: 0, excludedByType: 0, orderMissing: 0 };
  const referenced = new Set();
  const EXCLUDED = ['OPENING', 'TRANSFER'];
  ledger.forEach((e) => {
    if (!e || typeof e !== 'object') return;
    const typ = String(e.type || '').toUpperCase();
    if (EXCLUDED.includes(typ) || e.accountStatusOnly || e.walletTransfer || e.directPayment) { counts.excludedByType += 1; return; }
    const c = cnp.cnpOfEntry(e, byId);
    if (!c.derived) { counts.explicit += 1; return; }
    if (c.lines.length) { counts.derivedOrder += 1; referenced.add(e.orderId); }
    else { counts.derivedEmpty += 1; if (e.orderId && !byId.has(e.orderId)) counts.orderMissing += 1; }
  });
  const events = ops.computeOperationsLog(db, { asoLeftOut: new Set() });
  const counted = events.filter((r) => r && (r.direction === 'in' || r.direction === 'out')).length;
  const pos = cnp.computeCnpPositions(db, { includeInactive: true });
  // R48: tags per analysis kind (auto = stamped when written, derived = computed now for older rows, manual), and whether the Total
  // is the same for all 10 kinds (counts only, no names, no amounts per value)
  const dims = cnp.cnpDimensionCounts(db);
  console.log(JSON.stringify({ file: path.basename(file), ...counts, ordersReferenced: referenced.size, operationsEvents: events.length, countedEvents: counted,
    positionsRows: pos.rows.length, unallocatedCount: pos.unallocated.count, totals: pos.totals,
    r48: { stampedRows: dims.stampedRows, perKind: dims.perKind, totalsEqualForAllKinds: dims.totalsEqualForAllKinds, totalNet: dims.totalNet }, written: false }, null, 2));
};
main().catch((e) => { console.error(`Failed: ${e && e.message ? e.message : e}`); process.exit(1); });
