import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A made-up folder `files` and a place outside it. tree: { 'files/a.pdf': 'text', 'files/link': { to: 'outside/b' }, 'outside/empty/': null }.
// A link's `to` is below the test's own folder; { raw } is taken as it is written.
export function make(t, tree) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'list-'))), at = (p) => path.join(dir, p);
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const top of ['files', 'outside']) fs.mkdirSync(at(top));
    for (const [name, what] of Object.entries(tree)) {
        fs.mkdirSync(path.dirname(at(name)), { recursive: true });
        if (what === null) fs.mkdirSync(at(name), { recursive: true });
        else if (typeof what === 'string') fs.writeFileSync(at(name), what);
        else fs.symlinkSync(what.raw ?? at(what.to), at(name));
    }
    return { dir, at };
}

// name -> the text of a file, 'LINK', 'FOLDER', 'NO FILE' (a pipe) or 'NOT LISTED'. A name that is there twice is an error.
export function shown(entries) {
    const out = {};
    for (const { name, file, folder } of entries) {
        if (name in out) throw new Error(`"${name}" is in the list twice`);
        if (folder) { out[name] = 'NOT LISTED'; continue; }
        const what = fs.lstatSync(file);
        out[name] = what.isSymbolicLink() ? 'LINK' : what.isDirectory() ? 'FOLDER' : what.isFile() ? fs.readFileSync(file, 'utf8') : 'NO FILE';
    }
    return out;
}
