// t266: a full archive with the real zip library: every file whole, or the download is cut and the reason names the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import * as archiver from 'archiver';
import * as unzipper from 'unzipper';
import { readyEntries, sendArchive, stoppedArchive } from '../shared/packArchive.js';

const BIG = crypto.randomBytes(6 << 20);
const folder = (t, files) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-')), at = (n) => path.join(dir, 'up', n);
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(at(''), { recursive: true });
    for (const [n, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(at(n)), { recursive: true }); fs.writeFileSync(at(n), body); }
    return { dir, at };
};
// One download: `between(name)` runs when an entry is finished. Returns the bytes and whether the answer ended properly.
const download = async (t, list, { run, between = () => {} } = {}) => {
    const server = http.createServer(async (req, res) => {
        res.req = req;
        const zip = new archiver.ZipArchive({ zlib: { level: 1 } });
        zip.on('entry', (e) => between(e.name));
        try { await sendArchive(res, list, { password: 'made-up', zip, run }); } catch { /* the connection is cut */ }
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    t.after(() => server.close());
    return new Promise((ok) => http.get({ port: server.address().port }, (res) => {
        const parts = []; res.on('data', (c) => parts.push(c)).on('end', () => ok({ whole: res.complete, body: Buffer.concat(parts) })).on('error', () => ok({ whole: false, body: Buffer.concat(parts) }));
    }));
};
const open = async (body) => {
    const d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync('made-up', body.subarray(0, 16), 100000, 32, 'sha256'), body.subarray(16, 28));
    d.setAuthTag(body.subarray(-16));
    const zip = await unzipper.Open.buffer(Buffer.concat([d.update(body.subarray(28, -16)), d.final()])), found = {};
    for (const f of zip.files) if (f.type !== 'Directory') found[f.path] = await f.buffer();
    return found;
};

test('quiet files: all of them, byte for byte', async (t) => {
    const f = folder(t, { 'a.txt': 'one', 'b/big.bin': BIG, 'b/empty': '', 'c/ملف.pdf': 'arabic' });
    const got = await download(t, await readyEntries([{ name: 'db.json', text: '{}' }, { name: 'uploads', folder: f.at('') }]));
    assert.ok(got.whole);
    const found = await open(got.body);
    assert.deepEqual(Object.keys(found).sort(), ['db.json', 'uploads/a.txt', 'uploads/b/big.bin', 'uploads/b/empty', 'uploads/c/ملف.pdf']);
    assert.ok(found['uploads/b/big.bin'].equals(BIG) && String(found['uploads/c/ملف.pdf']) === 'arabic');
});
test('a file or folder that is not there is refused with its name before anything is sent', async (t) => {
    const f = folder(t, { 'a.txt': 'one' });
    await assert.rejects(readyEntries([{ name: 'uploads/x.pdf', file: f.at('x.pdf') }]), { file: 'uploads/x.pdf', message: /was moved or removed/, errorAr: /uploads\/x\.pdf/ });
    await assert.rejects(readyEntries([{ name: 'uploads', folder: f.at('none') }]), { file: 'uploads' });
});
test('a file that goes away before its turn: the download is cut and the reason is kept', async (t) => {
    const f = folder(t, { 'a.txt': 'one', 'z.txt': 'two' });
    const list = await readyEntries([{ name: 'a', file: f.at('a.txt') }, { name: 'z', file: f.at('z.txt') }]);
    const got = await download(t, list, { run: 'gone', between: (n) => { if (n === 'a') fs.renameSync(f.at('z.txt'), path.join(f.dir, 'away')); } });
    assert.equal(got.whole, false);
    assert.equal(stoppedArchive('gone').file, 'z');
    await assert.rejects(async () => open(got.body));
});
for (const [title, change] of [['cut short', (p) => fs.truncateSync(p, 100)], ['longer', (p) => fs.appendFileSync(p, 'more')]]) {
    test(`a file that is ${title} while it is read: the download is cut`, async (t) => {
        const f = folder(t, { 'big.bin': BIG });
        const read = fs.promises.open; let done = false;
        t.mock.method(fs.promises, 'open', async (...args) => {
            const handle = await read(...args), own = handle.read.bind(handle);
            handle.read = async (...a) => { const r = await own(...a); if (!done) { done = true; change(f.at('big.bin')); } return r; };
            return handle;
        });
        const got = await download(t, [{ name: 'big', file: f.at('big.bin') }], { run: title });
        assert.equal(got.whole, false);
        assert.match(stoppedArchive(title).error, /"big" changed while it was being read/);
    });
}
