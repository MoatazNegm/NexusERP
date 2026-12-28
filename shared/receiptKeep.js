// t168 (money / stock): the store mark (viaWarehouse) and the stock link (inventoryItemId) of a received part are written by the receipt only.
import { canonStatus, pairLinesAndParts } from './orderPermissions.js';

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const linesOf = (items) => (Array.isArray(items) ? items : []).filter(isObj);
const partsOf = (line) => (Array.isArray(line.components) ? line.components : []).filter(isObj);

// A received part: a stored part with a received quantity above 0.
export const isReceivedPart = (p) => isObj(p) && ['number', 'string'].includes(typeof p.receivedQty) && Number(p.receivedQty) > 0;
// Written by the receipt only.
export const RECEIPT_FIELDS = ['viaWarehouse', 'inventoryItemId'];

// A part on a TRADING line that its receipt booked into free stock although its status spells ORDERED_FOR_STOCK another way: it carries
// no store mark and holds nothing for the order. A marked part was booked for the order (also stored before t168) and keeps its hold,
// and so does a part on any other line, where the receipt does not judge for stock.
export const isForStockBySpelling = (order, comp) => !comp.viaWarehouse && canonStatus(comp.status) === 'ORDERED_FOR_STOCK'
    && linesOf(order?.items).some(l => l.productionType === 'TRADING' && partsOf(l).includes(comp));

// A stored received part keeps its receipt fields as stored (order save, line edit); a further copy of its id gets none; other parts are
// not touched. allStored: every stored line of the order, when storedItems holds only the edited one.
export const receiptKeepStored = (storedItems, newItems, allStored = storedItems) => {
    if (!Array.isArray(newItems)) return;
    const receivedIds = new Set(linesOf(allStored).flatMap(partsOf).filter(isReceivedPart).map(c => String(c.id)));
    const { partOf } = pairLinesAndParts(storedItems, newItems);
    linesOf(newItems).flatMap(partsOf).forEach(c => {
        const s = partOf.get(c);
        if (s ? !isReceivedPart(s) : c.id === undefined || !receivedIds.has(String(c.id))) return;
        RECEIPT_FIELDS.forEach(f => {
            if (s && Object.prototype.hasOwnProperty.call(s, f)) c[f] = s[f]; else delete c[f];
        });
    });
};

// Received customer parts that carry no store mark or no stock link. Reports only: changes nothing.
export const listUnmarkedReceipts = (orders) => linesOf(orders).filter(o => !o.stockOrder).flatMap(o => linesOf(o.items)
    .filter(l => canonStatus(l.productionType) === 'TRADING')
    .flatMap(l => partsOf(l)
        .filter(c => isReceivedPart(c)
            && !['STOCK', 'CONSUMED'].includes(canonStatus(c.source))
            && !c.forStock && canonStatus(c.status) !== 'ORDERED_FOR_STOCK'
            && (!c.viaWarehouse || !c.inventoryItemId))
        .map(c => ({ orderId: o.id, lineId: l.id, partId: c.id, receivedQty: c.receivedQty }))));
