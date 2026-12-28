// Says whether a record may be removed for good. null = yes. Otherwise the reason (see CONTRACT.md).
const ARRIVED = ['P_IN', 'P_SHELVED', 'P_ONHAND', 'P_HANDED'];
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const isPart = (p) => p !== null && typeof p === 'object' && !Array.isArray(p);
const listOf = (v) => (Array.isArray(v) ? v : []);

// a bill, a kept part or a debt to a vendor, whose units arrived and whose money belongs to this record
const isHeld = (p) => {
    if (!isPart(p) || p.fromStore || (!p.billNo && p.keptUnnumbered !== true && p.vendorBill !== true)) return false;
    return (Number(p.arrivedQty) || 0) > 0 || Boolean(p.kept) || p.usedDebt === true || (p.origin === 'O_BUY' && ARRIVED.includes(String(p.stage || '').toUpperCase()));
};

export function removeRefusal(record, payments) {
    const lined = listOf(record && record.lines).flatMap((line) => listOf(line && line.parts)).filter(isHeld);
    const aside = listOf(record && record.aside).filter(isHeld);
    const held = [...lined, ...aside];
    if (!held.length) return null;
    // the part a payment names; when an id is there twice a part held only as used goes last, then the part on a line goes first
    const usedOnly = (p) => p.usedDebt === true && !isHeld({ ...p, usedDebt: false });
    const byId = new Map([...[...aside, ...lined].filter(usedOnly), ...[...aside, ...lined].filter((p) => !usedOnly(p))].map((p) => [String(p.id), p]));
    const paid = new Map();
    listOf(payments).forEach((payment) => listOf(payment.moves).forEach((m) => {
        if (!m || m.recordId !== record.id || m.partId === undefined || m.partId === null) return;
        const p = byId.get(String(m.partId));
        const amount = Number(m.amount) || 0;
        if (!p || !(amount > 0)) return;
        const bill = p.billNo || '-';
        paid.set(bill, r2((paid.get(bill) || 0) + amount));
    }));
    if (!paid.size) return { kind: 'UNPAID', bills: [...new Set(held.map((p) => String(p.billNo || '-')))] };
    return { kind: 'PAID', list: [...paid.entries()] };
}
