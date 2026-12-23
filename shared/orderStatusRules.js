// Order status changes per role on the plain save, the create and the order actions (t99).
// The fixed words of this slice: stages, the canonical spelling of a stage, and the refusal texts.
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

// Who may change the stage of a card, from which stage, on each way in. flow.js calls these five functions; TASK.md states
// the rules. Pure functions: no store, no clock, no request object.

// A stored stage that is missing or blank counts as LOGGED.
const storedStage = (from) => canonStage(from) ?? 'LOGGED';

// May this user do what only the listed roles may? null = go on; else the 403 reply.
// admin and management may always. A user without any role gets the noRole text, or goes on when there is none.
const roleRefusal = (who, allowed, text) => {
    if (who.roles.length === 0) return who.noRole ? { status: 403, error: who.noRole } : null;
    if (who.roles.some(r => r === 'admin' || r === 'management' || allowed.includes(r))) return null;
    return { status: 403, ...text };
};

// A plain save. who = { roles, noRole }, from = the stored stage, to = the stage in the request as sent (undefined: none sent).
// null = go on; else { status, error, errorAr }.
export const saveRefusal = (who, from, to) => {
    const was = storedStage(from), next = canonStage(to);
    // No change, or a change that older checks answer.
    if (!STAGES.includes(next) || next === was || was === 'REJECTED' || next === 'REJECTED' || next === 'LOGGED') return null;
    return roleRefusal(who, [], TEXT.save(was, next));
};

// A create. to = the stage in the request as sent (undefined: none sent). null = go on; else { status, error, errorAr }.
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

// Actions limited by the stage of the card, for every role: is the action possible from this stage?
const STATE_RULES = {
    'finalize-study': (from) => ['LOGGED', 'TECHNICAL_REVIEW', 'NEGATIVE_MARGIN'].includes(from),
    'start-production': (from) => ['WAITING_FACTORY', 'MANUFACTURING'].includes(from),
    'finish-production': (from) => ['MANUFACTURING', 'MANUFACTURING_COMPLETED'].includes(from),
    'receive-hub': (from) => ['MANUFACTURING_COMPLETED', 'IN_PRODUCT_HUB'].includes(from),
    'confirm-delivery': (from) => !['IN_HOLD', 'REJECTED'].includes(from),
    // Only a hold has a state rule; a release has none.
    'toggle-hold': (from, payload) => !payload?.hold || from !== 'REJECTED'
};

// The listed roles of a rule, and every role an admin has shown one of its screens to.
const allowedRoles = (rule, views) => [
    ...rule.roles,
    ...rule.screens.flatMap(s => Array.isArray(views?.[s]) ? views[s].filter(r => typeof r === 'string') : [])
];

// A named action. who = { roles, noRole, views }, payload = the action's payload as sent, from = the stored stage.
// null = go on; else { status, error, errorAr }.
export const actionRefusal = (who, action, payload, from) => {
    if (Object.hasOwn(ROLE_RULES, action)) {
        const r = roleRefusal(who, allowedRoles(ROLE_RULES[action], who.views), TEXT.role(action));
        if (r) return r;
    }
    const was = storedStage(from);
    if (Object.hasOwn(STATE_RULES, action) && !STATE_RULES[action](was, payload)) return { status: 400, ...TEXT.state(action, was) };
    return null;
};

// The automatic move to RUNNING_OUTSOURCING_CONTRACT after a sheet was filed: may it leave this stage?
export const sheetMayMove = (from) => !['IN_HOLD', 'REJECTED', 'FULFILLED'].includes(storedStage(from));

// The two fields only the server writes. stored = the stored card (null on a create), next = the card about to be stored.
// Changes and returns next.
export const keepOwnFields = (stored, next) => {
    for (const field of ['statusBeforeHold', 'marginReleasedSig']) {
        if (stored && Object.hasOwn(stored, field)) next[field] = stored[field];
        else delete next[field];
    }
    return next;
};
