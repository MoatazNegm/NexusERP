// Saves one row of the shared table. A whole save over other content first keeps the old row under an id of its own.
const NEXT = (table) => `json_data=excluded.json_data, revision=COALESCE(${table}.revision,0)+1, updated_at=CURRENT_TIMESTAMP`;
const BACK = ' RETURNING revision, updated_at';
export const versionOf = (row) => `${Number(row.revision || 0)}|${row.updated_at || ''}`;

// One statement: the SELECT reads the table as it was before the insert, so the old row is compared and copied inside the
// store and each value is sent once. The only conflict that may update is the saved row itself; a kept id that is already
// there raises an error (integer overflow in abs), so nothing is saved and nothing is overwritten.
const wholeSave = (table) => `WITH incoming_save(save_id, new_text, kept_id) AS (VALUES (?, ?, ?))
INSERT INTO ${table} (id, json_data, updated_at, revision)
SELECT kept_id, old_row.json_data, old_row.updated_at, old_row.revision FROM ${table} AS old_row, incoming_save
    WHERE old_row.id = save_id AND old_row.json_data IS NOT new_text
UNION ALL
SELECT save_id, new_text, CURRENT_TIMESTAMP, 1 FROM incoming_save WHERE true
ON CONFLICT(id) DO UPDATE SET ${NEXT(table)},
    id = CASE WHEN excluded.id = (SELECT save_id FROM incoming_save) THEN excluded.id ELSE abs(-9223372036854775807 - (excluded.id IS NOT NULL)) END
RETURNING id, revision, updated_at`;

const saveWhole = async (client, table, id, text) => {
    const keptId = `kept.${id}.${Date.now()}.${globalThis.crypto.randomUUID()}`;
    const { rows } = (await client.batch([{ sql: wholeSave(table), args: [id, text, keptId] }], 'write'))[0];
    const old = rows.find((r) => r.id === keptId);
    const saved = rows.find((r) => r.id !== keptId);
    return { ok: true, version: versionOf(saved), kept: old ? { id: keptId, version: versionOf(old) } : null };
};

export const replaceRow = async (client, { table, id, text, expected = null, whole = false }) => {
    if (whole) return saveWhole(client, table, id, text);
    let sql, args;
    if (expected === null) { sql = `INSERT INTO ${table} (id, json_data, revision) VALUES (?, ?, 1) ON CONFLICT(id) DO NOTHING${BACK}`; args = [id, text]; }
    else {
        const cut = expected.indexOf('|');
        sql = `UPDATE ${table} SET json_data = ?, revision = COALESCE(revision,0)+1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND COALESCE(revision,0) = ? AND COALESCE(updated_at,'') = ?${BACK}`;
        args = [text, id, Number(expected.slice(0, cut)), expected.slice(cut + 1)];
    }
    const row = (await client.batch([{ sql, args }], 'write'))[0].rows[0];
    return row ? { ok: true, version: versionOf(row), kept: null } : { ok: false, conflict: true };
};
