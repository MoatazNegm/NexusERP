// t264: the files of a restored backup. Everything that can stop them is found before a stored file is touched: the links are followed, the places
// are looked at, and every file is first brought onto its own disk. Then they are put in place by renaming, and the data is written last.
// A link stays a link, its target gets the files. A file that is only on the disk stays. What is written over can be put back (undo).
import fs from 'node:fs';
import path from 'node:path';
import unzipper from 'unzipper'; // a plain import: Vercel packs only the modules it can see, and the server does not start without one (t276)

const WORK = '.restore-'; // the folder for the files on their way: in the uploads folder, and in each folder below it that lies on another disk
const NOTHING = ['Nothing was restored.', 'لم تتم استعادة أي شيء.'];

export const refusal = (en, ar, status = 500, cause) => Object.assign(new Error(`${en} ${NOTHING[0]}`, { cause }), { errorAr: `${ar} ${NOTHING[1]}`, status });
const because = (err) => refusal(
    err.code === 'ENOSPC' || err.code === 'EDQUOT' ? 'There is no space left on the disk for the restored data and files.' : `The server cannot write the restored data and files here: ${err.message}.`,
    err.code === 'ENOSPC' || err.code === 'EDQUOT' ? 'لا توجد مساحة كافية على القرص للبيانات والملفات المستعادة.' : `لا يستطيع الخادم كتابة البيانات والملفات المستعادة هنا: ${err.message}.`, 500, err);

const look = (p) => fs.lstatSync(p, { throwIfNoEntry: false });
const behind = (p) => fs.statSync(p, { throwIfNoEntry: false });

// The folder itself, or the nearest one above it that is there, with every link followed.
const standing = (folder) => {
    for (let at = path.resolve(folder); ; at = path.dirname(at)) {
        const there = behind(at);
        if (there?.isDirectory()) return { real: fs.realpathSync(at), dev: there.dev, whole: at === path.resolve(folder) };
        if (there) throw refusal(`A file stands where the folder "${at}" should be.`, `يوجد ملف في مكان المجلد "${at}".`);
        if (look(at)) throw refusal(`"${at}" is a link to a place that is not there.`, `"${at}" رابط إلى مكان غير موجود.`);
    }
};

const sameContent = (a, b, size) => {
    const fds = [fs.openSync(a, 'r')], parts = [Buffer.allocUnsafe(1 << 18), Buffer.allocUnsafe(1 << 18)];
    try {
        fds.push(fs.openSync(b, 'r'));
        for (let at = 0; at < size;) {
            const [n, m] = fds.map((fd, i) => fs.readSync(fd, parts[i], 0, parts[i].length, at));
            if (!n || n !== m || parts[0].compare(parts[1], 0, n, 0, n)) return false;
            at += n;
        }
        return true;
    } finally { fds.forEach(fd => fs.closeSync(fd)); }
};
// A backup holds a link inside the uploads folder as a small file with the link's text, and nothing of what is behind it. Such a text is never
// written over anything. Returns the paths of those files below `dir`, where the archive was unpacked.
export const linksOf = async (zipFile, dir) => {
    const { files } = await unzipper.Open.file(zipFile);
    return new Set(files.filter(f => ((f.externalFileAttributes >>> 16) & 0o170000) === 0o120000).map(f => path.join(dir, f.path.replace(/\\/g, '/'))));
};

const move = (from, to) => {
    try { return fs.renameSync(from, to); } catch (err) {
        if (err.code === 'EBUSY') return fs.copyFileSync(from, to); // a file with a mount of its own
        if (err.code !== 'EXDEV') throw err;
    }
    const part = path.join(path.dirname(to), `${WORK}part`); // another disk: never half a file in its place
    try { fs.copyFileSync(from, part); fs.renameSync(part, to); } catch (err) { fs.rmSync(part, { force: true }); throw err; }
};
const keep = (from, to) => { try { fs.linkSync(from, to); } catch { fs.copyFileSync(from, to); } };

