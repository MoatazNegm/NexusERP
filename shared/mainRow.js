// Saves the row 'live' of the shared table and keeps safety copies of what it held before.

const KEEP = 10; // never fewer of the newest copies stay
const MAX_DROP = 500; // at most this many copies are deleted in one save
const COPY_ID = /^live\.(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/;

// The day of a safety copy (UTC), or null when the id is not one or its time does not exist.
const dayOf = (id) => {
    const m = typeof id === 'string' ? COPY_ID.exec(id) : null;
    if (!m) return null;
    const iso = `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`, ms = Date.parse(iso);
    // a time that does not exist (31 February, hour 24) is refused or rolls over to another one
    return !Number.isNaN(ms) && new Date(ms).toISOString() === iso ? m[1] : null;
};

const revisionOf = (value) => {
    const n = typeof value === 'bigint' ? Number(value) : value;
    return typeof n === 'number' && !Number.isNaN(n) ? n : 0;
};

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Which safety copies may be deleted. rows: [{ id, revision }, ...] of the table, in any order. Answer: the ids that may go, oldest first.
export const oldCopies = (rows, keep = KEEP) => {
    const found = new Map(); // id -> { id, day, revision }; an id counts once, with its highest revision
    for (const row of Array.isArray(rows) ? rows : []) {
        const id = row?.id, day = dayOf(id);
        if (day === null) continue;
        const revision = revisionOf(row.revision), seen = found.get(id);
        if (!seen || revision > seen.revision) found.set(id, { id, day, revision });
    }
    const count = typeof keep === 'number' && keep > KEEP ? Math.ceil(keep) : KEEP;
    const oldestFirst = [...found.values()].sort(byId);
    const byTime = [...oldestFirst].reverse();
    // higher revision is newer, equal revisions go by the time (Infinity - Infinity is NaN, so no subtraction)
    const byRevision = [...oldestFirst].sort((a, b) => (a.revision === b.revision ? byId(b, a) : a.revision > b.revision ? -1 : 1));
    // the server clock can be wrong: a copy that stays by the time or by the revision stays
    const stays = new Set();
    for (const newestFirst of [byTime, byRevision]) {
        const days = new Set();
        newestFirst.forEach(({ id, day }, i) => {
            if (i < count || !days.has(day)) stays.add(id);
            days.add(day);
        });
    }
    return oldestFirst.filter(({ id }) => !stays.has(id)).map(({ id }) => id);
};

// base: the revision the sender last saw (null: there is no row yet). keep: how many of the newest copies stay (0: no copies are made).
// whole: the text is a restore; what it replaces is kept for ever.
export const saveMain = async (client, { table, text, base = null, keep = KEEP, whole = false }) => {
    const from = base === null ? 0 : base, revision = from + 1;
    const copies = Boolean(whole) || keep !== 0;
    const stmts = [];
    if (copies) {
        const name = `live.${new Date().toISOString().replace(/[:.]/g, '-')}`;
        const spare = `kept.${name}.${crypto.randomUUID()}`;
        // Only when the save below wins. A stored copy is never replaced: a taken name gives the spare one.
        const pick = whole ? { sql: '?', args: [spare] }
            : { sql: `CASE WHEN EXISTS (SELECT 1 FROM ${table} WHERE id = ?) THEN ? ELSE ? END`, args: [name, spare, name] };
        stmts.push({
            sql: `INSERT INTO ${table} (id, json_data, updated_at, revision) SELECT ${pick.sql}, json_data, updated_at, revision FROM ${table} WHERE id = 'live' AND COALESCE(revision, 0) = ? RETURNING id`,
            args: [...pick.args, from],
        });
    }
    const at = stmts.length;
    stmts.push({
        sql: `INSERT INTO ${table} (id, json_data, revision) VALUES ('live', ?, ?) ON CONFLICT(id) DO UPDATE SET json_data=excluded.json_data, revision=excluded.revision, updated_at=CURRENT_TIMESTAMP WHERE COALESCE(${table}.revision, 0) = ?`,
        args: [text, revision, from],
    });
    const clean = copies && !whole;
    if (clean) stmts.push({ sql: `SELECT id, revision FROM ${table} WHERE id LIKE 'live.%'`, args: [] });
    const results = await client.batch(stmts, 'write');
    if (!results[at] || results[at].rowsAffected < 1) return { ok: false, conflict: true };
    const copy = copies ? results[0].rows[0]?.id ?? null : null;
    let dropped = [], dropError = null;
    if (clean && copy !== null) {
        // The save stands from here on: nothing below may make it fail.
        try {
            // the copy named in the answer stays, whatever its time and revision say
            const ids = oldCopies(results[at + 1].rows, keep).filter(id => id !== copy).slice(0, MAX_DROP);
            if (ids.length) {
                const done = await client.execute({ sql: `DELETE FROM ${table} WHERE id IN (${ids.map(() => '?').join(', ')})`, args: ids });
                // none deleted: another server was first
                if (done.rowsAffected !== 0) dropped = ids;
            }
        } catch (e) {
            dropError = String(e?.message || e);
        }
    }
    return { ok: true, revision, copy, dropped, dropError };
};
