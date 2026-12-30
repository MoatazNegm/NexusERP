// Contract links and the margin hold (t204).
import { trimRef } from './orderMoney.js';

// The store as it would be once `next` is stored: in place of `stored`, else added. `at` is the replaced position, or -1.
const storeWith = (store, kind, stored, next) => {
    const list = Array.isArray(store[kind]) ? store[kind] : [];
    let at = stored ? list.indexOf(stored) : -1;
    if (at === -1 && stored && stored.id !== undefined) at = list.findIndex(r => r && r.id === stored.id);
    const changed = at === -1 ? [...list, next] : list.map((r, i) => (i === at ? next : r));
    return { at, after: { ...store, [kind]: changed } };
};

// Held now and not held afterwards. An order the rule cannot judge does not count.
const losesHold = (before, after, order, isHeld) => {
    try {
        return Boolean(isHeld(before, order)) && !isHeld(after, order);
    } catch {
        return false;
    }
};

// Asked right before a contract or an order is stored. `kind` is 'contracts' or 'orders', `stored` the record as it is now
// (null for a new one), `next` the record about to be stored, `isHeld(store, order)` the margin hold rule.
// Returns null (go on) or { error, errorAr } (the caller answers 400 and stores nothing).
export const linkWriteRefusal = (store, kind, stored, next, isHeld) => {
    if (kind !== 'contracts' && kind !== 'orders') return null;
    const { at, after } = storeWith(store, kind, stored, next);
    const orders = Array.isArray(store.orders) ? store.orders : [];
    const lifted = orders.filter((o, i) => o && !(kind === 'orders' && i === at) && losesHold(store, after, o, isHeld));
    if (!lifted.length) return null;
    const nums = lifted.map(o => o.internalOrderNumber || o.id).join(', ');
    return {
        error: `Storing this record would lift the margin hold on the following orders: ${nums}. Management must release each order, or its reference must be changed, first.`,
        errorAr: `سيؤدي حفظ هذا السجل إلى رفع إيقاف هامش الربح عن الأوامر التالية: ${nums}. يجب أولاً أن تقوم الإدارة بالإفراج عن كل أمر، أو أن يتم تغيير مرجعه.`
    };
};

// DELETE contracts/:id
export const makeDeleteContract = ({ getDb, writeDb, getDbPath }) => {
    const deleteContract = (req, res) => {
        const db = getDb(req);
        const id = String(req.params.id || '');
        const list = Array.isArray(db.contracts) ? db.contracts : [];
        if (!list.some(k => k && k.id === id)) {
            return res.status(404).json({ error: `Contract "${id}" was not found.`, errorAr: `لم يتم العثور على العقد "${id}".` });
        }
        const ref = trimRef(id);
        const names = (value) => ref !== '' && trimRef(value) === ref;
        const linked = (db.orders || []).filter(o => o && (names(o.contractId) || names(o.blanketContractId)));
        if (linked.length > 0) {
            const nums = linked.map(o => o.internalOrderNumber || o.id).join(', ');
            return res.status(400).json({
                error: `Cannot delete contract "${id}" because it has ${linked.length} linked order${linked.length > 1 ? 's' : ''} (${nums}).`,
                errorAr: `لا يمكن حذف العقد "${id}" لأنه مرتبط بعدد ${linked.length} من الأوامر (${nums}).`,
                linkedOrders: linked.map(o => o.internalOrderNumber || o.id)
            });
        }
        db.contracts = list.filter(k => !(k && k.id === id));
        if (writeDb(db, getDbPath(req))) return res.json({ message: 'Deleted', id });
        return res.status(500).json({ error: 'Delete failed' });
    };
    return deleteContract;
};