// Brings the files below `source` next to their places below `target`; nothing there is changed yet. Throws a refusal that can be shown.
// Then place() puts them in place (on a failure all of them are taken back and it throws), undo() puts back what place() wrote over, finish() ends it.
// The files of `source` may be moved away. undo and finish may be called at any time; a new file stays where it is.
export const prepareFiles = (source, target, links = new Set()) => {
    const id = `${WORK}${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, plan = [], folders = [], works = new Set(), noFile = [];
    let stuck = false; // something could not be put back: its former content stays in the work folder
    const inWork = (item, part) => { const p = path.join(item.home, id, part, item.rel); fs.mkdirSync(path.dirname(p), { recursive: true }); return p; };
    const clean = () => stuck || works.forEach(home => { try { fs.rmSync(path.join(home, id), { recursive: true, force: true }); } catch (e) { console.error('[Restore] Left behind:', e.message); } });

    const walk = (from, to, rel, home) => {
        const at = standing(to), folder = at.whole ? at.real : to;
        if (!at.whole) folders.push(to);
        if (!home || at.dev !== home.dev) home = at;
        for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
            const file = path.join(from, entry.name), name = path.join(rel, entry.name);
            let place = path.join(folder, entry.name);
            if (entry.isDirectory()) { walk(file, place, name, home); continue; }
            const stands = look(place);
            if (links.has(file)) { if (!stands) noFile.push(name); continue; }
            if (stands?.isSymbolicLink()) {
                if (!behind(place)) throw refusal(`"${name}" in the uploads folder is a link to a place that is not there.`, `"${name}" في مجلد الملفات رابط إلى مكان غير موجود.`);
                place = fs.realpathSync(place);
            }
            const old = stands && behind(place), { size } = fs.statSync(file);
            if (old && !old.isFile()) throw refusal(`"${name}" in the uploads folder is a folder now, but a file in the backup.`, `"${name}" في مجلد الملفات مجلد الآن، لكنه ملف في النسخة الاحتياطية.`);
            if (old && old.size === size && sameContent(file, place, size)) continue;
            fs.accessSync(old ? path.dirname(place) : at.real, fs.constants.W_OK | fs.constants.X_OK);
            if (old) { try { fs.accessSync(place, fs.constants.W_OK); } catch (err) { if (err.code !== 'EACCES') throw err; } } // a write-protected file is replaced, as ever
            plan.push({ file, place, rel: name, home: home.real, old: !!old, kept: null });
        }
    };
    const undo = () => {
        const lost = [];
        for (const item of plan.filter(i => i.kept).reverse()) { try { move(item.kept, item.place); item.kept = null; } catch (err) { lost.push(item); console.error(`[Restore] ${item.rel} could not be put back, its former content is in ${item.kept}:`, err.message); } }
        stuck = lost.length > 0;
        clean();
        return lost.map(i => i.rel);
    };
    try {
        if (links.has(source)) { if (!look(target)) noFile.push(path.basename(source)); } else if (fs.existsSync(source)) walk(source, target, '', null);
        for (const home of new Set(plan.map(i => i.home))) {
            // A restore that was cut off left its copies of the archive: they only take space. What it had written over stays there.
            for (const name of fs.readdirSync(home).filter(n => n.startsWith(WORK))) {
                try { fs.rmSync(path.join(home, name, 'new'), { recursive: true, force: true }); fs.rmdirSync(path.join(home, name)); } catch {}
            }
            works.add(home);
        }
        for (const item of plan) { const on = inWork(item, 'new'); move(item.file, on); item.file = on; }
        folders.forEach(folder => fs.mkdirSync(folder, { recursive: true }));
    } catch (err) {
        clean();
        throw err.code ? because(err) : err;
    }
    return {
        noFile, // links that stood here at the backup and do not now: the backup has no content for them
        place: () => {
            try {
                for (const item of plan) {
                    if (item.old) { const kept = inWork(item, 'old'); keep(item.place, kept); item.kept = kept; }
                    move(item.file, item.place);
                }
            } catch (err) { undo(); throw because(err); }
        },
        undo,
        finish: clean,
    };
};

// Is there room for these files ([path, text] each), all at once and twice, as the app writes them (beside the old one, then a copy)? Nothing stays.
export const checkRoom = (files) => {
    const tried = [];
    try {
        for (const [file, text] of files) { const p = `${file}.room`; tried.push(p); fs.writeFileSync(p, text); fs.appendFileSync(p, text); }
    } catch (err) { throw err.code ? because(err) : err; } finally { tried.forEach(p => { try { fs.unlinkSync(p); } catch {} }); }
};

// One restore: the files first, the data last, so that a stop in between never leaves new data without its files. `room` lists the data files for
// checkRoom; write() stores the data and answers whether it did. Returns the prepared files: the caller calls undo() or finish() when it knows more.
export const bringIn = ({ source, target, links, room, write }) => {
    const files = prepareFiles(source, target, links);
    try { checkRoom(room); files.place(); } catch (err) { files.finish(); throw err; }
    let written = false, lost = [];
    try { written = write(); } finally { if (!written) lost = files.undo(); }
    if (!written) throw refusal(`The restored data could not be written.${lost.length ? ` These files could not be put back: ${lost.slice(0, 5).join(', ')}.` : ''}`, `تعذرت كتابة البيانات المستعادة.${lost.length ? ` تعذرت إعادة هذه الملفات: ${lost.slice(0, 5).join('، ')}.` : ''}`);
    return files;
};
