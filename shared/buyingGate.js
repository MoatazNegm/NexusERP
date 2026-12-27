// The rules for buying before the review of a record is finished. No dependency except actionRefusal.
import { actionRefusal } from './orderStatusRules.js';
import { isOutsourcingNoSupplierPartAP as isOutsourcingNoSupplierPart } from './arap.js';

const isObj = (x) => {
    if (x === null || typeof x !== 'object' || Array.isArray(x)) return false;
    const proto = Object.getPrototypeOf(x);
    return proto === null || Object.getPrototypeOf(proto) === null;
};
// The canonical reading of a status; '' for a missing, blank or non-text one.
const canon = (v) => typeof v === 'string' ? v.trim().toUpperCase().replace(/[\s-]+/g, '_') : '';
const arr = (x) => Array.isArray(x) ? x : [];

const NOT_BOUGHT = [undefined, null, '', 'NEW', 'PENDING_OFFER', 'CANCELLED'];
const NOT_YET_OWED = ['', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'CANCELLED'];
const BUYING_FIELDS = ['rfpId', 'rfpSupplierIds', 'awardId', 'procurementStartedAt'];

const refusal = () => ({
    error: 'Refused: the review of this record is not finished (or the record is cancelled), so the part may not be bought or given to a supplier. Nothing was changed.',
    errorAr: 'مرفوض: لم تنته مراجعة هذا السجل (أو أن السجل ملغى)، لذلك لا يجوز شراء هذا الجزء أو إسناده إلى مورد. لم يتغير أي شيء.',
});

export const buyingClosed = (order) => canon(order?.status) === 'REJECTED'
    || Boolean(actionRefusal({ roles: ['admin'], noRole: null, views: {} }, 'send-rfp-batch', {}, order?.status, order));

// Judged on the raw status: the money figures do not all fold one.
export const boughtStatus = (part) => {
    if (!isObj(part)) return null;
    const status = part.status;
    if (NOT_BOUGHT.includes(status)) return null;
    if (status === 'RESERVED' && part.source === 'STOCK') return null;
    return canon(status) || 'OTHER';
};

export const cleanNewPart = (part, closed) => {
    if (!isObj(part)) return false;
    for (const f of BUYING_FIELDS) delete part[f];
    if (!closed || boughtStatus(part) === null) return false;
    delete part.status;
    return true;
};

export const cleanNewItems = (items) => {
    let lost = 0;
    for (const line of arr(items)) {
        for (const part of arr(line?.components)) {
            if (cleanNewPart(part, true)) lost++;
        }
    }
    return lost;
};

// A value as text for comparing; null when it has no text form, and such a value never counts as unchanged.
const asText = (v) => {
    try { return JSON.stringify(v ?? '') ?? null; } catch { return null; }
};
const sameText = (a, b) => {
    const t = asText(a);
    return t !== null && t === asText(b);
};

const MARK_FIELDS = ['noRfpNeeded', 'contractNumber', 'isOutsourcingRequest'];

// The stored parts with the id of the sent one; parts without an id count as sharing one.
const sameIdParts = (storedParts, sent) => arr(storedParts).filter(old => isObj(old) && (old.id ?? '') === (sent.id ?? ''));

// Would this bought part start to be owed to a supplier nobody named? Only where every stored part with its id is owed to nobody;
// a stored part that is neither bought nor owed to nobody does not count.
const losesSupplierlessMarks = (storedParts, sent) => {
    if (boughtStatus(sent) === null || isOutsourcingNoSupplierPart(sent)) return false;
    const same = sameIdParts(storedParts, sent).filter(old => boughtStatus(old) !== null || isOutsourcingNoSupplierPart(old));
    return same.length > 0 && same.every(isOutsourcingNoSupplierPart);
};

export const partChangeRefusal = (order, storedParts, sentParts) => {
    if (!buyingClosed(order)) return null;
    if (arr(sentParts).some(sent => losesSupplierlessMarks(storedParts, sent))) return refusal();
    // One stored part answers for one sent part only, so each match is taken out of the list. Which of several equal parts is taken does not matter.
    const unpaired = arr(storedParts).filter(isObj);
    const takeEqual = (sent) => {
        const at = unpaired.findIndex(old => old.id === sent.id && sameText(old.status, sent.status)
            && old.source === sent.source && sameText(old.supplierId, sent.supplierId)
            && sameText(old.supplierName, sent.supplierName));
        if (at === -1) return false;
        unpaired.splice(at, 1);
        return true;
    };
    return arr(sentParts).some(sent => boughtStatus(sent) !== null && !takeEqual(sent)) ? refusal() : null;
};

const copyMarks = (from, to) => {
    for (const f of MARK_FIELDS) {
        if (Object.hasOwn(from, f)) to[f] = from[f]; else delete to[f];
    }
    return to;
};

// The stored part that gives the marks back: an exempt one with the same id, by preference one whose marks make the sent part
// exempt, and among those the one at the same place among the parts with that id.
const markSource = (storedParts, sentParts, sent) => {
    const same = sameIdParts(storedParts, sent);
    const exempt = same.filter(isOutsourcingNoSupplierPart);
    const placed = same[sameIdParts(sentParts, sent).indexOf(sent)];
    const candidates = exempt.includes(placed) ? [placed, ...exempt] : exempt;
    return candidates.find(old => isOutsourcingNoSupplierPart(copyMarks(old, { ...sent }))) ?? candidates[0];
};

// Plain save: puts the outsourcing marks back on the sent parts that lost them; returns how many parts were put back.
export const keepSupplierlessMarks = (order, storedParts, sentParts) => {
    if (!buyingClosed(order)) return 0;
    let kept = 0;
    for (const sent of arr(sentParts)) {
        if (!losesSupplierlessMarks(storedParts, sent)) continue;
        copyMarks(markSource(storedParts, sentParts, sent), sent);
        kept++;
    }
    return kept;
};

// Converting sets the status to ORDERED_FOR_STOCK: a part owed to nobody must not stop being so by that.
const convertLosesExemption = (part) => isOutsourcingNoSupplierPart(part)
    && !isOutsourcingNoSupplierPart({ ...part, status: 'ORDERED_FOR_STOCK' });

export const convertRefusal = (order, part) => (buyingClosed(order)
    && (NOT_YET_OWED.includes(canon(part?.status)) || convertLosesExemption(part))) ? refusal() : null;

export const cleanNewOrder = (order) => {
    if (!isObj(order)) return;
    delete order.technicalReviewFinishedAt;
    delete order.logs;
    delete order.statusBeforeHold;
    if (canon(order.status) === 'IN_HOLD') order.statusBeforeHold = 'LOGGED';
};
