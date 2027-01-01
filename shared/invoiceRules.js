const isObject = (v) => v !== null && typeof v === 'object';
const isName = (v) => (typeof v === 'string' && v.trim() !== '') || Number.isFinite(v);
const figure = (v) => {
    const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : 0;
    return Number.isFinite(n) ? n : 0;
};
const cents = (x) => Math.round((x + Number.EPSILON) * 100) / 100 || 0;
const refusal = (error, errorAr) => ({ ok: false, status: 400, error, errorAr });
const safe = (rule) => (...args) => {
    try { return rule(...args); } catch { return null; }
};
const CORRECTED_INSTEAD = ['HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED'];

export const emptyLines = safe((ask) => (isObject(ask) && Array.isArray(ask.lines) && ask.lines.length === 0
    ? refusal('Refused: no line was chosen for the invoice. Nothing was changed.', 'مرفوض: لم يتم اختيار أي بند للفاتورة. لم يتغير شيء.')
    : null));

export const headerWhenFull = safe((number, invoices, full) => {
    if (full !== true || isName(number) || !Array.isArray(invoices)) return null;
    const counted = invoices.filter((i) => isObject(i) && isName(i.number));
    if (counted.length === 0) return null;
    const sum = (key) => cents(counted.reduce((total, i) => total + figure(i[key]), 0));
    return {
        invoiceNumber: counted.map((i) => String(i.number).trim()).join(', '),
        invoiceCurrency: 'L.E.',
        invoiceRate: figure(counted.at(-1).rate) || 1,
        invoiceNetLE: sum('netLE'),
        invoiceVatLE: sum('vatLE'),
        invoiceGrossLE: sum('grossLE'),
    };
});

export const raiseRefusal = safe((input) => {
    const { single, status, count, was, is, invoiced, currency } = input;
    if (single !== true || !(figure(count) > 0) || CORRECTED_INSTEAD.includes(status)) return null;
    const after = figure(is);
    if (!(cents(after - figure(was)) > 0 && cents(after - figure(invoiced)) > 0)) return null;
    const unit = (typeof currency === 'string' && currency.trim()) || 'L.E.';
    const inv = `${cents(figure(invoiced)).toFixed(2)} ${unit}`;
    const worth = `${cents(after).toFixed(2)} ${unit}${unit.endsWith('.') ? '' : '.'}`;
    return refusal(
        `Refused: this order has one invoice for everything (${inv}) and would be worth ${worth} Void the invoice first. Nothing was changed.`,
        `مرفوض: هذا الأمر له فاتورة واحدة بكامل القيمة (${inv}) وستصبح قيمته ${worth} ألغِ الفاتورة أولاً. لم يتغير شيء.`,
    );
});
