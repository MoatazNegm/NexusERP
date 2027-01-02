// t260: the supplier POs of the company as the supplier invoices read them. Read-only. The same parts, quantities, taxes and paid money as the
// payables (shared/arap.js computePayables); what differs is the grouping: one PO number of one supplier, over all lines and orders it is on.
import { isOwnSupplierPoRowAP, apPoQtyAP, apOwnRowIndexAP, compTaxPctAP, figAP, supplierAllocViewAP } from './arap.js';
import { partStatusAP } from './allocHeld.js';
import { keptDeliveredPart } from './cancelKeep.js';
import { purchaseState, isLive } from './supplierInvoices.js';

const NOT_ISSUED = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const txt = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const list = (v) => (Array.isArray(v) ? v : []).filter(x => x !== null && typeof x === 'object');
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;

// The POs with their lines: [{ key, supplierId, supplierName, poNumber, reference, lines, parts: [{ comp, lineId, gross }] }]. Units of a stock purchase that
// another order took in transit stay on the line of the stock part they came from, so such a move never looks like a change of the PO.
export const supplierPurchases = (orders) => {
    const all = list(orders), idx = apOwnRowIndexAP(all), byId = new Map(all.map(o => [String(o.id), o])), out = new Map();
    all.forEach(o => {
        const add = (c) => {
            if (!txt(c.supplierId) || !isOwnSupplierPoRowAP(c, all, o) || NOT_ISSUED.includes(partStatusAP(idx, o, c, all))) return;
            const supplierId = txt(c.supplierId), poNumber = txt(c.poNumber), number = txt(o.internalOrderNumber) || txt(o.id);
            const key = poNumber ? `${supplierId}|${poNumber}` : `${supplierId}||${txt(o.id)}`;
            if (!out.has(key)) out.set(key, { key, supplierId, supplierName: txt(c.supplierName), poNumber, references: [], lines: [], parts: [] });
            const po = out.get(key), price = figAP(c.unitCost), taxPercent = compTaxPctAP(c, 14), qty = apPoQtyAP(idx, o, c, all), description = txt(c.description);
            if (!po.references.includes(number)) po.references.push(number);
            const from = c.allocatedFromStockOrderId && byId.has(String(c.allocatedFromStockOrderId)) ? [c.allocatedFromStockOrderId, c.allocatedFromStockCompId] : [o.id, c.keptFromComponentId ?? c.id];
            // A part is known by its id, not by its name: a receipt or a rename changes the name of the stock part and not of the units others took from it.
            // The name only tells apart two parts of one order that carry the same id; parts without an id are told apart by it.
            const own = from[0] === o.id && !c.keptFromComponentId, rate = [price, taxPercent].join('|'), like = [txt(from[0]), description, rate].join('|');
            const same = (l) => l.rate === rate && (!own || l.own === undefined || l.own === description);
            let lineId = txt(from[1]) ? `${txt(from[0])}::${txt(from[1])}` : `${txt(from[0])}::~${like}`;
            let line = po.lines.find(l => l.lineId === lineId);
            if (line && !same(line)) { lineId = `${lineId}~${like}`; line = po.lines.find(l => l.lineId === lineId); } // the same id on another part
            if (!line) po.lines.push(line = { lineId, rate, like, own: undefined, description, unit: txt(c.unit) || 'pcs', qty: 0, price, taxPercent });
            if (own && line.own === undefined) Object.assign(line, { own: description, description, like });
            line.qty = Math.round((line.qty + qty) * 1e6) / 1e6;
            po.parts.push({ comp: c, lineId, gross: qty * price * (1 + taxPercent / 100) });
        };
        list(o.items).forEach(it => list(it.components).forEach(c => { if (o.status !== 'REJECTED' || keptDeliveredPart(c)) add(c); }));
        list(o.keptSupplierPos).forEach(c => { if (keptDeliveredPart(c)) add(c); });
    });
    return [...out.values()].map(po => ({ ...po, reference: po.references.join(', ') }));
};

// True for a supplier payment that was recorded without naming a PO or an order. A payment on invoices of several POs names them in `poNumbers`.
export const namesNoPo = (sp) => !sp.orderId && !sp.poNumber && !(Array.isArray(sp.poNumbers) && sp.poNumbers.length);

