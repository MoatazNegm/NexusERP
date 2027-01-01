// Keeps this server's copy of a record the same as the one in the shared store. The two parts handed in (`store`, `files`) are made in server.js (t223).
// The note of a key holds what a restart needs: `v` (store version the copy is based on), `dirty` (a save is not yet in the
// store), `whole` (that save is a whole replacement) and `sent` (mark of a text whose `put` has not answered).
import { createHash } from 'node:crypto';

const OK = { ok: true };
const CONFLICT = { ok: false, reason: 'conflict' };
const UNREADABLE = { ok: false, reason: 'unreadable' };
const unreachable = (e) => ({ ok: false, reason: 'unreachable', error: String(e?.message ?? e) });

const parseRecord = (text) => {
    try {
        const value = JSON.parse(text);
        return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch {
        return null;
    }
};
// Content as JSON: blanks and the order of names do not count.
const byName = (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);
const content = (text) => {
    const value = parseRecord(text);
    return value ? JSON.stringify(value, byName) : `!${text}`;
};
const markOf = (text) => createHash('sha256').update(content(text)).digest('base64');
const answer = (waiters, result) => waiters.forEach((resolve) => resolve({ ...result }));

export const createCopySync = ({ store, files, log = () => {} }) => {
    // Only for keys with work under way; removed when the work is done.
    const states = new Map();
    const stateOf = (key) => {
        if (!states.has(key)) states.set(key, { tail: Promise.resolve(), jobs: 0, waiters: [], saves: 0, next: null });
        return states.get(key);
    };
    // Jobs of one key run one after the other; keys do not wait for each other.
    const queue = (key, st, job) => {
        st.jobs++;
        const out = st.tail.then(job); // a job never rejects
        st.tail = out.then(() => {
            if (--st.jobs === 0) states.delete(key);
        });
        return out;
    };

    const noteOf = (key) => files.note(key) || {};
    const keep = (key, note) => files.setNote(key, Object.fromEntries(Object.entries(note).filter(([, x]) => x !== undefined && x !== null && x !== false)));

    // One attempt to bring the local text into the store. Answers the saves it covers; `null`: try again.
    const send = async (key, st) => {
        let covered = null; // saves whose content is in the text being put
        const end = (result) => {
            answer(covered ?? st.waiters.splice(0), result);
            return result;
        };
        try {
            if (noteOf(key).sent) {
                // An earlier put did not answer. It may have saved.
                const held = await store.get(key);
                const note = noteOf(key);
                const landed = !!held && typeof held.text === 'string' && markOf(held.text) === note.sent.mark;
                if (landed) note.v = held.version;
                else note.whole = note.whole || note.sent.whole;
                const sent = note.sent;
                delete note.sent;
                const local = files.read(key);
                if (landed && !note.whole && local && markOf(local.text) === sent.mark) {
                    delete note.dirty;
                    keep(key, note);
                    return end(OK);
                }
                keep(key, note);
            }
            const note = noteOf(key);
            const local = files.read(key);
            if (!local) {
                delete note.dirty;
                delete note.whole;
                keep(key, note);
                return end(OK);
            }
            const whole = !!note.whole;
            note.sent = { mark: markOf(local.text), whole };
            delete note.whole;
            keep(key, note);
            covered = st.waiters.splice(0);
            const saves = st.saves;
            const put = await store.put(key, local.text, note.v ?? null, whole);
            if (put.ok) {
                const after = noteOf(key);
                after.v = put.version;
                delete after.sent;
                if (st.saves === saves) delete after.dirty;
                keep(key, after);
                return end(OK);
            }
            // Refused, so nothing was saved: somebody else saved in between.
            let after = noteOf(key);
            delete after.sent;
            keep(key, after);
            let held = null;
            if (!after.whole) {
                held = await store.get(key);
                after = noteOf(key);
            }
            if (after.whole || !held) {
                // A whole replacement came meanwhile and wins, or the record is gone and this copy becomes the first one.
                if (!after.whole) {
                    delete after.v;
                    keep(key, after);
                }
                st.waiters.unshift(...covered);
                return null;
            }
            if (!parseRecord(held.text)) return end(UNREADABLE);
            files.write(key, held.text);
            keep(key, { v: held.version });
            covered.push(...st.waiters.splice(0));
            try {
                log(`copy of ${key}: somebody else saved in between; the shared copy was loaded and the unsent saves of this server were dropped`);
            } catch {
                // the log is not part of the result
            }
            return end(CONFLICT);
        } catch (e) {
            return end(unreachable(e));
        }
    };

    // Sends until nothing is unsent or an attempt fails.
    const flush = async (key, st) => {
        while (noteOf(key).dirty) {
            const result = await send(key, st);
            if (result && !result.ok) return result;
        }
        return OK;
    };

    // For the saves: every one is answered; those that came while another was under way are sent together.
    const drain = async (key, st) => {
        while (st.waiters.length) {
            if (noteOf(key).dirty) await send(key, st);
            else answer(st.waiters.splice(0), OK);
        }
    };

    const check = async (key, st) => {
        for (;;) {
            const flushed = await flush(key, st);
            if (!flushed.ok && flushed.reason !== 'conflict') return flushed;
            // The copy as it was before any save that may come while loading.
            const before = files.read(key);
            if (noteOf(key).dirty) continue;
            const head = await store.head(key);
            let note = noteOf(key);
            if (!head) {
                if (note.dirty) continue;
                if (!files.read(key)) return OK;
                delete note.v;
            } else {
                if (note.v === head.version && files.read(key)) return OK;
                const got = await store.get(key);
                if (!got) continue;
                if (!parseRecord(got.text)) return UNREADABLE;
                note = noteOf(key);
                // A copy from the time without versions: the same content, or clearly newer, stays.
                const unknown = note.v === undefined && before;
                const same = unknown && content(before.text) === content(got.text);
                const newer = unknown && !same && !!parseRecord(before.text) && before.at > got.at + 1000;
                if (same || newer) note.v = got.version;
                if (newer) note.whole = true; // t225: the row it replaces is another copy; a whole save keeps it in the store
                if (note.dirty) {
                    // A save came while loading: judged first.
                    keep(key, note);
                    continue;
                }
                if (same) {
                    keep(key, note);
                    return OK;
                }
                if (!newer) {
                    files.write(key, got.text);
                    keep(key, { v: got.version });
                    return OK;
                }
            }
            // The local copy is the one that counts: send it.
            note.dirty = true;
            keep(key, note);
            const result = await flush(key, st);
            if (result.ok) return OK;
            if (result.reason !== 'conflict') return result;
        }
    };

    return {
        // Before a request that uses the copy. Calls share a check only while it has not started.
        fresh: (key) => {
            const st = stateOf(key);
            st.next ??= queue(key, st, () => {
                st.next = null;
                // Saves that wait keep waiting: their own job makes their attempt.
                return check(key, st).catch(unreachable);
            });
            return st.next;
        },
        // After a save of the copy. The note is written before this returns.
        changed: (key, { whole = false } = {}) => {
            const note = noteOf(key);
            note.dirty = true;
            if (whole) note.whole = true;
            keep(key, note);
            const st = stateOf(key);
            st.saves++;
            const result = new Promise((resolve) => st.waiters.push(resolve));
            queue(key, st, () => drain(key, st).catch((e) => answer(st.waiters.splice(0), unreachable(e))));
            return result;
        },
        unsent: (key) => !!files.note(key)?.dirty,
    };
};
