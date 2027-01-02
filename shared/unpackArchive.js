// t263: reading a full backup back. Every entry of the archive is unpacked, and what is on the disk is compared with the
// archive's own list (name and size) before the caller uses it. Anything else throws an error whose text can be shown.
// Not unzipper.Extract on a stream: it ends with its input and drops the entries that still wait then, without an error.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import unzipper from 'unzipper'; // a plain import: Vercel packs only the modules it can see, and the server does not start without one (t276)
const NOTHING = 'Nothing was restored.';

// `status` is the HTTP status for the caller: a fault of this server's disk is not a fault of the archive.
const fail = (status, text, cause) => Object.assign(new Error(text, { cause }), { status: cause?.syscall ? 500 : status });

// [16 bytes salt][12 bytes iv][aes-256-gcm of the zip][16 bytes tag] -> zipFile. Throws unless the tag fits the whole content.
export async function decryptArchive(file, password, zipFile) {
    const { size } = await fs.promises.stat(file);
    if (size <= 44) throw fail(400, 'Invalid archive format.');
    const head = Buffer.alloc(28), tag = Buffer.alloc(16);
    const handle = await fs.promises.open(file, 'r');
    try {
        await handle.read(head, 0, 28, 0);
        await handle.read(tag, 0, 16, size - 16);
    } finally {
        await handle.close();
    }
    const key = crypto.pbkdf2Sync(password, head.subarray(0, 16), 100000, 32, 'sha256');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, head.subarray(16));
    decipher.setAuthTag(tag);
    try {
        await pipeline(fs.createReadStream(file, { start: 28, end: size - 17 }), decipher, async function* (source) {
            let first = true;
            for await (const chunk of source) {
                // A wrong password shows in the first bytes: no need to write a large file of garbage first.
                if (first && chunk.subarray(0, 2).toString('latin1') !== 'PK') throw new Error('not a zip');
                first = false;
                yield chunk;
            }
        }, fs.createWriteStream(zipFile, { mode: 0o600 }));
    } catch (err) {
        if (err.syscall) throw fail(500, `The archive could not be unpacked: ${err.message}. ${NOTHING}`, err);
        throw fail(401, 'Decryption failed. Incorrect password or corrupted archive.', err);
    }
}

// Unpacks zipFile into the empty folder `dir` and returns the number of files. No entry is ever written outside `dir`.
export async function unpackArchive(zipFile, dir) {
    const root = path.resolve(dir);
    const expected = new Map(); // path below dir, with '/' -> size
    try {
        const { files } = await unzipper.Open.file(zipFile);
        for (const entry of files) {
            const target = path.join(root, entry.path.replace(/\\/g, '/'));
            const rel = path.relative(root, target).split(path.sep).join('/');
            if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) throw new Error(`the name "${entry.path}" leads out of the archive`);
            if (entry.type === 'Directory') {
                await fs.promises.mkdir(target, { recursive: true });
                continue;
            }
            if (expected.has(rel)) throw new Error(`"${rel}" is in the archive twice`);
            expected.set(rel, entry.uncompressedSize);
            await fs.promises.mkdir(path.dirname(target), { recursive: true });
            await pipeline(entry.stream(), fs.createWriteStream(target));
        }
    } catch (err) {
        throw fail(400, `The archive could not be unpacked, it is incomplete or damaged: ${err.message}. ${NOTHING}`, err);
    }

    const onDisk = new Map();
    for (const item of await fs.promises.readdir(root, { recursive: true, withFileTypes: true })) {
        if (item.isDirectory()) continue;
        const file = path.join(item.parentPath ?? item.path, item.name);
        onDisk.set(path.relative(root, file).split(path.sep).join('/'), (await fs.promises.lstat(file)).size);
    }
    const wrong = [...expected].filter(([name, size]) => onDisk.get(name) !== size).map(([name]) => name);
    if (wrong.length || onDisk.size !== expected.size) {
        const names = wrong.slice(0, 5).join(', ') + (wrong.length > 5 ? ', ...' : '');
        throw fail(400, `The archive was not unpacked completely: ${expected.size} files in its list, ${onDisk.size} on the disk, ${wrong.length} missing or of another size${names && ` (${names})`}. ${NOTHING}`);
    }
    return expected.size;
}