// The same POs of one supplier with their invoices and the money on them (shared/supplierCover.js reads these).
export const purchasesWithMoney = (db, supplierId, poNumber) => withMoney(db, p => p.supplierId === txt(supplierId) && (poNumber === undefined || p.poNumber === txt(poNumber)));
// ... and of all suppliers (Finance Dashboard)
export const allPurchasesWithMoney = (db) => withMoney(db, () => true);
const withMoney = (db, keep) => {
    const orders = list(db.orders), sps = list(db.supplierPayments), view = supplierAllocViewAP(orders, sps);
    // Each part looks up its own payments and each PO its own invoices: the dashboard reads all POs at once (5,000 POs were 5 seconds of searching).
    const same = (v) => (typeof v === 'string' ? v : txt(v)), poOf = (r) => JSON.stringify([same(r.supplierId), same(r.poNumber)]), recordsOf = new Map(); // compared as shared/supplierInvoices.js does
    list(db.supplierInvoices).forEach(r => { const k = poOf(r); if (!recordsOf.has(k)) recordsOf.set(k, []); recordsOf.get(k).push(r); });
    const rowsOfPayment = new Map(), moneyOn = new Map(); // payment id -> its places in the list; part id -> [[place, amount]]
    sps.forEach((sp, at) => { if (!rowsOfPayment.has(sp.id)) rowsOfPayment.set(sp.id, []); rowsOfPayment.get(sp.id).push(at); });
    rowsOfPayment.forEach((places, id) => (view.byPayment.get(id) || []).forEach(a => { const k = String(a.componentId); if (!moneyOn.has(k)) moneyOn.set(k, []); places.forEach(at => moneyOn.get(k).push([at, a.amount])); }));
    return supplierPurchases(orders).filter(keep).map(po => {
        const state = purchaseState(po, recordsOf.get(poOf(po)) || []), onPo = new Map();
        let received = 0, whole = true;
        po.parts.forEach(({ comp, gross }) => {
            const paid = view.paidOf(comp);
            received += Math.min(gross, paid);
            if (paid < r2(gross) - 0.004) whole = false;
            const split = view.paidByPaymentOf(comp);
            const got = split ? [...split].flatMap(([id, amount]) => (rowsOfPayment.get(id) || []).map(at => [at, amount])) : moneyOn.get(String(comp.id)) || [];
            got.forEach(([at, amount]) => { if (amount > 0) onPo.set(sps[at].id, r2((onPo.get(sps[at].id) || 0) + amount)); });
        });
        return { ...po, state, committed: state.value, received: whole ? state.value : Math.min(state.value, r2(received)), // every part paid: no cent of rounding stays open
            invoices: state.invoices.map(({ id, number, issueDate, dueDate, amount }) => ({ id, number, issueDate, dueDate, amount })),
            payments: [...onPo.keys()].flatMap(id => rowsOfPayment.get(id)).sort((a, b) => a - b).map(at => sps[at]).map(sp => ({ id: sp.id, date: sp.date, amount: onPo.get(sp.id), links: list(sp.invoiceLinks) })) };
    });
};

// True when every live invoice still finds its parts, at its prices: then a save needs no second look.
export const invoicesFit = (purchases, records) => {
    const keyOf = (r) => JSON.stringify([txt(r.supplierId), txt(r.poNumber)]), byPo = new Map(purchases.map(p => [keyOf(p), p])), of = new Map();
    list(records).filter(isLive).forEach(r => { const key = keyOf(r); if (!of.has(key)) of.set(key, []); of.get(key).push(r); }); // every PO reads its own invoices only: each save comes through here
    return [...of].every(([key, mine]) => {
        const po = byPo.get(key);
        if (!po) return false;
        const s = purchaseState(po, mine), lines = new Map(s.lines.map(l => [l.lineId, l]));
        return s.invoiced <= s.value + 0.004 && s.lines.every(l => l.invoiced <= l.qty + 1e-9)
            && s.invoices.every(i => list(i.parts).every(p => { const l = lines.get(p.lineId); return l && Math.abs(l.pricePerUnit - p.pricePerUnit) < 1e-9 && Math.abs(l.taxPercent - p.taxPercent) < 1e-9; }));
    });
};

// t271: the key above for a row of Finance > Supplier POs, which shows "N/A" for a PO without a number; "N/A" can also be the number somebody typed.
// The id of the row (order__supplier__number) tells them apart.
export const poKeyOfRow = (row) => {
    const without = `${row.orderId}__${row.supplierId}__NO_PO`;
    return row.id === without || row.id === `${without}__kept_rv` ? `${row.supplierId}||${row.orderId}` : `${row.supplierId}|${row.poNumber}`;
};
