const blank = (p) => p.source === undefined || p.source === null || (typeof p.source === 'string' && !p.source.trim());
const partsOf = (order) => (order && Array.isArray(order.items) ? order.items : [])
    .flatMap(l => (l && Array.isArray(l.components) ? l.components : []))
    .filter(p => p && typeof p === 'object' && !p.allocatedFromStockOrderId);
const hasId = (p) => p.id !== undefined && p.id !== null && p.id !== '';
const round = (n) => Number(n.toFixed(3));

function shortRows(db, before, after, unitsOf) {
    if (!after || (before && before.status === 'REJECTED' && after.status === 'REJECTED')) return [];
    const stored = before && before.status !== 'REJECTED' ? before : null;
    const ids = new Set(partsOf(before).filter(p => blank(p) && hasId(p)).map(p => String(p.id)));
    const sums = (order, followed) => {
        const m = new Map();
        partsOf(order).forEach(p => {
            if (!p.inventoryItemId) return;
            let u = 0;
            try { u = Number(unitsOf(order, p)) || 0; } catch { /* unreadable quantity */ }
            const e = m.get(p.inventoryItemId) || { mine: 0, total: 0 };
            e.total += u; if (followed(p)) e.mine += u;
            m.set(p.inventoryItemId, e);
        });
        return m;
    };
    const was = sums(stored, blank);
    const bad = [];
    sums(after, p => blank(p) || (hasId(p) && ids.has(String(p.id)))).forEach((now, id) => {
        const old = was.get(id) || { mine: 0, total: 0 };
        const extra = round(Math.min(now.mine - old.mine, now.total - old.total));
        const row = (db.inventory || []).find(r => r && r.id === id);
        if (!row || !(extra > 0)) return;
        const free = round((Number(row.quantityInStock) || 0) - (Number(row.quantityReserved) || 0));
        if (extra > free) bad.push({ rowId: id, sku: row.sku || row.id, extra, free: Math.max(0, free) });
    });
    return bad;
}

export function sourcelessRefusal(db, before, after, unitsOf) {
    const bad = shortRows(db, before, after, unitsOf);
    if (!bad.length) return null;
    return {
        error: `Refused: not enough free stock: ${bad.map(b => `${b.sku}: ${b.extra} more asked, ${b.free} free`).join('; ')}. Nothing was changed.`,
        errorAr: `مرفوض: المخزون الحر لا يكفي: ${bad.map(b => `${b.sku} (المطلوب ${b.extra}، المتاح ${b.free})`).join('؛ ')}. لم يتم تغيير أي شيء.`,
    };
}

// A receipt is never refused: a sourceless part that would start to hold units its row lacks keeps its stored status.
export function holdBackReceipt(db, before, after, unitsOf) {
    const short = new Map(shortRows(db, before, after, unitsOf).map(b => [b.rowId, b]));
    if (!short.size) return [];
    const lines = (o) => (o && Array.isArray(o.items) ? o.items : []).map(l => (l && Array.isArray(l.components) ? l.components : []));
    const byId = new Map();
    partsOf(before).forEach(p => { if (hasId(p) && !byId.has(String(p.id))) byId.set(String(p.id), p); });
    const was = lines(before);
    const held = [];
    lines(after).forEach((parts, i) => parts.forEach((p, j) => {
        if (!p || p.allocatedFromStockOrderId || !short.has(p.inventoryItemId)) return;
        const old = hasId(p) ? byId.get(String(p.id)) : was[i] && was[i][j];
        if (!old || !blank(old)) return;
        const units = (order, part) => { try { return unitsOf(order, part); } catch { return null; } };
        if (units(before, old) !== null || units(after, p) === null) return;
        if (old.status === undefined) delete p.status; else p.status = old.status;
        const { sku, extra, free } = short.get(p.inventoryItemId);
        held.push({ id: p.id, sku, extra, free });
    }));
    return held;
}
