import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createFileSaver } from '../shared/fileSaver.js';
import { makeDisk, fault, noNewFile } from './fileSaver-disk.js';

const OLD = 'old '.repeat(500), NEW = 'new '.repeat(900), SHORT = 'short';
const linux = { skip: process.platform === 'win32' };
const setup = (opts, windows = false) => {
    const disk = makeDisk(opts), file = disk.at('cards.json');
    fs.writeFileSync(file, OLD);
    return { disk, file, saver: createFileSaver({ fs: disk.fs, windows, wait: () => {} }) };
};
const text = (f) => fs.readFileSync(f, 'utf8');

test('links are followed as the system reads them', linux, () => {
    const { disk, saver } = setup();
    fs.mkdirSync(disk.at('deep'));
    fs.mkdirSync(disk.at('deep/inner'));
    fs.symlinkSync('deep/inner', disk.at('way'));
    fs.symlinkSync('../target', disk.at('deep/inner/link')); // lies in deep/inner, so the place is deep/target
    saver.saveFile(disk.at('way') + '/link', NEW);
    assert.equal(text(disk.at('deep/target')), NEW);
    saver.saveFile(disk.at('way') + '/../other', NEW); // `..` goes up from deep/inner
    assert.equal(text(disk.at('deep/other')), NEW);
    assert.equal(fs.existsSync(disk.at('other')), false);
    assert.ok(fs.lstatSync(disk.at('deep/inner/link')).isSymbolicLink());
    fs.symlinkSync('loop', disk.at('loop'));
    assert.throws(() => saver.saveFile(disk.at('loop'), NEW), { code: 'ELOOP' });
});

test('the rights stay, and the new file is closed to others until then', linux, () => {
    const modes = [];
    const { disk, file, saver } = setup();
    fs.chmodSync(file, 0o640);
    disk.after = (call, args) => { if (call === 'openSync' && args[1] === 'wx') modes.push(fs.statSync(args[0]).mode & 0o777); };
    saver.saveFile(file, NEW);
    assert.deepEqual(modes, [0o600]);
    assert.equal(fs.statSync(file).mode & 0o777, 0o640);
    fs.chmodSync(file, 0o400);
    saver.copyFile(file, disk.at('c'));
    assert.equal(fs.statSync(disk.at('c')).mode & 0o777, 0o400);
});

test('a failed flush is a failed save only for a full or broken disk', () => {
    for (const code of ['ENOSPC', 'EDQUOT', 'EIO', 'EINVAL', 'EPERM']) {
        const { disk, file, saver } = setup({ fail: (call) => (call === 'fsyncSync' ? code : null) });
        if (['EINVAL', 'EPERM'].includes(code)) { saver.saveFile(file, NEW); assert.equal(text(file), NEW); }
        else { assert.throws(() => saver.saveFile(file, NEW), { code }); assert.equal(text(file), OLD); }
        assert.deepEqual(disk.names(), ['cards.json']);
    }
});

test('in place: every failing call leaves the old bytes', () => {
    for (const next of [NEW, SHORT]) for (const call of ['writeSync', 'ftruncateSync', 'fsyncSync']) for (let at = 1; at <= 2; at++) {
        let seen = 0, inPlace = false;
        const { disk, file, saver } = setup();
        disk.fail = (name, args) => {
            if (name === 'openSync' && args[1] === 'r+') inPlace = true;
            if (name === 'renameSync') return 'EBUSY';
            return inPlace && name === call && ++seen === at ? 'EIO' : null;
        };
        try { saver.saveFile(file, next); assert.equal(text(file), next); }
        catch (err) { assert.equal(err.code, 'EIO'); assert.equal(text(file), OLD); }
        assert.deepEqual(disk.names(), ['cards.json']);
    }
});

test('in place: a copy keeps the rights of the place, and a missing place stays missing', () => {
    const { disk, file, saver } = setup();
    fs.writeFileSync(disk.at('c'), 'older');
    const mode = fs.statSync(disk.at('c')).mode;
    disk.fail = noNewFile('EACCES', 'c');
    saver.copyFile(file, disk.at('c'));
    assert.equal(text(disk.at('c')), OLD);
    assert.equal(fs.statSync(disk.at('c')).mode, mode);
    assert.throws(() => saver.saveFile(disk.at('none'), NEW), { code: 'EACCES' });
    assert.equal(fs.existsSync(disk.at('none')), false);
});

test('the source of a copy is not removed as a leftover', () => {
    const { disk, saver } = setup(), from = disk.at('x.tmp'), old = new Date(Date.now() - 300000);
    fs.writeFileSync(from, 'source');
    fs.utimesSync(from, old, old);
    saver.copyFile(from, disk.at('x'));
    assert.equal(text(from), 'source');
    assert.equal(text(disk.at('x')), 'source');
});

test('Windows: ten tries and less than a second, elsewhere one', () => {
    for (const windows of [true, false]) {
        let tries = 0, waited = 0;
        const disk = makeDisk({ fail: (call) => (call === 'renameSync' && ++tries ? 'EPERM' : null) });
        const saver = createFileSaver({ fs: disk.fs, windows, wait: (ms) => { waited += ms; } });
        assert.throws(() => saver.saveFile(disk.at('x'), NEW), { code: 'EPERM' });
        assert.equal(tries, windows ? 10 : 1);
        assert.ok(waited <= 1000 && (windows || waited === 0));
        assert.deepEqual(disk.names(), []);
    }
});

test('a disk that knows no rights does not refuse the save', () => {
    const { disk, file, saver } = setup({ fail: (call) => (call === 'fchmodSync' || call === 'fchownSync' ? 'EPERM' : null) });
    saver.saveFile(file, NEW);
    assert.equal(text(file), NEW);
    saver.copyFile(file, disk.at('copy'));
    assert.equal(text(disk.at('copy')), NEW);
});
