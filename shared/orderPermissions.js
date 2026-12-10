// Shared order permission rule used by both client and server (v1.0001227, supervisor ruling 2026-11-11).
// Rolling an order back to LOGGED (Rollback to Logged; reopen of a cancelled order) is allowed only for the roles that
// may cancel the order: the reject-order roles below, plus admin and management (who may do every gated order action).
import { blanketRootOf } from './orderMoney.js';
export const ORDER_CANCEL_ROLES = ['order_management', 'planning', 'sales', 'finance'];
export const ROLLBACK_TO_LOGGED_DENIED = 'no permission to roll the order back to Logged; only the roles that may cancel the order may do it (order management, planning, sales, finance, management, admin)';
export const canCancelOrder = (roles) => {
    const r = Array.isArray(roles) ? roles : [];
    return r.includes('admin') || r.includes('management') || r.some(x => ORDER_CANCEL_ROLES.includes(x));
};
export const canRollbackToLogged = (roles) => canCancelOrder(roles);

// v1.0001233 (supervisor decision 2026-11-15): the state guard of Rollback to Logged. A rollback restarts the order date and the
// Technical Review SLA clock and clears the study, so it is refused (before any change) where it means nothing or would reopen a
// final state:
//  - the order is already LOGGED (a second rollback only reset the SLA clock and the dates), or it was rolled back and still waits for the
//    Order Management update (rolledBackToLogged, whatever status a later action gave it);
//  - the order is a closed blanket contract, or a call-off of a closed blanket contract (the close settlement is final, no reopen path);
//  - the order is FULFILLED (closed; no screen offers a rollback there).
// Every other status keeps its rollback (Technical Review, Negative Margin, In Hold, the procurement / production / delivery states),
// and a cancelled (REJECTED) order is reopened by the same action as before.
// Returns '' when the rollback is allowed, otherwise the refusal text (shown by the UI, answered 400 by the server).
export const ROLLBACK_TO_LOGGED_REFUSED_STATES = ['LOGGED', 'FULFILLED'];
const canonStatus = (v) => (typeof v === 'string' && v.trim()) ? v.trim().toUpperCase().replace(/[\s-]+/g, '_') : '';
export const rollbackToLoggedStateRefusal = (order, orders = []) => {
    if (!order) return '';
    const num = order.internalOrderNumber || order.customerReferenceNumber || order.id;
    const st = canonStatus(order.status);
    if (st === 'LOGGED') return `Refused: order ${num} is already in LOGGED status; a rollback to Logged would only restart its order date and Technical Review SLA clock. Nothing was changed.`;
    if (order.rolledBackToLogged && st !== 'REJECTED') return `Refused: order ${num} was already rolled back to Logged and waits for the Order Management update; it cannot be rolled back again. Nothing was changed.`;
    if (order.contractClosed) return `Refused: blanket contract ${num} is closed (the settlement is final); it cannot be rolled back to Logged. Nothing was changed.`;
    const root = blanketRootOf(order, orders || []);
    if (root && root.contractClosed) return `Refused: order ${num} is a call-off of the closed blanket contract ${root.internalOrderNumber || root.id} (the settlement is final); it cannot be rolled back to Logged. Nothing was changed.`;
    if (st === 'FULFILLED') return `Refused: order ${num} is FULFILLED (closed); a fulfilled order cannot be rolled back to Logged. Nothing was changed.`;
    return '';
};
export const canRollbackToLoggedState = (order, orders = []) => !rollbackToLoggedStateRefusal(order, orders);

