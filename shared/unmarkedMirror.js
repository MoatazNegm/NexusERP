import { holdsUnmarked, unmarkedNotKept } from './unmarkedParts.js';

const compIsObj = (c) => Boolean(c) && typeof c === 'object' && !Array.isArray(c);

// t199 (money): on a TRADING line the first part takes the line quantity when stored. Which first parts of the sent TRADING lines would be lowered harmfully by the line quantity?
// looksAfter(part) = today's rule for normal bought parts already looks after that part (such parts are skipped here).
// effectiveQty(line) = the units the line counts. Returns [{ index, part, from, to }]; part is the object of the sent lines. Nothing handed in is changed.
export const harmfulFirstParts = (storedOrder, sentLines, orders, looksAfter, effectiveQty) => {
    if (!storedOrder || !Array.isArray(sentLines) || !holdsUnmarked(storedOrder)) return [];
    const all = Array.isArray(orders) ? orders : [];
    const copy = [];
    for (let i = 0; i < sentLines.length; i++) {
        const l = sentLines[i];
        copy.push(compIsObj(l) && Array.isArray(l.components) ? { ...l, components: l.components.map(c => (compIsObj(c) ? { ...c } : c)) } : l);
    }
    const found = [];
    copy.forEach((line, i) => {
        const orig = sentLines[i];
        if (!compIsObj(orig) || !Array.isArray(orig.components) || (orig.productionType || 'TRADING') !== 'TRADING') return;
        const at = orig.components.findIndex(compIsObj);
        if (at < 0) return;
        const part = orig.components[at];
        if (looksAfter(part)) return;
        if (part.allocatedFromStockOrderId || part.source === 'STOCK' || part.forStock) return;
        if ((Number(orig.allocatedQty) || 0) > 0 || (Number(part.allocatedQty) || 0) > 0) return;
        if (orig.components.some(c => compIsObj(c) && (c.isExtension || c.splitFromExtensionPo))) return;
        const target = line.components[at];
        const eff = effectiveQty(orig);
        const from = Number(part.quantity);
        const to = Number(eff);
        if (!(to < from)) { target.quantity = eff; return; }
        const before = unmarkedNotKept(storedOrder, copy, all);
        target.quantity = eff;
        const after = unmarkedNotKept(storedOrder, copy, all);
        if (!before.length && after.length) {
            target.quantity = part.quantity;
            found.push({ index: i, part, from, to });
        }
    });
    return found;
};
