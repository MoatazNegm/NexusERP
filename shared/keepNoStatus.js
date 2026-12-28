// A stored part with no status that owes money keeps having no status through a save. See TASK.md.
import { owesMoney, NOT_OWED_STATUSES } from './keepNoStatusHelpers.js';
import { holderOfLines } from './deadLink.js';

const isPart = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
// '' = none given; null = odd (an object), which is equal to nothing.
const textOf = (v) => (v == null ? '' : (typeof v === 'object' || typeof v === 'function' ? null : String(v)));
// Bad data in one entry must not stop the save or the other entries.
const skipOdd = (fn) => { try { fn(); } catch { /* odd entry */ } };

// Every part that can be matched, in order over all lines, with where it sits.
const listParts = (lines) => {
    const out = [];
    if (!Array.isArray(lines)) return out;
    lines.forEach((l, lineAt) => skipOdd(() => {
        if (!isPart(l) || !Array.isArray(l.components)) return;
        const lineId = textOf(l.id);
        const where = lineId ? ['id', lineId] : ['at', lineAt];
        l.components.forEach((part, at) => skipOdd(() => {
            if (!isPart(part)) return;
            const id = textOf(part.id);
            if (id === null) return;
            const desc = id ? null : textOf(part.description);
            out.push({ part, id, where, at, desc });
        }));
    }));
    return out;
};

// Pairs the k-th stored entry with the k-th sent entry of the same key; a null key pairs nothing.
const pairByKey = (stored, sent, keyOf, pairs) => {
    const waiting = new Map();
    for (const s of sent) {
        const key = pairs.sent.has(s) ? null : keyOf(s);
        if (key === null) continue;
        if (!waiting.has(key)) waiting.set(key, []);
        waiting.get(key).push(s);
    }
    const taken = new Map();
    for (const t of stored) {
        const key = pairs.stored.has(t) ? null : keyOf(t);
        if (key === null) continue;
        const k = taken.get(key) || 0;
        taken.set(key, k + 1);
        const s = waiting.get(key)?.[k];
        if (!s) continue;
        pairs.stored.set(t, s);
        pairs.sent.add(s);
    }
};

const matchParts = (stored, sent) => {
    const pairs = { stored: new Map(), sent: new Set() };
    pairByKey(stored, sent, (e) => (e.id ? JSON.stringify(['id', e.id]) : null), pairs);
    pairByKey(stored, sent, (e) => (!e.id && e.desc !== null ? JSON.stringify(['desc', e.where, e.desc]) : null), pairs);
    pairByKey(stored, sent, (e) => (!e.id ? JSON.stringify(['pos', e.where, e.at]) : null), pairs);
    return pairs.stored;
};

export const planKeepNoStatus = (storedLines, nextLines, orders) => {
    const keep = [];
    const holder = holderOfLines(storedLines, orders);
    for (const [{ part: before }, { part: after }] of matchParts(listParts(storedLines), listParts(nextLines))) {
        skipOdd(() => {
            if (after.status || before.status || !owesMoney(before, orders, holder)) return;
            keep.push({ after, had: Object.hasOwn(before, 'status'), status: before.status });
        });
    }
    return () => keep.forEach(({ after, had, status }) => skipOdd(() => {
        if (!NOT_OWED_STATUSES.includes(String(after.status).toUpperCase())) return;
        if (had) after.status = status;
        else delete after.status;
    }));
};
