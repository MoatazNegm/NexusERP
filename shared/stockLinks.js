// ERP-IDLESS-STOCK-LINK (t155, money): a stock part without an id keeps its stored stock link on an order save and a line edit.
import { supplierRow as isBill, moneyTerms } from './owedKeepBase.js';
import { pairLinesAndParts } from './orderPermissions.js';
import { isDeadLink, holderOfLines, RECEIPT_MARK } from './deadLink.js';
import { lostParts } from './lostParts.js';
import { partRules } from './partFacts.js';
import { keepReceiptMarks } from './receiptMark.js'; // t212
const linesFor = (storedLines, sentLines) => pairLinesAndParts(storedLines, sentLines).lineOf;

const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const TERMS = ['quantity', 'unitCost', 'taxPercent'];
const NAMED = new Set(['id', 'poNumber', 'description', 'componentNumber', RECEIPT_MARK, ...LINK, ...TERMS]);
const FREE = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];

const has = (o, f) => Object.prototype.hasOwnProperty.call(o, f);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDeep = (v) => v !== null && typeof v === 'object';
const list = (v) => (Array.isArray(v) ? v : []);
const hasId = (p) => (typeof p.id === 'string' && p.id !== '') || Number.isFinite(p.id);
const isLoose = (p) => isObj(p) && !hasId(p);
const isBlank = (v) => v === undefined || v === null || v === '';
const linked = (p) => Boolean(p.allocatedFromStockOrderId);

const json = (v) => {
    try {
        return JSON.stringify(v);
    } catch {
        return 'no JSON';
    }
};

