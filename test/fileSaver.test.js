import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createFileSaver, isFull } from '../shared/fileSaver.js';
import { makeDisk, fault, noNewFile } from './fileSaver-disk.js';

const OLD = JSON.stringify({ cards: ['a', 'b'], note: 'o'.repeat(3000) }), NEW = JSON.stringify({ cards: ['a', 'b', 'c'], note: 'n'.repeat(5000) });
const setup = (opts) => { const disk = makeDisk(opts), file = disk.at('cards.json'); fs.writeFileSync(file, OLD); return { disk, file, saver: createFileSaver({ fs: disk.fs, windows: false, wait: () => {} }) }; };
const text = (f) => fs.readFileSync(f, 'utf8');

test('a save with room stores the text and leaves nothing beside it', () => {
    const { disk, file, saver } = setup();
    saver.saveFile(file, NEW);
    assert.equal(text(file), NEW);
    saver.saveFile(file, Buffer.from([0, 255, 128]));
    assert.deepEqual([...fs.readFileSync(file)], [0, 255, 128]);
    assert.deepEqual(disk.names(), ['cards.json']);
});
test('a full disk: the error is thrown, the file is whole, nothing is left behind', () => {
    const { disk, file, saver } = setup(); disk.fill(100);
    assert.throws(() => saver.saveFile(file, NEW), { code: 'ENOSPC' });
    assert.ok(text(file) === OLD, 'the file changed');
    assert.deepEqual(disk.names(), ['cards.json']);
});
test('a full disk: a copy that does not fit leaves the older copy whole', () => {
    const { disk, file, saver } = setup(); fs.writeFileSync(disk.at('c'), 'older copy'); disk.fill(100);
    assert.throws(() => saver.copyFile(file, disk.at('c')), { code: 'ENOSPC' });
    assert.equal(text(disk.at('c')), 'older copy');
});
test('the file behind a link is replaced, the link stays', () => {
    const { disk, file, saver } = setup(); fs.symlinkSync('cards.json', disk.at('link'));
    saver.saveFile(disk.at('link'), NEW);
    assert.equal(fs.lstatSync(disk.at('link')).isSymbolicLink(), true);
    assert.equal(text(file), NEW);
});
test('a relative link counts from the folder it really lies in', () => {
    const { disk, saver } = setup();
    for (const d of ['store', 'store/now', 'store/far', 'far']) fs.mkdirSync(disk.at(d));
    fs.symlinkSync('store/now', disk.at('folder')); fs.symlinkSync('../far/real', disk.at('store/now/cards')); fs.writeFileSync(disk.at('store/far/real'), OLD);
    saver.saveFile(disk.at('folder/cards'), NEW);
    assert.equal(text(disk.at('store/far/real')), NEW);
    assert.equal(fs.lstatSync(disk.at('store/now/cards')).isSymbolicLink(), true);
    assert.deepEqual(fs.readdirSync(disk.at('far')), [], 'the text went to another folder');
});
test('the rights of the file stay', () => {
    const { file, saver } = setup(); fs.chmodSync(file, 0o640);
    saver.saveFile(file, NEW);
    assert.equal(fs.statSync(file).mode & 0o777, 0o640);
});
test('old leftovers go, a young one stays', () => {
    const { disk, file, saver } = setup(), old = new Date(Date.now() - 120000);
    for (const n of ['cards.json.tmp', 'cards.json.0123456789ab.tmp']) { fs.writeFileSync(disk.at(n), 'half'); fs.utimesSync(disk.at(n), old, old); }
    fs.writeFileSync(disk.at('cards.json.aaaaaaaaaaaa.tmp'), 'young');
    saver.saveFile(file, NEW);
    assert.deepEqual(disk.names(), ['cards.json', 'cards.json.aaaaaaaaaaaa.tmp']);
});
test('a file that cannot be replaced is written in place, and only when there is room', () => {
    const { disk, file, saver } = setup({ fail: (call) => (call === 'renameSync' ? 'EBUSY' : null) });
    saver.saveFile(file, NEW);
    assert.equal(text(file), NEW);
    disk.fail = noNewFile('EROFS', 'cards.json'); disk.fill(50);
    assert.throws(() => saver.saveFile(file, NEW + 'more'.repeat(100)), { code: 'ENOSPC' });
    assert.ok(text(file) === NEW, 'the file changed');
});
test('Windows: the rename is tried again', () => {
    let n = 0; const waits = [], disk = makeDisk({ fail: (call) => (call === 'renameSync' && ++n < 4 ? 'EPERM' : null) }), file = disk.at('x');
    createFileSaver({ fs: disk.fs, windows: true, wait: (ms) => waits.push(ms) }).saveFile(file, NEW);
    assert.equal(text(file), NEW); assert.equal(n, 4); assert.equal(waits.length, 3);
});
test('isFull', () => assert.deepEqual([fault('ENOSPC'), fault('EDQUOT'), fault('EACCES'), null, undefined].map(isFull), [true, true, false, false, false]));

// Part B
