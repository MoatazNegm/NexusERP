// t276: a host like Vercel packs only the modules it can see in the code. `createRequire(...)('name')` hides one: QRP did not start.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const files = ['server.js', ...['shared', 'api'].flatMap((d) => (fs.existsSync(path.join(root, d)) ? fs.readdirSync(path.join(root, d)) : [])
    .filter((f) => /\.m?js$/.test(f)).map((f) => path.join(d, f)))];

test('no server file loads a module through a createRequire call the packer can not follow', () => {
    assert.ok(files.length > 10);
    const hidden = files.filter((f) => /createRequire\([^)]*\)\s*\(/.test(fs.readFileSync(path.join(root, f), 'utf8')));
    assert.deepEqual(hidden, []);
});
