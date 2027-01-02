// t274: Sends local files to a remote shelf without ever putting a shorter file over a longer stored one. What is not replaced is named; what is replaced is set aside first.
// `remote`: { add(name, data) -> true, or false when other content stands there; look(name) -> { name, size, rev }; setAside(name, rev) -> the name of the copy;
// replace(name, data, rev); fetch(name) -> Buffer }.
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';

const isText = (value) => typeof value === 'string' && value !== '';

// Sends one file. Returns null when it is stored and no other content stood there, { file, local, stored, aside } when it is stored and the former content stands
// under the name `aside` now, { file, local, stored, why } when it is not stored. Throws when that is not known.
// wins: a file of the same length goes over the stored one too. now(): the local content at this moment.
export const putFile = async (remote, name, data, { wins = false, now } = {}) => {
    if (await remote.add(name, data) === true) return null;
    const seen = await remote.look(name), size = seen?.size, rev = seen?.rev, known = seen?.name;
    if (!Number.isInteger(size) || size < 0 || !isText(rev) || !isText(known)) throw new Error('the stored file cannot be looked at');
    const answer = { file: name, local: data.length, stored: size };
    if (known !== name) return { ...answer, why: 'name' };
    if (size > data.length) return { ...answer, why: 'longer' };
    if (size === data.length && !wins) return { ...answer, why: 'same-length' };
    const aside = await remote.setAside(name, rev);
    if (!isText(aside)) throw new Error('the stored file could not be set aside');
    // Nothing may be awaited between this look at the local file and the call of replace.
    if (now && !data.equals(now())) throw new Error('the local file was changed meanwhile');
    await remote.replace(name, data, rev);
    return { ...answer, aside };
};

// A file on its way: the new file of takeWhole.
const TEMP = /\.[0-9a-f]{12}\.tmp$/;
const PIECE = 1 << 26;

// Puts the whole stored file (`size` bytes) in the place of its cut-off local copy `data`. Returns false when that did not work: the local file is as it was then.
// The only file that is ever removed is the new one made here.
const takeWhole = async (remote, disk, fullPath, name, data, size) => {
    let fd, made;
    try {
        const whole = await remote.fetch(name);
        if (!Buffer.isBuffer(whole) || whole.length !== size || !whole.subarray(0, data.length).equals(data)) return false;
        const mode = disk.statSync(fullPath).mode & 0o777;
        const temp = `${fullPath}.${randomBytes(6).toString('hex')}.tmp`;
        fd = disk.openSync(temp, 'wx', 0o600);
        made = temp; // only now: a file that was there before is not ours
        for (let done = 0; done < whole.length;) {
            const written = disk.writeSync(fd, whole, done, Math.min(whole.length - done, PIECE));
            if (!(written > 0)) throw new Error('nothing was written');
            done += written;
        }
        disk.fchmodSync(fd, mode);
        disk.fsyncSync(fd);
        const ours = fd;
        fd = undefined; // closed once only: after an error its number may belong to another file
        disk.closeSync(ours);
        if (!disk.readFileSync(fullPath).equals(data)) return false;
        disk.renameSync(made, fullPath);
        made = undefined;
        return true;
    } catch {
        return false;
    } finally {
        if (fd !== undefined) try { disk.closeSync(fd); } catch { /* the local file is as it was */ }
        if (made !== undefined) try { disk.unlinkSync(made); } catch { /* it stays; sendAll leaves it out */ }
    }
};

// The text of anything that was thrown, on one line.
const reason = (err) => {
    try { return String(err?.message ?? err).replace(/[\r\n]+/g, ' '); } catch { return 'unknown error'; }
};

// files: [{ fullPath, relativePath, restored }]. restored: this file was just restored, so it wins when it is not shorter, and it is not fetched.
// stored(name): called for each name that stands on the shelf now. disk: the functions of node:fs.
export const sendAll = async (remote, files, { stored = () => {}, log = () => {}, disk = fs } = {}) => {
    const out = { count: 0, errors: 0, kept: [], fetched: [], replaced: [] };
    for (const { fullPath, relativePath, restored = false } of files) {
        if (TEMP.test(relativePath)) continue;
        let data, answer;
        try {
            data = disk.readFileSync(fullPath);
            answer = await putFile(remote, relativePath, data, { wins: restored, now: () => disk.readFileSync(fullPath) });
        } catch (err) {
            out.errors++;
            log(`${relativePath} is not sent: ${reason(err)}`);
            continue;
        }
        if (!answer || answer.aside) {
            out.count++;
            if (answer) {
                out.replaced.push(answer);
                log(`${relativePath} replaced a stored file with other content; the former one is kept as ${answer.aside}`);
            }
        } else if (answer.why === 'longer' && !restored && await takeWhole(remote, disk, fullPath, relativePath, data, answer.stored)) {
            out.fetched.push(relativePath);
        } else {
            out.kept.push(answer);
            log(`${relativePath} is not sent (${answer.why}, ${answer.local} bytes here, ${answer.stored} stored); both files stay`);
        }
        stored(relativePath);
    }
    return out;
};


const SHOWN = 10;
const list = (all, more, sep) => all.slice(0, SHOWN).join(sep) + (all.length > SHOWN ? more(all.length - SHOWN) : '');
// What the administrator is told about it, in English and Arabic; '' when there is nothing to tell.
export const notes = ({ errors, kept, fetched, replaced }) => {
    const en = [], ar = [];
    const say = (names, e, a) => { en.push(`${e}: ${list(names, n => ` and ${n} more`, ', ')}.`); ar.push(`${a}: ${list(names, n => ` و${n} أخرى`, '، ')}.`); };
    if (errors) { en.push(`${errors} could not be sent; run it again.`); ar.push(`تعذر إرسال ${errors}؛ أعد المحاولة.`); }
    if (kept.length) say(kept.map(k => `${k.file} (${k.local} / ${k.stored})`), `${kept.length} not sent, because the stored file is longer or has other content; both files stay, please compare them (bytes here / stored)`, `لم يتم إرسال ${kept.length} لأن الملف المخزن أطول أو محتواه مختلف؛ بقي الملفان، يرجى المقارنة بينهما (بايت هنا / المخزن)`);
    if (fetched.length) say(fetched, `${fetched.length} cut-off local copies were replaced by the whole stored file`, `تم استبدال ${fetched.length} من النسخ المحلية المقطوعة بالملف المخزن الكامل`);
    if (replaced.length) say(replaced.map(k => `${k.file} (${k.local} / ${k.stored}, ${k.aside})`), `${replaced.length} stored files had other content and were replaced; the former files are kept in the file store (bytes now / before, former file)`, `تم استبدال ${replaced.length} من الملفات المخزنة لأن محتواها مختلف؛ الملفات السابقة محفوظة في مخزن الملفات (بايت الآن / سابقا، الملف السابق)`);
    return { en: en.join(' '), ar: ar.join(' ') };
};
