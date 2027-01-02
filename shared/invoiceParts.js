// The figures of part invoices: what each line of an order is worth, how much of it is invoiced, and the exact figures of an invoice for some units.
// Pure functions, whole cents inside, amounts in the order's own currency.
import { roundCents } from './halfCent.js';
const cents = (n) => Math.max(0, Math.round(roundCents(Number.isFinite(n) ? n : 0) * 100)); // the rounding of the order value in the receivables
const centsAsPayables = (n) => Math.max(0, Math.round(((Number.isFinite(n) ? n : 0) + Number.EPSILON) * 100));
// a supplier PO (shared/supplierInvoices.js) is rounded as in the payables; `olderCents`: an order settled when half a cent was rounded that way too (orderInvoices.js asSettled)
const centsFor = (order) => (order?.supplierPo === true || order?.olderCents === true ? centsAsPayables : cents);
const money = (c) => Math.max(0, c) / 100;
const num = (v) => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, n) : 0; }; // figures stored as text still count
const idText = (v) => v == null || typeof v === 'object' ? '' : String(v);
const roundQty = (v) => Math.round((Number.isFinite(v) ? v : 0) * 1e9) / 1e9;
const text = (v) => typeof v === 'string' ? v : '';

function linesOf(order) {
    const items = Array.isArray(order?.items) ? order.items : [];
    const seen = new Set();
    return items.flatMap((it, i) => {
        if (!it || typeof it !== 'object' || Array.isArray(it)) return [];
        let id = idText(it.id);
        if (!id || seen.has(id)) id = `#${i + 1}`;
        seen.add(id);
        const qty = num(it.alteredQty !== undefined && it.alteredQty !== null ? it.alteredQty : (num(it.quantity) || 1));
        return [{ at: i, lineId: id, description: text(it.description), unit: text(it.unit), qty,
            pricePerUnit: num(it.pricePerUnit), taxPercent: num(it.taxPercent) }];
    });
}

export function shareOut(total, weights) {
    const ws = Array.isArray(weights) ? weights.map(num) : [];
    const out = ws.map(() => 0), sum = ws.reduce((a, b) => a + b, 0);
    const t = Math.max(0, Math.floor(Number.isFinite(total) ? total : 0));
    if (!sum || !t) return out;
    const rem = [];
    let used = 0;
    ws.forEach((w, i) => {
        const exact = t * w / sum;
        out[i] = Math.floor(exact);
        used += out[i];
        rem.push([exact - out[i], i]);
    });
    rem.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let i = 0; i < t - used; i++) out[rem[i][1]]++;
    return out;
}

function figures(order) {
    const lines = linesOf(order), cents = centsFor(order);
    const rawNet = lines.map(l => l.qty * l.pricePerUnit);
    const rawVat = lines.map((l, i) => rawNet[i] * l.taxPercent / 100);
    const net = cents(rawNet.reduce((a, b) => a + b, 0));
    const gross = cents(lines.reduce((a, l) => a + l.qty * l.pricePerUnit * (1 + l.taxPercent / 100), 0));
    const vat = Math.max(0, gross - net);
    // 1% of the net, in cents; the older figure added up as the receivables did (shared/arap.js orderWhtAmountAP)
    const wht = order?.olderCents === true ? Math.round(rawNet.reduce((a, v) => a + cents(v) / 100, 0)) : cents(rawNet.reduce((a, v) => a + cents(v), 0) / 10000);
    const nets = shareOut(net, rawNet), vats = shareOut(vat, rawVat), whts = shareOut(wht, rawNet);
    const full = lines.map((l, i) => ({ ...l, net: money(nets[i]), vat: money(vats[i]), wht: money(whts[i]) }));
    return { currency: text(order?.currency) || 'L.E.', net, vat, gross, wht, lines: full };
}

function invoiceParts(invoices) {
    return (Array.isArray(invoices) ? invoices : []).flatMap(inv => Array.isArray(inv?.parts) ? inv.parts.filter(p => p && typeof p === 'object' && !Array.isArray(p)) : []);
}
function matching(p, l) { return num(p.pricePerUnit) === l.pricePerUnit && num(p.taxPercent) === l.taxPercent; }
function stateFor(fs, invoices) {
    const byLine = new Map(fs.lines.map(l => [l.lineId, []]));
    for (const p of invoiceParts(invoices)) byLine.get(idText(p.lineId))?.push(p);
    return fs.lines.map(l => {
        const ps = byLine.get(l.lineId);
        const invoiced = roundQty(ps.reduce((a, p) => a + num(p.qty), 0));
        return { ...l, invoiced, open: roundQty(Math.max(0, l.qty - invoiced)), _parts: ps };
    });
}

export function orderFigures(order) {
    const f = figures(order);
    return { currency: f.currency, net: money(f.net), vat: money(f.vat), gross: money(f.gross), wht: money(f.wht), lines: f.lines };
}

export function lineState(order, invoices) {
    const f = figures(order);
    return stateFor(f, invoices).map(({ _parts, ...l }) => l);
}

