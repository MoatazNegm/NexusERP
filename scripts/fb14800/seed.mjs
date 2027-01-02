// FB14800 (t271, the Finance Dashboard finished): made-up data on top of scripts/fb14600/seed.mjs. makeDb() is the data of the screen steps, hand(seed) a data set with its own
// calculation in whole numbers; node seed.mjs <db.json> <schema version> writes the first one.
import fs from 'node:fs'; import { pathToFileURL } from 'node:url'; import { shell, order, day, DAY } from '../fb14600/seed.mjs';
export const opening = (accountKey, amount, n = 0) => ({ id: `ob_${accountKey}_${n}`, date: new Date(Date.now() - 400 * DAY).toISOString(), type: 'OPENING', category: 'Opening Balance', accountKey, amount, account: accountKey, description: 'made-up opening balance', reason: 'made up', user: 'fin2', fromAccount: 'Opening Balance Equity', toAccount: accountKey });
export const people = { customers: [{ id: 'k1', name: 'Customer A', logs: [] }, { id: 'k2', name: 'Customer B', logs: [] }, { id: 'k3', name: 'Customer C', logs: [] }, { id: 'k4', name: 'Customer D', logs: [] }],
  suppliers: ['s30', 's60', 's90'].map(id => ({ id, name: 'Supplier ' + id, priceList: [], logs: [] })) };
