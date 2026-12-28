// A part bought on a PO whose source link points to nothing is figured like a part with no link.
// Only an order list can tell; without one (not an array) every link is taken as it is written.
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const count = (v) => { try { return Number(v) || 0; } catch { return 0; } };
const blank = (v) => v === undefined || v === null || v === '';
const partsOfOrder = (o) => arr(o.items).flatMap((it) => (isObj(it) ? arr(it.components) : [])).concat(arr(o.keptSupplierPos)).filter(isObj);

const readable = (v) => { try { String(v); return true; } catch { return false; } };

// Set by the receipt of a dead-link part: the count it then carries does not turn the link into a real one.
// The link itself stays written, and is looked up in the list every time.
export const RECEIPT_MARK = 'deadLinkReceived';

// Only a consumed PO part, not marked as own stock, without counts other than those of such a receipt. A part
// with a field that cannot be read as text stays as written, so that the figures that print it do not throw.
const eligible = (c) => c.source === 'CONSUMED' && Boolean(c.poNumber) && c.stockAllocMark?.fromStock !== true &&
    (c[RECEIPT_MARK] === true || (count(c.receivedQty) === 0 && count(c.releasedToStockQty) === 0)) &&
    Object.values(c).every(readable);

// Without the holder it is looked for in the list. A part that is nowhere in it is a copy: it is the target's
// own when the target holds a part of the same id, name and PO that links to the target itself.
const namesOwnOrder = (part, orders, targets, link) => {
    const holders = orders.filter((o) => isObj(o) && partsOfOrder(o).includes(part));
    if (holders.length) return holders.some((o) => o.id === link);
    const twin = (p) => p.allocatedFromStockOrderId === link && p.allocatedFromStockCompId === part.allocatedFromStockCompId &&
        p.id === part.id && p.description === part.description && p.poNumber === part.poNumber;
    return !blank(part.id) && targets.some((o) => partsOfOrder(o).some(twin));
};

export const isDeadLink = (part, orders, own) => {
    if (!Array.isArray(orders) || !isObj(part) || !part.allocatedFromStockOrderId || !eligible(part)) return false;
    const link = part.allocatedFromStockOrderId;
    const targets = orders.filter((o) => isObj(o) && o.id === link);
    if (!targets.length) return true;
    if (isObj(own) ? own.id === link : namesOwnOrder(part, orders, targets, link)) return true;
    const compId = part.allocatedFromStockCompId;
    return !targets.some((o) => partsOfOrder(o).some((p) => (blank(compId) ? p.description === part.description : p.id === compId)));
};

// The order of the list that holds any of these stored lines.
export const holderOfLines = (lines, orders) =>
    arr(orders).find((o) => isObj(o) && arr(o.items).some((it) => isObj(it) && arr(lines).includes(it)));
