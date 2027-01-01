// Checks on what a request for a new record brings: see TASK.md and CONTRACT.md.
const REFUSAL = {
    ok: false,
    status: 400,
    error: 'Refused: the tax percent must be a number from 0 to 100. Nothing was changed.',
    errorAr: 'مرفوض: نسبة الضريبة يجب أن تكون رقماً من 0 إلى 100. لم يتغير شيء.',
};
const INVOICE_FIELDS = ['invoices', 'voidedInvoices', 'creditNotes', 'invoiceNumber', 'invoiceCurrency',
    'invoiceRate', 'invoiceNetLE', 'invoiceVatLE', 'invoiceGrossLE'];

export const lineTax = (sent) => {
    const text = typeof sent === 'string' ? sent.trim() : null;
    if (sent === undefined || sent === null || text === '') return { ok: true, taxPercent: 14 };
    let percent = typeof sent === 'number' ? sent : NaN;
    // A hair above 100 would round down to 100 as a number, so the text itself is checked for it.
    if (text !== null && /^\d+(\.\d+)?$/.test(text) && !/^0*100\.0*[1-9]/.test(text)) percent = Number(text);
    // Adding 0 turns -0 into 0.
    return percent >= 0 && percent <= 100 ? { ok: true, taxPercent: percent + 0 } : { ...REFUSAL };
};

export const withoutInvoiceData = (order) => {
    const removed = [];
    try {
        if (typeof order !== 'object' || order === null || Array.isArray(order)) return removed;
        for (const name of INVOICE_FIELDS) {
            // Reflect answers false, without throwing, for a field that cannot be removed.
            if (Object.hasOwn(order, name) && Reflect.deleteProperty(order, name)) removed.push(name);
        }
    } catch {
        // No call throws: an object that refuses to be read keeps what is left on it.
    }
    return removed;
};