export const part = (k, supplierId, poNumber, m = {}) => ({ id: 'c_' + k, componentNumber: 'N-' + k, description: 'part ' + k, quantity: 10, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', status: 'ORDERED', supplierId, supplierName: 'Supplier ' + supplierId, poNumber, receivedQty: 0, statusUpdatedAt: day(300), procurementStartedAt: day(300), ...m });
export const pay = (id, amount, m = {}) => ({ id: 'pay_' + id, amount, date: day(5), memo: '', user: 'fin', ...m });
const made = (components) => ({ m: { productionType: 'MANUFACTURING', components } });
// customers: 1,000 - 400 open at A, 250.50 at B, 75 of our debt to C, 0 left at D. suppliers: 700 open at s60, s90 owes us 30. Wallet openings are no debt.
export const ledger = () => [opening('AR:k1', 1000), opening('AR:k1', -400, 1), opening('AR:k2', 250.5), opening('AR:k3', -75), opening('AR:k4', 500), opening('AR:k4', -500, 1), opening('AP:s60', 700), opening('AP:s90', -30), opening('CUST_SELF:k1', 5000), opening('SUP_GEN:s30', 4000), opening('BANK', 90000)];
export const orders = () => [order('new'), order('part', { payments: [pay('b', 140)] }), order('bought', { status: 'WAITING_SUPPLIERS', payments: [pay('c', 1140)] }, made([part('a', 's30', 'N/A'), part('b', 's30', 'PO-1')]))]; // one PO somebody numbered "N/A"
// Settled: 4.30 and 5% are 4.515, which the app counts as 4.51. Two contracts and one in USD at 47.30 closed and settled, three orders
// paid in full; what was paid above the value went to the customer general wallet. 4.51 x 47.30 = 213.32; 50 USD = 2,365.00, less 213.32 = 2,151.68.
export const settled = () => {
  const half = (k, c, payments, m = {}, l = {}) => order(k, { customerName: 'Customer ' + c, status: 'DELIVERED', payments: payments.map((a, i) => pay(k + i, a, { date: day(9 - i) })), ...m }, { q: 1, p: 4.3, m: { taxPercent: 5 }, ...l });
  const contract = (k, c, m) => half(k, c, [], { status: 'FULFILLED', blanketOrder: true, contractClosed: true, ...m }, { q: 1000, p: 10, m: {} }), usd = { currency: 'USD', conversionRate: 47.3 }, over = (oc, le = oc) => ({ surplusMovedToWallet: oc, surplusMovedToWalletLE: le });
  const wallet = { k2: 45.49, k3: 2151.68, k4: 90.98 };
  return { ...people, customers: people.customers.map(c => ({ ...c, walletBalance: wallet[c.id] || 0, walletBalances: { '(General Advance / Future Orders)': wallet[c.id] || 0 } })), orders: [
    contract('ctr1', 'A', { closedDeliveredGross: 118.51 }), half('c1a', 'A', [50], { blanketContractId: 'o_ctr1' }), half('c1b', 'A', [68.51], { blanketContractId: 'o_ctr1' }, { q: 10, p: 10, m: {} }),
    contract('ctr2', 'B', { closedDeliveredGross: 4.51, ...over(45.49) }), half('c2a', 'B', [50], { blanketContractId: 'o_ctr2' }),
    contract('ctr3', 'C', { closedDeliveredGross: 4.51, ...usd, ...over(45.49, 2151.68) }), half('c3a', 'C', [50], { blanketContractId: 'o_ctr3', ...usd }),
    half('more', 'D', [50], over(45.49)), half('undo', 'D', [50], over(45.49)), half('bill', 'D', [4.51], { status: 'IN_PRODUCT_HUB' })] };
};
export const makeDb = (version) => shell(version, { ...people, orders: orders(), ledger: ledger() });

// ---------- a data set with its own calculation: amounts in whole cents, percents in whole percent, rates in hundredths. Half a cent is left out:
// the app counts some of them down and some up (4.515 is 4.51), which is a task of its own; so is the cent between two USD payments and their sum ----------
const up = (n, d) => (2n * n + d) / (2n * d), half = (n, d) => (2n * n) % d === 0n && ((2n * n) / d) % 2n === 1n, B = BigInt, lim = (c) => Number(c) / 100;
export const hand = (seed, { customers = 260, suppliers = 140, orders: count = 800 } = {}) => {
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return Math.floor(seed / 2147483647 * n); }, pick = (a) => a[rnd(a.length)], cents = (a, b) => a + rnd(b - a);
  const db = { customers: Array.from({ length: customers }, (_, i) => ({ id: 'hk' + i, name: 'Made customer ' + i, logs: [] })), suppliers: Array.from({ length: suppliers }, (_, i) => ({ id: 'hs' + i, name: 'Made supplier ' + i, priceList: [], logs: [] })), orders: [], ledger: [], supplierPayments: [], supplierInvoices: [] };
  const slices = (names) => Object.fromEntries(names.map(k => [k, [0, 0n, 0n]])), C = slices(['fully_paid', 'overdue', 'partially_paid', 'not_due', 'credit']), S = slices(['paid', 'overdue', 'not_due', 'credit']), ofC = {}, ofS = {};
  const put = (to, k, amount, late = 0n) => { to[k][0]++; to[k][1] += amount; to[k][2] += late; }, add = (o, k, v) => { o[k] = (o[k] || 0n) + v; };
  for (let i = 0; i < count; i++) {
    const qty = 1 + rnd(40), price = cents(5, pick([300, 20000, 400000])), tax = pick([14, 14, 5, 0]), fx = pick([null, null, 4730, 5025, 3115]), back = rnd(25) === 0, wht = rnd(6) === 0, late = rnd(3) === 0, who = rnd(customers), sup = rnd(suppliers);
    const net = B(qty) * B(price), gross = up(net * B(100 + tax), 100n), value = back ? 0n : gross - (wht ? up(net, 100n) : 0n), rate = B(fx || 100), inLE = (c) => up(c * rate, 100n);
    const how = rnd(4), paid = back ? 0n : how === 0 ? value : how === 1 ? value * B(1 + rnd(98)) / 100n : 0n, one = paid > 3n && !fx && rnd(2) ? paid / 3n : 0n, pays = [one, paid - one].filter(x => x > 0n);
    if (half(net * B(100 + tax), 100n) || (wht && half(net, 100n)) || half(value * rate, 100n) || half(paid * rate, 100n)) { i--; continue; }
    const debt = inLE(value), got = inLE(paid), cq = 1 + rnd(30), cost = cents(5, 30000), ctax = pick([14, 14, 0]), po = up(B(cq) * B(cost) * B(100 + ctax), 100n), supPaid = [po, 0n, 0n, po * B(1 + rnd(98)) / 100n][rnd(4)], inv = pick([null, 20, -20]);
    if (half(B(cq) * B(cost) * B(100 + ctax), 100n)) { i--; continue; }
    const o = order('h' + i, { customerName: db.customers[who].name, currency: fx ? 'USD' : 'L.E.', conversionRate: fx ? fx / 100 : 1, appliesWithholdingTax: wht, status: late ? 'DELIVERED' : 'LOGGED', logs: late ? [{ timestamp: new Date(Date.now() - 90 * DAY).toISOString(), message: 'step', status: 'DELIVERED', user: 'u' }] : [], payments: pays.map((x, n) => pay(`h${i}_${n}`, lim(x))) },
      { q: qty, p: price / 100, m: { taxPercent: tax, productionType: 'MANUFACTURING', ...(back ? { alteredQty: 0 } : {}), components: [part('h' + i, 'hs' + sup, 'HPO-' + i, { quantity: cq, unitCost: cost / 100, taxPercent: ctax, supplierName: db.suppliers[sup].name, ...(late ? { status: 'RECEIVED', receivedQty: cq } : {}) })] } });
    db.orders.push(o); add(ofC, db.customers[who].id, debt - got);
    if (value > 0n) { if (debt === got) put(C, 'fully_paid', debt); else if (late) put(C, 'overdue', debt - got, debt - got); else put(C, got > 0n ? 'partially_paid' : 'not_due', debt - got); }
    if (supPaid > 0n) db.supplierPayments.push({ id: 'hsp' + i, supplierId: 'hs' + sup, supplierName: db.suppliers[sup].name, amount: lim(supPaid), date: day(3), unallocatedAdvance: 0, orderId: o.id, poNumber: 'HPO-' + i, allocations: [{ componentId: 'c_h' + i, orderId: o.id, orderNumber: o.internalOrderNumber, amount: lim(supPaid) }] });
    const pnet = up(B(cq) * B(cost), 1n); if (inv !== null) db.supplierInvoices.push({ id: 'hsi' + i, supplierId: 'hs' + sup, poNumber: 'HPO-' + i, number: 'F' + i, amount: lim(po), net: lim(pnet), vat: lim(po - pnet), issueDate: day(inv + 30), netDays: 30, dueDate: day(inv), recordedAt: day(inv + 30), user: 'fin2', parts: [{ lineId: `${o.id}::c_h${i}`, description: 'part h' + i, unit: 'pcs', qty: cq, pricePerUnit: cost / 100, taxPercent: ctax, net: lim(pnet), vat: lim(po - pnet) }] });
    add(ofS, 'hs' + sup, po - supPaid); if (po === supPaid) put(S, 'paid', po); else if (inv === 20) put(S, 'overdue', po - supPaid, po - supPaid); else put(S, 'not_due', po - supPaid);
  }
  for (const [list, kind, to, of] of [[db.customers, 'AR', C, ofC], [db.suppliers, 'AP', S, ofS]]) list.forEach((x, i) => { const n = rnd(4); let sum = 0n; for (let j = 0; j < n; j++) { const a = B(cents(-90000, 400000)) + 1n; sum += a; db.ledger.push(opening(`${kind}:${x.id}`, lim(a), j)); } add(of, x.id, sum); if (sum > 0n) put(to, 'not_due', sum); if (sum < 0n) put(to, 'credit', sum); });
  const plain = (t) => Object.fromEntries(Object.entries(t).filter(([, v]) => v[0]).map(([k, v]) => [k, [v[0], lim(v[1]), lim(v[2])]])), each = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, lim(v)]));
  return { db, customers: plain(C), suppliers: plain(S), ofCustomer: each(ofC), ofSupplier: each(ofS) };
};
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) fs.writeFileSync(process.argv[2], JSON.stringify(makeDb(Number(process.argv[3])), null, 1));
