// Three actions set a part back to a state that owes nothing, or remove it. While money is owed to a supplier on that
// part they are refused, so the amount cannot silently become 0. Reads only; never throws. See TASK.md.
import { supplierOwed, fromStock, stockPayee, heldByPo } from './owedRouteBase.js';

const TYPES = ['TRADING', 'MANUFACTURING', 'OUTSOURCING'];

const list = (v) => (Array.isArray(v) ? v : []);
const records = (v) => list(v).filter(x => x && typeof x === 'object');
const attempt = (read, fallback) => { try { return read(); } catch { return fallback; } };

// A part whose amount cannot be worked out does not stop the others from being judged.
const owing = (order, part, orders) => attempt(() => supplierOwed(order, part, orders) > 0, false);
// Only a proven share of a stock record counts as one.
const shareOfStock = (order, part, orders) => attempt(() => fromStock(order, part, list(orders)), false);

const namesNobody = (part) => ['supplierId', 'supplierName', 'poNumber'].every(f => String(part[f] ?? '').trim() === '');

const isPlainCost = (order, part, orders) => namesNobody(part) && !attempt(() => stockPayee(order, part, list(orders)), true);

const partName = (part) => attempt(() => String(part.description ?? '').trim(), '') || attempt(() => String(part.id), '?');

const refusal = (action, en, ar, parts) => {
    const names = parts.map(p => `"${partName(p)}"`).join(', ');
    return {
        error: `Refused: cannot ${en} (${action}): money is owed to the supplier on ${names}. ` +
            'Cancel the purchase order on that part first ("Cancel PO", cancel-component-po), then repeat.',
        errorAr: `مرفوض: لا يمكن ${ar} (${action}): يوجد مبلغ مستحق للمورد على ${names}. ` +
            'ألغِ أمر الشراء على هذا البند أولاً ("Cancel PO"، cancel-component-po) ثم أعد المحاولة.'
    };
};

const owingNamed = (order, ids, orders) => records(order.items)
    .flatMap(line => records(line.components))
    .filter(part => ids.includes(part.id) && owing(order, part, orders));

// t159: a TRADING line of an order that is not a blanket order keeps all its parts on becoming OUTSOURCING when money is owed on it,
// each amount on a part with no status, and no PO holds a part of it. If that cannot be read, the answer is no. Ask before the line changes.
export const keepsOwedParts = (order, line, type, orders) => attempt(() => {
    if (type !== 'OUTSOURCING' || order.blanketOrder || (line.productionType || 'TRADING') !== 'TRADING') return false;
    // A share of a stock record stays too, as the saves leave it, when neither it nor its stock part names a supplier (its amount becomes a
    // cost, shared/serviceCost.js). With a supplier on the stock part the share goes back to that record, which then owes the whole purchase.
    const due = records(line.components).filter(part => owing(order, part, orders) && (isPlainCost(order, part, orders) || !shareOfStock(order, part, orders)));
    return due.length > 0 && due.every(part => [undefined, null, ''].includes(part.status)) &&
        !heldByPo(order, line, list(orders)).length;
}, false);

const owingRemoved = (order, payload, orders) => {
    const type = String(payload.type).trim().toUpperCase();
    const line = records(order.items).find(l => l.id === payload.itemId);
    if (!line || !TYPES.includes(type) || order.blanketOrder) return [];
    if (type !== 'TRADING' && (line.productionType || 'TRADING') !== 'TRADING') return [];
    if (keepsOwedParts(order, line, type, orders)) return [];
    return records(line.components).filter(part => owing(order, part, orders) && !shareOfStock(order, part, orders));
};

const judge = (order, action, payload, orders) => {
    if (!order || !payload) return null;
    let parts = [];
    let words = [];
    if (action === 'send-rfp-batch') {
        parts = owingNamed(order, list(payload.components), orders);
        words = ['ask suppliers for offers', 'طلب عروض من الموردين'];
    } else if (action === 'award-tender-batch') {
        // The caller matches every truthy entry by its id; a plain value has none, so it names the parts without an id.
        parts = owingNamed(order, list(payload.components).filter(Boolean).map(c => c.id), orders);
        words = ['choose an offer', 'اختيار عرض'];
    } else if (action === 'set-production-type') {
        parts = owingRemoved(order, payload, orders);
        words = ['change the production type', 'تغيير نوع الإنتاج'];
    }
    return parts.length ? refusal(action, ...words, parts) : null;
};

export const owedRouteRefusal = (order, action, payload, orders) => attempt(() => judge(order, action, payload, orders), null);
