// Order status changes per role on the plain save, the create and the order actions (t99).
// The fixed words of the rules: statuses, the canonical spelling of a status, and the refusal texts.
export const STAGES = [
    'LOGGED', 'TECHNICAL_REVIEW', 'NEGATIVE_MARGIN', 'IN_HOLD', 'REJECTED', 'WAITING_SUPPLIERS', 'WAITING_FACTORY', 'DELIVERY', 'MANUFACTURING', 'MANUFACTURING_COMPLETED',
    'UNDER_TEST', 'TRANSITION_TO_STOCK', 'IN_PRODUCT_HUB', 'ISSUE_INVOICE', 'INVOICED', 'HUB_RELEASED', 'DELIVERED', 'WAITING_GOVE', 'FULFILLED', 'RUNNING_OUTSOURCING_CONTRACT'
];

// Trimmed, upper case, spaces and hyphens read as '_'. null for a value that is not text or is blank.
export const canonStage = (v) => (typeof v === 'string' && v.trim()) ? v.trim().toUpperCase().replace(/[\s-]+/g, '_') : null;

// Refusal texts: each gives { error, errorAr }.
export const TEXT = {
    save: (from, to) => ({
        error: `Refused: your role may not change the status from ${from} to ${to} with a plain save; use the action of that step. Nothing was changed.`,
        errorAr: `مرفوض: دورك لا يسمح بتغيير الحالة من ${from} إلى ${to} بالحفظ العادي؛ استخدم إجراء الخطوة المطلوبة. لم يتغير شيء.`
    }),
    create: (to) => ({
        error: `Refused: your role may not create an order in status ${to}; a new order starts in LOGGED. Nothing was created.`,
        errorAr: `مرفوض: دورك لا يسمح بإنشاء أمر في الحالة ${to}؛ الأمر الجديد يبدأ في LOGGED. لم يتم إنشاء شيء.`
    }),
    role: (action) => ({
        error: `Refused: your role may not do ${action}. Nothing was changed.`,
        errorAr: `مرفوض: دورك لا يسمح بالإجراء ${action}. لم يتغير شيء.`
    }),
    state: (action, from) => ({
        error: `Refused: ${action} is not possible in status ${from}. Nothing was changed.`,
        errorAr: `مرفوض: الإجراء ${action} غير ممكن في الحالة ${from}. لم يتغير شيء.`
    })
};

// Who may change the status of an order, from which status, on each way in. server.js calls these five functions.
// Pure functions: no store, no clock, no request object.

// A stored status that is missing or blank counts as LOGGED.
const storedStage = (from) => canonStage(from) ?? 'LOGGED';

// May this user do what only the listed roles may? null = go on; else the 403 reply.
// admin and management may always. A user without any role gets the noRole text, or goes on when there is none.
const roleRefusal = (who, allowed, text) => {
    if (who.roles.length === 0) return who.noRole ? { status: 403, error: who.noRole } : null;
    if (who.roles.some(r => r === 'admin' || r === 'management' || allowed.includes(r))) return null;
    return { status: 403, ...text };
};

// A plain save. who = { roles, noRole }, from = the stored status, to = the status in the request as sent (undefined: none sent).
// null = go on; else { status, error, errorAr }.
export const saveRefusal = (who, from, to) => {
    const was = storedStage(from), next = canonStage(to);
    // No change, or a change that older checks answer.
    if (!STAGES.includes(next) || next === was || was === 'REJECTED' || next === 'REJECTED' || next === 'LOGGED') return null;
    return roleRefusal(who, [], TEXT.save(was, next));
};

// A create. to = the status in the request as sent (undefined: none sent). null = go on; else { status, error, errorAr }.
export const createRefusal = (who, to) => {
    const st = canonStage(to);
    if (!STAGES.includes(st) || st === 'LOGGED') return null;
    return roleRefusal(who, [], TEXT.create(st));
};

const LINE_RULE = {
    roles: ['order_management', 'sales', 'planning', 'procurement', 'sourcing', 'finance'],
    screens: ['orders', 'technicalReview', 'procurement', 'sourcing']
};
const STOCK_RULE = { roles: ['planning', 'procurement', 'sourcing'], screens: ['technicalReview', 'procurement', 'sourcing'] };

// Actions limited by role: the roles listed, and the roles that one of the screens is shown to.
const ROLE_RULES = {
    'toggle-hold': { roles: ['finance', 'order_management', 'sales'], screens: ['finance'] },
    'receive-hub': { roles: ['inventory', 'warehouse', 'sourcing', 'logistics'], screens: ['inventory'] },
    'confirm-delivery': { roles: ['shipment', 'inventory'], screens: ['shipment', 'inventory'] },
    'attach-einvoice': { roles: ['Gov.EInvoice'], screens: ['govEInvoice'] },
    'upload-cost-sheet': STOCK_RULE,
    'allocate-stock-component': STOCK_RULE,
    'add-component': LINE_RULE,
    'update-component': LINE_RULE,
    'remove-component': LINE_RULE,
    'alter-line-item-qty': LINE_RULE,
    'set-production-type': LINE_RULE
};

