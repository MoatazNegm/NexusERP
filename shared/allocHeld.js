// ERP-ALLOC-DUPBLOCK (coder alloc4): a supplier PO bought into stock stays with the stock part after part of it is allocated.
// ONE implementation for the Finance > Supplier PO Orders view (components/FinanceModule.tsx) and the server's supplier payment
// allocation (server.js poComponentEntries), so both read the PO the way the server AP and supplier ledger already do.
//
// An allocation takes units off the stock part (quantity goes down, allocatedQty goes up) and writes an entry on the target order
// that carries the part's PO number and supplier. Two kinds of entry:
//   - taken from received stock (source STOCK): goods already delivered to the company; the entry is not a purchase of the target
//     order. The server AP, supplier ledger and supplier payments never count it; the PO view must not show it as a PO block.
//   - in transit (source PROCUREMENT, later perhaps CONSUMED with its PO number): the entry is listed as its own PO row (it gets its
//     own receipt), so the stock part must not count those units a second time.
// heldAwayQty = what the stock part still holds of its PO besides its quantity: allocatedQty less the units that entries of
// not-cancelled orders count as their own PO rows (in transit), never below 0. A part with no allocatedQty gives 0, so every
// figure of a part that was never allocated reads exactly as before.
import { isInternalStockOrder } from './orderMoney.js'; // v1.0001341 round 3 (ERP-1341-R3): the stock order test of the older used-up part
import { isDeadLink } from './deadLink.js';

const isObj = (c) => c != null && typeof c === 'object' && !Array.isArray(c);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const NOT_COMMITTED = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];

// entry made by an allocation from RECEIVED stock: the target order holds goods out of stock, not a supplier PO of its own
// v1.0001341 (ERP-ALLOC-G1, money): it stays so when production uses it up. Consumption turns its source to CONSUMED and it keeps the
// stock part's PO number, so up to v1.0001340 it then read as an in-transit entry with its own PO row: the AP, the supplier ledger and
// statement counted its units on the target order AND on the stock part (allocatedQty), and the supplier payment PO list moved them off
// the stock part (a payment of the whole stock PO then left them owed). Now a CONSUMED entry is still taken from stock when the
// allocation said so (server-written mark stockAllocMark.fromStock, kept by the server on every write like the rest of the mark), and,
// for an entry made before that mark (older data, never rewritten), when it has no receipt of its own (an in-transit entry gets its own
// receipt before its goods reach the company; goods taken from received stock never get one).
const STOCK_ALLOC_MARK = 'stockAllocMark'; // = ALLOC_MARK_F in server.js
const fromStockMarkOf = (c) => (isObj(c[STOCK_ALLOC_MARK]) && typeof c[STOCK_ALLOC_MARK].fromStock === 'boolean') ? c[STOCK_ALLOC_MARK].fromStock : null;
export const isTakenFromStockEntry = (c, orders, own) => {
    if (!isObj(c) || !c.allocatedFromStockOrderId || isDeadLink(c, orders, own)) return false;
    if (c.source === 'STOCK') return true;
    if (c.source !== 'CONSUMED') return false;
    const m = fromStockMarkOf(c);
    return m !== null ? m : !(num(c.receivedQty) > 0);
};

// allocation entry a supplier PO row counts on its own (in transit), same filter as the server AP rows
const countsAsOwnPoRow = (c, orders, own) => isObj(c) && Boolean(c.allocatedFromStockOrderId) && Boolean(c.allocatedFromStockCompId) &&
    (c.source === 'PROCUREMENT' || (c.source === 'CONSUMED' && c.poNumber)) && !isDeadLink(c, orders, own) && !isTakenFromStockEntry(c, orders, own) &&
    !NOT_COMMITTED.includes(String(c.status || '').toUpperCase());
