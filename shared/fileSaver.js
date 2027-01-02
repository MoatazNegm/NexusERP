// t268: stores files so that they are always whole: the new content is written beside the file and takes its place, or the save throws and the file stays
// as it was. Only the ...Sync functions of `fs`.
import nodeFs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const FLUSH_FAILED = ['ENOSPC', 'EDQUOT', 'EIO']; // any other error of a flush is ignored
const HELD = ['EACCES', 'EPERM', 'EBUSY']; // Windows: another program holds the file, try the rename again
const IN_PLACE = ['EACCES', 'EPERM', 'EROFS', 'EBUSY', 'EXDEV']; // the file cannot be replaced
const TRIES = 10, PAUSE = 100; // 9 pauses: less than a second in all
const AGE = 60000; // a leftover is further than this from now

export const isFull = (err) => err?.code === 'ENOSPC' || err?.code === 'EDQUOT';

export const createFileSaver = ({ fs = nodeFs, windows = process.platform === 'win32', wait = sleep } = {}) => {
    const quietly = (step) => { try { step(); } catch { /* ignored */ } };

    const lstat = (name) => {
        try { return fs.lstatSync(name); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
    };

    // The file behind all links. Names are only cut and put together, never shortened, so that the system reads
    // every `..` and every linked folder itself. `folder` is the text before the name, with its separator.
    const findPlace = (file) => {
        let place = file;
        for (let links = 0; links <= 40; links++) {
            const name = path.basename(place), folder = place.slice(0, place.lastIndexOf(name)), stat = lstat(place);
            if (!stat?.isSymbolicLink()) return { place, folder, name, stat };
            const target = fs.readlinkSync(place);
            place = path.isAbsolute(target) ? target : folder + target;
        }
        throw Object.assign(new Error(`ELOOP: too many links, ${file}`), { code: 'ELOOP' });
    };

    // `keep`: the stat of a file that must stay, whatever its name (the source of a copy).
    const removeLeftovers = (folder, name, keep) => quietly(() => {
        for (const entry of fs.readdirSync(folder || '.')) {
            const rest = entry.startsWith(name) ? entry.slice(name.length) : '';
            if (!/^(\.[0-9a-f]{12})?\.tmp$/.test(rest)) continue;
            quietly(() => {
                const stat = fs.lstatSync(folder + entry);
                if (!stat.isFile() || !(Math.abs(Date.now() - stat.mtimeMs) > AGE)) return;
                if (keep && stat.ino === keep.ino && stat.dev === keep.dev) return;
                fs.unlinkSync(folder + entry);
            });
        }
    });

    // writeSync may store only a part of what it was given.
    const writeAll = (fd, bytes, position) => {
        for (let done = 0, idle = 0; done < bytes.length;) {
            const stored = fs.writeSync(fd, bytes, done, bytes.length - done, position + done);
            if (stored > 0) { done += stored; idle = 0; }
            else if (++idle > 100) throw Object.assign(new Error('EIO: the file takes no more bytes'), { code: 'EIO' });
        }
    };

    const flush = (fd) => {
        try { fs.fsyncSync(fd); } catch (err) { if (FLUSH_FAILED.includes(err.code)) throw err; }
    };

    // For putting the old file back: a fault there may pass, so it is tried a few times. Answers whether it worked.
    const insist = (step) => {
        for (let tries = 0; tries < 3; tries++) {
            try { step(); return true; } catch { /* again */ }
        }
        return false;
    };

    const rename = (from, to) => {
        for (let tries = 1; ; tries++) {
            try { return fs.renameSync(from, to); } catch (err) {
                if (!windows || tries >= TRIES || !HELD.includes(err.code)) throw err;
                wait(PAUSE);
            }
        }
    };

    // Writes the place itself. It is never emptied first, and a failure leaves the old bytes in it.
    const overwrite = (place, bytes) => {
        const old = fs.readFileSync(place);
        const fd = fs.openSync(place, 'r+');
        try {
            if (bytes.length > old.length) { // first the room: no old byte is written over before it is there
                try {
                    writeAll(fd, Buffer.alloc(bytes.length - old.length, ' '), old.length);
                    flush(fd);
                } catch (err) {
                    insist(() => fs.ftruncateSync(fd, old.length));
                    quietly(() => flush(fd));
                    throw err;
                }
            }
            try {
                writeAll(fd, bytes, 0);
                fs.ftruncateSync(fd, bytes.length);
                flush(fd);
            } catch (err) {
                // The file is cut only when the old bytes are in it again: else it would lose the end of the new ones.
                if (insist(() => writeAll(fd, old, 0))) insist(() => fs.ftruncateSync(fd, old.length));
                quietly(() => flush(fd));
                throw err;
            }
        } finally {
            quietly(() => fs.closeSync(fd));
        }
    };

    // `rights`: those the new file gets (a copy); without it the place keeps its own.
    const store = (file, bytes, rights, keep) => {
        const { place, folder, name, stat } = findPlace(file);
        removeLeftovers(folder, name, keep);
        const mode = rights ?? (stat ? stat.mode & 0o777 : undefined);
        let beside, fd, replacing = true; // `replacing`: the step that failed was making the new file or the rename
        try {
            for (let tries = 1; fd === undefined; tries++) {
                const candidate = `${folder}${name}.${randomBytes(6).toString('hex')}.tmp`;
                try {
                    fd = fs.openSync(candidate, 'wx', mode === undefined ? 0o666 : 0o600);
                    beside = candidate;
                } catch (err) {
                    if (err.code !== 'EEXIST' || tries >= TRIES) throw err;
                }
            }
            replacing = false;
            writeAll(fd, bytes, 0);
            if (stat) {
                try { fs.fchownSync(fd, stat.uid, stat.gid); } catch {
                    quietly(() => fs.fchownSync(fd, -1, stat.gid)); // the group alone may be allowed
                }
            }
            if (mode !== undefined) quietly(() => fs.fchmodSync(fd, mode)); // some network disks know no rights: no reason to refuse every save
            flush(fd);
            const open = fd;
            fd = undefined;
            fs.closeSync(open);
            replacing = true;
            rename(beside, place);
        } catch (err) {
            if (fd !== undefined) quietly(() => fs.closeSync(fd));
            if (beside !== undefined) quietly(() => fs.unlinkSync(beside));
            if (!replacing || !IN_PLACE.includes(err.code) || !stat?.isFile()) throw err;
            overwrite(place, bytes);
        }
    };

    return {
        saveFile: (file, text) => {
            store(file, typeof text === 'string' ? Buffer.from(text, 'utf8') : text);
        },
        copyFile: (from, to) => {
            const source = fs.statSync(from);
            store(to, fs.readFileSync(from), source.mode & 0o777, source);
        },
    };
};

export const { saveFile, copyFile } = createFileSaver();
