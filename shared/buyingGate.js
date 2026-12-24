// The rules for buying before the review of a record is finished. No dependency except actionRefusal.
import { actionRefusal } from './orderStatusRules.js';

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

export const partChangeRefusal = (order, storedParts, sentParts) => {
    if (!buyingClosed(order)) return null;
    const stored = arr(storedParts).filter(isObj);
    const unchanged = (sent) => stored.some(old => old.id === sent.id && sameText(old.status, sent.status)
        && old.source === sent.source && sameText(old.supplierId, sent.supplierId)
        && sameText(old.supplierName, sent.supplierName));
    return arr(sentParts).some(sent => boughtStatus(sent) !== null && !unchanged(sent)) ? refusal() : null;
};

export const convertRefusal = (order, part) => (buyingClosed(order) && NOT_YET_OWED.includes(canon(part?.status))) ? refusal() : null;

export const cleanNewOrder = (order) => {
    if (!isObj(order)) return;
    delete order.technicalReviewFinishedAt;
    delete order.logs;
    delete order.statusBeforeHold;
    if (canon(order.status) === 'IN_HOLD') order.statusBeforeHold = 'LOGGED';
};