export const isOwnPoRowEntry = countsAsOwnPoRow; // v1.0001341: read by shared/arap.js supplierAllocViewAP
// v1.0001341 round 2 (ERP-1341-F2): ids of the in-transit entries a cancel kept as delivered POs and holds off their stock part
// (server.js holdKeptAllocEntriesOnCancel, order record allocHeldOnCancel; net units above 0). Such an entry stays its own PO row on the
// cancelled (or reopened: keptSupplierPos) order.
const ALLOC_HELD_CANCEL = 'allocHeldOnCancel'; // = ALLOC_HELD_CANCEL_F in server.js
export const heldOnCancelIds = (order) => {
    const net = new Map();
    (isObj(order) && Array.isArray(order[ALLOC_HELD_CANCEL]) ? order[ALLOC_HELD_CANCEL] : []).forEach(r => {
        if (!isObj(r) || r.entryId === undefined || r.entryId === null || r.entryId === '') return;
        const k = String(r.entryId); net.set(k, Number(((net.get(k) || 0) + num(r.qty)).toFixed(3)));
    });
    return new Set(Array.from(net.entries()).filter(([, q]) => q > 0).map(([k]) => k));
};

// v1.0001334 (ERP-MFG-RELEASE-PO-AP-DROP, money): units of a supplier PO part that production did not use and that the factory released
// to free stock (register-manufacturing with confirmRelease). The release lowers the part's quantity to what was consumed (stock and
// consumption figures), but the supplier delivered the whole PO: those units stay in the PO commitment (AP, supplier ledger, statement,
// supplier payment PO list), the same way heldAwayQty keeps units allocated away. 0 for a part never released, and for an own-stock part
// or an entry taken from received stock (no PO of its own), so every other part reads exactly as before.
export const poReleasedQty = (comp, orders, own) => (isObj(comp) && !isTakenFromStockEntry(comp, orders, own) && comp.source !== 'STOCK') ? Math.max(0, num(comp.poReleasedQty)) : 0;