// v1.0001318 (ERP-ROLLBACK-PO-LOCK-API, money): the PO lock of Rollback to Logged on the server. The Procurement screen locks the rollback
// ("POs Active - Rollback Locked", "Cancel all POs first") while a procurement part of the order has an issued PO (past AWARDED), but the
// API action and the generic edit to LOGGED still rolled the order back: the issued PO left the order lines with no cancel record and
// its supplier payment silently became supplier general wallet money. An issued PO part is a procurement part (an object part, source
// PROCUREMENT) whose status is past the pre-PO statuses: not empty, NEW, PENDING_OFFER, RFP_SENT, AWARDED or CANCELLED (a cancelled PO
// is ended with its own record), and not RUNNING_OUTSOURCING_CONTRACT without a PO number (the screen's pre-PO outsourcing status).
// A cancelled (REJECTED) order is not locked: its cancel already ended every PO (cancelled with a record, or kept as delivered and moved
// to keptSupplierPos by the reopen). Returns null when allowed, otherwise { error, errorAr } (answered 400, nothing changed).
const PRE_PO_STATUSES = ['', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'CANCELLED'];
// v1.0001319 (ERP-ITEMS-PUT-NOLOCK, round-2 note): the stock-allocation exemption below trusts allocatedFromStockOrderId only when it
// names a real stock allocation: given the order list, the named stock order exists, is not this order, and (when the entry names
// the stock part it came from) still holds that part. An entry whose link names nothing real counts as this order's own PO part.
// The link is also server-owned on every write route (server.js allocSourceSanitizeOrder), so a client cannot write it any more.
const isObjPart = (c) => c != null && typeof c === 'object' && !Array.isArray(c);
export const isRealStockAllocation = (order, c, orders) => {
    if (!isObjPart(c) || !c.allocatedFromStockOrderId) return false;
    if (!Array.isArray(orders)) return true; // no order list given: the link as stored (as on 1318)
    const so = orders.find(o => o && o.id === c.allocatedFromStockOrderId);
    if (!so || (order && so.id === order.id)) return false;
    if (c.allocatedFromStockCompId === undefined || c.allocatedFromStockCompId === null || c.allocatedFromStockCompId === '') return true;
    return (Array.isArray(so.items) ? so.items : []).some(it => it && Array.isArray(it.components) && it.components.some(sc => isObjPart(sc) && sc.id === c.allocatedFromStockCompId));
};
export const issuedPoPartsOf = (order, orders) => {
    const out = [];
    (order && Array.isArray(order.items) ? order.items : []).forEach(it => {
        (it && Array.isArray(it.components) ? it.components : []).forEach(c => {
            if (c == null || typeof c !== 'object' || Array.isArray(c)) return; // plain-value / list / null parts hold no PO
            if (String(c.source || '').trim().toUpperCase() !== 'PROCUREMENT') return;
            // v1.0001318 recheck: an in-transit stock allocation (a part taken from a stock order, which holds the PO) is not this order's
            // PO: the rollback gives it back to its stock order (as on 1317), so it does not lock the rollback. The Procurement screen
            // still locks it (documented in DEVELOPMENT.md; screens unchanged in this round).
            if (c.allocatedFromStockOrderId && isRealStockAllocation(order, c, orders)) return;
            const st = canonStatus(c.status);
            if (PRE_PO_STATUSES.includes(st)) return;
            if (st === 'RUNNING_OUTSOURCING_CONTRACT' && !c.poNumber) return;
            out.push(c);
        });
    });
    return out;
};
export const rollbackToLoggedPoRefusal = (order, orders) => {
    if (!order || canonStatus(order.status) === 'REJECTED') return null;
    const parts = issuedPoPartsOf(order, orders);
    if (!parts.length) return null;
    const num = order.internalOrderNumber || order.customerReferenceNumber || order.id;
    const n = parts.length, many = n > 1;
    const list = parts.slice(0, 3).map(c => `${c.poNumber || 'PO without number'} (${c.description || c.id || 'part'}, ${c.status})`).join(', ') + (n > 3 ? ` and ${n - 3} more` : '');
    const listAr = parts.slice(0, 3).map(c => `${c.poNumber || 'بدون رقم'}`).join('، ') + (n > 3 ? ` و${n - 3} أخرى` : '');
    return {
        error: `Refused: order ${num} has ${n} active supplier PO${many ? 's' : ''}: ${list}. A rollback to Logged would drop ${many ? 'them' : 'it'} from the order without cancelling ${many ? 'them' : 'it'} and release ${many ? 'their' : 'its'} supplier payments. Cancel each PO first with Cancel PO on its part (a PO with units received or money paid: use the PO Extension & Amendment workflow), or cancel the order, which cancels or keeps its POs. Nothing was changed.`,
        errorAr: `مرفوض: الطلب ${num} عليه أوامر شراء موردين سارية (${listAr}). الرجوع إلى حالة "مسجل" كان سيحذفها من الطلب دون إلغائها ويحرر مدفوعات المورد عليها. ألغِ كل أمر شراء أولاً (أمر عليه كميات مستلمة أو مبالغ مدفوعة: استخدم مسار تمديد وتعديل أمر الشراء)، أو ألغِ الطلب. لم يتم تغيير أي شيء.`
    };
};

