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
export const issuedPoPartsOf = (order) => {
    const out = [];
    (order && Array.isArray(order.items) ? order.items : []).forEach(it => {
        (it && Array.isArray(it.components) ? it.components : []).forEach(c => {
            if (c == null || typeof c !== 'object' || Array.isArray(c)) return; // plain-value / list / null parts hold no PO
            if (String(c.source || '').trim().toUpperCase() !== 'PROCUREMENT') return;
            // v1.0001318 recheck: an in-transit stock allocation (a part taken from a stock order, which holds the PO) is not this order's
            // PO: the rollback gives it back to its stock order (as on 1317), so it does not lock the rollback. The Procurement screen
            // still locks it (documented in DEVELOPMENT.md; screens unchanged in this round).
            if (c.allocatedFromStockOrderId) return;
            const st = canonStatus(c.status);
            if (PRE_PO_STATUSES.includes(st)) return;
            if (st === 'RUNNING_OUTSOURCING_CONTRACT' && !c.poNumber) return;
            out.push(c);
        });
    });
    return out;
};
export const rollbackToLoggedPoRefusal = (order) => {
    if (!order || canonStatus(order.status) === 'REJECTED') return null;
    const parts = issuedPoPartsOf(order);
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
