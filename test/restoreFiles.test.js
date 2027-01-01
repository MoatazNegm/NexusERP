// t264: the files of a restore come first and can be taken back; what stops them is found before anything is changed. Made-up content, a temporary folder per test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bringIn, checkRoom, prepareFiles } from '../shared/restoreFiles.js';

const place = (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restoreFiles-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const put = (name, text) => { const p = path.join(dir, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
    const all = (d) => Object.fromEntries(fs.readdirSync(path.join(dir, d), { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name)).sort().map(p => [path.relative(path.join(dir, d), p), fs.readFileSync(p, 'utf8')]));
    put('from/a/changed', 'then'); put('from/a/gone', 'then, gone'); put('from/same', 'same');
    put('up/a/changed', 'now'); put('up/same', 'same'); put('up/a/new', 'only here');
    return { dir, put, all, from: path.join(dir, 'from'), up: path.join(dir, 'up') };
};
const RESTORED = { 'a/changed': 'then', 'a/gone': 'then, gone', 'a/new': 'only here', same: 'same' };
const BEFORE = { 'a/changed': 'now', 'a/new': 'only here', same: 'same' };
const both = (err) => /Nothing was restored/.test(err.message) && /[\u0600-\u06ff]/.test(err.errorAr) && err.status === 500;

test('the files come in, a file that is only on the disk stays, nothing is left behind', (t) => {
    const p = place(t); let seen;
    bringIn({ source: p.from, target: p.up, room: [[path.join(p.dir, 'db'), 'x']], write: () => { seen = p.all('up')['a/gone']; return true; } }).finish();
    assert.equal(seen, 'then, gone', 'the files are there before the data is written');
    assert.deepEqual(p.all('up'), RESTORED); assert.deepEqual(fs.readdirSync(p.dir).sort(), ['from', 'up']);
});
test('a linked folder gets the files and stays a link, above and below', (t) => {
    const p = place(t); fs.renameSync(p.up, p.up + '1'); fs.symlinkSync(p.up + '1', p.up); fs.renameSync(path.join(p.up, 'a'), path.join(p.dir, 'else')); fs.symlinkSync('../else', path.join(p.up + '1', 'a'));
    bringIn({ source: p.from, target: p.up, room: [], write: () => true }).finish();
    assert.ok(fs.lstatSync(p.up).isSymbolicLink() && fs.lstatSync(path.join(p.up, 'a')).isSymbolicLink()); assert.deepEqual(p.all('else'), { changed: 'then', gone: 'then, gone', new: 'only here' });
});
test('data that is not written: the files written over are as before, a new file stays', (t) => {
    for (const write of [() => false, () => { throw new Error('made up'); }]) {
        const p = place(t); assert.throws(() => bringIn({ source: p.from, target: p.up, room: [], write }), write.toString().includes('throw') ? /made up/ : both);
        assert.deepEqual(p.all('up'), { ...BEFORE, 'a/gone': 'then, gone' });
    }
});
test('what is in the way is found before a file is changed', (t) => {
    const ways = [(p) => { fs.symlinkSync('/nowhere/at/all', path.join(p.up, 'z')); p.put('from/z/x', '1'); }, (p) => { p.put('up/z', 'a file'); p.put('from/z/x', '1'); }, (p) => { p.put('up/z/x', 'deep'); p.put('from/z', '1'); }, (p) => { fs.symlinkSync('/nowhere/at/all', path.join(p.up, 'z')); p.put('from/z', '1'); }];
    for (const way of ways) { const p = place(t); way(p); const before = p.all('up'); assert.throws(() => prepareFiles(p.from, p.up), both); assert.deepEqual(p.all('up'), before); }
    const p = place(t); assert.throws(() => bringIn({ source: p.from, target: p.up, room: [[path.join(p.dir, 'no/such/folder/db'), 'x']], write: () => assert.fail('never') }), both); assert.deepEqual(p.all('up'), BEFORE);
});
test('the text of a link is never written over anything', (t) => {
    const p = place(t); p.put('from/l', '../real'); p.put('from/m', '../real'); p.put('from/n', '../real'); p.put('real', 'behind'); p.put('up/m', 'a file now'); fs.symlinkSync('../real', path.join(p.up, 'l'));
    const files = prepareFiles(p.from, p.up, new Set(['l', 'm', 'n'].map(n => path.join(p.from, n)))); files.place(); files.finish();
    assert.deepEqual(files.noFile, ['n']); assert.deepEqual(p.all('up'), { ...RESTORED, m: 'a file now' }); assert.equal(p.all('.').real, 'behind');
});
test('after a hard stop the copies of the archive go, what was written over stays', (t) => {
    const p = place(t); p.put('up/.restore-1/new/a/b', 'copy'); p.put('up/.restore-2/old/a/c', 'former'); p.put('up/.restore-2/new/d', 'copy');
    bringIn({ source: p.from, target: p.up, room: [], write: () => true }).finish(); assert.deepEqual(p.all('up'), { ...RESTORED, '.restore-2/old/a/c': 'former' });
});
test('the room for the data is tried and given back', (t) => {
    const p = place(t); const db = path.join(p.dir, 'db'); p.put('db', 'old'); checkRoom([[db, 'new']]); assert.deepEqual(fs.readdirSync(p.dir).sort(), ['db', 'from', 'up']); assert.equal(fs.readFileSync(db, 'utf8'), 'old');
});
