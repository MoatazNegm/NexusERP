// Stand-ins for the shared store and one server's files (rules: DEVELOPMENT.md, task t223). `gate.put = (fn)`: runs before a put, may wait or throw.
export const makeStore = () => {
    const rows = new Map(), calls = { head: 0, get: 0, put: 0 }, gate = {};
    let v = 0;
    const view = (r) => (r ? { version: r.version, at: Math.floor(r.at / 1000) * 1000 } : null);
    return {
        rows, calls, gate,
        set: (key, text, at = Date.now()) => rows.set(key, { text, at, version: 'v' + (++v) }),
        head: async (key) => { calls.head++; if (gate.head) await gate.head(key); return view(rows.get(key)); },
        get: async (key) => { calls.get++; const r = rows.get(key), out = r && { ...view(r), text: r.text }; if (gate.get) await gate.get(key); return out || null; },
        put: async (key, text, expected, whole) => {
            calls.put++;
            if (gate.put) await gate.put(key, text);
            const r = rows.get(key);
            if (!whole && (r ? r.version : null) !== expected) return { ok: false, conflict: true };
            const row = { text: JSON.stringify(JSON.parse(text)), at: Date.now(), version: 'v' + (++v) };
            rows.set(key, row);
            if (gate.afterPut) await gate.afterPut(key, text);
            return { ok: true, version: row.version };
        },
    };
};
export const makeFiles = () => {
    const copies = new Map(), notes = new Map();
    return {
        copies, notes,
        read: (key) => { const c = copies.get(key); return c ? { ...c } : null; },
        write: (key, text, at = Date.now()) => { copies.set(key, { text, at }); },
        note: (key) => (notes.has(key) ? JSON.parse(notes.get(key)) : null),
        setNote: (key, o) => { notes.set(key, JSON.stringify(o)); },
    };
};
