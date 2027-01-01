// t263: an archive comes back whole or not at all. Made-up content, a temporary folder per test.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { decryptArchive, unpackArchive } from '../shared/unpackArchive.js';

const archiver = createRequire(import.meta.url)('archiver');
const folder = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'unpack-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const zipOf = entries => new Promise((resolve, reject) => {
    const zip = new archiver.ZipArchive({ zlib: { level: 9 } }), parts = [];
    zip.on('data', c => parts.push(c)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
    for (const [name, body] of entries) zip.append(body, { name });
    zip.finalize();
});
const seal = (zip, password) => {
    const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256'), iv);
    return Buffer.concat([salt, iv, cipher.update(zip), cipher.final(), cipher.getAuthTag()]);
};
const many = (n, size) => Array.from({ length: n }, (_, i) => [`uploads/sheets/f${String(i).padStart(4, '0')}.bin`, crypto.randomBytes(size)]);
const unpack = async (t, zip) => {
    const d = folder(t), file = path.join(d, 'a.zip'), out = path.join(d, 'out');
    fs.writeFileSync(file, zip); fs.mkdirSync(out);
    return { d, out, run: unpackArchive(file, out) };
};
// Changes a name in the archive, in the entry and in the list; the length stays.
const rename = (zip, from, to) => Buffer.from(zip.toString('latin1').replaceAll(from, to), 'latin1');

test('every small file at the end of an archive comes back', async t => {
    for (const [n, size] of [[40, 6000], [200, 1000], [60, 0]]) {
        const entries = [['db.json', '{"a":1}'], ['uploads/a-scan.bin', crypto.randomBytes(300000)], ...many(n, size)];
        const { out, run } = await unpack(t, await zipOf(entries));
        assert.equal(await run, n + 2);
        for (const [name, body] of entries) assert.ok(fs.readFileSync(path.join(out, name)).equals(Buffer.from(body)), name);
    }
});

test('empty folders, odd names', async t => {
    const entries = [['uploads/', ''], ['uploads/empty/', ''], ['uploads/فاتورة 1.pdf', 'x'], ['uploads/..a/b c#%.txt', 'yy'], ['uploads/deep/' + 'd/'.repeat(40) + 'f', 'z']];
    const { out, run } = await unpack(t, await zipOf(entries));
    assert.equal(await run, 3);
    assert.ok(fs.statSync(path.join(out, 'uploads/empty')).isDirectory());
    assert.equal(fs.readFileSync(path.join(out, 'uploads/فاتورة 1.pdf'), 'utf8'), 'x');
});

test('an archive without its end, or with damaged entries, is refused', async t => {
    const zip = await zipOf([['db.json', '{}'], ...many(30, 5000)]);
    await assert.rejects((await unpack(t, zip.subarray(0, zip.length - 30))).run, e => e.status === 400 && /incomplete or damaged.*Nothing was restored/.test(e.message));
    await assert.rejects((await unpack(t, zip.subarray(0, zip.length / 2))).run, /Nothing was restored/);
    await assert.rejects((await unpack(t, Buffer.concat([zip.subarray(0, 20000), zip.subarray(40000)]))).run, /Nothing was restored/);
    await assert.rejects((await unpack(t, Buffer.alloc(0))).run, /Nothing was restored/);
});

test('a size that differs from the list is refused, with the name', async t => {
    const zip = await zipOf([['db.json', '{}'], ['uploads/b.txt', 'hello hello hello']]);
    const at = zip.lastIndexOf('uploads/b.txt') - 46 + 24; // the real size in the list
    zip.writeUInt32LE(18, at);
    await assert.rejects((await unpack(t, zip)).run, e => e.status === 400 && /uploads\/b\.txt/.test(e.message) && /Nothing was restored/.test(e.message));
});

test('a name outside the folder and a name that is there twice are refused; nothing is written outside', async t => {
    const zip = await zipOf([['aaaaaaaaaa.txt', 'bad'], ['bbbbbbbbbb.txt', 'good']]);
    for (const name of ['../../evil.txt'.padEnd(14, 'x'), '..\\..\\evl.txt'.padEnd(14, 'x')]) {
        const { d, run } = await unpack(t, rename(zip, 'aaaaaaaaaa.txt', name));
        await assert.rejects(run, /Nothing was restored/);
        assert.deepEqual(fs.readdirSync(d).sort(), ['a.zip', 'out']);
    }
    await assert.rejects((await unpack(t, rename(zip, 'aaaaaaaaaa.txt', 'bbbbbbbbbb.txt'))).run, /twice/);
});

test('decrypting: right password, wrong password, cut, changed', async t => {
    const d = folder(t), file = path.join(d, 'a'), out = path.join(d, 'z');
    const zip = await zipOf([['db.json', '{}'], ...many(5, 50000)]), sealed = seal(zip, 'made-up');
    fs.writeFileSync(file, sealed);
    await decryptArchive(file, 'made-up', out);
    assert.ok(fs.readFileSync(out).equals(zip));
    const refused = e => e.status === 401 && /Decryption failed/.test(e.message);
    await assert.rejects(decryptArchive(file, 'other', out), refused);
    fs.writeFileSync(file, sealed.subarray(0, sealed.length - 1000)); await assert.rejects(decryptArchive(file, 'made-up', out), refused);
    const other = Buffer.from(sealed); other[sealed.length / 2 | 0] ^= 1;
    fs.writeFileSync(file, other); await assert.rejects(decryptArchive(file, 'made-up', out), refused);
    for (const size of [0, 20, 44]) { fs.writeFileSync(file, sealed.subarray(0, size)); await assert.rejects(decryptArchive(file, 'made-up', out), e => e.status === 400); }
});

test('a zip among the files, a zip64 list, the same folder twice: harmless, all back', async t => {
    const inner = await zipOf([['a', 'x'], ['b', '']]);
    const entries = [['db.json', '{}'], ['uploads/', ''], ['uploads/', ''], ['uploads/inner.zip', inner], ['uploads/signs.bin', Buffer.from('504b0708504b0304504b0506504b0102', 'hex')], ['uploads/empty', '']];
    const zip = new archiver.ZipArchive({ forceZip64: true }), parts = [];
    const whole = new Promise((resolve, reject) => zip.on('data', c => parts.push(c)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject));
    for (const [name, body] of entries) zip.append(body, { name });
    zip.finalize();
    for (const bytes of [await whole, await zipOf(entries)]) {
        const { out, run } = await unpack(t, bytes);
        assert.equal(await run, 4);
        for (const [name, body] of entries.filter(([n]) => !n.endsWith('/'))) assert.ok(fs.readFileSync(path.join(out, name)).equals(Buffer.from(body)), name);
    }
});
