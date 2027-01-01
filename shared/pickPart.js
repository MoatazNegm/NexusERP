// Which part of an order line an action is asked for (t210 g1). Two parts of one line can carry the same id; then only the
// PO number tells them apart.

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isReadable = (v) => typeof v === 'string' || Number.isFinite(v);
const isMissing = (v) => v === undefined || v === null;
// A PO number as text without blanks around it: '' for none, null for something that is no PO number at all.
const numberText = (v) => (isMissing(v) ? '' : isReadable(v) ? String(v).trim() : null);
const oneLine = (v) => (isReadable(v) ? String(v).replace(/\s+/g, ' ').trim() : '');

const texts = (parts, id, number, action, reason) => {
    const idText = oneLine(id);
    const titles = [...new Set(parts.map((p) => oneLine(p.description)).filter(Boolean))].join(' / ');
    const listed = (none, odd, comma) => parts.map((p) => {
        const text = numberText(p.poNumber);
        return text === null ? odd : oneLine(text) || none;
    }).join(comma);
    const asked = oneLine(number);
    const why = {
        missing: ['several parts have this id, so the PO number (poNumber) must be given', 'عدة أجزاء تحمل هذا المعرف، لذلك يجب ذكر رقم أمر الشراء (poNumber)'],
        odd: ['the PO number must be given as a text or a number', 'يجب ذكر رقم أمر الشراء كنص أو كعدد'],
        none: asked ? [`no part with this id has the PO number ${asked}`, `لا يوجد جزء بهذا المعرف يحمل رقم أمر الشراء ${asked}`]
            : ['every part with this id has a PO number', 'كل جزء بهذا المعرف له رقم أمر شراء'],
        several: asked ? [`several parts with this id have the PO number ${asked}`, `عدة أجزاء بهذا المعرف تحمل رقم أمر الشراء ${asked}`]
            : ['several parts with this id have no PO number', 'عدة أجزاء بهذا المعرف بدون رقم أمر شراء'],
    }[reason];
    return {
        error: `${action ?? ''}: it is not clear which part is meant, "${titles || idText || 'no description'}" (id ${idText || 'missing'}): ${why[0]}.` +
            ` PO numbers of the parts with this id: ${listed('no PO number', 'not readable', ', ')}. Nothing was changed.`,
        errorAr: `${action ?? ''}: الجزء المقصود غير واضح، "${titles || idText || 'بدون وصف'}" (المعرف ${idText || 'غير موجود'}): ${why[1]}.` +
            ` أرقام أوامر الشراء للأجزاء بهذا المعرف: ${listed('بدون رقم أمر شراء', 'غير مقروء', '، ')}. لم يتم تغيير أي شيء.`,
    };
};

// The part of the list that an id and a PO number mean: { part }, null when no part has the id, or { error, errorAr } when it is not clear.
// Without a PO number (undefined or null) only a single part with the id is clear. A blank PO number means the part that has none.
export function pickPart(parts, id, number, action) {
    const same = Array.isArray(parts) ? parts.filter((p) => isObject(p) && p.id === id) : [];
    if (!same.length) return null;
    const unclear = (reason) => texts(same, id, number, action, reason);
    if (isMissing(number)) return same.length === 1 ? { part: same[0] } : unclear('missing');
    const wanted = numberText(number);
    if (wanted === null) return unclear('odd');
    const found = same.filter((p) => numberText(p.poNumber) === wanted);
    return found.length === 1 ? { part: found[0] } : unclear(found.length ? 'several' : 'none');
}
