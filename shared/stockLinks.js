// ERP-IDLESS-STOCK-LINK (t155, money): a stock part without an id keeps its stored stock link on an order save and a line edit.
import { supplierRow as isBill } from './owedKeepBase.js';
import { pairLinesAndParts } from './orderPermissions.js';
const linesFor = (storedLines, sentLines) => pairLinesAndParts(storedLines, sentLines).lineOf;

const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const TERMS = ['quantity', 'unitCost', 'taxPercent'];
const NAMED = new Set(['id', 'poNumber', 'description', 'componentNumber', ...LINK, ...TERMS]);
const FREE = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];

const has = (o, f) => Object.prototype.hasOwnProperty.call(o, f);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDeep = (v) => v !== null && typeof v === 'object';
const list = (v) => (Array.isArray(v) ? v : []);
const hasId = (p) => (typeof p.id === 'string' && p.id !== '') || Number.isFinite(p.id);
const isLoose = (p) => isObj(p) && !hasId(p);
const isBlank = (v) => v === undefined || v === null || v === '';
const linked = (p) => Boolean(p.allocatedFromStockOrderId);

// Any JSON value as text; missing and null are blank, a value without a text form goes by its JSON.
const text = (v) => {
    if (v === undefined || v === null) return '';
    try {
        return String(v);
    } catch {
        return '\u0000' + JSON.stringify(v);
    }
};
const tidy = (v) => text(v).trim().toLowerCase();
const textless = (v) => {
    try {
        String(v);
        return false;
    } catch {
        return true;
    }
};

// Two field values are the same when their marks are; a missing field has no mark.
const mark = (v) => (isDeep(v) ? 'o' + JSON.stringify(v) : typeof v + ':' + String(v));
const marks = (p, fields) => fields.map((f) => (has(p, f) ? mark(p[f]) : undefined));

const owed = (p) => {
    try {
        return Boolean(isBill(p)) && !FREE.includes(text(p.status).toUpperCase());
    } catch {
        return false;
    }
};

// What pairing needs to know about one part without an id.
const describe = (p, at) => ({
    p,
    at,
    used: false,
    bill: tidy(p.poNumber),
    lab: tidy(p.description),
    num: tidy(p.componentNumber),
    src: linked(p) ? JSON.stringify([text(p.allocatedFromStockOrderId), text(p.allocatedFromStockCompId)]) : null,
    rest: new Map(Object.keys(p).filter((f) => !NAMED.has(f)).map((f) => [f, mark(p[f])])),
    link: marks(p, LINK),
    terms: marks(p, TERMS),
});
const describeLine = (line) => list(line.components).flatMap((p, at) => (isLoose(p) ? [describe(p, at)] : []));

const apart = (a, b) => a.reduce((count, value, i) => count + (value !== b[i]), 0);
const fieldsApart = (a, b) => {
    let count = 0;
    for (const f of a.keys()) count += b.get(f) !== a.get(f);
    for (const f of b.keys()) count += !a.has(f);
    return count;
};
// Lower is closer; the first difference decides.
const closeness = (s, n) => [
    Number(s.bill !== n.bill),
    Number(s.lab !== n.lab) + Number(s.num !== n.num),
    fieldsApart(s.rest, n.rest),
    apart(s.link, n.link),
    apart(s.terms, n.terms),
    Number(s.at !== n.at),
    s.at,
    n.at,
];
const byCloseness = (a, b) => {
    const i = a.score.findIndex((value, at) => value !== b.score[at]);
    return i < 0 ? 0 : a.score[i] - b.score[i];
};

// One to one, the closest allowed pair first. Parts paired here are used up.
const pairUp = (stored, sent, allowed) => {
    const open = [];
    for (const s of stored) {
        for (const n of sent) {
            if (!s.used && !n.used && allowed(s, n)) open.push({ s, n, score: closeness(s, n) });
        }
    }
    return open.sort(byCloseness).filter((pair) => {
        if (pair.s.used || pair.n.used) return false;
        pair.s.used = pair.n.used = true;
        return true;
    });
};

// A part put in the place of the stored one.
const isOther = (s, n) => n.bill === '' && n.lab !== s.lab && (n.num === '' || n.num !== s.num);

const putBack = (pair) => {
    const s = pair.s, n = pair.n, was = s.p, now = n.p;
    if (s.src === null || !owed(was) || !owed(now)) return;
    if (isBlank(now.status) && !isBlank(was.status)) return;
    if (n.src === null && isOther(s, n)) return;
    for (const f of LINK) {
        if (!has(was, f)) delete now[f];
        else now[f] = isDeep(was[f]) ? JSON.parse(JSON.stringify(was[f])) : was[f];
    }
};

// Lines whose id has no text form keep their place but are not shown to linesFor, which needs the text.
const readable = (lines) => list(lines).map((l) => (isObj(l) && !textless(l.id) ? l : null));

// Gives the sent parts without an id their stored link back. Changes sentLines in place, never storedLines.
export function putBackLinks(storedLines, sentLines) {
    linesFor(readable(storedLines), readable(sentLines)).forEach((storedLine, sentLine) => {
        const stored = describeLine(storedLine);
        if (!stored.some((s) => s.src !== null && owed(s.p))) return;
        const sent = describeLine(sentLine);
        const known = new Set(stored.map((s) => s.src));
        const pairs = [
            ...pairUp(stored, sent, (s, n) => s.src !== null && s.src === n.src),
            ...pairUp(stored, sent, (s, n) => n.src === null || (s.src !== null && !known.has(n.src))),
        ];
        pairs.forEach(putBack);
    });
}

const lineKey = (line) => (isObj(line) && !isBlank(line.id) ? text(line.id) : null);
const linkKey = (p) => JSON.stringify(marks(p, LINK));
// One slot per stored part with a link; a slot can answer for one next part. Its place is the one in the parts of its own line, also when
// the slots of several lines with the same id are put together.
const slotsOf = (line) =>
    isObj(line) ? list(line.components).flatMap((p, place) => (isLoose(p) && linked(p) ? [{ key: linkKey(p), place, used: false }] : [])) : [];

// The parts without an id in nextLines that may keep the link they carry (a Set of those part objects). Changes nothing.
export function linkKeepers(storedLines, nextLines) {
    const stored = list(storedLines), next = list(nextLines);
    const held = stored.map(slotsOf);
    const byKey = new Map();
    stored.forEach((line, at) => {
        const key = lineKey(line);
        if (key === null) return;
        if (!byKey.has(key)) byKey.set(key, []);
        for (const slot of held[at]) byKey.get(key).push(slot);
    });
    const nextKeys = new Set(next.map(lineKey));
    // the stored line of the same id, else the one at this place if the line was renamed
    const slotsFor = (line, at) => {
        const key = lineKey(line);
        if (key === null) return null;
        if (byKey.has(key)) return byKey.get(key);
        const old = lineKey(stored[at]);
        return old !== null && !nextKeys.has(old) ? held[at] : null;
    };

    const waiting = next.flatMap((line, at) => {
        const slots = slotsFor(line, at);
        if (!slots) return [];
        return list(line.components).flatMap((p, place) => (isLoose(p) ? [{ p, place, slots, key: linkKey(p) }] : []));
    });
    const keepers = new Set();
    // first the parts at the same place, then the others in their order
    for (const samePlace of [true, false]) {
        for (const w of waiting) {
            if (keepers.has(w.p)) continue;
            const slot = w.slots.find((s) => !s.used && s.key === w.key && (!samePlace || s.place === w.place));
            if (!slot) continue;
            slot.used = true;
            keepers.add(w.p);
        }
    }
    return keepers;
}
