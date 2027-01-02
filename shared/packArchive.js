// t266: a full archive: every entry is in it, whole, or there is no archive and the caller is told which file it was.
// Stored files are only read.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const PIECE = 1 << 20;
const KEPT = 100, RUN_LENGTH = 64;
const FLUSH_WAIT = 1000;
// A link is not followed, and a pipe that took the place of a file does not hold the open up.
const READ = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);

const WHY = {
    gone: ['was moved or removed while the archive was being made', 'تم نقله أو حذفه أثناء إنشاء الأرشيف'],
    changed: ['changed while it was being read', 'تغيّر أثناء قراءته'],
    unreadable: ['cannot be read', 'لا يمكن قراءته'],
};

class Reason extends Error {
    constructor(what, file, cause) {
        const [why, whyAr] = WHY[what];
        super(`The archive was stopped: "${file}" ${why}. No archive was made. Please start it again.`, { cause });
        this.errorAr = `توقف إنشاء الأرشيف: "${file}" ${whyAr}. لم يتم إنشاء أي أرشيف. يرجى البدء من جديد.`;
        this.file = file;
    }
}

const reasonFor = (err, name) => (err instanceof Reason ? err : new Reason(err.code === 'ENOENT' || err.code === 'ENOTDIR' ? 'gone' : 'unreadable', name, err));

// What stands at the path now: { stats } of a folder or a link, or { stats, handle } of a file that is open for reading.
async function look(file, name) {
    for (let tries = 1; ; tries++) {
        let handle;
        try {
            const seen = await fs.promises.lstat(file);
            if (seen.isDirectory() || seen.isSymbolicLink()) return { stats: seen };
            if (!seen.isFile()) throw new Reason('unreadable', name);
            handle = await fs.promises.open(file, READ);
            const stats = await handle.stat();
            if (stats.isFile()) return { stats, handle };
            if (!stats.isDirectory()) throw new Reason('unreadable', name);
            await handle.close();
            return { stats };
        } catch (err) {
            await handle?.close().catch(() => {});
            // ELOOP: a link took the place of the file just now, look again.
            if (err.code !== 'ELOOP' || tries >= 3) throw reasonFor(err, name);
        }
    }
}

async function spellOut(folder, name, list) {
    let items;
    try {
        items = await fs.promises.readdir(folder, { withFileTypes: true });
    } catch (err) {
        throw reasonFor(err, name);
    }
    for (const item of items) {
        const file = path.join(folder, item.name), as = `${name}/${item.name}`;
        list.push({ name: as, file });
        if (item.isDirectory()) await spellOut(file, as, list);
    }
}

export async function readyEntries(entries) {
    const list = [];
    for (const entry of entries) {
        if (entry.folder) await spellOut(entry.folder, entry.name, list);
        else if (entry.file) list.push({ name: entry.name, file: entry.file });
        else list.push({ name: entry.name, text: entry.text });
    }
    // One after the other: the first that fails is the reason, and only one is open at a time.
    for (const { file, name } of list) {
        if (file) await (await look(file, name)).handle?.close();
    }
    return list;
}

const reasons = new Map();
const isRun = (run) => typeof run === 'string' && run.length >= 1 && run.length <= RUN_LENGTH;

function keep(run, { message, errorAr, file }) {
    if (!isRun(run)) return;
    reasons.delete(run);
    reasons.set(run, { error: message, errorAr, file });
    if (reasons.size > KEPT) reasons.delete(reasons.keys().next().value);
}

export const stoppedArchive = (run) => {
    const kept = reasons.get(run);
    return kept && { ...kept };
};

// Exactly `stats.size` bytes of the open file; size and time of change have to be the same after the last one.
function content(handle, stats, name, fail) {
    let at = 0;
    const next = async (stream) => {
        if (at < stats.size) {
            const piece = Buffer.allocUnsafe(Math.min(PIECE, stats.size - at));
            const { bytesRead } = await handle.read(piece, 0, piece.length, at);
            if (!bytesRead) throw new Reason('changed', name);
            at += bytesRead;
            stream.push(piece.subarray(0, bytesRead));
        } else {
            const now = await handle.stat();
            if (now.size !== stats.size || now.mtimeMs !== stats.mtimeMs) throw new Reason('changed', name);
            stream.push(null);
        }
    };
    // A failure never reaches the zip (its entry would never end): it stops the whole archive.
    return new Readable({ read() { next(this).catch((err) => { if (!this.destroyed) fail(reasonFor(err, name)); }); } });
}

export async function sendArchive(res, list, { password, zip, run }) {
    if (isRun(run)) reasons.delete(run);
    const { socket } = res.req;

    // The first failure counts; `dead` rejects with it.
    let failure, die;
    const dead = new Promise((_, no) => { die = no; });
    dead.catch(() => {});
    const fail = (err) => { if (!failure) { failure = err; die(err); } };
    const check = () => { if (failure) throw failure; };

    let left = false;
    const leave = () => {
        if (res.writableFinished) return;
        left = true;
        fail(new Error('The caller went away before the archive was sent.'));
    };
    const finished = new Promise((ok) => res.once('finish', ok));
    res.once('close', leave);
    res.on('error', fail);
    socket.once('close', leave);
    zip.on('error', fail);
    zip.on('warning', fail);

    let cipher, source, flushed;
    try {
        if (res.destroyed || socket.destroyed) leave();
        check();
        const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
        cipher = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256'), iv);
        cipher.on('error', fail);
        flushed = new Promise((ok) => res.write(Buffer.concat([salt, iv]), () => ok()));
        cipher.on('data', (chunk) => {
            if (!res.write(chunk)) {
                cipher.pause();
                res.once('drain', () => cipher.resume());
            }
        });
        cipher.on('end', () => { if (!failure) res.end(cipher.getAuthTag()); });
        zip.pipe(cipher);

        // Gives one entry to the zip and waits until it is finished.
        const put = (give) => {
            let done;
            const entry = new Promise((ok) => { done = ok; });
            zip.once('entry', done);
            try {
                give();
            } catch (err) {
                zip.off('entry', done);
                throw err;
            }
            return Promise.race([entry, dead]);
        };

        for (const { name, file, text } of list) {
            check();
            if (!file) {
                await put(() => zip.append(text, { name }));
                continue;
            }
            const { stats, handle } = await look(file, name);
            try {
                check();
                if (handle) {
                    source = content(handle, stats, name, fail);
                    await put(() => zip.append(source, { name, stats }));
                } else {
                    // A link is read at once here, and may be gone by now.
                    await put(() => {
                        try {
                            zip.file(file, { name, stats });
                        } catch (err) {
                            throw reasonFor(err, name);
                        }
                    });
                }
            } finally {
                await handle?.close().catch(() => {});
            }
        }
        check();
        zip.finalize();
        await Promise.race([finished, dead]);
    } catch (err) {
        fail(err);
        const gone = left || res.destroyed || socket.destroyed;
        if (!gone && failure instanceof Reason) keep(run, failure);
        zip.unpipe();
        source?.destroy();
        cipher?.destroy();
        zip.destroy();
        // The start of the answer goes out first, so that the caller sees a broken download and not just no answer.
        if (!gone && flushed) {
            let timer;
            await Promise.race([flushed, new Promise((ok) => { timer = setTimeout(ok, FLUSH_WAIT); })]);
            clearTimeout(timer);
        }
        res.destroy();
        throw failure;
    } finally {
        res.off('close', leave);
        socket.off('close', leave);
    }
}
