// t267: what of a folder goes into an archive, also when parts of it lie behind links. Of what lies outside only the files that the stored data
// names and that have a known ending go in, in the place of the link; everything else behind a link is told (`missing`), never taken.
// The disk is only looked at (readdir, lstat, stat, realpath): nothing is opened, so a pipe cannot hold anything up.
//
// Real paths are held as "byte paths": one character for each byte (latin1). So a name that is no valid UTF-8 can still be
// listed and compared. `raw` makes a byte path of a text, `bytes` is what the disk is asked with, `text` is the way back.
import fs from 'node:fs/promises';
import { isUtf8 } from 'node:buffer';

const raw = (t) => Buffer.from(t).toString('latin1');
const bytes = (path) => Buffer.from(path, 'latin1');
const text = (path) => bytes(path).toString();
const join = (dir, name) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`);
const inside = (top, path) => path === top || path.startsWith(join(top, ''));
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const realOf = async (path) => (await fs.realpath(path, { encoding: 'buffer' })).toString('latin1');
const listDir = (path) => fs.readdir(path, { withFileTypes: true, encoding: 'buffer' });
const NOTHING_THERE = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG']); // what the system says of a link to nothing
// Asked of a link that could not be followed. Anything else than nothing (no right to look, for one) may be something.
// First the link itself: one that cannot be looked at, as when its own path is too long, is there. Then `stat` and not
// `realpath`: a real path can be too long to be told while its target is there.
const leadsToNothing = async (link) => {
    try { await fs.lstat(bytes(link)); } catch { return false; }
    try { await fs.stat(bytes(link)); return false; } catch (error) { return NOTHING_THERE.has(error.code); }
};

export function usedNames(data, spellings, name) {
    // The longest spelling first, so that the one that says most about the path wins.
    const starts = spellings.filter(Boolean).map((s) => `${s.replaceAll('\\', '/').replace(/(?<!\/)\/+$/, '')}/`).sort((a, b) => b.length - a.length);
    const names = new Set(), seen = new Set(), todo = [data]; // a list of our own: any depth
    while (todo.length) {
        const value = todo.pop();
        if (typeof value === 'string') {
            const path = value.trim().replaceAll('\\', '/'), start = starts.find((s) => path.startsWith(s));
            if (start === undefined || path.endsWith('/')) continue;
            const parts = path.slice(start.length).split('/').filter((p) => p !== '' && p !== '.');
            if (parts.length && !parts.includes('..')) names.add(`${name}/${parts.join('/')}`);
        } else if (value !== null && typeof value === 'object' && !seen.has(value)) {
            seen.add(value);
            for (const v of Object.values(value)) todo.push(v);
        }
    }
    return names;
}

// The walk: every entry below the folder, in order. `outs`: the links out, by the byte path of the link; `files` of such
// an entry is what will stand in its place.
async function walk(folder, name, top) {
    const items = [], outs = new Map(), missing = new Set(), kinds = new Map(); // `kinds`: byte path -> what stands there
    const visit = async (file, real, as, own) => {
        let found;
        try { found = await listDir(file); } catch { items.push({ name: as, folder: file }); kinds.set(real, 'shut'); return; }
        kinds.set(real, 'folder');
        if (own) items.push({ name: as, file });
        for (const d of found) {
            const childName = `${as}/${d.name.toString()}`;
            if (!isUtf8(d.name)) { missing.add(childName); continue; } // it cannot be reached by a text: tell it
            const child = join(file, d.name.toString()), childReal = join(real, d.name.toString('latin1'));
            if (d.isDirectory()) { await visit(child, childReal, childName, true); continue; }
            const item = { name: childName, file: child };
            items.push(item);
            kinds.set(childReal, d.isSymbolicLink() ? 'link' : 'file');
            if (!d.isSymbolicLink()) continue;
            let target;
            try { target = await realOf(bytes(childReal)); } catch { missing.add(childName); continue; }
            if (!inside(top, target)) outs.set(childReal, Object.assign(item, { target, files: [] }));
        }
    };
    await visit(folder, top, name, false);
    return { items, outs, missing, kinds };
}

// Does a name meet no link, by what the walk has seen? Then it is inside, or not there, and the disk is not asked again.
function staysInside(steps, top, kinds) {
    let at = top;
    for (const step of steps) {
        const kind = kinds.get(at = join(at, raw(step)));
        if (kind !== 'folder') return kind !== 'link' && kind !== 'shut';
    }
    return true;
}

// A name from `used`, followed step by step. `through`: the last link of the folder by which it leads out, if any (its
// entry, and where the rest of the name starts). `at`: where the name ends up, null when that cannot be reached.
async function follow(steps, top, outs) {
    let at = top, through = null;
    for (const [i, step] of steps.entries()) {
        if (!step.isWellFormed() || step.includes('\0')) return { at: null, through };
        const next = join(at, raw(step));
        try {
            if (!(await fs.lstat(bytes(next))).isSymbolicLink()) { at = next; continue; }
            const real = await realOf(bytes(next));
            if (inside(top, at) && !inside(top, real)) through = { link: outs.get(next), from: i + 1 };
            at = real;
        } catch { return { at: null, through }; }
    }
    return { at, through };
}

const isFile = async (path) => { try { return (await fs.lstat(bytes(path))).isFile(); } catch { return false; } };

// Is there a file that was not taken, or a folder that cannot be listed, at or behind a real path outside?
function lookBehind(top, taken) {
    const clean = new Set(), dirty = new Set(); // folders already answered, so that many links do not walk them again

    // One folder: true at the first find; else the folders it leads to are added to `from`.
    const holdsMore = async (dir, from) => {
        let found;
        try { found = await listDir(bytes(dir)); } catch { return true; }
        const links = [], add = (next) => { if (!from.has(next)) from.set(next, dir); };
        for (const d of found) {
            const path = join(dir, d.name.toString('latin1'));
            if (path === top) continue; // what is inside has its own place
            if (!isUtf8(d.name)) return true;
            if (d.isDirectory()) add(path);
            else if (d.isSymbolicLink()) links.push(path);
            else if (!taken.has(path)) return true;
        }
        for (const link of links) { // after the plain files: following a link costs more
            try {
                const real = await realOf(bytes(link));
                if (inside(top, real)) continue;
                if ((await fs.lstat(bytes(real))).isDirectory()) add(real);
                else if (!taken.has(real)) return true;
            } catch {
                if (!await leadsToNothing(link)) return true;
            }
        }
        return false;
    };

    return async (start) => {
        try { if (!(await fs.lstat(bytes(start))).isDirectory()) return !taken.has(start); } catch { return true; }
        const from = new Map([[start, null]]); // each real folder once -> the folder it was reached from
        for (const dir of from.keys()) { // also the keys added while going through them: level by level
            if (clean.has(dir)) continue;
            if (dirty.has(dir) || await holdsMore(dir, from)) {
                for (let d = dir; d !== null; d = from.get(d)) dirty.add(d);
                return true;
            }
        }
        for (const dir of from.keys()) clean.add(dir);
        return false;
    };
}

export async function listFolder({ folder, name, used, types }) {
    let top;
    try { top = await realOf(folder); } catch { return { entries: [{ name, folder }], missing: [] }; }
    const { items, outs, missing, kinds } = await walk(folder, name, top);

    // The link out that names a file: of those with the same target the smallest name, then the target furthest up.
    const byTarget = new Map();
    for (const link of [...outs.values()].sort(byName)) if (!byTarget.has(link.target)) byTarget.set(link.target, link);
    const holder = (path) => {
        for (let end = path.indexOf('/'); end >= 0; end = path.indexOf('/', end + 1)) {
            const link = byTarget.get(path.slice(0, end || 1));
            if (link) return link;
        }
        return byTarget.get(path);
    };
    const hasType = (t) => { const low = t.toLowerCase(); return types.some((type) => low.endsWith(type)); };

    const taken = new Map(); // real path of a file from outside -> { as: its name, link: where it stands }
    for (const wanted of new Set(used)) {
        if (typeof wanted !== 'string' || !wanted.startsWith(`${name}/`)) continue;
        const parts = wanted.slice(name.length + 1).split('/');
        if (parts.includes('..')) continue;
        const steps = parts.filter((p) => p !== '' && p !== '.');
        if (staysInside(steps, top, kinds)) continue;
        const { at, through } = await follow(steps, top, outs);
        if (!through || (at !== null && inside(top, at))) continue; // not through a link out, or inside after all
        if (at === null || !hasType(wanted) || !isUtf8(bytes(at)) || !hasType(text(at)) || !await isFile(at)) { missing.add(wanted); continue; }
        const holds = holder(at);
        if (holds) {
            const below = at === holds.target ? '' : `/${text(at.slice(join(holds.target, '').length))}`;
            taken.set(at, { as: holds.name + below, link: holds });
        } else if (through.link) { // reached through a further link outside: the name from `used`
            const as = [through.link.name, ...steps.slice(through.from)].join('/');
            if (!taken.has(at) || as < taken.get(at).as) taken.set(at, { as, link: through.link });
        } else missing.add(wanted); // its link lies in a folder that could not be listed: there is no place for it
    }
    for (const [path, { as, link }] of taken) link.files.push({ name: as, file: text(path) });

    // A target that is the same as, or lies in, the target of another link is told by that one.
    const more = lookBehind(top, taken);
    for (const link of outs.values()) if (holder(link.target) === link && await more(link.target)) missing.add(link.name);

    const entries = items.flatMap((item) => {
        if (item.files?.length) return item.files.sort(byName);
        return item.folder === undefined ? { name: item.name, file: item.file } : item;
    });
    return { entries, missing: [...missing].sort() };
}
