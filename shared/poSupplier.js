// t195 (money): a PO buys from somebody. A part that names no supplier was issued all the same on a line that is not OUTSOURCING, and
// its value became payable to 'Unknown'. Outsourcing parts have no supplier (user ruling 2026-12-14), so those lines are left out.
const NAMED = 3;

const text = (v) => (typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : ''));
const list = (v) => (Array.isArray(v) ? v : []);
const idOf = (part) => text(part.id) || '?';

// Named = a supplier of the list (ids compared as text), or a name kept on the part (its supplier record was deleted).
const namesSupplier = (part, suppliers) => {
    if (text(part.supplierName)) return true;
    const id = text(part.supplierId);
    return id !== '' && list(suppliers).some(s => s && text(s.id) === id);
};

const isOutsourcing = (line) => typeof line?.productionType === 'string' && line.productionType.trim().toUpperCase() === 'OUTSOURCING';

// `parts`: the parts chosen for the PO (the order's own objects). Returns null or { error, errorAr }; reads only.
export const poSupplierRefusal = (order, parts, suppliers) => {
    const exempt = new Set(list(order?.items).filter(isOutsourcing).flatMap(line => list(line.components)));
    const bad = list(parts).filter(part => part && !exempt.has(part) && !namesSupplier(part, suppliers));
    if (!bad.length) return null;

    const shown = bad.slice(0, NAMED);
    const labels = shown.map(part => {
        const id = idOf(part);
        const name = text(part.description);
        return name ? `${name} (id ${id})` : `id ${id}`;
    });
    const rest = bad.length - shown.length;
    return {
        error: `Refused: a PO needs a supplier on every part of a line that is not outsourcing; none is named on ${labels.join(', ')}${rest ? ` and ${rest} more` : ''}. No part was changed. Award the part again and name the supplier, then issue the PO.`,
        errorAr: `مرفوض: يحتاج أمر الشراء إلى مورد لكل مكوّن في بند ليس تعهيداً خارجياً؛ لا يوجد مورد على ${shown.map(idOf).join('، ')}${rest ? ` و${rest} أخرى` : ''}. لم يتغير أي مكوّن. أعد ترسية المكوّن مع تحديد المورد ثم أصدر أمر الشراء.`,
    };
};
