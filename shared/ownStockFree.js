// t194 (stored stock): refuses an order change that would hold more own-stock units than a stock row has free.
// Per stock row, over all lines: the own-stock units and all units `after` holds more than `before`; the smaller of the two is what the
// change newly takes from free stock. Units taken from a stock order (allocatedFromStockOrderId) are left to shared/stockTaken.js.
const isOwnStock = (part) => Boolean(part.inventoryItemId && (part.source === 'STOCK' || (part.status === 'RESERVED' && !part.poNumber)));

// Fractions have up to 3 decimals: drop floating-point noise.
const round = (n) => Math.round(n * 1000) / 1000;

// Per stock row id: units held by all parts and by own-stock parts, over all lines of the order.
const rowUnits = (order, unitsOf) => {
    const rows = new Map();
    for (const line of order?.items || []) {
        for (const part of line?.components || []) {
            if (!part || part.allocatedFromStockOrderId || !part.inventoryItemId) continue;
            const units = Number(unitsOf(order, part)) || 0;
            const row = rows.get(part.inventoryItemId) || { total: 0, own: 0 };
            row.total += units;
            if (isOwnStock(part)) row.own += units;
            rows.set(part.inventoryItemId, row);
        }
    }
    return rows;
};

export function freeStockRefusal(db, before, after, unitsOf) {
    if (before?.status === 'REJECTED' && after?.status === 'REJECTED') return null;
    const was = rowUnits(before?.status === 'REJECTED' ? null : before, unitsOf);
    const now = rowUnits(after, unitsOf);
    const short = [];
    for (const [id, units] of now) {
        const row = (db.inventory || []).find(r => r.id === id);
        if (!row) continue;
        const old = was.get(id) || { total: 0, own: 0 };
        const extra = round(Math.min(units.own - old.own, units.total - old.total));
        const free = round((Number(row.quantityInStock) || 0) - (Number(row.quantityReserved) || 0));
        if (extra > 0 && extra > free) short.push({ name: row.sku || row.id, extra, free: Math.max(0, free) });
    }
    if (!short.length) return null;
    return {
        error: `Not enough free stock for ${short.map(s => `${s.name}: ${s.extra} more asked, ${s.free} free`).join('; ')}; nothing was changed.`,
        errorAr: `المخزون المتاح غير كافٍ لـ ${short.map(s => `${s.name}: المطلوب الإضافي ${s.extra} والمتاح ${s.free}`).join('؛ ')}؛ لم يتم تغيير أي شيء.`
    };
}
