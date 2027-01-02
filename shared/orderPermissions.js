import { pairLooseParts } from './loosePairs.js'; // t251
import { keepReleasedNumber } from './releasedNumber.js';
import { freeToTake } from './usedUnits.js'; // t209
import { OWNED_FIELDS, applyOwned, dropOwned } from './callerMarks.js';
// Shared order permission rule used by both client and server (v1.0001227, supervisor ruling 2026-11-11).
// Rolling an order back to LOGGED (Rollback to Logged; reopen of a cancelled order) is allowed only for the roles that
// may cancel the order: the reject-order roles below, plus admin and management (who may do every gated order action).
import { blanketRootOf } from './orderMoney.js';
import { boughtStatus } from './buyingGate.js';
import { statusForChecks, orderHoldNote } from './orderHoldRules.js'; // t99b
import { isSupplierPoPartAP } from './arap.js'; // v1.0001334 round 4 (C-NEW-2): the consumed PO part test is the AP's own test
import { isTakenFromStockEntry, isOlderUsedUpShape, isOlderUsedUpStockPart, ownRowAllocIndex, partStatusAP } from './allocHeld.js'; // v1.0001334 round 4 (C-NEW-2): the PO lot of a released part
import { linkedTotal } from './heldUnits.js'; // t129
import { isOnTheWayPart } from './deadStockBase.js';
import { deliveredUnits } from './deliveredUnits.js';
import { isDeadLink } from './deadLink.js';
import { unprotectedOwedPartsOf, statusLabel } from './unprotectedOwed.js'; // t196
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
// Every other status keeps its rollback (Technical Review, Negative Margin, the procurement / production / delivery states; an order in
// hold is judged by its status before the hold, t99b),
// and a cancelled (REJECTED) order is reopened by the same action as before.
// Returns '' when the rollback is allowed, otherwise the refusal text (shown by the UI, answered 400 by the server).
export const ROLLBACK_TO_LOGGED_REFUSED_STATES = ['LOGGED', 'FULFILLED'];
export const canonStatus = (v) => (typeof v === 'string' && v.trim()) ? v.trim().toUpperCase().replace(/[\s-]+/g, '_') : '';
export const rollbackToLoggedStateRefusal = (order, orders = []) => {
    if (!order) return '';
    const num = order.internalOrderNumber || order.customerReferenceNumber || order.id;
    const st = canonStatus(statusForChecks(order));
    if (st === 'LOGGED') return `Refused: order ${num} is already in LOGGED status; a rollback to Logged would only restart its order date and Technical Review SLA clock. Nothing was changed.${orderHoldNote(order)}`;
    if (st === 'REJECTED' && orderHoldNote(order)) return `Refused: order ${num} was cancelled (REJECTED) before it was put on hold; release the hold first, then reopen it. Nothing was changed.`;
    if (order.rolledBackToLogged && st !== 'REJECTED') return `Refused: order ${num} was already rolled back to Logged and waits for the Order Management update; it cannot be rolled back again. Nothing was changed.`;
    if (order.contractClosed) return `Refused: blanket contract ${num} is closed (the settlement is final); it cannot be rolled back to Logged. Nothing was changed.`;
    const root = blanketRootOf(order, orders || []);
    if (root && root.contractClosed) return `Refused: order ${num} is a call-off of the closed blanket contract ${root.internalOrderNumber || root.id} (the settlement is final); it cannot be rolled back to Logged. Nothing was changed.`;
    if (st === 'FULFILLED') return `Refused: order ${num} is FULFILLED (closed); a fulfilled order cannot be rolled back to Logged. Nothing was changed.${orderHoldNote(order)}`;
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
    if (isDeadLink(c, orders, order)) return false; // t179
    const so = orders.find(o => o && o.id === c.allocatedFromStockOrderId);
    if (!so || (order && so.id === order.id)) return false;
    if (c.allocatedFromStockCompId === undefined || c.allocatedFromStockCompId === null || c.allocatedFromStockCompId === '') return true;
    return (Array.isArray(so.items) ? so.items : []).some(it => it && Array.isArray(it.components) && it.components.some(sc => isObjPart(sc) && sc.id === c.allocatedFromStockCompId));
};
// t173 (money): a bought part with no status whose units arrived is still owed to its supplier; the rollback lock and the line quantity
// change (server.js alterLineQtyPlan) hold it like an ORDERED one. issuedPoPartsOf itself does not list it (other steps read it).
export const isDeliveredNoStatusPart = (order, c, orders) => isObjPart(c) && !canonStatus(c.status) &&
    String(c.source || '').trim().toUpperCase() === 'PROCUREMENT' && deliveredUnits(c) > 0 && !isRealStockAllocation(order, c, orders);
