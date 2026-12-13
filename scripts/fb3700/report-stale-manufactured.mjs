#!/usr/bin/env node
// READ-ONLY report (round 1334, ERP-MFG-COMPLETE-UNBOUGHT-PARTS): which stored parts did an older version (up to v1.0001333) set to
// 'Manufactured' at production completion although they were never bought, and what that did to the money figures.
// usage: node report-stale-manufactured.mjs <path to a COPY of db.json> [--json]
// It only reads the file it is given (never writes, never calls a server) and refuses the live ERP data folder (/home/erp/data) and the
// app tree's own db files: take a copy first. The user decides on any repair; this script changes nothing.
//
// Up to v1.0001333 the automatic completion step set EVERY part to 'Manufactured' (also NEW, PENDING_OFFER, RFP_SENT, AWARDED and
// CANCELLED parts); the old status is not stored anywhere, so a part is listed when it still carries the marks of a part that was
// never bought:
//   'no PO'        : status 'Manufactured', bought from a supplier (source PROCUREMENT, not own stock, not consumed from stock), and no
//                    supplier PO number: it was never on an issued supplier PO (NEW / PENDING_OFFER / RFP_SENT / AWARDED before).
//   'PO, cancelled': status 'Manufactured', source PROCUREMENT, a PO number, nothing received and the order log says that PO was cancelled.
//   'PO, nothing received (check)': status 'Manufactured', source PROCUREMENT, a PO number, nothing received, no cancel line in the log:
//                    either an issued PO still open (rightly owed) or a cancel the log does not show; listed for a person to check.
// Figures per part (L.E.): AP impact = what the AP / supplier ledger now count for it (qty x unit cost x (1 + tax), tax 14 when missing),
// less supplier payments allocated to it (shown on their own); cost impact = net value in the report cost; input VAT impact = its VAT.
import fs from 'node:fs';
import path from 'node:path';

const arg = process.argv[2];
const asJson = process.argv.includes('--json');
if (!arg) { console.error('usage: node report-stale-manufactured.mjs <path to a COPY of db.json> [--json]'); process.exit(2); }
let real;
try { real = fs.realpathSync(path.resolve(arg)); } catch { console.error('file not found: ' + arg); process.exit(2); }
const LIVE_DIRS = ['/home/erp/data', '/data'];
const LIVE_FILES = ['/home/erp/NexusERP/db.json', '/home/erp/NexusERP/db.sandbox.json'];
// STALE_REPORT_REFUSE=<folder>: one more folder to refuse (the FB3729 check proves the refusal with a made-up folder, never the live one)
if (process.env.STALE_REPORT_REFUSE) LIVE_DIRS.push(path.resolve(process.env.STALE_REPORT_REFUSE));
if (LIVE_DIRS.some(d => real === d || real.startsWith(d + '/')) || LIVE_FILES.includes(real)) {
  console.error('refused: this is the live ERP data (' + real + '). Copy db.json to a private folder and run on the copy.'); process.exit(3);
}
const db = JSON.parse(fs.readFileSync(real, 'utf8'));
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const taxOf = (c) => (c.taxPercent === undefined ? 14 : (c.taxPercent === null ? 0 : num(c.taxPercent)));
const r2 = (v) => Math.round(v * 100) / 100;
const supName = (id, fallback) => ((db.suppliers || []).find(s => s && s.id === id) || {}).name || fallback || (id ? id : 'Unknown (no supplier)');
const paidOn = {};
(db.supplierPayments || []).forEach(sp => (sp && Array.isArray(sp.allocations) ? sp.allocations : []).forEach(a => { if (a && a.componentId) paidOn[a.componentId] = r2((paidOn[a.componentId] || 0) + num(a.amount)); }));
const rows = [];
(db.orders || []).forEach(o => {
  if (!o || typeof o !== 'object') return;
  const logText = (Array.isArray(o.logs) ? o.logs : []).map(l => String((l && (l.message || l.action)) || '')).join('\n');
  (Array.isArray(o.items) ? o.items : []).forEach(it => (it && Array.isArray(it.components) ? it.components : []).forEach(c => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return;
    if (String(c.status || '') !== 'Manufactured' || c.source !== 'PROCUREMENT') return;
    const po = typeof c.poNumber === 'string' ? c.poNumber.trim() : '';
    const received = num(c.receivedQty) + num(c.releasedToStockQty);
    let reason = null;
    if (!po) reason = 'no PO';
    else if (received <= 0) {
      const esc = po.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      reason = new RegExp(esc + '[^\\n]*cancel|cancel[^\\n]*' + esc, 'i').test(logText) ? 'PO, cancelled' : 'PO, nothing received (check)';
    }
    if (!reason) return;
    const qty = num(c.quantity) + num(c.allocatedQty);
    const net = qty * num(c.unitCost); const vat = net * taxOf(c) / 100;
    rows.push({ orderId: o.id, orderNumber: o.internalOrderNumber || o.id, customer: o.customerName || '', orderStatus: o.status || '',
      partId: c.id, description: c.description || c.componentNumber || '', supplier: supName(c.supplierId, c.supplierName), poNumber: po || null,
      quantity: qty, unitCost: num(c.unitCost), taxPercent: taxOf(c), reason, apGross: r2(net + vat), paidOnPart: paidOn[c.id] || 0,
      apImpact: r2(Math.max(0, net + vat - (paidOn[c.id] || 0))), costImpact: r2(net), inputVatImpact: r2(vat) });
  }));
});
const sum = (f, pred = () => true) => r2(rows.filter(pred).reduce((s, r) => s + r[f], 0));
const sure = (r) => r.reason !== 'PO, nothing received (check)';
const out = {
  file: real, parts: rows.length, orders: new Set(rows.map(r => r.orderId)).size,
  totals: { apImpact: sum('apImpact'), paidOnParts: sum('paidOnPart'), costImpact: sum('costImpact'), inputVatImpact: sum('inputVatImpact') },
  totalsWithoutCheckRows: { apImpact: sum('apImpact', sure), costImpact: sum('costImpact', sure), inputVatImpact: sum('inputVatImpact', sure) },
  rows,
};
if (asJson) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }
console.log(`Stale 'Manufactured' parts (never bought) in ${real}: ${out.parts} part(s) on ${out.orders} order(s). Read only, nothing changed.`);
rows.forEach(r => console.log(`  ${r.orderNumber} (${r.customer}, ${r.orderStatus}) part ${r.partId} '${r.description}' ${r.quantity} x ${r.unitCost} at ${r.taxPercent}% supplier ${r.supplier}${r.poNumber ? ' PO ' + r.poNumber : ''} [${r.reason}]: AP impact ${r.apImpact}${r.paidOnPart ? ' (paid on it ' + r.paidOnPart + ')' : ''}, cost ${r.costImpact}, input VAT ${r.inputVatImpact}`));
console.log(`Totals: AP impact ${out.totals.apImpact} (payments allocated to these parts ${out.totals.paidOnParts}), report cost ${out.totals.costImpact}, input VAT ${out.totals.inputVatImpact}.`);
console.log(`Without the 'check' rows: AP impact ${out.totalsWithoutCheckRows.apImpact}, report cost ${out.totalsWithoutCheckRows.costImpact}, input VAT ${out.totalsWithoutCheckRows.inputVatImpact}.`);
