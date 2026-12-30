import { supplierRow, keptDelivered, moneyTerms } from './owedKeepBase.js';
import { takeCheaperNotes } from './stockLinks.js';
import { isDeadLink } from './deadLink.js';
import { unmarkedNotKept } from './unmarkedParts.js';

const NOT_OWED = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const plainOnly = (v) => (Array.isArray(v) ? v.filter((x) => x !== null && typeof x === 'object' && !Array.isArray(x)) : []);
const attempt = (fn, otherwise) => { try { return fn(); } catch { return otherwise; } };
// A figure that cannot even be turned into a number (it would throw in the helpers) reads 0.
const figure = (v) => attempt(() => { Number(v); return v; }, 0);
// The first value that can name something: a text that is not blank, or a number.
const nameOf = (...values) => String(values.find((v) => (typeof v === 'string' && v.trim()) || Number.isFinite(v)) ?? '');

// An id of a stock record or of its component as comparable text; '' when it is missing.
const sourceId = (v) => (v === undefined || v === null || v === '' ? '' : attempt(() => {
    const text = String(v);
    return text === '[object Object]' ? JSON.stringify(v) : text;
}, '(unreadable)'));

// One part as the rule sees it. `key` is its group: the part id as text, or null for all parts without an id.
const read = (part, orders, order) => {
    const c = { ...part, quantity: figure(part.quantity), unitCost: figure(part.unitCost), taxPercent: figure(part.taxPercent), receivedQty: figure(part.receivedQty) };
    if (isDeadLink(part, orders, order)) {
        delete c.allocatedFromStockOrderId;
        delete c.allocatedFromStockCompId;
    }
    const terms = moneyTerms(c);
    const status = attempt(() => String(c.status || '').toUpperCase(), 'NEW');
    // An unreadable supplier or number is not a missing one: then the source decides.
    const row = attempt(() => supplierRow(c), c.source === 'PROCUREMENT' || (c.source === 'CONSUMED' && Boolean(c.poNumber)));
    return {
        ...terms,
        supplier: attempt(() => String(terms.supplier), '(unreadable)'),
        key: (typeof c.id === 'string' && c.id !== '') || Number.isFinite(c.id) ? String(c.id) : null,
        name: nameOf(c.description, c.id),
        row,
        owed: row && !NOT_OWED.includes(status),
        // t190: the stored text of one of those words in another letter case, else ''. The payables still owe it.
        odd: typeof c.status === 'string' && c.status !== status && NOT_OWED.includes(status) ? c.status : '',
        kept: attempt(() => keptDelivered(c), false),
        noStatus: !c.status,
        flagOff: c.noRfpNeeded !== undefined && !c.noRfpNeeded,
        fromStock: Boolean(c.allocatedFromStockOrderId),
        noLink: c.allocatedFromStockOrderId === undefined,
        origin: JSON.stringify([sourceId(c.allocatedFromStockOrderId), sourceId(c.allocatedFromStockCompId)]),
        look: JSON.stringify([c.status, c.poNumber, c.source].map((v) => attempt(() => String(v ?? ''), '(unreadable)')))
    };
};
const partsOf = (items, orders, order) => plainOnly(items).flatMap((line) => plainOnly(line.components)).map((p) => read(p, orders, order));
const groups = (parts) => {
    const map = new Map();
    for (const p of parts) map.has(p.key) ? map.get(p.key).push(p) : map.set(p.key, [p]);
    return map;
};

const samePrice = (was, sent) => sent.supplier === was.supplier && sent.unitCost >= was.unitCost && sent.taxPercent >= was.taxPercent;
const sameDebt = (was, sent) => samePrice(was, sent) && sent.quantity >= was.quantity;
const sameTerms = (was, sent) => samePrice(was, sent) && (sent.quantity > 0 || sent.quantity >= was.quantity);
const keepsSupplier = (was, sent) => was.supplier === '' || sent.supplier !== '';

// The stored parts left without a sent part of their own, in the assignment that covers the most (augmenting paths).
const uncovered = (stored, sent, fits) => {
    const owner = new Map(); // sent part -> the stored part it stands for
    sent.sort((a, b) => a.unitCost - b.unitCost || a.quantity - b.quantity); // tightest first: keeps the search short
    const stays = (p) => sent.some((s) => s.name === p.name && fits(p, s));
    // Parts that are visibly still there choose first, so that the refusal names the part that is really gone.
    return [...stored.filter(stays), ...stored.filter((p) => !stays(p))].filter((part) => {
        const reached = new Map(); // sent part -> who asks for it, and the sent part that one would give up
        const asking = [{ by: part, gives: null }];
        for (const ask of asking) {
            for (const s of sent) {
                if (reached.has(s) || !fits(ask.by, s)) continue;
                reached.set(s, ask);
                if (owner.has(s)) { asking.push({ by: owner.get(s), gives: s }); continue; }
                for (let at = s; at; at = reached.get(at).gives) owner.set(at, reached.get(at).by);
                return false;
            }
        }
        return true;
    });
};