const poPartsOf = (order, orders, withDeliveredNoStatus) => {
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
            if (withDeliveredNoStatus && isDeliveredNoStatusPart(order, c, orders)) { out.push(c); return; }
            // v1.0001341 round 3 (ERP-1341-R3, money, older data): an older used-up stock part (shared/allocHeld.js isOlderUsedUpStockPart:
            // NEW / PENDING_OFFER with quantity 0 as v1.0001340 left it, used units recorded) is the delivered DEPLETED part it is, so it
            // locks like one (before, a rollback of its stock order to Logged dropped it and released its supplier payment)
            if (PRE_PO_STATUSES.includes(st) && !(Array.isArray(orders) && isOlderUsedUpShape(order, c) && isOlderUsedUpStockPart(ownRowAllocIndex(orders), order, c))) return;
            if (st === 'RUNNING_OUTSOURCING_CONTRACT' && !c.poNumber) return;
            out.push(c);
        });
    });
    return out;
};
export const issuedPoPartsOf = (order, orders) => poPartsOf(order, orders, false);
// v1.0001334 round 3 (C-NEW, money): a part bought on a supplier PO that production used up has source CONSUMED and keeps its PO number;
// the AP, the supplier ledger and statement still count it as owed (shared/arap.js isSupplierPoPartAP: CONSUMED with a PO number, not
// CANCELLED / NEW / PENDING_OFFER / RFP_SENT / AWARDED). issuedPoPartsOf counts only source PROCUREMENT (its quantity rules depend on
// that and stay as they are), so such a part was not protected: remove-component, line delete, order save or line edit without it, and
// set-production-type / rollback to Logged (which clear the parts) answered 200, the part was gone and its payable with it (fb3710 made-up
// data: ORD-B1 PO-B1-1 4 x 250 unpaid, 2 consumed, 2 released: Alpha Parts payable 1,482 -> 342, the supplier ledger row gone). This
// lists those parts for the 'it would be removed' check ONLY (poPartsDropRefusal), set-production-type and the rollback lock. A real
// stock allocation is excepted as in issuedPoPartsOf (Remove gives its units back to the stock order, which keeps the PO). An own-stock
// part consumed by production has no PO number and stays removable as before.
const NOT_OWED_STATUSES = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
// v1.0001334 round 4 (validator edge case): the test is now exactly the AP's (shared/arap.js isSupplierPoPartAP and its status filter):
// source 'CONSUMED' as stored, any PO number, status not one of the five as stored. Before, the guard ignored case and trimmed spaces
// while the AP did not, so a PO number of spaces or a lower-case 'cancelled' status counted as owed in the AP but was not protected
// (and a lower-case 'consumed' part, which the AP does not count, was locked).
export const isOwedConsumedPoPart = (c) => isObjPart(c) && c.source === 'CONSUMED' && isSupplierPoPartAP(c) && !NOT_OWED_STATUSES.includes(c.status);
export const consumedPoPartsOf = (order, orders) => {
    const out = [];
    (order && Array.isArray(order.items) ? order.items : []).forEach(it => {
        (it && Array.isArray(it.components) ? it.components : []).forEach(c => {
            if (!isOwedConsumedPoPart(c)) return;
            if (c.allocatedFromStockOrderId && isRealStockAllocation(order, c, orders)) return;
            out.push(c);
        });
    });
    return out;
};
export const rollbackToLoggedPoRefusal = (order, orders) => {
    if (!order || canonStatus(order.status) === 'REJECTED') return null;
    const held = [...poPartsOf(order, orders, true), ...consumedPoPartsOf(order, orders)]; // v1.0001334 round 3 (C-NEW): + consumed PO parts
    const unprotected = unprotectedOwedPartsOf(order, orders); // t196
    // A part can be in both lists (same object): it counts once.
    const parts = unprotected.length ? [...new Set([...held, ...unprotected])] : held;
    if (!parts.length) return null;
    const num = order.internalOrderNumber || order.customerReferenceNumber || order.id;
    const n = parts.length, many = n > 1;
    const list = parts.slice(0, 3).map(c => `${c.poNumber || 'PO without number'} (${c.description || c.id || 'part'}, ${isDeliveredNoStatusPart(order, c, orders) ? 'no status' : unprotected.length ? statusLabel(c.status) : c.status})`).join(', ') + (n > 3 ? ` and ${n - 3} more` : '');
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
    // ERP-3007-RELOAD-HINT: a status set back to a pre-PO status (a stale copy) is named first, so the refusal says to reload the order
    // (the same parts are refused as before; only the reason named changes).
    const st = canonStatus(c.status);
    if (PRE_PO_STATUSES.includes(st)) return { en: `its status set back to ${st || 'empty'}`, ar: 'أُعيدت حالته إلى ما قبل أمر الشراء', stale: true };
    if (p.poNumber && String(c.poNumber ?? '') !== String(p.poNumber)) return { en: 'its PO number changed', ar: 'تغيّر رقم أمر الشراء' };
    // Round 1326 (ERP-PART-RECEIVED-CLIENT (2)): its PO group (sendPoId) is server-owned too (issue PO sets it; PO Extension & Amendment,
    // Cancel PO and Remove work on it). Before: a line edit or save moving the part to another group (or clearing it) answered 200.
    if (p.sendPoId !== undefined && p.sendPoId !== null && p.sendPoId !== '' && String(c.sendPoId ?? '') !== String(p.sendPoId)) return { en: 'its PO group changed', ar: 'تغيّرت مجموعة أمر الشراء' };
    if (!p.allocatedFromStockOrderId && c.allocatedFromStockOrderId) return { en: 'it was marked as a stock allocation', ar: 'عُلّم كتخصيص من المخزون' };
    return null;
};
// v1.0001334 round 4 (C-NEW-2, money): the same fields of a consumed PO part (consumedPoPartsOf: bought on a supplier PO, used up by
// production, still owed in the AP, the supplier ledger and statement) stay as stored. Source and PO number are compared exactly as
// stored (the AP reads them so: a part sent back as 'consumed' or with another PO number text would leave the AP); a status may move
// forward but not back to empty, NEW, PENDING_OFFER, RFP_SENT, AWARDED or CANCELLED (a status sent back unchanged always passes, also an
// older record without a status). Description, notes, dates and other fields stay editable.
const consumedPartChangeWhy = (p, c) => {
    if (String(c.source ?? '') !== String(p.source ?? '')) return { en: 'its source changed', ar: 'تغيّر مصدره', stale: true };
    if (String(c.poNumber ?? '') !== String(p.poNumber ?? '')) return { en: 'its PO number changed', ar: 'تغيّر رقم أمر الشراء' };
    if (p.sendPoId !== undefined && p.sendPoId !== null && p.sendPoId !== '' && String(c.sendPoId ?? '') !== String(p.sendPoId)) return { en: 'its PO group changed', ar: 'تغيّرت مجموعة أمر الشراء' };
    const st = canonStatus(c.status);
    if (String(c.status ?? '') !== String(p.status ?? '') && PRE_PO_STATUSES.includes(st)) return { en: `its status set back to ${st || 'empty'}`, ar: 'أُعيدت حالته إلى ما قبل أمر الشراء', stale: true };
    if (!p.allocatedFromStockOrderId && c.allocatedFromStockOrderId) return { en: 'it was marked as a stock allocation', ar: 'عُلّم كتخصيص من المخزون' };
    return null;
};
// validator 1319 round 3 (must-fix): older order data can hold one part id twice in a line, e.g. [P AWARDED, Q, P ORDERED on SPO-PD]
// (no stock link) or the shape the old copy hole left [XL AWARDED linked, PL, XL ORDERED on the stock PO]. Matching each issued PO part to
// the FIRST request part of its id paired the PO part with the copy without a PO, so an unchanged save, a line rename or update-component
// on another part answered 400 "its PO number changed" (1318 answered 200). Now each issued PO part is matched to the request parts in
// this order: (1) same id and the same (non-empty) PO number, same line first; (2) same id at the same place (same line, same n-th copy
// of that id in the line); (3) any other part of that id (a part holding a PO number first). A part without an id: same PO number and
// description. An unchanged save of such data passes; a write that drops the PO copy or changes its PO number is still refused. When the
// refused part's id is held more than once in the stored order, the text also names the way out (remove-component on that part).
const partPlaces = (items) => { // part object -> { lk: line key, n: n-th copy of its id in that line }
    const m = new Map();
    (Array.isArray(items) ? items : []).forEach((it, li) => {
        if (!it || typeof it !== 'object' || !Array.isArray(it.components)) return;
        const lk = (it.id !== undefined && it.id !== null && it.id !== '') ? 'line:' + String(it.id) : 'pos:' + li;
        const cnt = new Map();
        it.components.forEach(c => {
            if (!isObjPart(c)) return;
            const k = partIdKey(c) || '';
            const n = cnt.get(k) || 0; cnt.set(k, n + 1);
            m.set(c, { lk, n });
        });
    });
    return m;
};
// v1.0001320 (ERP-UPDATECOMP-COSTQTY): the matching below is shared by poPartsDropRefusal and poPartTermsRefusal (one pairing rule).
// v1.0001334 round 3 (C-NEW): opts.withConsumed (poPartsDropRefusal; round 4 also poPartTermsRefusal) also pairs the consumed PO parts (consumedPoPartsOf), AFTER every
// issued PO part has been paired and from the request parts left over, so the pairing of the issued parts is exactly as before.
const matchIssuedPoParts = (storedOrder, newItems, orders, opts = {}) => {
    if (!storedOrder || canonStatus(storedOrder.status) === 'REJECTED') return null;
    const issued = issuedPoPartsOf(storedOrder, orders);
    const consumed = opts.withConsumed ? consumedPoPartsOf(storedOrder, orders).filter(c => !issued.includes(c)) : [];
    if (!issued.length && !consumed.length) return null;
    const sent = [];
    (Array.isArray(newItems) ? newItems : []).forEach(it => {
        if (it && typeof it === 'object' && Array.isArray(it.components)) it.components.forEach(c => { if (isObjPart(c)) sent.push(c); });
    });
    const storedPl = partPlaces(storedOrder.items), sentPl = partPlaces(newItems);
    const storedIdCount = new Map();
    storedPl.forEach((_, c) => { const k = partIdKey(c); if (k) storedIdCount.set(k, (storedIdCount.get(k) || 0) + 1); });
    const sentIdCount = new Map();
    sent.forEach(c => { const k = partIdKey(c); if (k) sentIdCount.set(k, (sentIdCount.get(k) || 0) + 1); });
    const samePo = (p, c) => String(c.poNumber ?? '') === String(p.poNumber ?? '');
    const used = new Set();
    const match = new Map(); // issued part -> index in sent
    const sameId = (p, c) => { const pk = partIdKey(p); return !!pk && partIdKey(c) === pk; };
    const hasPo = (p) => String(p.poNumber ?? '') !== '';
    const pairAll = (list) => {
        const pass = (test) => list.forEach(p => {
            if (match.has(p)) return;
            const k = sent.findIndex((c, i) => !used.has(i) && test(p, c));
            if (k >= 0) { used.add(k); match.set(p, k); }
        });
        // (1) same id and same PO number: same line first, then any line
        pass((p, c) => sameId(p, c) && hasPo(p) && samePo(p, c) && (sentPl.get(c) || {}).lk === (storedPl.get(p) || {}).lk);
        pass((p, c) => sameId(p, c) && hasPo(p) && samePo(p, c));
        // (2) same id at the same place; (3) any other part of that id, a part holding a PO number first
        pass((p, c) => { const a = sentPl.get(c), b = storedPl.get(p); return sameId(p, c) && !!a && !!b && a.lk === b.lk && a.n === b.n; });
        pass((p, c) => sameId(p, c) && String(c.poNumber ?? '') !== '');
        pass((p, c) => sameId(p, c));
    };
    // t251: a part without an id: same PO number and description, the most alike first, and every stored part without an id takes part, also
    // one this check does not ask about (taken from stock, no status), so that it is not taken for the bought part beside it
    const loose = (list, pl) => list.filter(c => !partIdKey(c)).map(c => ({ part: c, line: (pl.get(c) || {}).lk, place: (pl.get(c) || {}).n }));
    const sentAt = sent.map((c, i) => i).filter(i => !partIdKey(sent[i]));
    pairLooseParts(loose([...storedPl.keys()], storedPl), loose(sent, sentPl), [...issued, ...consumed].filter(p => !partIdKey(p)))
        .forEach((k, p) => { if (issued.includes(p) || consumed.includes(p)) { used.add(sentAt[k]); match.set(p, sentAt[k]); } });
    pairAll(issued);
    pairAll(consumed);
    return { issued, consumed, sent, match, storedIdCount, sentIdCount, hasPo };
};
export const poPartsDropRefusal = (storedOrder, newItems, orders) => {
    const m = matchIssuedPoParts(storedOrder, newItems, orders, { withConsumed: true });
    if (!m) return null;
    const { issued, consumed, sent, match, storedIdCount, sentIdCount, hasPo } = m;
    const bad = [];
    issued.forEach(p => {
        const removed = { en: 'it would be removed', ar: 'سيُحذف' };
        if (!match.has(p)) { bad.push({ p, why: removed }); return; }
        const c = sent[match.get(p)];
        const why = poPartChangeWhy(p, c);
        if (!why) return;
        // a copy of the id without a PO number took the place of the PO copy while the request holds fewer copies of the id than stored:
        // the PO copy was left out
        const pk = partIdKey(p);
        if (pk && hasPo(p) && !hasPo(c) && (sentIdCount.get(pk) || 0) < (storedIdCount.get(pk) || 0)) { bad.push({ p, why: removed }); return; }
        bad.push({ p, why });
    });
    // v1.0001334 round 3 (C-NEW): a consumed PO part is checked for the 'it would be removed' case only (left out, or its PO copy replaced
    // by a copy without a PO while the request holds fewer copies of its id); its other fields follow the existing rules of each route
    // v1.0001334 round 4 (C-NEW-2): and, like an issued PO part (poPartChangeWhy), its PO number, PO group, status, source and stock link
    // stay as stored (consumedPartChangeWhy). Before, update-component / order save / line edit with {poNumber: ''}, {status: 'CANCELLED'}
    // or {source: 'STOCK'} answered 200 and the part left the AP (Beta Metals 855 -> 171).
    consumed.forEach(p => {
        const removed = { en: 'it would be removed', ar: 'سيُحذف' };
        if (!match.has(p)) { bad.push({ p, why: removed }); return; }
        const c = sent[match.get(p)];
        const why = consumedPartChangeWhy(p, c);
        if (!why) return;
        const pk = partIdKey(p);
        if (pk && hasPo(p) && !hasPo(c) && (sentIdCount.get(pk) || 0) < (storedIdCount.get(pk) || 0)) { bad.push({ p, why: removed }); return; }
        bad.push({ p, why });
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
    // validator 1319 round 3: older data holding the id twice: name the way out that works (remove-component on that part)
    const dupIds = [...new Set(bad.map(b => partIdKey(b.p)).filter(k => k && (storedIdCount.get(k) || 0) > 1).map(k => k.slice(3)))];
    const dupEn = dupIds.length ? ` This order holds part ${dupIds.slice(0, 3).join(', ')} more than once (older data). To take out the extra copy, use Remove on that part (remove-component with its id): it removes the copy that holds no issued PO of this order, gives back any stock that copy took and keeps this order's PO part.` : '';
    const dupAr = dupIds.length ? ` يحتوي هذا الطلب على المكوّن ${dupIds.slice(0, 3).join('، ')} أكثر من مرة (بيانات قديمة). لإخراج النسخة الزائدة استخدم "حذف" على هذا المكوّن (remove-component برقمه): فهو يحذف النسخة التي لا تحمل أمر شراء صادراً لهذا الطلب ويعيد أي مخزون أخذته ويُبقي مكوّن أمر الشراء الخاص بهذا الطلب.` : '';
    return {
        error: `Refused: order ${num} has ${n > 1 ? n + ' parts' : 'a part'} with an active supplier PO that this change would drop or replace: ${list}. A part with an issued PO leaves the order only through Cancel PO on that part (a PO with units received or money paid: use the PO Extension & Amendment workflow), or by cancelling the order.${dupEn}${reloadEn} Nothing was changed.`,
        errorAr: `مرفوض: الطلب ${num} به مكونات عليها أوامر شراء موردين سارية سيحذفها هذا التعديل أو يستبدلها: ${listAr}. لا يخرج مكوّن عليه أمر شراء صادر من الطلب إلا بإلغاء أمر الشراء من المكوّن نفسه (أمر عليه كميات مستلمة أو مبالغ مدفوعة: استخدم مسار تمديد وتعديل أمر الشراء)، أو بإلغاء الطلب.${dupAr}${reloadAr} لم يتم تغيير أي شيء.`
    };
};

// Round 1324 (ERP-IDLESS-PO-PART, money): an issued PO part stored WITHOUT an id (or with an empty id: older, restored or hand-made data;
// every app route gives a part an id before its PO) was not protected by the TRADING mirror lock and keepIssuedPoQty, which matched by id
// only: a line edit {quantity: 5} moved such a PO part 2 -> 5, an unchanged save of a line 3 / PO part 2 moved it to 3. This pairs each
// such stored part with the part of newItems that stands for it, from stored values only: (1) the pairing of matchIssuedPoParts (a part
// without id with the same PO number and description); (2) a part without id at the same place (same line, same n-th part without id)
// with the same PO number; (3) any other unused part without id with the same PO number. Returns Map(part of newItems -> stored part).
export const idlessIssuedPoPairs = (storedOrder, newItems, orders) => {
    const out = new Map();
    const m = matchIssuedPoParts(storedOrder, newItems, orders);
    if (!m) return out;
    const { issued, sent, match } = m;
    const idl = issued.filter(p => !partIdKey(p));
    if (!idl.length) return out;
    const used = new Set(), done = new Set();
    const take = (p, c) => { out.set(c, p); used.add(c); done.add(p); };
    idl.forEach(p => { if (match.has(p)) { const c = sent[match.get(p)]; if (!partIdKey(c)) take(p, c); } });
    const storedPl = partPlaces(storedOrder.items), sentPl = partPlaces(newItems);
    const samePo = (p, c) => String(c.poNumber ?? '') === String(p.poNumber ?? '');
    idl.forEach(p => { if (done.has(p)) return; const b = storedPl.get(p); const c = sent.find(x => !used.has(x) && !partIdKey(x) && samePo(p, x) && b && sentPl.get(x) && sentPl.get(x).lk === b.lk && sentPl.get(x).n === b.n); if (c) take(p, c); });
    idl.forEach(p => { if (done.has(p)) return; const c = sent.find(x => !used.has(x) && !partIdKey(x) && samePo(p, x)); if (c) take(p, c); });
    return out;
};

// Round 1324 (ERP-IDLESS-PO-PART, money / stock): the mirror and PO-lock exemption fields are server-owned on the generic routes. Before:
// update-component {updates: {isExtension: true, allocatedQty: 1}}, a line edit {allocatedQty: 3}, an order save, add-component, a line add
// or a new order stored them as sent; since round 3 the locks read stored values, so a stored made-up exemption switched the TRADING mirror
// lock off (a later line edit {quantity: 5} answered 200, line 5 with its PO part still 2), and a stock order save with allocatedQty 0 /
// originalQuantity 99 turned a stock part of 10 with 3 allocated into 99 free units. Only server actions write them (allocate-stock-component
// and the allocation reconcile: allocatedQty / originalQuantity; amend-po-extension: isExtension / splitFromExtensionPo). For a write of the
// order lines newItems, every line and part that stands for a stored one gets these fields exactly as stored (also when the request
// changes or drops them); a new line or part, and a COPY of a stored id, gets none. storedItems [] (new order, line add) strips them all.
// Round 1324 round 2 (validator must-fix): the pairing is worked out for the whole request first and each stored line / part goes to ONE
// sent entry only. Before, the request was walked in order, so a copy of a part id placed EARLIER (a new first line of a stock order with
// a copy of the stock part, a copy on an earlier line, a copy before the real part on its line, also on the line edit route) took the
// stored allocatedQty / originalQuantity / isExtension / splitFromExtensionPo and the real part lost them (stock part over-allocated
// 13 of 10, the trade cap then dropped the real 7-unit leftover). Pairing: (1) lines: each stored line with an id to the sent line of that
// id that repeats most of its stored fields (ties: the one at the stored place, then the first); a sent line without id to the stored
// line without id at the same place; (2) parts inside their own paired line: each stored part to the sent part of the same id (a part
// without id: among the parts without id) that repeats most of its stored fields (ties: same place, then the first); (3) a stored part with
// an id not found in its own line (a part moved to another line): the best such sent part not yet paired, on any line. Every sent entry
// not paired (a duplicate, a copy in the wrong line, a new one) gets none of the five fields. Mutates newItems.
// v1.0001334 (ERP-MFG-RELEASE-PO-AP-DROP): poReleasedQty (units of a supplier PO part released to free stock after production, still owed
// to the supplier; written only by register-manufacturing with confirmRelease) is server-owned the same way: a client write keeps the
// stored value, a new part or a copy gets none, add-component / update-component / the line edit drop a sent one.
// t175: the list and the rule are in callerMarks.js; the marks of a cancel / PO revert are server-owned like keptNoPo
export const EXEMPT_FLAG_FIELDS = [...new Set([...OWNED_FIELDS, 'splitFromExtensionPo', 'poReleasedQty',
    'issuedPoNumber', 'issuedToId', 'issuedToName'])]; // t157 (money): the record of a PO that names no supplier (shared/issuedPo.js)
export const dropOwnedPartFields = (values, stored = null) => { dropOwned(values, stored); EXEMPT_FLAG_FIELDS.forEach(f => { delete values[f]; }); };
const ownPF = (o, f) => Object.prototype.hasOwnProperty.call(o, f);
// t171: when several stored lines hold one line id, step (2) looks inside all the lines of that id together.
// The pairing of the sent lines / parts to the stored ones described above; skip: the fields the score leaves out. Returns
// { sentLines, lineOf: Map(sent line -> stored line), partOf: Map(sent part -> stored part), entries }.
const pairSentToStored = (storedItems, newItems, skip) => {
    const sItems = Array.isArray(storedItems) ? storedItems : [];
    const own = ownPF;
    // an id without a text form goes by its JSON
    const idText = (key, it) => {
        try { return key(it); } catch { /* no text form */ }
        try { return '\u0000' + JSON.stringify(it.id); } catch { return '\u0000'; }
    };
    const lineKey = (it) => idText((l) => (l.id !== undefined && l.id !== null && l.id !== '') ? String(l.id) : null, it);
    const partKey = (c) => idText(partIdKey, c);
    const sameJ = (a, b) => {
        if (a === b) return true;
        if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
        try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
    };
    // how many stored fields (other than the five and the parts) the sent entry repeats
    const score = (s, x) => Object.keys(s).reduce((n, f) => n + ((f !== 'components' && !skip.includes(f) && own(x, f) && sameJ(s[f], x[f])) ? 1 : 0), 0);
    const entries = (arr) => (Array.isArray(arr) ? arr : []).map((x, i) => ({ x, i })).filter(e => isObjPart(e.x));
    // v1.0001338 (ERP-1338-MINOR (f)): when one id is held by several stored entries, the pairs are made best first over ALL of them (most
    // repeated fields, then the stored place, then the stored order, then the sent order), not stored entry by stored entry: before, the
    // first stored entry of the id took the sent entry that best matched it even when that sent entry was the exact copy of a LATER stored
    // entry (older data ORD-N4 holding line id iu twice, the first line deleted: the remaining line, with 2 made units, was paired to the
    // deleted one, so the line delete was refused and an order save dropping the first line gave the other one its counts). With one
    // stored entry per id (every normal order) the pairs are exactly as before.
    // Entries that name their line (parts of several lines put together): between equally good pairs an exact copy goes first, then
    // the pair whose two lines are paired, and only then the place. Two such entries are two stored parts, whatever they hold.
    const isCopy = (s, x) => Object.keys(s).length === Object.keys(x).length && Object.keys(s).every(f => own(x, f) && sameJ(s[f], x[f]));
    const near = (se, xe) => se.line ? (isCopy(se.x, xe.x) ? 4 : 0) + (lineOf.get(xe.line) === se.line ? 2 : 0) : 0;
    const pickAll = (sList, candsOf, used, onPair, rank = () => 0) => {
        const all = [];
        sList.forEach((se, so) => candsOf(se.x).forEach((xe) => {
            if (!used.has(xe.x)) all.push({ r: rank(se.x, xe.x), s: se.x, slot: se.line ? se : se.x, x: xe.x, v: score(se.x, xe.x) * 8 + near(se, xe) + (xe.i === se.i ? 1 : 0), so, xi: xe.i });
        }));
        all.sort((a, b) => (b.r - a.r) || (b.v - a.v) || (a.so - b.so) || (a.xi - b.xi));
        const done = new Set();
        all.forEach(p => { if (done.has(p.slot) || used.has(p.x)) return; done.add(p.slot); used.add(p.x); onPair(p.x, p.s); });
    };
    const sentLines = entries(newItems);
    const lineOf = new Map(), pairedLines = new Set(), usedSentLines = new Set();
    pickAll(entries(sItems).filter(e => lineKey(e.x) !== null), (sl) => sentLines.filter(e => lineKey(e.x) === lineKey(sl)), usedSentLines, (x, sl) => { pairedLines.add(sl); lineOf.set(x, sl); });
    sentLines.forEach(({ x, i }) => {
        if (lineKey(x) !== null || lineOf.has(x)) return;
        const sl = sItems[i];
        if (isObjPart(sl) && lineKey(sl) === null && !pairedLines.has(sl)) { pairedLines.add(sl); lineOf.set(x, sl); }
    });
    const partOf = new Map(), usedSentParts = new Set(), pairedParts = new Set();
    const pair = (x, sp) => { usedSentParts.add(x); pairedParts.add(sp); partOf.set(x, sp); };
    const allSent = sentLines.flatMap(e => entries(e.x.components));
    const claimed = new Set(allSent.map(e => partKey(e.x)).filter(Boolean));
    // A description that is missing, null (as for ids) or '' is the same one.
    const descOf = (c) => holdsValue(c.description) ? c.description : '';
    // Above 0, the two are the same awarded part and pair ahead of any other choice.
    const awardedRank = (sp, x) => {
        if (canonStatus(sp.status) !== 'AWARDED' || !sameJ(descOf(sp), descOf(x))) return 0;
        if (canonStatus(x.status) === 'AWARDED') return 2;
        return !partKey(x) && !holdsValue(x.status) ? 1 : 0;
    };
    const pairParts = (stored, cands) =>
        pickAll(stored, (sp) => {
            const k = partKey(sp);
            return cands.filter((e) => {
                if (!k) return !partKey(e.x);
                if (partKey(e.x)) return partKey(e.x) === k;
                return !claimed.has(k) && awardedRank(sp, e.x) > 0;
            });
        }, usedSentParts, pair, awardedRank);
    const linesOfKey = (lines, key) => lines.filter(e => lineKey(e.x) === key);
    const partsOfLines = (lines) => lines.flatMap(({ x: line }) => entries(line.components).map(e => ({ ...e, line })));
    const sharedDone = new Set();
    lineOf.forEach((sl, xl) => {
        const key = lineKey(sl);
        if (sharedDone.has(key)) return;
        const twins = key === null ? [] : linesOfKey(entries(sItems), key);
        if (twins.length < 2) { pairParts(entries(sl.components), entries(xl.components)); return; }
        sharedDone.add(key);
        pairParts(partsOfLines(twins), partsOfLines(linesOfKey(sentLines, key)));
    });
    const leftStored = sItems.flatMap(sl => entries(isObjPart(sl) ? sl.components : null)).filter(({ x: sp }) => partKey(sp) && !pairedParts.has(sp)).map(({ x }) => ({ x, i: -1 }));
    pickAll(leftStored, (sp) => allSent.filter(e => partKey(e.x) === partKey(sp)), usedSentParts, pair, awardedRank);
    return { sentLines, lineOf, partOf, entries };
};
export const exemptFlagsKeepStored = (storedItems, newItems) => {
    if (!Array.isArray(newItems)) return;
    const setFrom = (x, s) => { applyOwned(x, s); EXEMPT_FLAG_FIELDS.forEach(f => { if (s && ownPF(s, f)) x[f] = s[f]; else delete x[f]; }); };
    const { sentLines, lineOf, partOf, entries } = pairSentToStored(storedItems, newItems, EXEMPT_FLAG_FIELDS);
    sentLines.forEach(({ x }) => {
        setFrom(x, lineOf.get(x) || null);
        entries(x.components).forEach(e => setFrom(e.x, partOf.get(e.x) || null));
    });
};
// Round 1325 round 3 (validator 2 must-fix, money): a part's supplier PO number and PO group are SERVER-owned: only the server's own
// flows set them (issue PO, extension PO, receive, the stock allocation, forStock). Before: a client line add put a copy (same part id)
// of 50 with a made-up PO number FAKE-H1 on a stock order whose real part of 10 had no PO yet; that copy then counted as the PO holder
// and gave the stock part its base, so an allocation of 13 linked 13 of 10. Now, on every generic client write (create, line add, save
// of the order or of a line, add-component), a sent part paired (the pairing above) to a stored part that holds a PO number keeps what
// the client sent (the existing refusals judge a cleared or changed PO number); every other sent part (a new part, a copy, a stored
// part without a PO number) takes the PO number and PO group of its stored part, that is none: a client-sent value is dropped. So a
// PO number stored on a part is always one the server stored or issued. Mutates newItems; returns how many parts lost a sent value.
export const PO_OWNED_FIELDS = ['poNumber', 'sendPoId'];
export const poFieldsKeepStored = (storedItems, newItems) => {
    if (!Array.isArray(newItems)) return 0;
    const { sentLines, partOf, entries } = pairSentToStored(storedItems, newItems, [...EXEMPT_FLAG_FIELDS, ...PO_OWNED_FIELDS]);
    let n = 0;
    sentLines.forEach(({ x }) => entries(x.components).forEach(({ x: p }) => {
        const sp = partOf.get(p) || null;
        keepReleasedNumber(sp, p); // Part History: a save that does not name the released number keeps the stored one
        // Round 1326 (ERP-PART-RECEIVED-CLIENT (2)): a stored PO part sent back WITHOUT its PO group (the key left out) keeps its stored
        // group (before, the write stored the part without it); a changed or cleared group is refused by poPartsDropRefusal.
        if (sp && stockCopyHoldsPo(sp)) { if (ownPF(sp, 'sendPoId') && !ownPF(p, 'sendPoId')) p.sendPoId = sp.sendPoId; return; }
        let lost = false;
        PO_OWNED_FIELDS.forEach(f => { if (sp && ownPF(sp, f)) { if (p[f] !== sp[f]) lost = true; p[f] = sp[f]; } else if (ownPF(p, f)) { if (p[f] !== undefined && p[f] !== null && p[f] !== '') lost = true; delete p[f]; } });
        if (lost) n++;
    }));
    return n;
};
// Round 1326 (ERP-PART-RECEIVED-CLIENT (1)): on the line routes (line add, line edit) a part the request ADDS (a new part, or a copy of a
// stored part id that the pairing above does not pair to a stored part) gets no client-sent received quantity or status: the server sets
// them (status NEW / PENDING_OFFER / RESERVED by the order processing; receivedQty only by Receive). A client status NEW or PENDING_OFFER
// is kept (the same value the server would set). Before: a copy of a stock order's PO part sent on a new line with receivedQty 10 /
// RECEIVED was stored so, and the copies together then counted 10 received: the real receive of that PO was refused (Left: 0).
// Paired (stored) parts are not touched. Mutates newItems; returns how many parts lost a sent value.
// Round 1326 round 2 (validator 1326 must-fix M1): the order save (PUT /orders/:id, the screen's route) and the order create (POST
// /orders) use it too with opts.receiptOnly: there an unpaired part (new part, or a copy the pairing does not pair) loses only a client
// receivedQty other than 0 / empty and a receipt status (RECEIVED, STOCKED); the statuses the screens send through the order save and
// add-component (RESERVED, ORDERED, NEW, PENDING_OFFER ...) and a receivedQty of 0 stay as sent. Before: OS1 a copy of a stock order's
// PO part (same id) rq 10 / RECEIVED added by an order save was stored so and the real receive of 10 was refused (Left: 0); OS2 / CR1
// a new part rq 3 / STOCKED (save) or rq 5 / RECEIVED (create) was stored as sent.
// opts.out (array): one record per part that lost a sent value ({ li, lineId, ci, partId, status, rq }: what was sent), so the route
// can log only what the order processing did not set back anyway (reallyDroppedCount below; validator 1326 N3: a line add of a STOCK
// part sent RESERVED got a drop log line although the server sets RESERVED).
// Round 1327 (ERP-1326-M2 + validator 1326 N6/N7/N8): in receiptOnly mode an unpaired part keeps a client receivedQty only when it is
// the number 0, null or absent (before, junk that Number() reads as 0 was kept: "  ", [], [0], "0x0", false; a later receive then
// stored text "  22" and the next receive was refused "Left: -18"); a status that is not text (5, an object) is dropped (N6); the
// server-only statuses below are dropped too (N7: no screen sends them on a new part through the order save / create; the server sets
// them by its own actions). consumedQty and receivedValueNet (a money field) are server-set only and dropped on any unpaired part (N8,
// line routes too). Stored (paired) parts keep their values; RESERVED / ORDERED / NEW / PENDING_OFFER from the screens stay as sent.
// Round 1329 (ERP-1327-NICE, validator 1327 a/b): in receiptOnly mode (order save / create, add-component) an unpaired part keeps
// a text status only when it is one the screens really send on a new part: NEW, PENDING_OFFER, RESERVED, ORDERED (StudyingModule,
// TechnicalReviewModule, ProcurementModule; checked 2026-12-11 by reading every status the .tsx senders write). Any other status
// (AWARDED, RFP_SENT, WAITING_CONTRACT_START, RUNNING_OUTSOURCING_CONTRACT, AVAILABLE, an unknown text, the receipt statuses) is dropped
// and the order processing sets the part's status (NEW); a sent RESERVED / ORDERED in another spelling is stored in the canonical one.
// A blank status ("" or spaces only) and a receivedQty of "" are dropped SILENTLY (no drop log line, as before round 1327: they carry
// no value), so a screen form that sends empty fields does not write a log line.
export const NEW_PART_SERVER_FIELDS = ['receivedQty', 'status'];
const NEW_PART_KEEP_STATUS = ['NEW', 'PENDING_OFFER'];
const NEW_PART_SCREEN_STATUS = ['NEW', 'PENDING_OFFER', 'RESERVED', 'ORDERED'];
const NEW_PART_SERVER_ONLY = ['consumedQty', 'usedUp', 'receivedValueNet'];
const NON_TEXT_STATUS = '(not text)';
const rqIsZero = (v) => v === null || v === undefined || v === '' || Number(v) === 0;
const rqIsCleanZero = (v) => v === null || v === undefined || v === 0;
const emptyish = (v) => v === null || v === undefined || v === '' || v === 0;
// one unpaired part: drops what the client may not set; returns { lostSt, lostRq, lostOther } (what was really taken away)
const cleanUnpairedPart = (p, receiptOnly) => {
    let lostSt = '', lostRq;
    const sentSt = ownPF(p, 'status') ? canonStatus(p.status) : '';
    if (sentSt === 'CANCELLED' && p.source === 'STOCK' && p.inventoryItemId) {
        // t213: a part from a stock row that is added already cancelled is kept as cancelled and holds nothing
        p.status = 'CANCELLED';
        p.holdReleased = true;
        if (receiptOnly) {
            if (ownPF(p, 'receivedQty') && p.receivedQty === '') delete p.receivedQty;
            else if (ownPF(p, 'receivedQty') && !rqIsCleanZero(p.receivedQty)) { lostRq = p.receivedQty; delete p.receivedQty; }
        } else if (ownPF(p, 'receivedQty')) { if (!rqIsZero(p.receivedQty)) lostRq = p.receivedQty; delete p.receivedQty; }
    } else if (receiptOnly) {
        if (ownPF(p, 'receivedQty') && p.receivedQty === '') delete p.receivedQty; // Round 1329 (1327 a): silent
        else if (ownPF(p, 'receivedQty') && !rqIsCleanZero(p.receivedQty)) { lostRq = p.receivedQty; delete p.receivedQty; }
        if (ownPF(p, 'status') && p.status !== null && p.status !== undefined && typeof p.status !== 'string') { lostSt = NON_TEXT_STATUS; delete p.status; }
        else if (ownPF(p, 'status') && typeof p.status === 'string' && sentSt === '') delete p.status; // Round 1329 (1327 b): blank, silent
        else if (ownPF(p, 'status') && sentSt !== '' && !NEW_PART_SCREEN_STATUS.includes(sentSt)) { lostSt = sentSt; delete p.status; } // Round 1329 (1327 b)
        else if (ownPF(p, 'status') && sentSt !== '' && p.status !== sentSt) p.status = sentSt; // canonical spelling of a kept status
    } else {
        if (ownPF(p, 'receivedQty')) { if (!rqIsZero(p.receivedQty)) lostRq = p.receivedQty; delete p.receivedQty; }
        if (ownPF(p, 'status') && !NEW_PART_KEEP_STATUS.includes(sentSt)) { lostSt = sentSt; delete p.status; }
    }
    const lostOther = [];
    NEW_PART_SERVER_ONLY.forEach(f => { if (ownPF(p, f)) { if (!emptyish(p[f])) lostOther.push(f); delete p[f]; } });
    return { lostSt, lostRq, lostOther };
};
export const newPartsServerFields = (storedItems, newItems, opts = {}) => {
    if (!Array.isArray(newItems)) return 0;
    const receiptOnly = !!(opts && opts.receiptOnly);
    const out = (opts && Array.isArray(opts.out)) ? opts.out : null;
    const { sentLines, partOf, entries } = pairSentToStored(storedItems, newItems, [...EXEMPT_FLAG_FIELDS, ...PO_OWNED_FIELDS]);
    const onCreate = receiptOnly && !(Array.isArray(storedItems) && storedItems.length);
    let n = 0;
    sentLines.forEach(({ x, i: li }) => entries(x.components).forEach(({ x: p, i: ci }) => {
        const sp = partOf.get(p);
        if (sp) {
            // t180 (money): an awarded part sent without its id is paired to the stored one; no id-based step after this covers it on a
            // line edit, so the receipt and used figures are the stored ones here.
            if (!holdsValue(p.id) && holdsValue(sp.id)) ['receivedQty', ...NEW_PART_SERVER_ONLY].forEach(f => { keepStoredField(p, sp, f); });
            return;
        }
        // the record keeps only the values really taken away (a kept status / a dropped 0 is not judged later)
        const { lostSt, lostRq, lostOther } = cleanUnpairedPart(p, receiptOnly);
        // on create, a bought status still on the part is removed by cleanNewItems after this call: record it too
        const laterSt = onCreate ? boughtStatus(p) : null;
        if (lostSt !== '' || laterSt !== null || lostRq !== undefined || lostOther.length) { n++; if (out) out.push({ li, lineId: (x.id !== undefined && x.id !== null && x.id !== '') ? String(x.id) : null, ci, partId: partIdKey(p), status: laterSt ?? lostSt, rq: lostRq, other: lostOther }); }
    }));
    return n;
};
// Round 1329 (ERP-1326-NICE N2): add-component (order dispatch action) cleans its new part as the order save does (receiptOnly
// rules above): no client receivedQty other than 0 / null, no receipt or other server status, no consumedQty / receivedValueNet.
// Returns true when a sent value was really taken away (the route writes the drop log line).
export const addedPartServerFields = (part) => {
    if (!isObjPart(part)) return false;
    const { lostSt, lostRq, lostOther } = cleanUnpairedPart(part, true);
    return lostSt !== '' || lostRq !== undefined || lostOther.length > 0;
};
// Round 1329 (ERP-1326-NICE N1): a STORED part is marked received only by Receive (receive-component and the warehouse receipt
// flows, which also book stock and the reservation). update-component and the line edit may not change its receivedQty, nor move
// its status to RECEIVED / STOCKED, nor (a part on an issued supplier PO, source PROCUREMENT) to RESERVED, the status Receive gives
// a customer order's received part. Sending back the stored value unchanged (the Procurement screen's No-RFP toggle sends the
// part's own status) is not a change. Returns a 400 body (English and Arabic) or null.
const rqNum = (v) => (v === null || v === undefined || v === '') ? 0 : Number(v);
const partOnIssuedPo = (c) => isObjPart(c) && typeof c.poNumber === 'string' && c.poNumber.trim() !== '' && String(c.source || '').toUpperCase() === 'PROCUREMENT';
// C8 (critical ERP-RECV-STOCK-DELETE, judge J-N9, stored stock): a part taken from own warehouse stock (source STOCK / CONSUMED) is
// never on a supplier PO, so it is never received. Its status may not be moved (update-component, line edit) to a PO / receipt status
// (ORDERED, ORDERED_FOR_STOCK, PARTIALLY_RECEIVED, RECEIVED, STOCKED): before, ORDERED put it on the reception screens and a Receive
// click there deleted warehouse rows. A part made own stock by the same update is checked the same way. Returns a 400 body or null.
const OWN_STOCK_SRC = ['STOCK', 'CONSUMED'];
const PO_RECEIPT_ST = ['ORDERED', 'ORDERED_FOR_STOCK', 'PARTIALLY_RECEIVED', 'RECEIVED', 'STOCKED'];
export const stockPartPoStatusRefusal = (stored, sent) => {
    if (!isObjPart(stored) || !isObjPart(sent)) return null;
    const fromSrc = canonStatus(stored.source), toSrc = ownPF(sent, 'source') ? canonStatus(sent.source) : fromSrc;
    const from = canonStatus(stored.status), to = ownPF(sent, 'status') ? canonStatus(sent.status) : from;
    if (!OWN_STOCK_SRC.includes(toSrc) && !OWN_STOCK_SRC.includes(fromSrc)) return null;
    if (!PO_RECEIPT_ST.includes(to) || (to === from && toSrc === fromSrc)) return null;
    // ERP-C8-NOTES N5: an older own-stock part that already sits in this PO / receipt status AND really holds a supplier PO (PO number and
    // supplier stored) may have its source corrected to PROCUREMENT while its status stays as stored (a data clean-up: it is then an
    // ordinary part on that PO). Without a stored PO it stays refused (it would be received with no PO); the clean-up for such a part
    // is source PROCUREMENT with a status before the PO (e.g. PENDING_OFFER), which was never refused.
    const holdsPo = typeof stored.poNumber === 'string' && stored.poNumber.trim() !== '' && String(stored.supplierId || stored.supplierName || '').trim() !== ''
        && (!ownPF(sent, 'poNumber') || sent.poNumber === stored.poNumber);
    if (OWN_STOCK_SRC.includes(fromSrc) && toSrc === 'PROCUREMENT' && to === from && holdsPo) return null;
    const name = String(stored.description || stored.componentNumber || stored.id || sent.description || sent.componentNumber || sent.id || '').slice(0, 80);
    // ERP-C8-NOTES N2: the text names the own-stock source the part really has: the stored one when the stored part is own stock (a
    // switch STOCK -> PROCUREMENT into ORDERED, or a duplicate-id pairing, printed the sent PROCUREMENT before), else the sent one.
    const ownSrc = OWN_STOCK_SRC.includes(fromSrc) ? fromSrc : toSrc;
    const sw = (toSrc && ownSrc !== toSrc) ? `, sent as ${toSrc}` : '';
    const swAr = (toSrc && ownSrc !== toSrc) ? `، وأُرسل بالمصدر ${toSrc}` : '';
    return {
        error: `Refused: part "${name}" is taken from warehouse stock (source ${ownSrc}${sw}); it is not on a supplier PO, so its status cannot be set to ${to}. Stock parts are never ordered or received.${OWN_STOCK_SRC.includes(fromSrc) && toSrc === 'PROCUREMENT' && to === from ? ' To clean up an older part with no supplier PO, set source PROCUREMENT with a status before the PO (e.g. PENDING_OFFER).' : ''} Nothing was changed.`,
        errorAr: `مرفوض: البند "${name}" مأخوذ من مخزون المخزن (المصدر ${ownSrc}${swAr})؛ ليس على أمر شراء من مورد، فلا يمكن جعل حالته ${to}. بنود المخزون لا تُطلب ولا تُستلم.${OWN_STOCK_SRC.includes(fromSrc) && toSrc === 'PROCUREMENT' && to === from ? ' لتنظيف بند قديم بلا أمر شراء، اجعل المصدر PROCUREMENT مع حالة قبل أمر الشراء (مثل PENDING_OFFER).' : ''} لم يتغير شيء.`,
    };
};
// C8 (same item): the order save and the line edit judge every sent part the same way: a part paired by id to a stored part of the
// order (any line) with stockPartPoStatusRefusal; a new part (no stored part with its id) sent as own stock in a PO / receipt status is
// refused too. A stored part sent back unchanged (older data already in such a status) passes. Returns a 400 body or null.
export const stockPartsStatusRefusal = (storedItems, sentItems) => {
    if (!Array.isArray(sentItems)) return null;
    const stored = new Map();
    (Array.isArray(storedItems) ? storedItems : []).forEach(l => { if (isObjPart(l) && Array.isArray(l.components)) l.components.forEach(c => { if (isObjPart(c) && c.id !== undefined && c.id !== null && c.id !== '' && !stored.has(String(c.id))) stored.set(String(c.id), c); }); });
    // t251: a stored part without an id that is sent back with its source and status as stored is that part, not a new one
    const loose = (items) => [...partPlaces(items)].filter(([c]) => !partIdKey(c)).map(([c, at]) => ({ part: c, line: at.lk, place: at.n }));
    const sentLoose = loose(sentItems), kept = new Map();
    if (sentLoose.length) pairLooseParts(loose(storedItems), sentLoose, []).forEach((k, s) => kept.set(sentLoose[k].part, s));
    for (const l of sentItems) {
        if (!isObjPart(l) || !Array.isArray(l.components)) continue;
        for (const p of l.components) {
            if (!isObjPart(p)) continue;
            const st = (p.id !== undefined && p.id !== null && p.id !== '') ? stored.get(String(p.id)) : kept.get(p);
            const r = stockPartPoStatusRefusal(st || {}, p);
            if (r) return r;
        }
    }
    return null;
};
// C8 (critical ERP-RECV-STOCK-DELETE, judge J-N9, stored stock): receive-component accepts only goods bought on a supplier PO and still
// open on it. Refused (400, English and Arabic, nothing changed): (1) a part taken from own stock (source STOCK / CONSUMED), on any order;
// (2) a goods part (every line but a customer order's OUTSOURCING service) that is not open on a PO: status other than ORDERED,
// ORDERED_FOR_STOCK, PARTIALLY_RECEIVED (the screens list only ORDERED / ORDERED_FOR_STOCK); (3) a customer order's TRADING part bought
// for the customer whose source is not PROCUREMENT (before, it fell into a branch that deleted warehouse rows). A service part (CX06,
// received per period, no stock) keeps its own statuses. Returns a 400 body or null.
const RECEIVABLE_ST = ['ORDERED', 'ORDERED_FOR_STOCK', 'PARTIALLY_RECEIVED'];
export const receiveComponentRefusal = (order, item, comp, stockOrder) => {
    if (!isObjPart(comp)) return null;
    const name = String(comp.description || comp.componentNumber || comp.id || '').slice(0, 80);
    const num = String((order && (order.internalOrderNumber || order.customerReferenceNumber || order.id)) || '');
    const src = canonStatus(comp.source), st = canonStatus(comp.status);
    const ptype = canonStatus(item && item.productionType);
    const service = !stockOrder && ptype === 'OUTSOURCING';
    const forStock = Boolean(comp.forStock) || st === 'ORDERED_FOR_STOCK';
    if (OWN_STOCK_SRC.includes(src)) return {
        error: `Refused: part "${name}" on order ${num} is taken from warehouse stock (source ${src}); it is already in the warehouse and is not received from a supplier. Nothing was changed.`,
        errorAr: `مرفوض: البند "${name}" في الطلب ${num} مأخوذ من مخزون المخزن (المصدر ${src})؛ هو موجود بالمخزن بالفعل ولا يُستلم من مورد. لم يتغير شيء.`,
    };
    if (service) return null;
    if (!RECEIVABLE_ST.includes(st)) return {
        error: `Refused: part "${name}" on order ${num} is not open on a supplier PO (status ${st || 'none'}); only ordered parts (ORDERED, ORDERED_FOR_STOCK, PARTIALLY_RECEIVED) are received. Nothing was changed.`,
        errorAr: `مرفوض: البند "${name}" في الطلب ${num} ليس مفتوحًا على أمر شراء من مورد (الحالة ${st || 'لا شيء'})؛ تُستلم فقط البنود المطلوبة من المورد. لم يتغير شيء.`,
    };
    if (!stockOrder && ptype === 'TRADING' && !forStock && src !== 'PROCUREMENT') return {
        error: `Refused: trading part "${name}" on order ${num} is not bought on a supplier PO (source ${src || 'none'}); only procurement parts are received. Nothing was changed.`,
        errorAr: `مرفوض: بند التجارة "${name}" في الطلب ${num} غير مشترى بأمر شراء من مورد (المصدر ${src || 'لا شيء'})؛ تُستلم فقط بنود المشتريات. لم يتغير شيء.`,
    };
    return null;
};
export const receiptFieldsRefusal = (stored, sent) => {
    if (!isObjPart(stored) || !isObjPart(sent)) return null;
    { const sp = stockPartPoStatusRefusal(stored, sent); if (sp) return sp; } // C8 (ERP-RECV-STOCK-DELETE, J-N9)
    const what = [];
    if (ownPF(sent, 'receivedQty') && !(rqNum(sent.receivedQty) === rqNum(stored.receivedQty))) what.push(`received quantity ${JSON.stringify(sent.receivedQty)}`);
    if (ownPF(sent, 'status')) {
        const to = canonStatus(sent.status), from = canonStatus(stored.status);
        const receiptSt = ['RECEIVED', 'STOCKED', ...(partOnIssuedPo(stored) ? ['RESERVED'] : [])];
        if (to !== from && receiptSt.includes(to)) what.push(`status ${to}`);
    }
    if (!what.length) return null;
    const name = String(stored.description || stored.componentNumber || stored.id || '').slice(0, 80);
    return {
        error: `Refused: part "${name}" cannot be marked received here (${what.join(', ')}). Goods are received only with Receive (Procurement or warehouse receipt), which also books the stock. Nothing was changed.`,
        errorAr: `مرفوض: لا يمكن تسجيل استلام البند "${name}" من هنا (${what.join('، ')}). يتم الاستلام فقط من خلال إجراء الاستلام (المشتريات أو استلام المخزن) الذي يسجل المخزون أيضًا. لم يتغير شيء.`,
    };
};
// line edit: every sent part paired by id to a stored part of the line is checked with receiptFieldsRefusal
export const lineReceiptRefusal = (storedLine, sentComps) => {
    if (!isObjPart(storedLine) || !Array.isArray(sentComps)) return null;
    const stored = Array.isArray(storedLine.components) ? storedLine.components.filter(isObjPart) : [];
    for (const p of sentComps) {
        if (!isObjPart(p) || p.id === undefined || p.id === null || p.id === '') continue;
        const st = stored.find(c => c.id !== undefined && String(c.id) === String(p.id));
        const r = st ? receiptFieldsRefusal(st, p) : null;
        if (r) return r;
    }
    return null;
};
// Round 1326 round 2 (N3): of the parts recorded by newPartsServerFields(opts.out), how many really ended with another received quantity
// or status than the client sent, read on the order AFTER the order processing (finalItems). A part not found counts as dropped.
export const reallyDroppedCount = (recs, finalItems) => {
    if (!Array.isArray(recs) || !recs.length) return 0;
    const lines = Array.isArray(finalItems) ? finalItems : [];
    return recs.filter(r => {
        const line = (r.lineId !== null ? lines.find(l => isObjPart(l) && String(l.id) === r.lineId) : null) || (r.lineId === null ? lines[r.li] : null);
        const comps = (line && Array.isArray(line.components)) ? line.components : [];
        let c = comps[r.ci];
        if (!isObjPart(c) || partIdKey(c) !== r.partId) c = comps.find(k => isObjPart(k) && partIdKey(k) === r.partId && r.partId !== null) || null;
        if (!c) return true;
        if (r.status !== '' && canonStatus(c.status) !== r.status) return true;
        if (!rqIsZero(r.rq) && Number(c.receivedQty ?? 0) !== Number(r.rq)) return true;
        if (r.rq !== undefined && rqIsZero(r.rq) && c.receivedQty !== r.rq) return true; // Round 1327 (M2): junk read as 0 ("  ", [], false) dropped
        if (Array.isArray(r.other) && r.other.length) return true; // Round 1327 (N8): consumedQty / receivedValueNet are never set back by the processing
        return false;
    }).length;
};
// v1.0001336 (ERP-1336-C2) / v1.0001337 (ERP-1337-C5), stored stock: the progress counts of an order line (LINE_PROGRESS_COUNTS: made
// manufacturedQty, hub-received hubReceivedQty, approvedForDispatchQty, dispatchedQty, shippedQty, deliveredQty) are SERVER-owned on
// every client write of an order: only register-manufacturing / finish-production (made), the hub receipts (receive-component of a
// trading part, receive-hub), the dispatch actions (approve-dispatch-receipt, release-delivery, ship-items, confirm-delivery) and the
// cancel / rollback write them. The client never sets them (it only shows them), but the stock depends on them: an order cancel puts
// the hub-received units of a TRADING line (hubReceivedQty) and the made units not delivered (manufacturedQty - deliveredQty) into free
// stock. v1.0001336 covered only order create and new lines; a STORED line kept a client hubReceivedQty / deliveredQty on the order save
// and the line edit (sales1: ORD-Q7 LOGGED trading line hub 0 -> 3 on a save, cancel: 3 lamps of nothing in free stock; ORD-H1 2 made,
// deliveredQty 0 -> 2 on a line edit, cancel: the 2 made units vanished). Now:
//   - a stored line (by id) keeps every stored count on the order save and the line edit, and loses a sent one it does not store
//     (madeUsedKeepStored in server.js, which also keeps a stored part's consumedQty);
//   - a new order's lines, and every sent line of an order save that stands for no stored line (a new line, a copy of a stored line id),
//     get none of them; a sent line that stands for a stored line WITHOUT an id keeps the stored counts (newLinesServerCounts below).
// Mutates newItems; returns how many lines lost a sent non-zero count.
export const LINE_PROGRESS_COUNTS = ['manufacturedQty', 'hubReceivedQty', 'approvedForDispatchQty', 'dispatchedQty', 'shippedQty', 'deliveredQty', 'hubReceiptsSettled']; // the last one: t148, set by a release
export const NEW_LINE_SERVER_COUNTS = LINE_PROGRESS_COUNTS;
export const newLinesServerCounts = (storedItems, newItems) => {
    if (!Array.isArray(newItems)) return 0;
    const { sentLines, lineOf } = pairSentToStored(storedItems, newItems, [...EXEMPT_FLAG_FIELDS, ...PO_OWNED_FIELDS, ...NEW_LINE_SERVER_COUNTS]);
    let n = 0;
    sentLines.forEach(({ x }) => {
        const s = lineOf.get(x);
        if (s) {
            if (s.id === undefined || s.id === null || s.id === '') LINE_PROGRESS_COUNTS.forEach(f => { if (ownPF(s, f)) x[f] = s[f]; else delete x[f]; });
            return;
        }
        let lost = false;
        NEW_LINE_SERVER_COUNTS.forEach(f => { if (ownPF(x, f)) { if (!emptyish(x[f])) lost = true; delete x[f]; } });
        if (lost) n++;
    });
    return n;
};
// v1.0001337 round 2 (validator 1337, V9-V11, stored stock): the same one-to-one pairing of the sent lines / parts to the stored ones,
// for madeUsedKeepStored in server.js (the stored progress counts / used units go to the paired sent entry only; a copy gets none).
const BUYING_SKIP = [...EXEMPT_FLAG_FIELDS, ...PO_OWNED_FIELDS];
export const pairLinesAndParts = (storedItems, newItems) => {
    const { lineOf } = pairSentToStored(storedItems, newItems, [...BUYING_SKIP, ...NEW_LINE_SERVER_COUNTS, 'consumedQty']);
    // Parts are paired exactly as buyingFieldsKeepStored pairs them.
    const { partOf } = pairSentToStored(storedItems, newItems, BUYING_SKIP);
    return { lineOf, partOf };
};
// v1.0001337 round 2 (validator 1337, V9-V11, stored stock): one line id per order line. Before: add-line (POST /orders/:id/items) with
// the id of a line already on the order answered 201 (also on a locked order), and an order save holding a copy of a stored line with the
// same id answered 200; the next unchanged save gave the copy the counts of the first line of that id (made / hub-received) and the
// cancel put those units into free stock a second time (phantom stock). Now add-line, the order save and the order create refuse a line
// id that is already on the order or twice in the request (400, English and Arabic, nothing changed). Older data that already holds one
// line id N times may still be sent back with N lines of that id (an unchanged save passes); one more copy of it is refused.
// storedOrder: the stored order (null on create); newItems: the lines the write would store; num: order number for the text.
const lineIdOf = (it) => (it && typeof it === 'object' && !Array.isArray(it) && it.id !== undefined && it.id !== null && it.id !== '') ? String(it.id) : null;
export const dupLineIdRefusal = (storedOrder, newItems, num) => {
    if (!Array.isArray(newItems)) return null;
    const stored = new Map();
    (storedOrder && Array.isArray(storedOrder.items) ? storedOrder.items : []).forEach(it => { const k = lineIdOf(it); if (k !== null) stored.set(k, (stored.get(k) || 0) + 1); });
    const seen = new Map();
    for (let i = 0; i < newItems.length; i++) {
        const k = lineIdOf(newItems[i]); if (k === null) continue;
        const n = (seen.get(k) || 0) + 1; seen.set(k, n);
        if (n <= Math.max(1, stored.get(k) || 0)) continue;
        const ref = String(num || (storedOrder && (storedOrder.internalOrderNumber || storedOrder.id)) || '').slice(0, 60);
        const idT = k.slice(0, 60), on = ref ? ` of order ${ref}` : '', onAr = ref ? ` في الطلب ${ref}` : '';
        return {
            error: `Refused: line ${i + 1}${on} uses the line id ${idT}, which another line of this order already has; each line of an order needs its own id (send a new line without an id). Nothing was changed.`,
            errorAr: `مرفوض: البند ${i + 1}${onAr} يستخدم معرّف البند ${idT} الموجود بالفعل لبند آخر في هذا الطلب؛ يجب أن يكون لكل بند في الطلب معرّف خاص به (أرسل البند الجديد بدون معرّف). لم يتم تغيير أي شيء.`
        };
    }
    return null;
};
// v1.0001338 (ERP-1338-MINOR (e), stored stock): one own-stock part per part id. An own-stock part (source STOCK) reserves its quantity on
// its stock row by its link, whatever its id, so a COPY of a stored own-stock part with the same id (order save on another line or the
// same line, line edit, add-line, two in an order create) reserved the same stock again: made-up ORD-H1 stock bolt 10 in stock, 12
// reserved (also the pairing of the stored figures to ONE sent part cannot tell the copies apart). Now a write whose parts hold a part
// id more often than the stored order holds it (at least once allowed), where one of those parts is own stock, is refused 400 (English and
// Arabic, nothing changed). Older data that already holds an id N times may be sent back with N parts of it; a part copied with a NEW id,
// add-component (it gives the part a new id), and copies of parts that are not own stock (a bought part copy is stored as a new NEW part,
// reserving nothing) are unchanged. storedOrder: null on create; newItems: the lines the write would store; num: order number for the text.
export const ownStockDupPartRefusal = (storedOrder, newItems, num) => {
    if (!Array.isArray(newItems)) return null;
    const count = (items) => {
        const m = new Map();
        (Array.isArray(items) ? items : []).forEach(it => (isObjPart(it) && Array.isArray(it.components) ? it.components : []).forEach(c => {
            const k = isObjPart(c) ? partIdKey(c) : null; if (!k) return;
            const e = m.get(k) || { n: 0, own: false, c }; e.n++; if (c.source === 'STOCK') { e.own = true; e.c = c; } m.set(k, e);
        }));
        return m;
    };
    const stored = count(storedOrder && Array.isArray(storedOrder.items) ? storedOrder.items : []);
    for (const [k, e] of count(newItems)) {
        if (!e.own || e.n <= Math.max(1, (stored.get(k) || { n: 0 }).n)) continue;
        const ref = String(num || (storedOrder && (storedOrder.internalOrderNumber || storedOrder.id)) || '').slice(0, 60);
        const idT = String(e.c.id).slice(0, 60), d = String(e.c.description || 'part').slice(0, 80);
        const on = ref ? `order ${ref}` : 'this order', onAr = ref ? `الطلب ${ref}` : 'هذا الطلب';
        return {
            error: `Refused: ${on} would hold the own-stock part ${d} (id ${idT}) ${e.n} times; an own-stock part reserves its stock by its id, so a copy with the same id would reserve the same stock again. Add another part through Add component (it gets its own id). Nothing was changed.`,
            errorAr: `مرفوض: ${onAr} سيحتوي على مكوّن المخزون ${idT} ${e.n} مرات؛ مكوّن المخزون يحجز المخزون برقمه، فنسخة بالرقم نفسه تحجز المخزون نفسه مرة أخرى. أضف مكوّناً آخر عبر "إضافة مكوّن" (يأخذ رقماً خاصاً به). لم يتم تغيير أي شيء.`
        };
    }
    return null;
};
export const droppedLineCountsLogText = (n) => n > 0
    ? `Server-owned line counts sent by the client were not stored: made / hub / dispatch / delivery count on ${n} new line${n > 1 ? 's' : ''} (only production, the hub receipts, the dispatch actions and the order processing set them).`
    : null;
// Round 1326 (ERP-PART-RECEIVED-CLIENT (3)): the order log line written when a client write sent server-owned part fields that were not
// stored (counts only; no values, no secrets)
export const droppedFieldsLogText = (nPo, nRcv) => {
    const bits = [];
    if (nPo > 0) bits.push(`PO number / PO group on ${nPo} part${nPo > 1 ? 's' : ''}`);
    if (nRcv > 0) bits.push(`received quantity / status / consumed quantity / received value on ${nRcv} new part${nRcv > 1 ? 's' : ''}`); // Round 1327: N8 fields named too
    return bits.length ? `Server-owned part fields sent by the client were not stored: ${bits.join('; ')} (only the server sets them: issue PO, receive, the order processing).` : null;
};

// v1.0001319 (validator 1319 round 2 must-fix, ERP-ITEMS-PUT-NOLOCK): a part id may hold a stock-allocation source link only once.
// Before: a save that put a COPY of the real allocation part (same id) before the real one made the copy keep the link and the real
// part lose it while it kept ORDERED and the stock order's PO, so it turned into a fake own PO part (rollback then refused), and a copy
// at quantity 50 drained the stock part. Now a write whose parts hold one id more than once is refused 400 (English and Arabic, reload
// text, nothing changed) when more than one of those copies carries an allocatedFromStock* field, or when the stored order holds that id
// with such a link (the extra copy would take the link over). Not refused: copies without any link of an id the stored order holds
// without a link (legacy data with two parts of one id), and an unchanged echo of the stored copies (each line holds the same number of
// copies as stored, in the stored order, with the same link fields, status and PO number). newItems: the order lines as the write would
// store them. Returns null or { error, errorAr }.
const ALLOC_SRC_FIELDS = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const ownF = (c, f) => Object.prototype.hasOwnProperty.call(c, f);
const hasAllocSrc = (c) => ALLOC_SRC_FIELDS.some(f => ownF(c, f));
const sameAllocSrc = (a, b) => ALLOC_SRC_FIELDS.every(f => ownF(a, f) === ownF(b, f) && (!ownF(a, f) || a[f] === b[f]));
const partsByIdAndLine = (items) => {
    const m = new Map(); // part id key -> Map(line key -> [parts in line order])
    (Array.isArray(items) ? items : []).forEach((it, li) => {
        if (!it || typeof it !== 'object' || !Array.isArray(it.components)) return;
        const lk = (it.id !== undefined && it.id !== null && it.id !== '') ? 'line:' + String(it.id) : 'pos:' + li;
        it.components.forEach(c => {
            const k = isObjPart(c) ? partIdKey(c) : null;
            if (!k) return;
            if (!m.has(k)) m.set(k, new Map());
            const byLine = m.get(k);
            if (!byLine.has(lk)) byLine.set(lk, []);
            byLine.get(lk).push(c);
        });
    });
    return m;
};
export const dupPartLinkRefusal = (storedOrder, newItems) => {
    const sent = partsByIdAndLine(newItems);
    const stored = partsByIdAndLine(storedOrder && Array.isArray(storedOrder.items) ? storedOrder.items : []);
    const bad = [];
    sent.forEach((byLine, k) => {
        const all = [].concat(...byLine.values());
        if (all.length < 2) return;
        const st = stored.get(k) || new Map();
        const nLinked = all.filter(hasAllocSrc).length;
        const storedLinked = [].concat(...st.values()).some(hasAllocSrc);
        if (nLinked === 0 && !storedLinked) return; // legacy duplicate id without any link
        const echo = [...byLine.entries()].every(([lk, list]) => {
            const sl = st.get(lk) || [];
            return sl.length === list.length && list.every((c, i) => sameAllocSrc(sl[i], c) &&
                canonStatus(sl[i].status) === canonStatus(c.status) && String(sl[i].poNumber ?? '') === String(c.poNumber ?? ''));
        });
        if (echo) return;
        bad.push({ c: all.find(hasAllocSrc) || all[0], n: all.length });
    });
    if (!bad.length) return null;
    const num = storedOrder ? (storedOrder.internalOrderNumber || storedOrder.customerReferenceNumber || storedOrder.id) : null;
    const list = bad.slice(0, 3).map(b => `${b.c.description || 'part'} (id ${b.c.id}, ${b.n} copies)`).join(', ') + (bad.length > 3 ? ` and ${bad.length - 3} more` : '');
    const listAr = bad.slice(0, 3).map(b => `${b.c.id} (${b.n} نسخ)`).join('، ') + (bad.length > 3 ? ` و${bad.length - 3} أخرى` : '');
    return {
        error: `Refused: ${num ? 'order ' + num : 'this order'} would hold the same part more than once: ${list}. A part linked to a stock allocation may appear only once in the order (only the stock allocation itself writes that link). Reload the order and make your change again without copying that part. Nothing was changed.`,
        errorAr: `مرفوض: ${num ? 'الطلب ' + num : 'هذا الطلب'} سيحتوي على المكوّن نفسه أكثر من مرة: ${listAr}. المكوّن المرتبط بتخصيص من المخزون لا يظهر إلا مرة واحدة في الطلب (التخصيص من المخزون وحده يكتب هذا الربط). أعد تحميل الطلب ثم أعد التعديل دون نسخ هذا المكوّن. لم يتم تغيير أي شيء.`
    };
};

// Round 1325 (ERP-STOCK-DUPPART-ALLOC, money / stock). Before: a stock order whose part id appeared twice (a client save put a copy of the
// stock part on its line; older data) let allocate-stock-component take from the FIRST part with the id and its own quantity, so a copy
// of 10 placed before the real part (3 of 10 already allocated) gave 10 more: 13 allocated from a stock PO of 10 (200). The reconcile
// (reconcileStockAllocations) counts every allocation of the id against EVERY copy, so all copies of one id are ONE stock part.
// stockPartBaseOf: the base the reconcile uses for a stock part (its originalQuantity, else its line's, else quantity + allocated).
export const stockPartBaseOf = (item, c) => {
    if (!isObjPart(c)) return 0;
    const v = c.originalQuantity !== undefined ? c.originalQuantity
        : ((item && typeof item === 'object' && item.originalQuantity !== undefined) ? item.originalQuantity
            : ((Number(c.allocatedQty) || 0) > 0 ? (Number(c.quantity) || 0) + Number(c.allocatedQty) : c.quantity));
    return Math.max(0, Number(v) || 0);
};
// the copies of one part id in a stock order (every line), as { item, comp }
export const stockIdCopies = (stockOrder, compId) => {
    const out = [];
    if (compId === undefined || compId === null || compId === '') return out;
    (stockOrder && Array.isArray(stockOrder.items) ? stockOrder.items : []).forEach(it => {
        (it && typeof it === 'object' && Array.isArray(it.components) ? it.components : []).forEach(c => { if (isObjPart(c) && c.id === compId) out.push({ item: it, comp: c }); });
    });
    return out;
};
// what allocations of orders that are not rejected hold from that stock part (by its part id; the reconcile's own count)
export const stockLinkedTotal = (orders, stockOrderId, compId) => linkedTotal(orders, stockOrderId, compId); // t129
// a copy holds a supplier PO when it carries a PO number
export const stockCopyHoldsPo = (c) => isObjPart(c) && String(c.poNumber == null ? '' : c.poNumber).trim() !== '';
// The copies that give the base: those holding a PO (round 2, validator must-fix); only when NO copy holds a PO, all copies.
const stockBaseCopies = (copies) => { const po = (copies || []).filter(x => stockCopyHoldsPo(x.comp)); return po.length ? po : (copies || []); };
// The copy an allocation takes from and a return gives back to. Round 2: only the copies that give the base (the PO holders; when no
// copy holds a PO, all copies as before): the one holding the stored stock figures first; among PO holders then the smallest base;
// first on ties. Before round 2 the stored figures ranked before the PO, so a small stray copy (no PO) with stored figures could be chosen.
export const primaryStockCopy = (copies) => {
    const base = stockBaseCopies(copies); const anyPo = base.some(x => stockCopyHoldsPo(x.comp));
    let best = null, bestR = -1, bestB = Infinity;
    base.forEach(x => {
        const r = x.comp.originalQuantity !== undefined ? 1 : 0;
        const b = anyPo ? stockPartBaseOf(x.item, x.comp) : 0;
        if (r > bestR || (r === bestR && b < bestB)) { best = x; bestR = r; bestB = b; }
    });
    return best;
};
// null when the stock order holds the id at most once (every flow unchanged). Otherwise what ONE stock part of that id can still give:
// the base of the copy holding the PO (several PO holders: the smallest of their bases; NO copy holds a PO: the smallest base of all
// copies) less what the allocations hold (also never below the largest allocated figure a copy shows). Round 2 (validator must-fix):
// before, the smallest base of ALL copies, so a stray copy of 1 on another line gave 1 of a stock PO of 10 and sent 4 of an allocation
// of 5 to procurement (and once it read DEPLETED the other 9 stayed stuck). The total allocated / received of the id still never passes
// the PO holder's base (a bigger stray copy never raises it). The field keeps its name minBase (the base used).
export const stockDupFree = (stockOrder, compId, orders) => {
    const copies = stockIdCopies(stockOrder, compId);
    if (copies.length < 2) return null;
    const linked = stockLinkedTotal(orders, stockOrder && stockOrder.id, compId);
    const shown = Math.max(0, ...copies.map(x => Number(x.comp.allocatedQty) || 0));
    const T = Math.max(linked, shown);
    const minBase = Math.min(...stockBaseCopies(copies).map(x => stockPartBaseOf(x.item, x.comp)));
    return { copies, T, minBase, free: Math.max(0, Number((minBase - T).toFixed(3))), primary: primaryStockCopy(copies) };
};
const DUP_TXT = (n) => ({ en: `${n} copies`, ar: `${n} نسخ` });
export const stockDupText = (stockOrder, comp, d) => {
    const ref = stockOrder ? (stockOrder.customerReferenceNumber || stockOrder.internalOrderNumber || stockOrder.id) : '';
    const n = d.copies.length;
    return {
        en: `stock order ${ref} holds part ${comp.description || comp.id} (id ${comp.id}) ${n} times; the copies are one stock part: together they give at most ${d.minBase}, of which ${d.T} is already allocated, so ${d.free} is left`,
        ar: `أمر المخزون ${ref} يحتوي على المكوّن ${comp.id} ${DUP_TXT(n).ar}؛ النسخ مكوّن مخزون واحد: تعطي معاً ${d.minBase} على الأكثر، خُصص منها ${d.T}، فالمتبقي ${d.free}`
    };
};
// (b) A client write may not put the same part id twice on ONE line of a stock order: refused 400 (English and Arabic, nothing changed)
// when a line would hold an id more often than the stored line holds it. Older stored data keeps working: an unchanged echo, or a
// write that removes a copy, passes (allocation on such data is safe by stockDupFree). Other orders are not concerned.
// isStock: the order is (or the write makes it) an internal stock order. Returns null or { error, errorAr }.
export const stockDupPartRefusal = (storedOrder, newItems, isStock) => {
    if (!isStock) return null;
    const sent = partsByIdAndLine(newItems);
    const stored = partsByIdAndLine(storedOrder && Array.isArray(storedOrder.items) ? storedOrder.items : []);
    const lineNo = new Map();
    (Array.isArray(newItems) ? newItems : []).forEach((it, li) => { if (it && typeof it === 'object') lineNo.set((it.id !== undefined && it.id !== null && it.id !== '') ? 'line:' + String(it.id) : 'pos:' + li, li + 1); });
    const bad = [];
    sent.forEach((byLine, k) => {
        const st = stored.get(k) || new Map();
        byLine.forEach((list, lk) => {
            if (list.length < 2) return;
            if (list.length <= (st.get(lk) || []).length) return; // older data sent back (or with fewer copies)
            bad.push({ c: list[0], n: list.length, line: lineNo.get(lk) || '?' });
        });
    });
    if (!bad.length) return null;
    const num = storedOrder ? (storedOrder.customerReferenceNumber || storedOrder.internalOrderNumber || storedOrder.id) : null;
    const list = bad.slice(0, 3).map(b => `${b.c.description || 'part'} (id ${b.c.id}, ${b.n} copies on line ${b.line})`).join(', ') + (bad.length > 3 ? ` and ${bad.length - 3} more` : '');
    const listAr = bad.slice(0, 3).map(b => `${b.c.id} (${b.n} نسخ في البند ${b.line})`).join('، ') + (bad.length > 3 ? ` و${bad.length - 3} أخرى` : '');
    return {
        error: `Refused: ${num ? 'stock order ' + num : 'this stock order'} would hold the same part more than once on one line: ${list}. Allocations take stock from a stock order part by its id, so a second copy of that id would let the same stock be allocated twice. Keep each part once on its line (a new part gets its own id through Add component) and save again. Nothing was changed.`,
        errorAr: `مرفوض: ${num ? 'أمر المخزون ' + num : 'أمر المخزون هذا'} سيحتوي على المكوّن نفسه أكثر من مرة في بند واحد: ${listAr}. التخصيص من المخزون يأخذ من مكوّن أمر المخزون برقمه، فنسخة ثانية بالرقم نفسه تسمح بتخصيص المخزون نفسه مرتين. أبقِ كل مكوّن مرة واحدة في بنده (المكوّن الجديد يأخذ رقماً خاصاً به عبر "إضافة مكوّن") ثم احفظ مرة أخرى. لم يتم تغيير أي شيء.`
    };
};

// v1.0001320 (ERP-UPDATECOMP-COSTQTY, money): the terms of an issued supplier PO stay as issued. Before: update-component (and the
// generic order save / line edit) changed unitCost, quantity, taxPercent or the supplier of a part that holds an issued PO (ORDERED and
// later; cost 100 -> 999 answered 200), so the order's PO value drifted from the PO the supplier holds. Now every issued PO part of the
// STORED order (issuedPoPartsOf: real stock allocations excepted, a REJECTED order not locked), paired with the request part by the same
// rule as poPartsDropRefusal, must keep quantity, unitCost, taxPercent and supplierId as stored (numbers compared as numbers, so 100 and
// "100" are the same; empty, null and missing are the same). Other fields (notes, description, dates, contract fields, noRfpNeeded, a
// forward status) stay editable. Refused 400 in English and Arabic, nothing changed; the text names the way out: PO Extension & Amendment
// (amend-po-extension) or Cancel PO on that part and a new award. Older data whose stored figures are odd passes when it sends them back
// unchanged. Returns null or { error, errorAr }.
// Round 2 (validator n3): the supplier name of an issued PO part is locked with the other terms (it is printed on the PO).
const PO_TERM_FIELDS = [['quantity', 'quantity', 'الكمية'], ['unitCost', 'unit cost', 'سعر الوحدة'], ['taxPercent', 'tax percent', 'نسبة الضريبة'], ['supplierId', 'supplier', 'المورد'], ['supplierName', 'supplier name', 'اسم المورد']];
const emptyV = (v) => v === undefined || v === null || v === '';
const sameTerm = (a, b) => {
    if (emptyV(a) && emptyV(b)) return true;
    if (emptyV(a) || emptyV(b)) return false;
    const na = Number(a), nb = Number(b);
    if (typeof a !== 'object' && typeof b !== 'object' && Number.isFinite(na) && Number.isFinite(nb) && String(a).trim() !== '' && String(b).trim() !== '') return na === nb;
    return JSON.stringify(a) === JSON.stringify(b);
};
const showV = (v) => (emptyV(v) ? 'empty' : (typeof v === 'object' ? JSON.stringify(v) : String(v))).slice(0, 40);
// v1.0001334 round 4 (C-NEW-2, money): the same terms of a consumed PO part (consumedPoPartsOf) stay as stored. Before: update-component
// {unitCost: 0} answered 200 (Alpha Parts payable 1,482 -> 342), {quantity: 1} on a part used whole (855 -> 513), {supplierId: 'supa'}
// moved the debt to another supplier. Its QUANTITY follows the PO lot instead: a part whose unused units production released
// (poReleasedQty, shared/allocHeld.js) may move units between used and released (quantity + released units stay the PO lot; a raise
// above the lot is refused by poReleasedRaiseRefusal with its own text); any other change of its quantity (a part used whole, a part
// without id or not the one the released-units rule follows, a value that is not a number of 0 or more) is refused here.
const firstOfId = (items) => { const m = new Map(); (Array.isArray(items) ? items : []).forEach(it => (it && Array.isArray(it.components) ? it.components : []).forEach(c => { const k = isObjPart(c) && partIdKey(c); if (k && !m.has(k)) m.set(k, c); })); return m; };
const releasedLotMove = (p, c, first, orders) => {
    if (!Object.prototype.hasOwnProperty.call(p, 'poReleasedQty') || isTakenFromStockEntry(p, orders) || p.source === 'STOCK') return false; // never released
    const pk = partIdKey(p);
    if (!pk || partIdKey(c) !== pk || first.get(pk) !== p) return false; // the released-units rule (settleReleasedRaise) follows the first part of the id
    const q = (typeof c.quantity === 'number' || (typeof c.quantity === 'string' && c.quantity.trim() !== '')) ? Number(c.quantity) : NaN;
    return Number.isFinite(q) && q >= 0 && Number.isFinite(Number(p.quantity));
};
// v1.0001334 round 5 (C-NEW-3, money): the same quantity rule for a route that sets a part's quantity itself (alter-line-item-qty,
// server.js alterLineQtyPlan). True when the STORED part c of the STORED order is a consumed PO part (consumedPoPartsOf: bought on a
// supplier PO, used up by production, still owed) whose quantity must stay as it is: a part used whole, or a part that is not the one
// the released-units rule follows. False for every other part, and for a released PO lot (poReleasedQty stored, the first part of its
// id), whose lowering moves units from used to released inside the lot (settleReleasedRaise), so the payable stays.
export const consumedPoQtyHeld = (order, c, orders) => {
    if (!consumedPoPartsOf({ id: order && order.id, items: [{ components: [c] }] }, orders).length) return false;
    if (!Object.prototype.hasOwnProperty.call(c, 'poReleasedQty') || isTakenFromStockEntry(c, orders, order) || c.source === 'STOCK') return true;
    const k = partIdKey(c);
    return !k || firstOfId(order && order.items).get(k) !== c;
};
export const poPartTermsRefusal = (storedOrder, newItems, orders) => {
    const m = matchIssuedPoParts(storedOrder, newItems, orders, { withConsumed: true });
    if (!m) return null;
    const bad = [];
    m.issued.forEach(p => {
        if (!m.match.has(p)) return; // a dropped part is poPartsDropRefusal's case
        const c = m.sent[m.match.get(p)];
        const ch = PO_TERM_FIELDS.filter(([f]) => !sameTerm(p[f], c[f]));
        if (ch.length) bad.push({ p, ch: ch.map(([f, en, ar]) => ({ en: `${en} ${showV(p[f])} -> ${showV(c[f])}`, ar })) });
    });
    const first = m.consumed.length ? firstOfId(storedOrder.items) : null;
    m.consumed.forEach(p => {
        if (!m.match.has(p)) return;
        const c = m.sent[m.match.get(p)];
        const ch = PO_TERM_FIELDS.filter(([f]) => !sameTerm(p[f], c[f]) && !(f === 'quantity' && releasedLotMove(p, c, first, orders)));
        if (ch.length) bad.push({ p, ch: ch.map(([f, en, ar]) => ({ en: `${en} ${showV(p[f])} -> ${showV(c[f])}`, ar })) });
    });
    if (!bad.length) return null;
    const num = storedOrder.internalOrderNumber || storedOrder.customerReferenceNumber || storedOrder.id;
    const list = bad.slice(0, 3).map(b => `${b.p.poNumber || 'PO without number'} (${b.p.description || b.p.id || 'part'}, ${b.p.status}: ${b.ch.map(x => x.en).join(', ')})`).join('; ') + (bad.length > 3 ? ` and ${bad.length - 3} more` : '');
    const listAr = bad.slice(0, 3).map(b => `${b.p.poNumber || 'بدون رقم'} (${b.ch.map(x => x.ar).join('، ')})`).join('؛ ') + (bad.length > 3 ? ` و${bad.length - 3} أخرى` : '');
    return {
        error: `Refused: order ${num} has ${bad.length > 1 ? bad.length + ' parts' : 'a part'} with an issued supplier PO whose terms this change would alter: ${list}. Quantity, unit cost, tax percent and supplier of an issued PO change only through the PO Extension & Amendment workflow (amend-po-extension), or by Cancel PO on that part and a new award. Other fields (notes, description, dates) can still be changed. Nothing was changed.`,
        errorAr: `مرفوض: الطلب ${num} به مكونات عليها أوامر شراء موردين صادرة وهذا التعديل يغيّر شروطها: ${listAr}. لا تتغير الكمية أو سعر الوحدة أو نسبة الضريبة أو المورد لأمر شراء صادر إلا عبر مسار تمديد وتعديل أمر الشراء، أو بإلغاء أمر الشراء من المكوّن ثم ترسية جديدة. يمكن تعديل الحقول الأخرى (الملاحظات والوصف والتواريخ). لم يتم تغيير أي شيء.`
    };
};

// v1.0001320 (ERP-ALLOC-RAISE-DRAIN and ERP-ALLOC-PART-REAWARD, money / stock): a part that holds a REAL stock allocation (server-made
// link, isRealStockAllocation) is owned by its stock order. On the client write routes (generic order save, line edit, update-component):
//  (a) its status, PO number, PO group (sendPoId) and source stay as stored: before, a save put it back to AWARDED without its PO number
//      (200) and issue-po-batch then issued a new PO of this order on the linked part (200), a PO the rollback lock does not see;
//  (b) its quantity may be raised by at most what the stock part still holds (the stock part's quantity now): before, a save raising it
//      from 1 to 50 drained a stock part of 10 to 0 with 50 allocated, and a rollback then left the stock part at 50 / 0.
// Lowering it stays allowed (the stock part gets the units back). Round 2: a changed quantity must be a positive number (-5, 0, 'abc',
// null refused), and the raises and lowerings of parts on one stock part in the same write are summed (net zero passes). Matching: the request part with the stored id (same line and place
// first); a part held more than once is dupPartLinkRefusal's case. Older stored data passes when it sends the stored values back.
// The text names the way out (Remove on that part gives its units back to the stock order; Allocate stock again takes what is left and
// makes the rest a procurement part). Returns null or { error, errorAr }.
const ALLOC_OWNED_FIELDS = [['status', 'status'], ['poNumber', 'PO number'], ['sendPoId', 'PO group'], ['source', 'source']];
export const allocPartClientRefusal = (storedOrder, newItems, orders) => {
    if (!storedOrder || canonStatus(storedOrder.status) === 'REJECTED' || !Array.isArray(orders)) return null;
    const storedPl = partPlaces(storedOrder.items), sentPl = partPlaces(newItems);
    const sent = [];
    (Array.isArray(newItems) ? newItems : []).forEach(it => { if (it && typeof it === 'object' && Array.isArray(it.components)) it.components.forEach(c => { if (isObjPart(c)) sent.push(c); }); });
    const sentIdN = new Map();
    sent.forEach(c => { const k = partIdKey(c); if (k) sentIdN.set(k, (sentIdN.get(k) || 0) + 1); });
    const used = new Set();
    const owned = [], raise = new Map(), badQty = [], withdrawn = []; // raise: stock part key -> { so, sc, extra, parts }
    storedPl.forEach((pl, s) => {
        const k = partIdKey(s);
        if (!k || !isRealStockAllocation(storedOrder, s, orders)) return;
        if ((sentIdN.get(k) || 0) > 1) return; // an id sent more than once: dupPartLinkRefusal's case (and its text)
        let i = sent.findIndex((c, j) => !used.has(j) && partIdKey(c) === k && (sentPl.get(c) || {}).lk === pl.lk && (sentPl.get(c) || {}).n === pl.n);
        if (i < 0) i = sent.findIndex((c, j) => !used.has(j) && partIdKey(c) === k);
        if (i < 0) return; // removed: the removal gives its units back
        used.add(i);
        const c = sent[i];
        const ch = ALLOC_OWNED_FIELDS.filter(([f]) => (f === 'status' ? canonStatus(s[f]) !== canonStatus(c[f]) : String(s[f] ?? '') !== String(c[f] ?? '')));
        if (ch.length) owned.push({ s, ch: ch.map(([f, en]) => `${en} ${showV(s[f])} -> ${showV(c[f])}`) });
        if (sameTerm(s.quantity, c.quantity)) return; // quantity sent back as stored (older odd values pass unchanged)
        // Round 2 (validator, ERP-ALLOC-RAISE-DRAIN): a changed quantity must be a positive number, as the line routes require. Before:
        // -5, 0, 'abc' or null answered 200; the stock part then read 10 / 0 and another order could allocate the 10 again.
        const newQ = (typeof c.quantity === 'number' || (typeof c.quantity === 'string' && c.quantity.trim() !== '')) ? Number(c.quantity) : NaN;
        if (!(Number.isFinite(newQ) && newQ > 0)) { badQty.push({ s, v: c.quantity }); return; }
        const oldQ = Number(s.quantity);
        // Round 2 (validator n1): raises and lowerings on one stock part in the same save are summed (a net-zero move is accepted)
        if (newQ !== (Number.isFinite(oldQ) ? oldQ : 0)) {
            const so = orders.find(o => o && o.id === s.allocatedFromStockOrderId);
            let sc = null;
            (so && Array.isArray(so.items) ? so.items : []).forEach(it => (it && Array.isArray(it.components) ? it.components : []).forEach(x => { if (!sc && isObjPart(x) && s.allocatedFromStockCompId && x.id === s.allocatedFromStockCompId) sc = x; }));
            // A stock part whose purchase order is withdrawn cannot take a raise; each entry counts on its own.
            const released = Math.max(0, Number(s.poReleasedQty) || 0);
            // The tolerance covers fractional sums such as 0.7 + 0.1, which is a hair under 0.8.
            if (sc && isOnTheWayPart(s) && !NOT_OWED_STATUSES.includes(canonStatus(s.status))
                && newQ > (Number.isFinite(oldQ) ? oldQ : 0) + released + (released ? 1e-9 : 0)) {
                // Damaged lines are left out: stockDupFree cannot read them.
                const readable = { ...so, items: so.items.filter(it => it && Array.isArray(it.components)) };
                const comp = stockDupFree(readable, sc.id, orders)?.primary.comp ?? sc;
                if (NOT_OWED_STATUSES.includes(canonStatus(partStatusAP(ownRowAllocIndex(orders), readable, comp)))) {
                    withdrawn.push({ s, newQ });
                    return;
                }
            }
            const key = String(s.allocatedFromStockOrderId) + '|' + String(s.allocatedFromStockCompId ?? '');
            if (!raise.has(key)) raise.set(key, { so, sc, extra: 0, parts: [] });
            const r = raise.get(key);
            r.extra += newQ - (Number.isFinite(oldQ) ? oldQ : 0);
            r.parts.push({ s, oldQ, newQ });
        }
    });
    const over = [...raise.values()].filter(r => {
        // Round 1325 (ERP-STOCK-DUPPART-ALLOC): a stock order holding the id more than once is one stock part (stockDupFree)
        const dup = (r.sc && r.so && canonStatus(r.so.status) !== 'REJECTED') ? stockDupFree(r.so, r.sc.id, orders) : null;
        const free = (r.sc && r.so && canonStatus(r.so.status) !== 'REJECTED') ? Math.max(0, Math.min(dup ? dup.free : Infinity, freeToTake(r.sc))) : 0; // t209: not the units the stock order used itself
        r.free = free;
        return r.extra > free;
    });
    if (!owned.length && !over.length && !badQty.length && !withdrawn.length) return null;
    const num = storedOrder.internalOrderNumber || storedOrder.customerReferenceNumber || storedOrder.id;
    const ref = (s) => s.allocatedFromStockOrderRef || s.allocatedFromStockOrderId;
    const en = [], ar = [];
    if (owned.length) {
        en.push(`${owned.length > 1 ? owned.length + ' parts' : 'a part'} taken from stock would change what the stock order owns: ${owned.slice(0, 3).map(o => `${o.s.description || o.s.id} (from stock order ${ref(o.s)}: ${o.ch.join(', ')})`).join('; ')}. The status, PO number and source of a stock-allocation part follow its stock order; this order cannot award it again or issue its own PO on it`);
        ar.push(`مكوّن مأخوذ من المخزون سيتغير فيه ما يملكه أمر المخزون (${owned.slice(0, 3).map(o => `${o.s.id} من أمر المخزون ${ref(o.s)}`).join('، ')}). حالة مكوّن التخصيص من المخزون ورقم أمر الشراء ومصدره تتبع أمر المخزون؛ لا يمكن لهذا الطلب ترسيته مرة أخرى أو إصدار أمر شراء خاص به عليه`);
    }
    if (over.length) {
        // Round 2 (validator n2): the text says what is true when the free quantity cannot be read (a link that names no stock part, a
        // rejected stock order)
        const why = (r) => {
            const s0 = r.parts[0].s, what = s0.description || s0.id, asks = `the change asks for ${r.extra} more (${r.parts.map(p => `${p.s.id}: ${showV(p.s.quantity)} -> ${showV(p.newQ)}`).join(', ')})`;
            if (!r.so) return `the stock order ${ref(s0)} of ${what} is not found, so no free quantity can be read; ${asks}`;
            if (canonStatus(r.so.status) === 'REJECTED') return `the stock order ${ref(s0)} of ${what} is rejected and gives nothing more; ${asks}`;
            if (!r.sc) return `the stock link of ${what} names no stock part of stock order ${ref(s0)} (older data), so no free quantity can be read; ${asks}`;
            return `stock order ${ref(s0)} holds only ${r.free} more of ${what}, ${asks}`;
        };
        const whyAr = (r) => {
            const s0 = r.parts[0].s;
            if (!r.so) return `أمر المخزون ${ref(s0)} غير موجود فلا يمكن معرفة الكمية المتاحة والتعديل يطلب ${r.extra} إضافية`;
            if (canonStatus(r.so.status) === 'REJECTED') return `أمر المخزون ${ref(s0)} مرفوض ولا يعطي شيئاً والتعديل يطلب ${r.extra} إضافية`;
            if (!r.sc) return `ربط المكوّن ${s0.id} لا يحدد مكوّن مخزون في أمر المخزون ${ref(s0)} (بيانات قديمة) فلا يمكن معرفة الكمية المتاحة والتعديل يطلب ${r.extra} إضافية`;
            return `أمر المخزون ${ref(s0)} لم يبق به إلا ${r.free} والتعديل يطلب ${r.extra} إضافية`;
        };
        en.push(`${over.map(why).join('; ')}. A stock-allocation part may be raised only by what its stock part still holds`);
        ar.push(`${over.map(whyAr).join('؛ ')}. لا تُزاد كمية مكوّن التخصيص من المخزون إلا بقدر ما بقي في مكوّن المخزون`);
    }
    if (badQty.length) {
        en.push(`the quantity of ${badQty.length > 1 ? badQty.length + ' parts' : 'a part'} taken from stock must be a positive number: ${badQty.slice(0, 3).map(b => `${b.s.description || b.s.id} (from stock order ${ref(b.s)}: ${showV(b.s.quantity)} -> ${b.v === undefined ? 'missing' : JSON.stringify(b.v)})`).join('; ')}`);
        ar.push(`كمية مكوّن مأخوذ من المخزون يجب أن تكون رقماً موجباً (${badQty.slice(0, 3).map(b => `${b.s.id}: ${b.v === undefined ? 'مفقودة' : JSON.stringify(b.v)}`).join('، ')})`);
    }
    if (withdrawn.length) {
        const some = withdrawn.slice(0, 3);
        en.push(`the stock part is no longer on a purchase order, so ${withdrawn.length > 1 ? withdrawn.length + ' parts' : 'a part'} taken from it cannot be raised: ${some.map(w => `${w.s.description || w.s.id} (from stock order ${ref(w.s)}: ${showV(w.s.quantity)} -> ${showV(w.newQ)})`).join('; ')}`);
        ar.push(`مكوّن المخزون لم يعد على أمر شراء فلا يمكن زيادة كمية المأخوذ منه (${some.map(w => `${w.s.id} من أمر المخزون ${ref(w.s)}: ${showV(w.s.quantity)} -> ${showV(w.newQ)}`).join('، ')})`);
    }
    const cancelled = over.filter(r => r.so && canonStatus(r.so.status) === 'REJECTED');
    const stockWay = withdrawn.length ? '' : '; then Allocate stock again (it takes what the stock part still holds and makes the rest a procurement part to award and order), or lower the quantity';
    const stockWayAr = withdrawn.length ? '' : '، ثم "تخصيص من المخزون" مرة أخرى (يأخذ ما بقي في مكوّن المخزون ويجعل الباقي مكوّن شراء للترسية والطلب)، أو خفّض الكمية';
    let way = `Remove on that part (remove-component) gives its units back to the stock order${stockWay}.`;
    let wayAr = `"حذف" على هذا المكوّن (remove-component) يعيد كمياته إلى أمر المخزون${stockWayAr}.`;
    if (cancelled.length) {
        if (!owned.length && !badQty.length && !withdrawn.length && cancelled.length === over.length) {
            way = 'add a new part for the extra units.';
            wayAr = 'أضف مكوّناً جديداً للكمية الإضافية.';
        } else {
            // a description that is not text or a number may not be printable, so the id stands in for it
            const names = cancelled.flatMap(r => r.parts.filter(p => p.newQ > (Number.isFinite(p.oldQ) ? p.oldQ : 0))).map(({ s }) => (((typeof s.description === 'string' && s.description.trim()) || typeof s.description === 'number') && s.description) || s.id);
            way = `for ${names.join(', ')}, add a new part for the extra units. For the other problems: ${way}`;
            wayAr = `بالنسبة إلى ${names.join('، ')}: أضف مكوّناً جديداً للكمية الإضافية. أما المشاكل الأخرى: ${wayAr}`;
        }
    }
    return {
        error: `Refused: in order ${num} ${en.join('. Also ')}. Way out: ${way} If your screen shows an older copy of this order, reload it and make your change again. Nothing was changed.`,
        errorAr: `مرفوض: في الطلب ${num} ${ar.join('. وأيضاً ')}. الحل: ${wayAr} إذا كانت الشاشة تعرض نسخة أقدم من هذا الطلب، أعد تحميله ثم أعد التعديل. لم يتم تغيير أي شيء.`
    };
};

// v1.0001320 round 2 (validator, ERP-ALLOC-PART-REAWARD, money): the Procurement actions that rewrite a part's PO (award-tender-batch,
// send-rfp-batch, cancel-component-po, revert-po, amend-po-extension, cancel-po-batch) may not act on a part that holds a REAL stock
// allocation (server-made link, isRealStockAllocation): its status, PO number and cost belong to the stock order's PO. Before: award set
// cost 999 / supplier s2 / AWARDED, send-rfp set RFP_SENT, cancel and amend set PENDING_OFFER and cleared the PO number, revert-po set
// AWARDED, all 200. Unlinked parts (no link, or a link that names nothing real) keep their flows. Returns null or { error, errorAr }.
export const allocPartActionRefusal = (order, parts, actionLabel, orders) => {
    const linked = (Array.isArray(parts) ? parts : []).filter(c => isObjPart(c) && c.allocatedFromStockOrderId && isRealStockAllocation(order, c, orders));
    if (!linked.length) return null;
    const ref = (c) => c.allocatedFromStockOrderRef || c.allocatedFromStockOrderId;
    const many = linked.length > 1;
    const list = linked.slice(0, 3).map(c => `${c.description || c.id} (id ${c.id}, from stock order ${ref(c)}${c.poNumber ? ', its PO ' + c.poNumber : ''})`).join(', ') + (linked.length > 3 ? ` and ${linked.length - 3} more` : '');
    return {
        error: `Refused: ${actionLabel} cannot act on ${list}: ${many ? 'these parts were' : 'this part was'} taken from a stock order, and ${many ? 'their' : 'its'} status, PO number and cost follow the stock order's PO. Way out: Remove on that part (remove-component) cancels the allocation and gives its units back to the stock order; then add a new part and run RFP / award / PO on it, or Allocate stock again. To change the PO itself, work on the stock order ${ref(linked[0])}. Nothing was changed.`,
        errorAr: `مرفوض: لا يمكن تنفيذ ${actionLabel} على ${linked.slice(0, 3).map(c => `${c.id} من أمر المخزون ${ref(c)}`).join('، ')}: المكوّن مأخوذ من أمر مخزون، وحالته ورقم أمر الشراء وتكلفته تتبع أمر شراء أمر المخزون. الحل: "حذف" على هذا المكوّن (remove-component) يلغي التخصيص ويعيد كمياته إلى أمر المخزون، ثم أضف مكوّناً جديداً ونفّذ عليه طلب العروض أو الترسية أو أمر الشراء، أو خصّص من المخزون مرة أخرى. لتغيير أمر الشراء نفسه اعمل على أمر المخزون ${ref(linked[0])}. لم يتم تغيير أي شيء.`
    };
};

// v1.0001320 round 2 (validator, ERP-UPDATECOMP-COSTQTY (b)/(c), money): send-rfp-batch and award-tender-batch act only on parts that
// have no issued PO. Before: on an ORDERED part, award set cost 999, supplier s2 and AWARDED (a later issue-po-batch then put a new PO
// number on it and the old PO left with no cancel record), send-rfp set RFP_SENT (a rollback then dropped the PO), both 200.
// The screens send an RFP from PENDING_OFFER (or a running outsourcing contract without PO) and award from RFP_SENT; the server accepts
// the pre-PO states NEW, PENDING_OFFER, RFP_SENT and AWARDED (re-award before a PO), a running outsourcing contract without PO number,
// and an empty status. Every other state (ORDERED, received, stocked, reserved, depleted, cancelled, ...) is refused.
// Returns null or { error, errorAr }.
const RFP_AWARD_OK = ['', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
export const rfpAwardStateRefusal = (order, parts, actionLabel) => {
    const bad = (Array.isArray(parts) ? parts : []).filter(c => {
        if (!isObjPart(c)) return false;
        const st = canonStatus(c.status);
        if (RFP_AWARD_OK.includes(st)) return false;
        if (st === 'RUNNING_OUTSOURCING_CONTRACT' && !c.poNumber) return false;
        return true;
    });
    if (!bad.length) return null;
    const num = (order && (order.internalOrderNumber || order.customerReferenceNumber || order.id)) || '';
    const list = bad.slice(0, 3).map(c => `${c.description || c.id} (id ${c.id}, ${c.status || 'no status'}${c.poNumber ? ', PO ' + c.poNumber : ''})`).join(', ') + (bad.length > 3 ? ` and ${bad.length - 3} more` : '');
    return {
        error: `Refused: ${actionLabel} on order ${num} cannot act on ${list}: ${bad.length > 1 ? 'these parts are' : 'this part is'} past the offer stage (a supplier PO is issued or the goods moved on). Quantity, unit cost, tax and supplier of an issued PO change only through the PO Extension & Amendment workflow (amend-po-extension); to buy from another supplier use Cancel PO on that part first (it goes back to Pending Offer), then send the RFP and award again. Nothing was changed.`,
        errorAr: `مرفوض: لا يمكن تنفيذ ${actionLabel} في الطلب ${num} على ${bad.slice(0, 3).map(c => `${c.id} (${c.status || 'بدون حالة'}${c.poNumber ? '، ' + c.poNumber : ''})`).join('، ')}: المكوّن تجاوز مرحلة العروض (صدر له أمر شراء مورد أو تقدمت البضاعة). لا تتغير الكمية أو سعر الوحدة أو الضريبة أو المورد لأمر شراء صادر إلا عبر مسار تمديد وتعديل أمر الشراء؛ للشراء من مورد آخر ألغِ أمر الشراء على هذا المكوّن أولاً (يعود إلى انتظار العروض) ثم أرسل طلب العروض ورسِّ من جديد. لم يتم تغيير أي شيء.`
    };
};

// The save of a whole record does not write buying fields: only the named actions bring a part to money owed.
// Statuses a plain save may set (exact text); RESERVED only for a part from stock.
const isFreeStatus = (status, source) => ['NEW', 'PENDING_OFFER', 'CANCELLED'].includes(status) || (status === 'RESERVED' && source === 'STOCK');
// Up to these statuses a plain save may move a part to procurement.
const OPEN_SOURCE_STATUS = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const BUYING_STORED_FIELDS = ['supplierId', 'supplierName', 'receivedQty', 'receivedValueNet'];
// A part that was awarded and stays awarded keeps these too.
const AWARDED_STORED_FIELDS = ['unitCost', 'taxPercent'];
const sameValue = (a, b) => a === b || (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
const holdsValue = (v) => v !== undefined && v !== null && v !== '';
const namesSupplier = (c) => [c.supplierId, c.supplierName].some(v => (typeof v === 'string' && v.trim() !== '') || Number.isFinite(v));

// Puts the field of the part back to the stored one (sp null or without the field: removes it). true when a sent value was lost.
const keepStoredField = (p, sp, f) => {
    const had = ownPF(p, f), sent = had ? p[f] : undefined;
    if (sp && ownPF(sp, f)) {
        if (had && sameValue(sent, sp[f])) return false;
        p[f] = sp[f];
        return !sameValue(sent, sp[f]);
    }
    if (!had) return false;
    delete p[f];
    return holdsValue(sent);
};

// A part paired with a stored one.
const keepPairedPart = (p, sp) => {
    let lost = false;
    BUYING_STORED_FIELDS.forEach(f => { if (keepStoredField(p, sp, f)) lost = true; });
    // The source comes first here because the status rule depends on the source the part ends with.
    const changed = !sameValue(p.status, sp.status);
    const statusWith = (source) => (changed && !isFreeStatus(p.status, source)) ? sp.status : p.status;
    const toProcurement = canonStatus(p.source) === 'PROCUREMENT' && !sameValue(p.source, sp.source);
    const sourceBack = toProcurement && !OPEN_SOURCE_STATUS.includes(statusWith(p.source)) && !(stockCopyHoldsPo(sp) && namesSupplier(sp));
    if (sourceBack && keepStoredField(p, sp, 'source')) lost = true;
    if (changed && !isFreeStatus(p.status, p.source) && keepStoredField(p, sp, 'status')) lost = true;
    // Looked at last: the status rule above decides which status the part ends with.
    if (canonStatus(sp.status) === 'AWARDED' && canonStatus(p.status) === 'AWARDED') {
        AWARDED_STORED_FIELDS.forEach(f => { if (keepStoredField(p, sp, f)) lost = true; });
    }
    return lost;
};

// A part the request adds (or a copy): no supplier, and no status that only an action may set.
const cleanAddedPart = (p) => {
    let lost = false;
    ['supplierId', 'supplierName'].forEach(f => { if (keepStoredField(p, null, f)) lost = true; });
    if (holdsValue(p.status)) {
        if (!isFreeStatus(p.status, p.source)) { p.status = 'NEW'; lost = true; }
    } else if (p.source !== 'STOCK') p.status = 'NEW';
    return lost;
};

// Changes newItems in place, never storedItems; returns how many parts lost something that was sent.
export const buyingFieldsKeepStored = (storedItems, newItems) => {
    if (!Array.isArray(newItems)) return 0;
    const { sentLines, partOf, entries } = pairSentToStored(storedItems, newItems, BUYING_SKIP);
    let n = 0;
    sentLines.forEach(({ x }) => entries(x.components).forEach(({ x: p }) => {
        const sp = partOf.get(p);
        if (sp && !holdsValue(p.id) && holdsValue(sp.id)) p.id = sp.id;
        if (sp ? keepPairedPart(p, sp) : cleanAddedPart(p)) n++;
    }));
    return n;
};

const LINE_AWARD_FIELDS = ['status', 'source', 'supplierId', 'supplierName', 'awardId', ...AWARDED_STORED_FIELDS];

// Gives `part` the award fields of the stored part it stands for; true when something sent for them was lost.
export const keepAwardFields = (part, storedPart) => {
    let lost = false;
    LINE_AWARD_FIELDS.forEach(f => { if (keepStoredField(part, storedPart, f)) lost = true; });
    return lost;
};

// t211: edit of one line: which of the sent parts stand for a stored part, and which awarded parts no sent part stands for.
// Judges the values as they are now, so call it before anything cleans `sentParts`. Changes nothing.
// `kept` holds [sent part, stored awarded part] pairs.
export const lineAwardPairing = (storedLine, sentParts) => {
    const stored = isObjPart(storedLine) && Array.isArray(storedLine.components) ? storedLine.components : [];
    const { partOf } = pairSentToStored([{ components: stored }], [{ components: sentParts }], [...EXEMPT_FLAG_FIELDS, ...PO_OWNED_FIELDS]);
    const awarded = stored.filter(c => isObjPart(c) && canonStatus(c.status) === 'AWARDED');
    const kept = [...partOf].filter(([, sp]) => awarded.includes(sp));
    const found = new Set(kept.map(([, sp]) => sp));
    return { partOf, awarded, kept, missing: awarded.filter(sp => !found.has(sp)) };
};

// Edit of one line: a part stored as AWARDED keeps its award (the fields above), whatever is sent for them; a field the
// stored part does not have is not added. An award changes only through update-component or a new award.
// Changes `sentParts` in place; returns the number of parts corrected.
export const lineAwardKeepStored = (storedLine, sentParts) => {
    if (!isObjPart(storedLine) || !Array.isArray(sentParts)) return 0;
    // The caller already knows the line, so both sides go in without a line id: only the parts are paired.
    const { partOf } = pairSentToStored([{ components: storedLine.components }], [{ components: sentParts }], [...EXEMPT_FLAG_FIELDS, ...PO_OWNED_FIELDS]);
    let n = 0;
    partOf.forEach((sp, p) => {
        if (canonStatus(sp.status) !== 'AWARDED') return;
        if (keepAwardFields(p, sp)) n++;
    });
    return n;
};