// The statuses in which an order is being checked.
const CHECK_STAGES = ['LOGGED', 'TECHNICAL_REVIEW', 'NEGATIVE_MARGIN'];
// The words of the log entry that the end of a check writes.
const ENDED_WORDS = 'Technical study finalized and pushed to Procurement';

// Old or imported data: anything may stand where a list or an entry is expected.
const isRecord = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
export const records = (x) => Array.isArray(x) ? x.filter(isRecord) : [];
// A time as a number; NaN when it is not a readable time.
const timeOf = (v) => typeof v === 'string' ? Date.parse(v) : NaN;

// Is the check of the order open: never ended, or the order was back in a check status after the end?
export const checkOpen = (order) => {
    if (!isRecord(order)) return false;
    const logs = records(order.logs);
    const lastEnded = logs.findLastIndex(e => e.message === ENDED_WORDS);
    const lastCheck = logs.findLastIndex(e => CHECK_STAGES.includes(canonStage(e.status)));
    // The order in the list decides, because two entries can carry the same time.
    if (lastEnded >= 0) return lastCheck > lastEnded;
    const endedAt = order.technicalReviewFinishedAt;
    if (endedAt === undefined || endedAt === null || endedAt === '') return true;
    // Ended, but the log does not say where: compare the times. A time that cannot be read compares as false.
    return lastCheck >= 0 && timeOf(logs[lastCheck].timestamp) > timeOf(endedAt);
};

// Did the review of this order ever end? The finish time tells; without it the log does: the end entry, with no later entry
// that puts the order back in review. A margin block after the end does not reopen it.
export const reviewEnded = (order) => {
    if (!isRecord(order)) return false;
    const endedAt = order.technicalReviewFinishedAt;
    if (endedAt !== undefined && endedAt !== null && endedAt !== '') return true;
    const logs = records(order.logs);
    const lastEnded = logs.findLastIndex(e => e.message === ENDED_WORDS);
    return lastEnded >= 0 && !logs.slice(lastEnded + 1).some(e => ['LOGGED', 'TECHNICAL_REVIEW'].includes(canonStage(e.status)));
};

