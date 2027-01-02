// FB14850 (t277 to t281, the Finance Dashboard: two tiles with their time plans, smaller pies, the top of the page, the menu over the page): made-up data on top of
// scripts/fb14600 and fb14800. made() is the data of the hand-calculated steps and of the screens, many(seed, n) the random one; node seed.mjs <db.json> <schema version> writes the first one.
import fs from 'node:fs'; import { pathToFileURL } from 'node:url'; import { shell, order, day } from '../fb14600/seed.mjs'; import { people, part, pay, opening } from '../fb14800/seed.mjs';
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
// an invoice over `units` of the line of an order, due in `due` days (below zero: late)
export const inv = (k, n, units, due, { p = 100, rate = 1, tax = 14 } = {}) => { const net = units * p, vat = r2(net * tax / 100); return { id: `v_${k}_${n}`, number: `INV-${k}-${n}`, amount: r2(net + vat), net, vat, wht: r2(net / 100), rate, netLE: r2(net * rate), vatLE: r2(vat * rate), grossLE: r2((net + vat) * rate),
  parts: [{ lineId: 'i_' + k, description: 'widget ' + k, unit: 'pcs', qty: units, pricePerUnit: p, taxPercent: tax, net, vat, wht: r2(net / 100) }], issueDate: day(30 - due), netDays: 30, dueDate: day(-due) }; };
export const supInv = (id, supplierId, poNumber, due, lines) => { const parts = lines.map(l => ({ unit: 'pcs', taxPercent: 14, pricePerUnit: 50, ...l })).map(l => { const net = r2(l.qty * l.pricePerUnit); return { ...l, net, vat: r2(net * l.taxPercent / 100) }; }), net = r2(parts.reduce((t, l) => t + l.net, 0)), vat = r2(parts.reduce((t, l) => t + l.vat, 0));
  return { id, supplierId, poNumber, number: 'F-' + id, amount: r2(net + vat), net, vat, issueDate: day(30 - due), netDays: 30, dueDate: day(-due), recordedAt: day(30 - due), user: 'fin2', parts }; };
export const supPay = (id, supplierId, poNumber, orderId, componentId, amount) => ({ id, supplierId, amount, date: day(3), unallocatedAdvance: 0, orderId, poNumber, allocations: [{ componentId, orderId, orderNumber: orderId, amount }] });
const buying = (components) => ({ m: { productionType: 'MANUFACTURING', components } }), log = (status, d) => ({ timestamp: day(d), message: 'step', status, user: 'u' });
// Every order is 10 x 100 + 14% = 1,140.00, every part 10 x 50 + 14% = 570.00. Worked out by hand in test-sheets/FB14850.md.
export const made = () => ({ ...people,
  orders: [
    order('late', { status: 'DELIVERED', invoices: [inv('late', 1, 5, -40), inv('late', 2, 5, 200)], payments: [pay('a', 70)] }),        // 500.00 late for 40 days, 570.00 in 200 days
    order('today', { status: 'DELIVERED', customerName: 'Customer B', invoices: [inv('today', 1, 4, 0)] }),                                // 456.00 due today, 684.00 not invoiced
    order('new'),                                                                                                                         // 1,140.00 not invoiced
    order('old', { status: 'DELIVERED', customerName: 'Customer B', logs: [log('DELIVERED', 90)] }),                                       // 1,140.00 delivered 90 days ago, never invoiced
    order('over', { customerName: 'Customer C', payments: [pay('b', 1300)] }), order('next', { customerName: 'Customer C' }),              // 160.00 too much on one, 1,140.00 on the other: the account shows 980.00
    order('bought', { status: 'WAITING_SUPPLIERS', payments: [pay('c', 1140)] }, buying([part('p1', 's30', 'PO-1'), part('p2', 's60', 'PO-2'), part('p3', 's60', ''), part('p4', '', 'PO-4', { supplierName: 'Trader without record' })])),
  ],
  // customers: 600.00 open at A, 75.00 of our debt to C. suppliers: 700.00 open at s60, s90 owes us 30.00
  ledger: [opening('AR:k1', 1000), opening('AR:k1', -400, 1), opening('AR:k3', -75), opening('AP:s60', 700), opening('AP:s90', -30), opening('CUST_SELF:k1', 5000), opening('SUP_GEN:s30', 4000)],
  supplierPayments: [supPay('sp1', 's30', 'PO-1', 'o_bought', 'c_p1', 100)],
  supplierInvoices: [supInv('x1', 's30', 'PO-1', -12, [{ lineId: 'o_bought::c_p1', description: 'part p1', qty: 4 }]), supInv('x2', 's30', 'PO-1', 200, [{ lineId: 'o_bought::c_p1', description: 'part p1', qty: 3 }])] }); // 228.00 less 100.00 paid; 171.00; 171.00 without an invoice