function allocateTargets(states, metric, orderCount) {
    const key = metric;
    const final = states.map(s => Math.round(s[key] * 100));
    const off = states.reduce((a, s, i) => {
        if (s.open > 0 || s._parts.some(p => !matching(p, s))) return a;
        const actual = s._parts.reduce((x, p) => x + cents(num(p[metric])), 0);
        return Math.abs(actual - final[i]) <= orderCount + 1 ? a + actual - final[i] : a;
    }, 0);
    const targets = states.map((s, i) => {
        const actual = s._parts.reduce((x, p) => x + cents(num(p[metric])), 0);
        return { actual, target: final[i] };
    });
    const weight = ({ s }) => metric === 'vat' ? s.qty * s.pricePerUnit * s.taxPercent : s.qty * s.pricePerUnit;
    const open = states.map((s, i) => ({ s, i })).filter(x => x.s.open > 0 && weight(x) > 0 && !x.s._parts.some(p => !matching(p, x.s))); // a line without tax never takes a cent of tax
    open.sort((a, b) => weight(b) - weight(a) || a.i - b.i);
    let remaining = off;
    for (const { s, i } of open) {
        if (remaining > 0) {
            const room = Math.max(0, targets[i].target - targets[i].actual);
            const take = Math.min(room, remaining);
            targets[i].target -= take;
            remaining -= take;
        } else if (remaining < 0) {
            targets[i].target += -remaining;
            remaining = 0;
        }
    }
    return targets;
}

export function quote(order, invoices, ask) {
    const f = figures(order), states = stateFor(f, invoices), cents = centsFor(order);
    if (ask != null && !Array.isArray(ask)) return { ok: false, code: 'not-a-list' };
    let requests = ask == null || ask.length === 0 ? states.filter(s => s.open > 0).map(s => ({ lineId: s.lineId, qty: s.open })) : ask;
    const requested = new Map();
    for (const a of requests) {
        const id = a && typeof a === 'object' ? a.lineId : undefined;
        const s = states.find(x => x.lineId === idText(id));
        if (!a || typeof a !== 'object' || !s) return { ok: false, code: 'unknown-line', lineId: id };
        if (requested.has(s.lineId)) return { ok: false, code: 'twice', lineId: id };
        const qv = a.qty;
        if (typeof qv !== 'number' && !(typeof qv === 'string' && /^\d+(?:\.\d+)?$/.test(qv))) return { ok: false, code: 'not-a-quantity', lineId: id };
        const q = Number(qv);
        if (!Number.isFinite(q) || q < 0) return { ok: false, code: 'not-a-quantity', lineId: id };
        if (q > s.open + 1e-9) return { ok: false, code: 'too-many', lineId: id, asked: q, open: s.open };
        if (!Number.isInteger(q) && Math.abs(q - s.open) > 1e-9) return { ok: false, code: 'not-whole', lineId: id };
        requested.set(s.lineId, Math.abs(q - s.open) <= 1e-9 ? s.open : q);
    }
    const targets = Object.fromEntries(['net', 'vat', 'wht'].map(k => [k, allocateTargets(states, k, states.length)]));
    const parts = [];
    for (let i = 0; i < states.length; i++) {
        const s = states[i], q = requested.get(s.lineId) ?? 0;
        if (!q) continue;
        const mismatch = s._parts.some(p => !matching(p, s));
        const pnet = cents(q * s.pricePerUnit), pvat = cents(q * s.pricePerUnit * s.taxPercent / 100), pwht = cents(q * s.pricePerUnit / 100);
        const values = {};
        for (const k of ['net', 'vat', 'wht']) {
            let part = ({ net: pnet, vat: pvat, wht: pwht })[k];
            if (!mismatch) {
                const already = s._parts.reduce((a, p) => a + cents(num(p[k])), 0);
                const target = targets[k][i].target;
                const cap = Math.max(0, target - already);
                part = q >= s.open - 1e-9 ? cap : Math.min(part, cap);
            }
            values[k] = money(part);
        }
        parts.push({ lineId: s.lineId, description: s.description, unit: s.unit, qty: q, pricePerUnit: s.pricePerUnit,
            taxPercent: s.taxPercent, net: values.net, vat: values.vat, wht: values.wht });
    }
    if (!parts.length || parts.every(p => p.net + p.vat === 0)) return { ok: false, code: 'nothing' };
    const net = cents(parts.reduce((a, p) => a + p.net, 0));
    const vat = cents(parts.reduce((a, p) => a + p.vat, 0));
    const wht = cents(parts.reduce((a, p) => a + p.wht, 0));
    return { ok: true, parts, net: money(net), vat: money(vat), amount: money(net + vat), wht: money(wht) };
}

export function allInvoiced(order, invoices) {
    const ss = stateFor(figures(order), invoices);
    return invoiceParts(invoices).length > 0 && ss.every(s => s.pricePerUnit <= 0 || s.open <= 1e-9);
}
