// Stand-in for the client: an in-memory SQLite. `log`: every statement; `loseAnswer`: the next call saves, but its answer is lost.
import { DatabaseSync } from 'node:sqlite';
export const makeClient = (table = 't') => {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, json_data TEXT, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, revision INTEGER DEFAULT 0)`);
    const run = ({ sql, args = [] }) => {
        c.log.push({ sql, args });
        const st = db.prepare(sql);
        if (st.columns().length) { const rows = st.all(...args); return { rows, rowsAffected: rows.length }; }
        return { rows: [], rowsAffected: Number(st.run(...args).changes) };
    };
    const c = {
        db, log: [], batches: [], loseAnswer: false,
        rows: (like = '%') => db.prepare(`SELECT * FROM ${table} WHERE id LIKE ? ORDER BY id`).all(like).map(r => ({ ...r })),
        execute: async (s) => { const r = run(typeof s === 'string' ? { sql: s } : s); if (c.loseAnswer) { c.loseAnswer = false; throw new Error('connection lost'); } return r; },
        batch: async (list, mode) => {
            c.batches.push({ mode, n: list.length });
            db.exec('BEGIN IMMEDIATE');
            let out;
            try { out = list.map(run); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
            if (c.loseAnswer) { c.loseAnswer = false; throw new Error('connection lost'); }
            return out;
        },
    };
    return c;
};
