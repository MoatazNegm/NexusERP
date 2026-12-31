// A stored part with no status that carries an amount keeps having no status through a save.
import { owesMoney, NOT_OWED_STATUSES } from './keepNoStatusHelpers.js';
import { holderOfLines } from './deadLink.js';

const isPiece = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
// '' = none given; null = odd (an object), which is equal to nothing.
const textOf = (v) => (v == null ? '' : (typeof v === 'object' || typeof v === 'function' ? null : String(v)));
// Bad data in one entry must not stop the save or the other entries.
const skipOdd = (fn) => { try { fn(); } catch { /* odd entry */ } };

// Every part that can be matched, in order over all rows, with where it sits.
const listPieces = (rows) => {
    const out = [];
    if (!Array.isArray(rows)) return out;
    rows.forEach((l, rowAt) => skipOdd(() => {
        if (!isPiece(l) || !Array.isArray(l.components)) return;
        const rowId = textOf(l.id) || '';
        const row = rowId ? `id:${rowId}` : `at:${rowAt}`;
        l.components.forEach((part, at) => skipOdd(() => {
            if (!isPiece(part)) return;
            const id = textOf(part.id);
            if (id === null) return;
            out.push({ part, id, group: id ? `id:${id}` : `row:${rowId}`, row, at });
        }));
    }));
    return out;
};

// A value as it is compared: '' = none, null = cannot be compared, which is equal to nothing.
const valueOf = (part, field) => {
    try {
        const v = Object.hasOwn(part, field) ? part[field] : undefined;
        if (v == null || v === '') return '';
        if (typeof v === 'function') return null;
        if (typeof v !== 'object') return `text:${String(v)}`;
        const json = JSON.stringify(v);
        return json === undefined ? null : `json:${json}`;
    } catch {
        return null;
    }
};

// Reads once what is compared of a part; `same` is equal for two components with no difference.
const describe = (entry) => {
    const { part } = entry;
    const fields = new Map();
    let names = [];
    skipOdd(() => { names = Object.keys(part); });
    for (const name of names) {
        if (name === 'id' || name === 'supplierId' || name === 'supplierName') continue;
        const value = valueOf(part, name);
        if (value !== '') fields.set(name, value);
    }
    const owner = [valueOf(part, 'supplierId'), valueOf(part, 'supplierName')];
    let text = null;
    skipOdd(() => { text = textOf(part.description); });
    let same = null;
    if (!owner.includes(null) && ![...fields.values()].includes(null)) {
        skipOdd(() => { same = JSON.stringify([owner, [...fields.keys()].sort().map((name) => [name, fields.get(name)])]); });
    }
    Object.assign(entry, { fields, owner, text, same });
};

const equal = (a, b) => a !== null && a === b;

const differences = (a, b) => {
    let n = equal(a.owner[0], b.owner[0]) && equal(a.owner[1], b.owner[1]) ? 0 : 1;
    for (const [name, value] of a.fields) if (!equal(value, b.fields.get(name))) n += 1;
    for (const name of b.fields.keys()) if (!a.fields.has(name)) n += 1;
    return n;
};

// Among pairs equally far apart: same row before others, then same position before others.
const TIERS = [
    (e) => `${e.at} ${e.row}`,
    (e) => e.row,
    (e) => String(e.at),
    () => '',
];
const tierOf = (t, s) => (t.row === s.row ? 0 : 2) + (t.at === s.at ? 0 : 1);

// Pieces with no difference, without comparing every pair: each stored one takes the first free sent one, tier by tier.
const matchEqual = (stored, sent, match) => {
    for (const keyOf of TIERS) {
        const waiting = new Map();
        for (const s of sent) {
            if (s.taken || s.same === null) continue;
            const key = `${keyOf(s)}\n${s.same}`;
            if (!waiting.has(key)) waiting.set(key, { list: [], next: 0 });
            waiting.get(key).list.push(s);
        }
        for (const t of stored) {
            if (t.taken || t.same === null) continue;
            const queue = waiting.get(`${keyOf(t)}\n${t.same}`);
            if (queue && queue.next < queue.list.length) match(t, queue.list[queue.next++]);
        }
    }
};

// All other pairs, closest first; within a bucket they keep the order of the stored, then of the sent components.
const matchChanged = (stored, sent, match) => {
    const buckets = [];
    for (const t of stored) {
        for (const s of sent) {
            const n = differences(t, s);
            const tier = tierOf(t, s);
            // Without an id, components far apart need the same place or the same text.
            if (!t.id && n > 2 && tier !== 0 && !equal(t.text, s.text)) continue;
            const rank = n * TIERS.length + tier;
            (buckets[rank] ||= []).push([t, s]);
        }
    }
    // forEach skips the ranks that no pair has.
    buckets.forEach((pairs) => {
        for (const [t, s] of pairs) if (!t.taken && !s.taken) match(t, s);
    });
};

const hasStatus = ({ part }) => part.status != null && part.status !== '';
const carriesNothing = ({ part }) => {
    try {
        return NOT_OWED_STATUSES.includes(String(part.status).toUpperCase());
    } catch {
        return false;
    }
};

// Stored part -> the sent part that stands for it, for one group.
const matchGroup = ({ stored, sent }, pairs) => {
    stored.forEach(describe);
    sent.forEach(describe);
    const partner = new Map();
    const match = (t, s) => {
        t.taken = true;
        s.taken = true;
        partner.set(t, s).set(s, t);
        pairs.push([t, s]);
    };
    matchEqual(stored, sent, match);
    matchChanged(stored.filter((t) => !t.taken), sent.filter((s) => !s.taken), match);

    // Second look: an amount must not stay behind while a sent part without a status stands for nothing without a status.
    const left = stored.filter((t) => t.due && (!partner.has(t) || carriesNothing(partner.get(t))));
    if (!left.length) return;
    const open = sent.filter((s) => !hasStatus(s) && (!partner.has(s) || hasStatus(partner.get(s))));
    for (const entry of [...left, ...open]) entry.taken = false;
    matchChanged(left, open, match);
};

// True when this stored part has no status and carries an amount, so it may be put back.
const carries = (part, orders, holder) => {
    try {
        return !part.status && Boolean(owesMoney(part, orders, holder));
    } catch {
        return false;
    }
};

const matchPieces = (stored, sent, orders, holder) => {
    const groups = new Map();
    for (const t of stored) {
        if (!groups.has(t.group)) groups.set(t.group, { stored: [], sent: [] });
        groups.get(t.group).stored.push(t);
    }
    for (const s of sent) groups.get(s.group)?.sent.push(s);
    const pairs = [];
    for (const group of groups.values()) {
        skipOdd(() => {
            for (const t of group.stored) t.due = carries(t.part, orders, holder);
            if (group.sent.length && group.stored.some((t) => t.due)) matchGroup(group, pairs);
        });
    }
    return pairs;
};

export const planKeepNoStatus = (storedLines, nextLines, orders) => {
    const holder = holderOfLines(storedLines, orders);
    const keep = [];
    for (const [{ part: before, due }, { part: after }] of matchPieces(listPieces(storedLines), listPieces(nextLines), orders, holder)) {
        skipOdd(() => {
            if (!due || after.status) return;
            keep.push({ after, had: Object.hasOwn(before, 'status'), status: before.status });
        });
    }
    return () => keep.forEach(({ after, had, status }) => skipOdd(() => {
        if (!carriesNothing({ part: after })) return;
        if (had) after.status = status;
        else delete after.status;
    }));
};