// v1.0001319 (ERP-ITEMS-PUT-NOLOCK, money): the same PO lock on every route that writes an order's parts (line edit PUT
// /orders/:id/items/:itemId, line delete, the generic order save PUT /orders/:id, the remove-component and update-component actions).
// Before: a save that left out a part holding an issued supplier PO (e.g. {components: []} on a WAITING_SUPPLIERS order) answered 200,
// the PO left the order with no cancel record and the supplier payment allocated to it pointed at nothing; a rollback then answered 200
// (a two-step way round the 1318 rollback lock). Now every issued PO part of the STORED order (issuedPoPartsOf, real stock allocations
// excepted) must still be in the parts the write would store: same part id (a part without id: same PO number and description), still
// a procurement part, its PO number unchanged, its status not set back to a pre-PO status or to CANCELLED (Cancel PO does that with its
// record), and not turned into a stock allocation. Otherwise 400 in English and Arabic, nothing changed. Saves that keep the PO parts
// (other fields, added parts, removed parts without PO, a PO part removed after Cancel PO) pass. A cancelled (REJECTED) order is not
// locked (its cancel ended every PO). newItems: the order lines as the write would store them. Returns null or { error, errorAr }.
const partIdKey = (c) => (c.id !== undefined && c.id !== null && c.id !== '') ? 'id:' + String(c.id) : null;
const poPartChangeWhy = (p, c) => {
    if (String(c.source || '').trim().toUpperCase() !== 'PROCUREMENT') return { en: 'its source changed', ar: 'تغيّر مصدره' };
    if (p.poNumber && String(c.poNumber ?? '') !== String(p.poNumber)) return { en: 'its PO number changed', ar: 'تغيّر رقم أمر الشراء' };
    const st = canonStatus(c.status);
    if (PRE_PO_STATUSES.includes(st)) return { en: `its status set back to ${st || 'empty'}`, ar: 'أُعيدت حالته إلى ما قبل أمر الشراء', stale: true };
    if (!p.allocatedFromStockOrderId && c.allocatedFromStockOrderId) return { en: 'it was marked as a stock allocation', ar: 'عُلّم كتخصيص من المخزون' };
    return null;
};
export const poPartsDropRefusal = (storedOrder, newItems, orders) => {
    if (!storedOrder || canonStatus(storedOrder.status) === 'REJECTED') return null;
    const issued = issuedPoPartsOf(storedOrder, orders);
    if (!issued.length) return null;
    const sent = [];
    (Array.isArray(newItems) ? newItems : []).forEach(it => {
        if (it && typeof it === 'object' && Array.isArray(it.components)) it.components.forEach(c => { if (isObjPart(c)) sent.push(c); });
    });
    const used = new Set();
    const bad = [];
    issued.forEach(p => {
        const pk = partIdKey(p);
        const k = sent.findIndex((c, i) => !used.has(i) && (pk ? partIdKey(c) === pk
            : (!partIdKey(c) && String(c.poNumber ?? '') === String(p.poNumber ?? '') && String(c.description ?? '') === String(p.description ?? ''))));
        if (k < 0) { bad.push({ p, why: { en: 'it would be removed', ar: 'سيُحذف' } }); return; }
        used.add(k);
        const why = poPartChangeWhy(p, sent[k]);
        if (why) bad.push({ p, why });
    });
    if (!bad.length) return null;
    const num = storedOrder.internalOrderNumber || storedOrder.customerReferenceNumber || storedOrder.id;
    const n = bad.length;
    const list = bad.slice(0, 3).map(b => `${b.p.poNumber || 'PO without number'} (${b.p.description || b.p.id || 'part'}, ${b.p.status}: ${b.why.en})`).join(', ') + (n > 3 ? ` and ${n - 3} more` : '');
    const listAr = bad.slice(0, 3).map(b => `${b.p.poNumber || 'بدون رقم'} (${b.why.ar})`).join('، ') + (n > 3 ? ` و${n - 3} أخرى` : '');
    // validator 1319 nice-to-have: a status set back to before the PO is mostly a screen holding an older copy of the order (the PO was
    // issued meanwhile): tell the user to reload the order first.
    const stale = bad.some(b => b.why && b.why.stale);
    const reloadEn = stale ? ' If your screen shows an older copy of this order (the PO was issued after you opened it), reload the order and make your change again.' : '';
    const reloadAr = stale ? ' إذا كانت الشاشة تعرض نسخة أقدم من هذا الطلب (صدر أمر الشراء بعد فتحها)، أعد تحميل الطلب ثم أعد التعديل.' : '';
    return {
        error: `Refused: order ${num} has ${n > 1 ? n + ' parts' : 'a part'} with an active supplier PO that this change would drop or replace: ${list}. A part with an issued PO leaves the order only through Cancel PO on that part (a PO with units received or money paid: use the PO Extension & Amendment workflow), or by cancelling the order.${reloadEn} Nothing was changed.`,
        errorAr: `مرفوض: الطلب ${num} به مكونات عليها أوامر شراء موردين سارية سيحذفها هذا التعديل أو يستبدلها: ${listAr}. لا يخرج مكوّن عليه أمر شراء صادر من الطلب إلا بإلغاء أمر الشراء من المكوّن نفسه (أمر عليه كميات مستلمة أو مبالغ مدفوعة: استخدم مسار تمديد وتعديل أمر الشراء)، أو بإلغاء الطلب.${reloadAr} لم يتم تغيير أي شيء.`
    };
};
