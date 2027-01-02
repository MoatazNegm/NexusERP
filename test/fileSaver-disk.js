// A disk for the tests: the real file functions on one temporary folder, with a limit for all files in it together, and with faults on demand.
// Like a real full disk: writeSync stores the part that still fits and answers how much that was (no error); only when nothing fits it throws ENOSPC.
// writeFileSync, appendFileSync and copyFileSync write on until then, so they leave the part that fits and throw.
import nodeFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const fault = (code, call = 'write') => Object.assign(new Error(`${code}: made up, ${call}`), { code });

// For `fail`: the folder takes no new file (error `code`), only the file named `name` can be written.
export const noNewFile = (code, name) => (call, args) => {
    const to = call === 'copyFileSync' ? args[1] : call === 'openSync' && /[wa]/.test(String(args[1] ?? 'r')) ? args[0] : /^(write|append)FileSync$/.test(call) ? args[0] : null;
    return typeof to === 'string' && path.basename(to) !== name ? code : null;
};

// limit: bytes the folder can hold. fail(call, args): an error code, or nothing. after(call, args): runs after every call that changes something.
export const makeDisk = ({ limit = Infinity, fail = () => {}, after = () => {} } = {}) => {
    const dir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'd-'));
    const disk = { dir, limit, fail, after, calls: [], at: (name) => path.join(dir, name) };
    const used = (d = dir) => nodeFs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? used(path.join(d, e.name)) : e.isFile() ? nodeFs.statSync(path.join(d, e.name)).size : 0), 0);
    const opened = new Map(); // fd -> where the next write without a position goes
    const write = (fd, data, offset, length, position) => {
        let bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength);
        if (typeof data === 'string') position = offset;
        else { if (offset && typeof offset === 'object') ({ offset, length, position } = offset); bytes = bytes.subarray(offset ?? 0, (offset ?? 0) + (length ?? bytes.length - (offset ?? 0))); }
        const own = typeof position !== 'number', state = opened.get(fd) || { at: 0 }, size = nodeFs.fstatSync(fd).size, from = state.append ? size : own ? state.at : position;
        const room = Math.max(0, disk.limit - used()), fits = Math.max(0, Math.min(bytes.length, size - from + room));
        for (let n = 0; n < fits;) n += nodeFs.writeSync(fd, bytes, n, fits - n, state.append ? null : from + n);
        if (own) state.at = from + fits;
        if (!fits && bytes.length) throw fault('ENOSPC');
        return fits;
    };
    const writeAll = (fd, bytes) => { for (let n = 0; n < bytes.length;) n += write(fd, bytes, n); };
    const open = (file, flags = 'r', mode) => { const fd = nodeFs.openSync(file, flags, mode); opened.set(fd, { at: 0, append: String(flags).startsWith('a') }); return fd; };
    const close = (fd) => { opened.delete(fd); nodeFs.closeSync(fd); };
    const into = (flag) => (file, data, opts) => {
        const enc = typeof opts === 'string' ? opts : opts?.encoding, bytes = typeof data === 'string' ? Buffer.from(data, enc || 'utf8') : data;
        if (typeof file === 'number') return void writeAll(file, bytes);
        const fd = open(file, opts?.flag || flag, opts?.mode);
        try { writeAll(fd, bytes); } finally { close(fd); }
    };
    const own = {
        openSync: open, closeSync: close, writeSync: write, writeFileSync: into('w'), appendFileSync: into('a'),
        copyFileSync: (from, to, how = 0) => {
            const bytes = nodeFs.readFileSync(from), mode = nodeFs.statSync(from).mode & 0o777, fd = open(to, how & 1 ? 'wx' : 'w', mode);
            try { nodeFs.fchmodSync(fd, mode); writeAll(fd, bytes); } finally { close(fd); }
        },
    };
    const reads = /^(l?stat|fstat|exists|readdir|readlink|readFile|read|access|realpath|statfs)Sync$/;
    disk.fs = new Proxy(nodeFs, { get: (_, name) => {
        const real = own[name] || nodeFs[name];
        if (typeof name !== 'string' || !name.endsWith('Sync') || typeof real !== 'function') { if (typeof real === 'function') throw new Error(`only the ...Sync functions: ${String(name)}`); return real; }
        return (...args) => {
            disk.calls.push([name, ...args]);
            const code = disk.fail(name, args);
            if (code) throw fault(code, name);
            try { return real(...args); } finally { if (!reads.test(name)) disk.after(name, args); }
        };
    } });
    disk.names = () => nodeFs.readdirSync(dir).sort();
    disk.fill = (room = 0) => { disk.limit = used() + room; };
    return disk;
};