// The entries of an order's log, oldest first, and what single entries tell (for leftReviewBeforeBlock).
const entriesOf = (order) => isRecord(order) ? records(order.logs) : [];
const textOf = (entry) => typeof entry.message === 'string' ? entry.message : '';
const BLOCK_ENTRY = /^\[AUTO\] Margin Protection: Status moved from (.*) to NEGATIVE_MARGIN$/;
// The status before a margin block, from the entry the margin check writes itself; null for every other entry.
const blockedFrom = (entry) => (entry.user === 'System' && textOf(entry).match(BLOCK_ENTRY)?.[1]) || null;
const isEndedEntry = (entry) => textOf(entry) === ENDED_WORDS;
const isSheetEntry = (entry) => /^Item [^]*: Cost sheet (updated \(|removed$)/.test(textOf(entry));
const isReleaseEntry = (entry) => textOf(entry).startsWith('Margin block manually bypassed: ');

const CHECK = ['LOGGED', 'TECHNICAL_REVIEW', 'NEW'];
const SILENT = ['NEGATIVE_MARGIN', 'IN_HOLD', 'REJECTED'];

// The kind of status an entry tells: 'check', 'later' or 'silent' (decides nothing).
const kindOf = (entry) => {
    const status = canonStage(blockedFrom(entry) ?? entry.status);
    if (CHECK.includes(status)) return 'check';
    return STAGES.includes(status) && !SILENT.includes(status) ? 'later' : 'silent';
};

// Does the history of this order show that it had left the check before it was flagged?
export const leftReviewBeforeBlock = (order) => {
    const entries = entriesOf(order);
    const lastCheck = entries.findLastIndex((entry) => kindOf(entry) === 'check');
    const later = entries.slice(lastCheck + 1).filter((entry) => kindOf(entry) === 'later');
    if (later.length === 0) return false;
    if (later.some(isEndedEntry)) return true;
    return lastCheck >= 0 && !isSheetEntry(later[0]) && !isReleaseEntry(later[0]);
};

// A part that must be bought and has had no step yet.
const newBuyPart = (p) => p.source === 'PROCUREMENT' && p.status === 'NEW';
// On an outsourced line such a part waits only when an offer is asked for: the switch is there and off.
export const waitingOutsourcedParts = (order) => records(order?.items).filter(l => l.productionType === 'OUTSOURCING')
    .flatMap(l => records(l.components)).filter(p => newBuyPart(p) && p.noRfpNeeded !== undefined && !p.noRfpNeeded);

// Does a part of the order still wait for the end of the check, so that the buyers do not see it yet?
const partWaits = (order) => waitingOutsourcedParts(order).length > 0 ||
    records(order.items).some(l => l.productionType !== 'OUTSOURCING' && records(l.components).some(newBuyPart));

// From these statuses a review can be ended only when it is open and a part still waits. Without that end the part stays NEW, which
// Procurement does not list. The order can get here from the hub or the factory with its review open (margin block released).
const WAITING_PART_STAGES = ['IN_PRODUCT_HUB', 'MANUFACTURING', 'MANUFACTURING_COMPLETED', 'INVOICED', 'ISSUE_INVOICE'];

// Is the order still being reviewed, so that nothing may be bought yet? For a held order the status before the hold tells.
// In a margin block only the time the review was finished tells whether it ended. Without the order only the status is known.
const underReview = (from, order) => {
    const stored = isRecord(order) ? order : null;
    const stage = from === 'IN_HOLD' ? canonStage(stored?.statusBeforeHold) : from;
    if (stage === 'NEGATIVE_MARGIN') return stored !== null && [undefined, null, ''].includes(stored.technicalReviewFinishedAt);
    return stage === 'LOGGED' || stage === 'TECHNICAL_REVIEW';
};

// Actions limited by the status of the order, for every role: is the action possible from this status?
const STATE_RULES = {
    // The server can move an order on before its check is ended, so for the later statuses the order is asked too.
    'finalize-study': (from, payload, order) => {
        if (CHECK_STAGES.includes(from)) return true;
        if (['RUNNING_OUTSOURCING_CONTRACT', 'WAITING_SUPPLIERS', 'WAITING_FACTORY'].includes(from)) return checkOpen(order);
        return WAITING_PART_STAGES.includes(from) && checkOpen(order) && partWaits(order);
    },
    // No buying before the review ended, and none on a cancelled order.
    'send-rfp-batch': (from, payload, order) => from !== 'REJECTED' && !underReview(from, order),
    'award-tender-batch': (from, payload, order) => from !== 'REJECTED' && !underReview(from, order),
    'issue-po-batch': (from, payload, order) => from !== 'REJECTED' && !underReview(from, order),
    'start-production': (from) => ['WAITING_FACTORY', 'MANUFACTURING'].includes(from),
    'finish-production': (from) => ['MANUFACTURING', 'MANUFACTURING_COMPLETED'].includes(from),
    'receive-hub': (from) => ['MANUFACTURING_COMPLETED', 'IN_PRODUCT_HUB'].includes(from),
    'confirm-delivery': (from) => !['IN_HOLD', 'REJECTED'].includes(from),
    // t104: a cancelled or held order takes no cost sheet upload or removal (it would change its parts, costs and sheets).
    'upload-cost-sheet': (from) => !['IN_HOLD', 'REJECTED'].includes(from),
    'delete-cost-sheet-record': (from) => !['IN_HOLD', 'REJECTED'].includes(from),
    // Only a hold has a state rule; a release has none.
    'toggle-hold': (from, payload) => !payload?.hold || from !== 'REJECTED'
};

// The listed roles of a rule, and every role an admin has shown one of its screens to.
const allowedRoles = (rule, views) => [
    ...rule.roles,
    ...rule.screens.flatMap(s => Array.isArray(views?.[s]) ? views[s].filter(r => typeof r === 'string') : [])
];

// A named action. who = { roles, noRole, views }, payload = the action's payload as sent, from = the stored status.
// order = the stored order; other callers may leave it out. null = go on; else { status, error, errorAr }.
export const actionRefusal = (who, action, payload, from, order) => {
    if (Object.hasOwn(ROLE_RULES, action)) {
        const r = roleRefusal(who, allowedRoles(ROLE_RULES[action], who.views), TEXT.role(action));
        if (r) return r;
    }
    const was = storedStage(from);
    if (Object.hasOwn(STATE_RULES, action) && !STATE_RULES[action](was, payload, order)) return { status: 400, ...TEXT.state(action, was) };
    return null;
};

// The automatic move to RUNNING_OUTSOURCING_CONTRACT after a sheet was filed: may it leave this status?
export const sheetMayMove = (from) => !['IN_HOLD', 'REJECTED', 'FULFILLED'].includes(storedStage(from));

// The two fields only the server writes. stored = the stored order (null on a create), next = the order about to be stored.
// Changes and returns next.
export const keepOwnFields = (stored, next) => {
    for (const field of ['statusBeforeHold', 'marginReleasedSig', 'marginHoldOpen']) {
        if (stored && Object.hasOwn(stored, field)) next[field] = stored[field];
        else delete next[field];
    }
    return next;
};