// v1.0001334 round 2 (ERP-MFG-RELEASE-PO-AP-DROP, M2, money): once production released the unused units of a PO lot, the part's
// quantity + poReleasedQty is the PO lot the supplier delivered and stays so: a later quantity change of that part moves units between
// the two (a raise takes them back out of the released units first, a lowering adds them to the released units), so the AP, the supplier
// ledger and statement keep the PO exactly once. Before: after the release of 2 of a PO of 4 (quantity 2, poReleasedQty 2), an
// update-component / order save / line edit to quantity 4 was accepted and the AP counted 4 + 2 = 6 units (Alpha Parts payable 1,482 ->
// 2,052; a paid lot 0 -> 228). ONE rule for every route: settleReleasedRaise runs at the end of the order processing (server.js
// processedOrderInternal, which every order write and every dispatch action passes) against the order as stored before the request,
// part by part id, always from the STORED figures, so a route that already set the field is never counted twice. poReleasedRaiseRefusal
// (order save, line edit, update-component) refuses a quantity above the PO lot (those units were never bought on that PO). A part that
// never had a release (no poReleasedQty field: the server writes it only at the release, and the field is server-owned) is unchanged.
const r3 = (v) => Number(Number(v).toFixed(3));
const carriesRel = (c, orders, own) => isObj(c) && Object.prototype.hasOwnProperty.call(c, 'poReleasedQty') && !isTakenFromStockEntry(c, orders, own) && c.source !== 'STOCK';
const partsById = (items) => {
    const m = new Map();
    (Array.isArray(items) ? items : []).forEach(it => (isObj(it) && Array.isArray(it.components) ? it.components : []).forEach(c => {
        if (isObj(c) && c.id !== undefined && c.id !== null && c.id !== '' && !m.has(String(c.id))) m.set(String(c.id), c);
    }));
    return m;
};
// { stored, lot, q, rel, over } for a stored released part and the quantity a write gives it (rel: the released units after the write,
// over: units above the PO lot); null when the part had no release or the quantity is unchanged / not a number
export const releasedLotAfter = (stored, newQty, orders, own) => {
    if (!carriesRel(stored, orders, own)) return null;
    const q = (typeof newQty === 'number' || (typeof newQty === 'string' && newQty.trim() !== '')) ? Number(newQty) : NaN;
    if (!Number.isFinite(q)) return null;
    const sq = num(stored.quantity);
    if (r3(q) === r3(sq)) return null;
    const lot = r3(sq + poReleasedQty(stored, orders, own)), qq = Math.max(0, q);
    return { stored, lot, q: r3(qq), rel: r3(Math.max(0, lot - qq)), over: r3(Math.max(0, qq - lot)) };
};
export const settleReleasedRaise = (storedOrder, order, orders) => {
    if (!isObj(storedOrder) || !isObj(order)) return 0;
    const before = partsById(storedOrder.items);
    let n = 0;
    (Array.isArray(order.items) ? order.items : []).forEach(it => (isObj(it) && Array.isArray(it.components) ? it.components : []).forEach(c => { // a copy or a new part carries no released units
        if (!carriesRel(c, orders, storedOrder) || c.id === undefined || c.id === null || c.id === '') return;
        const s = before.get(String(c.id));
        const r = s ? releasedLotAfter(s, c.quantity, orders, storedOrder) : null;
        if (!r) return;
        c.poReleasedQty = r.rel;
        n += 1;
    }));
    return n;
};
export const poReleasedRaiseRefusal = (storedOrder, newItems, orders) => {
    if (!isObj(storedOrder)) return null;
    const before = partsById(storedOrder.items);
    const bad = [];
    (Array.isArray(newItems) ? newItems : []).forEach(it => (isObj(it) && Array.isArray(it.components) ? it.components : []).forEach(c => { // the part that carries the released units
        if (!carriesRel(c, orders, storedOrder) || c.id === undefined || c.id === null || c.id === '') return;
        const s = before.get(String(c.id));
        const r = s ? releasedLotAfter(s, c.quantity, orders, storedOrder) : null;
        if (r && r.over > 0) bad.push(r);
    }));
    if (!bad.length) return null;
    const ref = storedOrder.internalOrderNumber || storedOrder.customerReferenceNumber || storedOrder.id;
    const po = (r) => r.stored.poNumber || 'PO without number';
    const list = bad.slice(0, 3).map(r => `${r.stored.description || r.stored.id || 'part'} on ${po(r)} (PO lot ${r.lot}: ${num(r.stored.quantity)} on the order, ${poReleasedQty(r.stored, orders, storedOrder)} released to free stock; asked ${r.q})`).join('; ') + (bad.length > 3 ? ` and ${bad.length - 3} more` : '');
    const listAr = bad.slice(0, 3).map(r => `${po(r)} (كمية أمر الشراء ${r.lot}، المطلوب ${r.q})`).join('؛ ') + (bad.length > 3 ? ` و${bad.length - 3} أخرى` : '');
    return {
        error: `Refused: order ${ref} would raise a part bought on a supplier PO above that PO: ${list}. Production released the unused units of this PO to free stock; the part can come back up to the PO lot only. More units were never bought on this PO: award and issue a new supplier PO for them. Nothing was changed.`,
        errorAr: `مرفوض: الطلب ${ref} سيرفع كمية مكوّن مشترى بأمر شراء مورد فوق كمية أمر الشراء: ${listAr}. أعاد الإنتاج الوحدات غير المستخدمة من أمر الشراء هذا إلى المخزون الحر، ويمكن أن ترتفع الكمية حتى كمية أمر الشراء فقط. الوحدات الزائدة لم تُشترَ بهذا الأمر: رسِّها وأصدر لها أمر شراء جديداً. لم يتغير شيء.`
    };
};

