// v1.0001301 (R38 B8, background threshold check overwrite): merge what a background job changed into a FRESH copy
// of the database, so a user's change saved while the job was waiting (mail send) is never undone.
//
// Use: base = deep copy of the DB taken right after the job read it; mine = the job's copy after its changes;
// fresh = the DB read again just before writing. mergeBackgroundChanges(base, mine, fresh) applies base->mine to
// fresh and returns fresh (do the fresh read, the merge and the write with no await in between).
// Rules:
// - a place the job did not touch keeps the fresh (user) value;
// - a value the job changed is applied only if the fresh value is still the one the job read; if the user changed
//   the same value meanwhile, the user's value stays (the next check sees it again);
// - lists of records with an id: records the job added are appended unless the fresh list already holds the same id
//   (or the same journalKey, so an alert record is never doubled); records the job changed are merged into the fresh
//   record of the same id; a record the user deleted meanwhile stays deleted; a record the job removed is removed
//   only if the user did not change it;
// - other lists (e.g. order.logs): lines the job appended at the end are appended to the fresh list.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function deepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
        return true;
    }
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
        if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
        if (!deepEqual(a[k], b[k])) return false;
    }
    return true;
}

const hasId = (x) => isObj(x) && (typeof x.id === 'string' || typeof x.id === 'number');
const idList = (arr) => arr.length > 0 && arr.every(hasId);

function mergeArray(base, mine, fresh) {
    if (!Array.isArray(fresh)) return deepEqual(fresh, base) ? mine : fresh;
    if ((base.length === 0 || idList(base)) && idList(mine) && (fresh.length === 0 || idList(fresh))) {
        const baseById = new Map(base.map(x => [String(x.id), x]));
        const mineIds = new Set(mine.map(x => String(x.id)));
        const freshIdx = new Map(fresh.map((x, i) => [String(x.id), i]));
        const freshKeys = new Set(fresh.filter(x => x.journalKey !== undefined && x.journalKey !== null).map(x => x.journalKey));
        for (const m of mine) {
            const id = String(m.id);
            const b = baseById.get(id);
            if (b === undefined) {
                if (freshIdx.has(id)) continue;
                if (m.journalKey !== undefined && m.journalKey !== null && freshKeys.has(m.journalKey)) continue;
                fresh.push(m);
                freshIdx.set(id, fresh.length - 1);
                if (m.journalKey !== undefined && m.journalKey !== null) freshKeys.add(m.journalKey);
            } else if (!deepEqual(b, m) && freshIdx.has(id)) {
                const i = freshIdx.get(id);
                fresh[i] = mergeValue(b, m, fresh[i]);
            }
        }
        const removed = base.filter(b => !mineIds.has(String(b.id)));
        for (const b of removed) {
            const i = fresh.findIndex(x => String(x.id) === String(b.id));
            if (i >= 0 && deepEqual(fresh[i], b)) fresh.splice(i, 1);
        }
        return fresh;
    }
    // Plain list: the job only appended at the end -> append the same lines to the fresh list.
    if (mine.length >= base.length && base.every((b, i) => deepEqual(b, mine[i]))) {
        for (const m of mine.slice(base.length)) fresh.push(m);
        return fresh;
    }
    return deepEqual(fresh, base) ? mine : fresh;
}

function mergeObject(base, mine, fresh) {
    const keys = new Set([...Object.keys(base), ...Object.keys(mine)]);
    for (const k of keys) {
        const inB = Object.prototype.hasOwnProperty.call(base, k);
        const inM = Object.prototype.hasOwnProperty.call(mine, k);
        const inF = Object.prototype.hasOwnProperty.call(fresh, k);
        if (inB && inM && deepEqual(base[k], mine[k])) continue;          // not touched by the job
        if (inB && !inM) {                                                  // the job removed the key
            if (inF && deepEqual(fresh[k], base[k])) delete fresh[k];
            continue;
        }
        if (!inB) {                                                         // the job added the key
            if (!inF) { fresh[k] = mine[k]; continue; }
            if (Array.isArray(mine[k]) && Array.isArray(fresh[k])) { fresh[k] = mergeArray([], mine[k], fresh[k]); continue; }
            if (isObj(mine[k]) && isObj(fresh[k])) { fresh[k] = mergeObject({}, mine[k], fresh[k]); continue; }
            continue;                                                       // the user set it too: keep the user's value
        }
        if (!inF) continue;                                                 // the user removed it meanwhile
        fresh[k] = mergeValue(base[k], mine[k], fresh[k]);
    }
    return fresh;
}

function mergeValue(base, mine, fresh) {
    if (deepEqual(base, mine)) return fresh;
    if (Array.isArray(base) && Array.isArray(mine)) return mergeArray(base, mine, fresh);
    if (isObj(base) && isObj(mine) && isObj(fresh)) return mergeObject(base, mine, fresh);
    return deepEqual(fresh, base) ? mine : fresh;
}

export function mergeBackgroundChanges(base, mine, fresh) {
    if (fresh === mine) return mine;
    if (!isObj(base) || !isObj(mine) || !isObj(fresh)) return mine;
    return mergeObject(base, mine, fresh);
}