export const makeDb = (version) => { const d = made(); // and 120 orders more, so that the lists are several windows high
  for (let i = 0; i < 60; i++) { d.orders.push(order('f' + i, { customerName: 'Customer D', status: 'DELIVERED', invoices: [inv('f' + i, 1, 10, 1 + i * 2)] }, buying([part('f' + i, 's90', 'PO-F' + i)])), order('g' + i, { customerName: 'Customer D' })); d.supplierInvoices.push(supInv('f' + i, 's90', 'PO-F' + i, 1 + i * 2, [{ lineId: `o_f${i}::c_f${i}`, description: 'part f' + i, qty: 10 }])); }
  return shell(version, d); };

// ---------- random data: n customer orders and about as many supplier POs, of every kind the accounts know ----------
export const many = (seed, n) => {
  const rnd = (k) => { seed = (seed * 48271) % 2147483647; return Math.floor(seed / 2147483647 * k); }, pick = (a) => a[rnd(a.length)], cut = (q) => { const out = []; while (q > 0 && rnd(5)) { const u = 1 + rnd(q); out.push(u); q -= u; } return out; };
  const customers = Array.from({ length: 70 }, (_, i) => ({ id: 'mk' + i, name: 'Made customer ' + i, logs: [] })), suppliers = Array.from({ length: 45 }, (_, i) => ({ id: 'ms' + i, name: 'Made supplier ' + i, priceList: [], logs: [] }));
  const db = { customers, suppliers, orders: [], ledger: [], supplierPayments: [], supplierInvoices: [] }, kinds = {}, note = (k) => { kinds[k] = (kinds[k] || 0) + 1; }, dues = [-200, -31, -8, -1, 0, 1, 2, 3, 4, 5, 6, 7, 9, 14, 25, 33, 45, 62, 90];
  let shared = null;
  for (let i = 0; i < n; i++) {
    const k = 'm' + i, kind = pick(['plain', 'plain', 'plain', 'plain', 'usd', 'usd', 'returned', 'over', 'undone', 'gone', 'stock', 'contract', 'closed']), who = pick(customers).name, q = 1 + rnd(30), p = 1 + rnd(900), rate = kind === 'usd' ? pick([47.3, 50.25, 31.15]) : 1, late = rnd(3) === 0, m = { customerName: who, appliesWithholdingTax: rnd(6) === 0 }, l = { q, p, m: {} };
    if (rate !== 1) Object.assign(m, { currency: 'USD', conversionRate: rate }); if (late) Object.assign(m, { status: 'DELIVERED', logs: [log('DELIVERED', 5 + rnd(90))] }); note(kind);
    const value = r2(q * p * 1.14), part_ = () => r2(value * rnd(99) / 100), paid = (x) => x > 0 ? [pay(k, x)] : []; let bills = cut(q).map((u, j) => inv(k, j, u, pick(dues), { p, rate })); if (bills.length > 1) note('several invoices'); if (!bills.length) note('no invoice');
    m.payments = paid(pick([0, 0, value, part_(), part_()])); if (m.payments.length && m.payments[0].amount < value) note('part paid');
    if (kind === 'returned') { l.m.alteredQty = 0; m.payments = []; bills = []; }
    if (kind === 'over') m.payments = paid(r2(value + 1 + rnd(500)));
    if (kind === 'undone') { m.payments = []; Object.assign(m, { surplusMovedToWallet: 40.5, surplusMovedToWalletLE: 40.5 }); } // the surplus went to the wallet, then the payment was voided
    if (kind === 'gone') m.status = 'REJECTED'; if (kind === 'stock') Object.assign(m, { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-' + i, isStockOrder: true, payments: [] });
    if (kind === 'contract' || kind === 'closed') { m.blanketOrder = true; m.appliesWithholdingTax = false; const calls = 1 + rnd(3); let called = 0; for (let j = 0; j < calls; j++) { const c = `${k}c${j}`, cq = 1 + rnd(5), v = r2(cq * p * 1.14); called += v; db.orders.push(order(c, { customerName: who, blanketContractId: 'o_' + k, payments: rnd(2) ? [pay(c, r2(v * pick([1, 0.5, 1.3])))] : [], invoices: rnd(2) ? [inv(c, 0, cq, pick(dues), { p })] : [] }, { q: cq, p })); note('call-off'); }
      if (kind === 'closed') { Object.assign(m, { contractClosed: true, status: 'FULFILLED', closedDeliveredGross: r2(called), payments: paid(r2(called * rnd(100) / 100)) }); bills = []; } else if (bills.length) note('invoice on a contract'); }
    if (bills.length && kind !== 'stock') m.invoices = bills;
    // what is bought for it: one to three parts, each on a PO of its own or on one that an earlier order is on as well
    const comps = []; if (!['contract', 'closed', 'gone'].includes(kind)) for (let j = 0; j < 1 + rnd(2); j++) { const id = `${k}_${j}`, sup = pick(suppliers), cq = 1 + rnd(30), cost = (5 + rnd(30000)) / 100, tax = pick([14, 14, 0, 5]), same = shared && rnd(4) === 0, no = same ? shared : { s: sup.id, name: sup.name, no: 'MPO-' + id }; shared = no; if (same) note('PO on several orders');
      comps.push(part(id, no.s, no.no, { quantity: cq, unitCost: cost, taxPercent: tax, supplierName: no.name, description: 'part ' + id, status: pick(['ORDERED', 'RECEIVED', 'NEW', 'ORDERED']) })); const c = comps.at(-1); if (c.status === 'NEW') { note('not ordered yet'); continue; } note('supplier PO line');
      const full = r2(cq * cost * (1 + tax / 100)), got = pick([0, 0, full, r2(full * rnd(99) / 100)]); if (got > 0) db.supplierPayments.push({ ...supPay('msp' + id, no.s, no.no, 'o_' + k, c.id, got) });
      if (!same) { const bs = cut(cq); bs.forEach((u, b) => db.supplierInvoices.push(supInv(`msi${id}_${b}`, no.s, no.no, pick(dues), [{ lineId: `o_${k}::${c.id}`, description: c.description, qty: u, pricePerUnit: cost, taxPercent: tax }]))); note(bs.length ? 'supplier PO with invoices' : 'supplier PO without an invoice'); } }
    if (comps.length) Object.assign(l.m, { productionType: 'MANUFACTURING', components: comps }); db.orders.push(order(k, m, l));
  }
  for (const [list, kind] of [[customers, 'AR'], [suppliers, 'AP']]) list.forEach(x => { for (let j = rnd(3); j > 0; j--) { db.ledger.push(opening(`${kind}:${x.id}`, (rnd(600000) - 200000) / 100, j)); note('opening entry'); } });
  return { db, kinds };
};
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) fs.writeFileSync(process.argv[2], JSON.stringify(makeDb(Number(process.argv[3])), null, 1));
