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
const isObj = (c) => c != null && typeof c === 'object' && !Array.isArray(c);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const NOT_COMMITTED = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];

// entry made by an allocation from RECEIVED stock: the target order holds goods out of stock, not a supplier PO of its own
export const isTakenFromStockEntry = (c) => isObj(c) && Boolean(c.allocatedFromStockOrderId) && c.source === 'STOCK';

// allocation entry a supplier PO row counts on its own (in transit), same filter as the server AP rows
const countsAsOwnPoRow = (c) => isObj(c) && Boolean(c.allocatedFromStockOrderId) && Boolean(c.allocatedFromStockCompId) &&
    (c.source === 'PROCUREMENT' || (c.source === 'CONSUMED' && c.poNumber)) &&
    !NOT_COMMITTED.includes(String(c.status || '').toUpperCase());

// v1.0001334 (ERP-MFG-RELEASE-PO-AP-DROP, money): units of a supplier PO part that production did not use and that the factory released
// to free stock (register-manufacturing with confirmRelease). The release lowers the part's quantity to what was consumed (stock and
// consumption figures), but the supplier delivered the whole PO: those units stay in the PO commitment (AP, supplier ledger, statement,
// supplier payment PO list), the same way heldAwayQty keeps units allocated away. 0 for a part never released, and for an own-stock part
// or an entry taken from received stock (no PO of its own), so every other part reads exactly as before.
export const poReleasedQty = (comp) => (isObj(comp) && !isTakenFromStockEntry(comp) && comp.source !== 'STOCK') ? Math.max(0, num(comp.poReleasedQty)) : 0;

// index: "<stock order id>::<stock part id>" -> units that in-transit entries of not-cancelled orders count on their own
export const ownRowAllocIndex = (orders) => {
    const m = new Map();
    (Array.isArray(orders) ? orders : []).forEach(o => {
        if (!isObj(o) || o.status === 'REJECTED') return;
        (Array.isArray(o.items) ? o.items : []).forEach(it => {
            (isObj(it) && Array.isArray(it.components) ? it.components : []).forEach(c => {
                if (!countsAsOwnPoRow(c)) return;
                const k = `${c.allocatedFromStockOrderId}::${c.allocatedFromStockCompId}`;
                m.set(k, (m.get(k) || 0) + Math.max(0, num(c.quantity)) + poReleasedQty(c)); // v1.0001334: + units released after production (still its own PO row)
            });
        });
    });
    return m;
};

// units of the part's PO that left it through allocations and that no other PO row counts (0 for a part never allocated)
// v1.0001334 (ERP-MFG-RELEASE-PO-AP-DROP): plus the units released to free stock after production (poReleasedQty), so the PO view, the
// supplier PO cards and the supplier payment PO list keep the whole PO the way the AP and the supplier ledger do
export const heldAwayQty = (index, order, comp) => {
    if (!isObj(comp) || isTakenFromStockEntry(comp)) return 0;
    const rel = poReleasedQty(comp);
    const a = num(comp.allocatedQty);
    if (!(a > 0)) return rel;
    const own = (index && isObj(order) && index.get(`${order.id}::${comp.id}`)) || 0;
    return Math.max(0, Number((a - own).toFixed(3))) + rel;
};