// Any JSON value as text; missing and null are blank, a value without a text form goes by its JSON.
const text = (v) => {
    if (v === undefined || v === null) return '';
    try {
        return String(v);
    } catch {
        return '\u0000' + json(v);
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
const mark = (v) => (isDeep(v) ? 'o' + json(v) : typeof v + ':' + String(v));
const marks = (p, fields) => fields.map((f) => (has(p, f) ? mark(p[f]) : undefined));

const isFree = (p) => FREE.includes(text(p.status).toUpperCase());
const owed = (p, orders, own) => {
    try {
        return Boolean(isBill(p, orders, own)) && !isFree(p);
    } catch {
        return false;
    }
};

// What pairing needs to know about one part without an id: line and at are its line and its place there, order is its place among
// all the parts it is paired with.
const describe = (p, at, line) => ({
    p,
    at,
    line,
    order: 0,
    used: false,
    bill: tidy(p.poNumber),
    lab: tidy(p.description),
    num: tidy(p.componentNumber),
    src: linked(p) ? JSON.stringify([text(p.allocatedFromStockOrderId), text(p.allocatedFromStockCompId)]) : null,
    rest: new Map(Object.keys(p).filter((f) => !NAMED.has(f)).map((f) => [f, mark(p[f])])),
    link: marks(p, LINK),
    terms: marks(p, TERMS),
});
const describeLines = (lines) => {
    const all = lines.flatMap((line) => list(line.components).flatMap((p, at) => (isLoose(p) ? [describe(p, at, line)] : [])));
    all.forEach((d, order) => { d.order = lines.length === 1 ? d.at : order; });
    return all;
};

const apart = (a, b) => a.reduce((count, value, i) => count + (value !== b[i]), 0);
const fieldsApart = (a, b) => {
    let count = 0;
    for (const f of a.keys()) count += b.get(f) !== a.get(f);
    for (const f of b.keys()) count += !a.has(f);
    return count;
};
// Lower is closer; the first difference decides. Between equals a part stays with the line its own line is paired with.
const closeness = (s, n, lineOf) => [
    Number(s.bill !== n.bill),
    Number(s.lab !== n.lab) + Number(s.num !== n.num),
    fieldsApart(s.rest, n.rest),
    apart(s.link, n.link),
    apart(s.terms, n.terms),
    Number(lineOf.get(n.line) !== s.line),
    Number(s.at !== n.at),
    s.order,
    n.order,
];
const byCloseness = (a, b) => {
    const i = a.score.findIndex((value, at) => value !== b.score[at]);
    return i < 0 ? 0 : a.score[i] - b.score[i];
};

// One to one, the closest allowed pair first. Parts paired here are used up.
const pairUp = (stored, sent, lineOf, allowed) => {
    const open = [];
    for (const s of stored) {
        for (const n of sent) {
            if (!s.used && !n.used && allowed(s, n)) open.push({ s, n, score: closeness(s, n, lineOf) });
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

const copyOf = (v) => {
    try {
        return JSON.parse(JSON.stringify(v));
    } catch {
        return v;
    }
};

const putBack = (pair, orders, own) => {
    const s = pair.s, n = pair.n, was = s.p, now = n.p;
    if (s.src === null || !owed(was, orders, own) || !owed(now, orders, own)) return;
    if (isBlank(now.status) && !isBlank(was.status)) return;
    if (n.src === null && isOther(s, n)) return;
    for (const f of LINK) {
        if (!has(was, f)) delete now[f];
        else now[f] = isDeep(was[f]) ? copyOf(was[f]) : was[f];
    }
    if (was[RECEIPT_MARK] === true) now[RECEIPT_MARK] = true;
};

// --- A cheaper part in the place of an owed stock part ---
// putBackLinks sees which sent part takes the place of which stored one, owedPartsRefusal refuses: the finding is kept here per sent part.
const takenCheaper = new WeakMap();

// A figure that cannot be turned into a number reads 0.
const safe = (v) => {
    try {
        Number(v);
        return v;
    } catch {
        return 0;
    }
};
const weigh = (lines, orders, own) => describeLines(lines).map((d) => {
    const { unitCost, taxPercent } = moneyTerms({ unitCost: safe(d.p.unitCost), taxPercent: safe(d.p.taxPercent) });
    const same = JSON.stringify([d.bill, d.lab, d.num, d.terms, [...d.rest].sort((a, b) => (a[0] < b[0] ? -1 : 1))]);
    return { ...d, unitCost, taxPercent, same, guarded: d.src !== null && owed(d.p, orders, own) && !isDeadLink(d.p, orders, own) };
});
const isCheaper = (s, n) => n.unitCost < s.unitCost || n.taxPercent < s.taxPercent;
// The two refused cases: the stored part would no longer count as owed, or another part that is still owed replaces a part with a PO number.
const isLoss = (s, n, orders, own) => n.src === null && isCheaper(s, n) &&
    (isOther(s, n) ? s.bill !== '' && !isFree(n.p) : !owed(n.p, orders, own) || isBlank(n.p.status));

// How surely a sent part stands for a stored one, 0 is the surest: by name, then by PO number, OTHER is another part.
const OTHER = 6;
const rankOf = (s, n) => {
    const billOff = Number(n.bill !== '' && n.bill !== s.bill);
    if (n.lab === s.lab || (n.num !== '' && n.num === s.num)) return 2 * (Number(n.lab !== s.lab) + Number(n.num !== s.num)) + billOff;
    return n.bill === '' ? OTHER : 4 + billOff;
};

// Gives as many of `askers` as possible a holder of their own, the first askers first; the pairs are used up. Returns the askers left over.
// Exported for its own test only.
export const settle = (askers, holders, ok) => {
    const owner = new Map();
    // Worked out once per asker: the holders it may have, and how many of the first ones are taken (a taken holder never gets free again).
    const wishes = new Map(askers.map((asker) => [asker, { fit: holders.filter((h) => ok(asker, h)), taken: 0 }]));
    // Depth first with a list of the steps taken, not by recursion: a chain can be as long as the line has parts.
    const place = (first, seen) => {
        const trail = [{ asker: first, at: 0, holder: null }];
        while (trail.length) {
            const step = trail[trail.length - 1];
            const wish = wishes.get(step.asker);
            while (wish.taken < wish.fit.length && owner.has(wish.fit[wish.taken])) wish.taken += 1;
            if (wish.taken < wish.fit.length) {
                step.holder = wish.fit[wish.taken];
                for (const { asker, holder } of trail) owner.set(holder, asker); // each takes over the holder it asked for
                return true;
            }
            while (step.at < wish.fit.length && seen.has(wish.fit[step.at])) step.at += 1;
            if (step.at === wish.fit.length) { trail.pop(); continue; }
            step.holder = wish.fit[step.at];
            seen.add(step.holder);
            trail.push({ asker: owner.get(step.holder), at: 0, holder: null });
        }
        return false;
    };
    // What a search in vain has seen leads to no free holder later either, so the next searches skip it.
    let vain = new Set();
    const left = askers.filter((asker) => {
        const seen = new Set(vain);
        if (place(asker, seen)) return false;
        vain = seen;
        return true;
    });
    for (const [holder, asker] of owner) holder.used = asker.used = true;
    return left;
};

const unused = (d) => !d.used;
// Settles the parts of one line (or of the lines that share one id) that stand for each other at one rank. Returns the pairs [stored, sent] that are a loss.
const lossesAt = (rank, stored, sent, lineOf, orders, own) => {
    const at = (s, n) => rankOf(s, n) === rank;
    const guarded = stored.filter((s) => unused(s) && s.guarded).sort((a, b) => b.unitCost - a.unitCost || b.taxPercent - a.taxPercent);
    const plain = stored.filter((s) => unused(s) && !s.guarded);
    const open = sent.filter(unused).sort((a, b) => a.unitCost - b.unitCost || a.taxPercent - b.taxPercent);
    const nearest = (n) => Math.min(...guarded.filter((s) => unused(s) && at(s, n)).map((s) => fieldsApart(s.rest, n.rest)));

    // An edited part that is not protected keeps its own sent part when that one is closer to it.
    const limit = new Map(open.map((n) => [n, nearest(n)]));
    pairUp(plain, open, lineOf, (c, n) => at(c, n) && fieldsApart(c.rest, n.rest) < limit.get(n));
    // A protected part that is there without being cheaper has its own sent part; the others are added parts.
    if (rank < OTHER) settle(guarded, open.filter(unused), (s, n) => at(s, n) && !isCheaper(s, n));

    const gone = guarded.filter(unused);
    const victim = (n) => gone.find((s) => at(s, n) && isLoss(s, n, orders, own));
    const suspects = open.filter((n) => unused(n) && victim(n));
    const reach = new Map(suspects.map((n) => [n, nearest(n)]));
    // A suspect is cleared by a missing part it is no loss for, or by one that is not protected and as close. One that owes nothing never
    // stands for a sent part that owes.
    const left = settle(suspects, [...gone, ...plain.filter(unused)], (n, s) => at(s, n) && (s.guarded ? !isLoss(s, n, orders, own)
        : fieldsApart(s.rest, n.rest) === reach.get(n) && (!isFree(s.p) || isFree(n.p))));
    const losses = left.map((n) => [victim(n), n]);
    if (rank < OTHER) {
        for (const n of open) if (gone.some((s) => unused(s) && at(s, n))) n.used = true; // it stands for that part, not for one of a later rank
        pairUp(plain, open, lineOf, at);
    }
    return losses;
};

// groups: the lines whose parts are paired together, see groupsOf.
const lossesOf = (sentLines, groups, lineOf, orders, own) => {
    const lines = groups.map((group) => ({ stored: weigh(group.stored, orders, own), group }));
    if (!lines.some((line) => line.stored.some((s) => s.guarded))) return [];
    for (const line of lines) line.sent = weigh(line.group.sent, orders, own);
    const grouped = new Set(groups.flatMap((group) => group.sent));
    const added = sentLines.filter((line) => !grouped.has(line)).flatMap((line) => weigh([line], orders, own));
    const placeOf = new Map(sentLines.map((line, at) => [line, at]));
    // First the parts sent as they are, with or without their link, then the edited ones that carry it.
    const sameSource = (s, n) => s.src !== null && s.src === n.src;
    const asItIs = (s, n) => n.src === null && n.same === s.same;
    for (const { stored, sent } of lines) {
        pairUp(stored, sent, lineOf, (s, n) => n.src === s.src && n.same === s.same);
        pairUp(stored, sent, lineOf, asItIs);
        pairUp(stored, sent, lineOf, sameSource);
    }
    // A part moved to another line is still there.
    const moved = [...lines.flatMap((line) => line.sent), ...added].sort((a, b) => placeOf.get(a.line) - placeOf.get(b.line));
    pairUp(lines.flatMap((line) => line.stored.filter((s) => s.guarded)), moved, lineOf, (s, n) => sameSource(s, n) || asItIs(s, n));

    return lines.flatMap(({ stored, sent }) => {
        const known = new Set(stored.map((s) => s.src));
        const open = sent.filter((n) => n.src === null || !known.has(n.src));
        const losses = [];
        for (let rank = 0; rank <= OTHER; rank += 1) {
            if (stored.some((s) => unused(s) && s.guarded) && open.some(unused)) losses.push(...lossesAt(rank, stored, open, lineOf, orders, own));
        }
        return losses;
    });
};

// The stored parts whose place a cheaper part takes in sentLines, as the last putBackLinks on these parts found them.
// Each finding is given once: reading it drops it, so that it never counts for a later request with the same part objects.
export const takeCheaperNotes = (sentLines) =>
    list(sentLines).flatMap((line) => (isObj(line) ? list(line.components) : [])).flatMap((p) => {
        const was = takenCheaper.get(p);
        takenCheaper.delete(p);
        return was ?? [];
    });

const flatParts = (lines) => list(lines).filter(isObj).flatMap((line) => list(line.components).filter(isObj));

// Notes the replaced parts beside the cheaper ones; a sent part that has a note already keeps it and gets the others as well.
const noteReplaced = (storedLines, sentLines, orders, own) => {
    const stored = flatParts(storedLines);
    for (const [was, now] of lostParts(stored, flatParts(sentLines), partRules(stored, orders, own))) {
        const noted = [takenCheaper.get(now) ?? []].flat();
        if (!noted.includes(was)) takenCheaper.set(now, [...noted, was]);
    }
};

// Lines whose id has no text form keep their place but are not shown to linesFor, which needs the text.
const readable = (lines) => list(lines).map((l) => (isObj(l) && !textless(l.id) ? l : null));

const lineKey = (line) => (isObj(line) && !isBlank(line.id) ? text(line.id) : null);

// The parts of these stored lines and of these sent lines are paired together.
const putBackAmong = (storedLines, sentLines, lineOf, orders, own) => {
    const stored = describeLines(storedLines);
    if (!stored.some((s) => s.src !== null && owed(s.p, orders, own))) return;
    const sent = describeLines(sentLines);
    const known = new Set(stored.map((s) => s.src));
    const pairs = [
        ...pairUp(stored, sent, lineOf, (s, n) => s.src !== null && s.src === n.src),
        ...pairUp(stored, sent, lineOf, (s, n) => n.src === null || (s.src !== null && !known.has(n.src))),
    ];
    pairs.forEach((pair) => putBack(pair, orders, own));
};

// Which lines have their parts paired together: a line goes with the one it is paired with; when several stored lines hold its id, all
// lines of that id go together.
const groupsOf = (stored, sent, lineOf) => {
    const done = new Set();
    const groups = [];
    lineOf.forEach((storedLine, sentLine) => {
        const key = lineKey(storedLine);
        if (done.has(key)) return;
        const ofKey = (lines) => lines.filter((line) => lineKey(line) === key);
        const twins = key === null ? [] : ofKey(stored);
        if (twins.length < 2) {
            groups.push({ stored: [storedLine], sent: [sentLine] });
            return;
        }
        done.add(key);
        groups.push({ stored: twins, sent: ofKey(sent) });
    });
    return groups;
};

// Gives the sent parts without an id their stored link back. Changes sentLines in place, never storedLines.
// Also notes the cheaper parts that take the place of an owed stock part, and the replaced parts, for owedPartsRefusal.
export function putBackLinks(storedLines, sentLines, orders) {
    keepReceiptMarks(storedLines, sentLines); // t212 (money): first, so that every rule below reads the server's own mark
    const own = holderOfLines(storedLines, orders);
    const stored = readable(storedLines), sent = readable(sentLines);
    const lineOf = linesFor(stored, sent);
    const groups = groupsOf(stored, sent, lineOf);
    const sentObjects = list(sentLines).filter(isObj);
    sentObjects.forEach((line) => list(line.components).forEach((p) => takenCheaper.delete(p)));
    lossesOf(sentObjects, groups, lineOf, orders, own).forEach(([s, n]) => takenCheaper.set(n.p, s.p));
    noteReplaced(storedLines, sentLines, orders, own);

    groups.forEach((group) => putBackAmong(group.stored, group.sent, lineOf, orders, own));
}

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