// index: "<stock order id>::<stock part id>" -> units that in-transit entries of not-cancelled orders count on their own
// v1.0001341 (ERP-ALLOC-G1, found while testing it; older, also v1.0001340): plus "kept::<stock order id>::<stock part id>" -> the used
// units that left the stock part's base when an order stopped holding them (cancel, rollback, part removed: server.js keepUsedAllocUnits,
// round 1336 C1, record `allocUsedKept` on that order, any status; a reopen writes the negative record). Those units were bought on the
// stock part's PO and used up; before, the PO dropped them (PO-SR2-1 570 -> 114 after the order that used 4 of its units was cancelled).
const ALLOC_USED_KEPT = 'allocUsedKept'; // = ALLOC_USED_KEPT_F in server.js
export const ownRowAllocIndex = (orders, known = orders) => {
    const m = new Map();
    (Array.isArray(orders) ? orders : []).forEach(o => {
        if (!isObj(o)) return;
        (Array.isArray(o[ALLOC_USED_KEPT]) ? o[ALLOC_USED_KEPT] : []).forEach(r => {
            if (!isObj(r) || !r.stockOrderId || r.stockPartId === undefined || r.stockPartId === null || r.stockPartId === '') return;
            const k = `kept::${r.stockOrderId}::${r.stockPartId}`;
            m.set(k, Number(((m.get(k) || 0) + num(r.qty)).toFixed(3)));
        });
        if (o.status === 'REJECTED') return;
        (Array.isArray(o.items) ? o.items : []).forEach(it => {
            (isObj(it) && Array.isArray(it.components) ? it.components : []).forEach(c => {
                if (!countsAsOwnPoRow(c, known, o)) return;
                const k = `${c.allocatedFromStockOrderId}::${c.allocatedFromStockCompId}`; // v1.0001334: + units released after production (still its own PO row)
                m.set(k, (m.get(k) || 0) + Math.max(0, num(c.quantity)) + poReleasedQty(c, known, o));
            });
        });
    });
    return m;
};

// units of the part's PO that left it through allocations and that no other PO row counts (0 for a part never allocated)
// v1.0001334 (ERP-MFG-RELEASE-PO-AP-DROP): plus the units released to free stock after production (poReleasedQty), so the PO view, the
// supplier PO cards and the supplier payment PO list keep the whole PO the way the AP and the supplier ledger do
export const heldAwayQty = (index, order, comp, orders) => {
    if (!isObj(comp) || isTakenFromStockEntry(comp, orders, order)) return 0;
    const kept = (index && isObj(order)) ? Math.max(0, num(index.get(`kept::${order.id}::${comp.id}`))) : 0; // v1.0001341: used units kept off the base
    const rel = poReleasedQty(comp, orders, order) + kept;
    const a = num(comp.allocatedQty);
    if (!(a > 0)) return rel;
    const own = (index && isObj(order) && index.get(`${order.id}::${comp.id}`)) || 0;
    return Math.max(0, Number((a - own).toFixed(3))) + rel;
};

// v1.0001341 round 3 (ERP-1341-R3, money, older data written up to v1.0001340): a stock part whose allocated units were all used by an
// order, and that order was then rolled back or lost the used entry (or the stock order was saved after a cancel), was given NEW /
// PENDING_OFFER with quantity 0 by those versions (round 2 O1 keeps it DEPLETED for new writes). Its supplier PO was issued and
// delivered, and the used units are still recorded on the order that used them (allocUsedKept, index key kept::). Such a part reads as
// the delivered DEPLETED part it is, counted for those units (heldAwayQty), in every money view; the stored record is not rewritten.
// isOlderUsedUpShape: the stored shape (an internal stock order's own procurement part, not an allocation entry, with a supplier PO
// number, status exactly NEW or PENDING_OFFER as those versions wrote it). isOlderUsedUpStockPart: that shape holding nothing (quantity
// 0) while used units are still recorded against it. A real NEW / PENDING_OFFER part (never ordered, or no used units recorded, or one
// holding units) reads exactly as before. partStatusAP: the status the money views read (DEPLETED for such a part, else as stored).
const OLDER_USED_UP_FROM = ['PENDING_OFFER', 'NEW'];
export const isOlderUsedUpShape = (order, comp) => isObj(comp) && isObj(order) && !comp.allocatedFromStockOrderId && comp.source === 'PROCUREMENT' &&
    Boolean(comp.poNumber) && OLDER_USED_UP_FROM.includes(comp.status) && isInternalStockOrder(order);
export const isOlderUsedUpStockPart = (index, order, comp, orders) => Boolean(index) && isOlderUsedUpShape(order, comp) && !(num(comp.quantity) > 0) &&
    num(index.get(`kept::${order.id}::${comp.id}`)) > 0;
export const partStatusAP = (index, order, comp, orders) => isOlderUsedUpStockPart(index, order, comp, orders) ? 'DEPLETED' : (isObj(comp) ? comp.status : undefined);