const refusal = (order, parts) => {
    const ref = nameOf(order.internalOrderNumber, order.customerReferenceNumber, order.id);
    const names = parts.slice(0, 3).map((p) => p.name).filter(Boolean);
    return {
        error: `Refused: this change to order ${ref || '(no number)'} would drop, lower or move money owed to a supplier` +
            ` (${names.join(', ') || 'a part without a name'}). A bought part keeps its status, source and supplier.` +
            ' The amounts and supplier of a purchase kept on a cancelled order stay. The price and supplier of stock still on order stay.' +
            ' To undo buying, use the revert / cancel PO or rollback actions. Reload the order and try again.',
        errorAr: `مرفوض: هذا التغيير على الطلب ${ref || '(بدون رقم)'} يحذف أو يخفض أو ينقل مبلغا مستحقا لمورد` +
            ` (${names.join('، ') || 'جزء بدون اسم'}). الجزء الذي تم شراؤه يحتفظ بحالته ومصدره ومورده.` +
            ' تبقى مبالغ ومورد الشراء المحتفظ به على طلب ملغى كما هي. ويبقى سعر ومورد المخزون الذي ما زال تحت التوريد كما هما.' +
            ' للتراجع عن الشراء استخدم إجراءات التراجع عن أمر الشراء أو إلغائه أو إرجاع المرحلة. أعد تحميل الطلب ثم حاول مرة أخرى.'
    };
};

// Called before a write stores `nextItems` on `order`: null, or the refusal when money owed to a supplier would be lost.
export function owedPartsRefusal(order, nextItems, orders) {
    const cancelled = order?.status === 'REJECTED';
    const replacedParts = takeCheaperNotes(nextItems); // read on a cancelled order too: that drops the notes
    const counted = (p) => p.owed && (!cancelled || p.kept);
    const sentGroups = groups(partsOf(nextItems, orders, order));
    const lost = [];
    const cheaper = [];

    for (const [key, parts] of groups(partsOf(order?.items, orders, order))) {
        // t190: a stored odd spelling owes. A sent one owes only when it repeats the stored text of a part it stands for.
        const stored = parts.map((p) => (p.odd ? { ...p, owed: p.row } : p));
        const oddTexts = new Set(stored.filter(counted).map((p) => p.odd).filter(Boolean));
        const sent = (sentGroups.get(key) || []).map((s) => (oddTexts.has(s.odd) ? { ...s, owed: s.row } : s));
        const bought = stored.filter((p) => !p.fromStock);
        const entries = stored.filter((p) => p.fromStock);
        const looksLike = (parts, s) => parts.some((p) => p.look === s.look);
        // Sent parts that carry the stock link, or are a stock entry sent without it (the server puts it back).
        const linked = new Set(sent.filter((s) => s.fromStock ||
            (key !== null && s.noLink && looksLike(entries, s) && !looksLike(bought, s))));

        // A. Every part to protect needs a sent part of its own that still owes it.
        const owing = (cancelled ? stored : bought).filter(counted);
        const statusless = owing.some((p) => p.noStatus); // else a sent part without a status is stored as NEW
        const owes = (s) => counted(s) && (!s.noStatus || statusless);
        const covers = cancelled ? sameDebt : keepsSupplier;
        // Without a status, switching the flag off makes the server store the part as NEW: nothing owed.
        // Next to a stored stock entry, a sent part with the stock link is that entry, never the bought part.
        // An odd spelling is kept only by its own stored text: not by no status, nor in the place of another part.
        const fits = (was, s) => (was.flagOff || !(s.noStatus && s.flagOff)) &&
            !(was.odd && s.noStatus) && (!s.odd || s.odd === was.odd) &&
            (was.fromStock || !entries.length || !linked.has(s)) && covers(was, s);
        lost.push(...uncovered(owing, sent.filter(owes), fits));

        // B. Stock still on order may be given back, wholly or in part, but not made cheaper or moved.
        const live = entries.filter(counted);
        if (cancelled || !live.length) continue;
        const idle = entries.filter((p) => !counted(p)); // each excuses one sent part that is its exact echo
        const refused = (s) => {
            if (live.some((was) => sameTerms(was, s))) return false;
            const echo = owes(s) ? -1 : idle.findIndex((was) => sameDebt(was, s) && sameDebt(s, was));
            if (echo >= 0) idle.splice(echo, 1);
            return echo < 0;
        };
        // Without the link, a sent part took the entry's place only where the id names stock entries alone.
        const judged = sent.filter((s) => s.row && (linked.has(s) || (key !== null && !bought.length)));
        if (judged.some(refused)) { cheaper.push(...live); continue; }
        // Without an id the source groups the parts, and each sent part needs a stored part of its own.
        if (key !== null) continue;
        for (const origin of new Set(live.map((p) => p.origin))) {
            const mine = live.filter((p) => p.origin === origin);
            const rows = sent.filter((p) => p.fromStock && p.row && p.origin === origin);
            // A stored row that owes nothing may stand for a sent row that owes nothing, never for an owed one.
            const spare = entries.filter((p) => p.row && !p.owed && p.origin === origin);
            if (uncovered(rows, [...mine, ...spare], (now, was) => (was.owed || !now.owed) && sameTerms(was, now)).length) cheaper.push(...mine);
        }
    }
    // C. Without an id, a cheaper part may stand in the place of stock still on order (found by putBackLinks).
    const replaced = cancelled ? [] : replacedParts.map((p) => read(p, orders, order));
    const concerned = lost.length || cheaper.length ? [...lost, ...cheaper] : replaced;
    if (concerned.length) return refusal(order, concerned);
    // D. t199: a bought part with a missing or oddly spelled status also keeps its quantity, unit cost and tax percent.
    const unmarked = plainOnly(unmarkedNotKept(order, nextItems, orders)).map((p) => ({ name: nameOf(p.description, p.id) }));
    return unmarked.length ? refusal(order, unmarked) : null;
}
