// Order status checks while an order is on hold (t99b), for the server and the screens.
// Trimmed, upper case, spaces and hyphens read as '_'. null for a value that is not text or is blank.
const canonStatus = (v) => (typeof v === 'string' && v.trim()) ? v.trim().toUpperCase().replace(/[\s-]+/g, '_') : null;

// Added at the end of a refusal that was decided by the status before the hold.
export const ORDER_HOLD_NOTE = {
    en: ' The order is on hold: its status before the hold counts.',
    ar: ' الأمر معلّق: العبرة بحالته قبل التعليق.'
};

// An order on hold (status IN_HOLD) keeps its earlier status in statusBeforeHold: a hold does not open what that status keeps shut.
// Pure functions: no store, no clock, no request object.

const isOnHold = (order) => canonStatus(order.status) === 'IN_HOLD';

// True when the order is on hold and its status before the hold is text, not blank and not IN_HOLD in any spelling.
const hasStageBeforeHold = (order) => {
    const before = canonStatus(order.statusBeforeHold);
    return isOnHold(order) && before !== null && before !== 'IN_HOLD';
};

// The status that every check on the order must look at.
export const statusForChecks = (order) => (hasStageBeforeHold(order) ? order.statusBeforeHold : order.status);

// The text a refusal gets at its end: ORDER_HOLD_NOTE.en when the status before the hold decided, else ''.
export const orderHoldNote = (order) => (hasStageBeforeHold(order) ? ORDER_HOLD_NOTE.en : '');

// A plain save: stored = the order as stored, next = the order about to be stored (its status is final). Changes and returns next.
export const keepStatusBeforeHold = (stored, next) => {
    const wasOnHold = isOnHold(stored), staysOnHold = isOnHold(next);
    if (staysOnHold && !wasOnHold) {
        if (canonStatus(stored.status) === null) delete next.statusBeforeHold;
        else next.statusBeforeHold = stored.status;
    } else if (wasOnHold && !staysOnHold) delete next.statusBeforeHold;
    return next;
};
