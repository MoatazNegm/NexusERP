// A stand-in for the remote shelf (do not change). makeBox({ 'a/x.pdf': Buffer }) gives { remote, files, calls, set, on, data }.
// files: Map name -> { name, data, rev }; names count without upper and lower case. calls: every call as [call, name].
// on(call, f): f({ name, answer }) runs when the call has its answer ready; it may throw, or return something else to answer.
export const makeBox = (start = {}) => {
    let rev = 0; const files = new Map(), calls = [], hooks = {};
    const key = (name) => name.normalize('NFC').toLowerCase();
    const set = (name, data) => files.set(key(name), { name: files.get(key(name))?.name ?? name, data: Buffer.from(data), rev: 'r' + (++rev) });
    for (const [n, d] of Object.entries(start)) set(n, d);
    const call = (what, f) => async (name, ...rest) => {
        calls.push([what, name]);
        await new Promise(r => setImmediate(r));
        let answer = f(name, ...rest);
        if (hooks[what]) { const other = await hooks[what]({ name, answer }); if (other !== undefined) answer = other; }
        return answer;
    };
    const remote = {
        add: call('add', (name, data) => { const f = files.get(key(name)); if (!f) { set(name, data); return true; } return f.data.equals(data); }),
        look: call('look', (name) => { const f = files.get(key(name)); if (!f) throw new Error('not found'); return { name: f.name, size: f.data.length, rev: f.rev }; }),
        replace: call('replace', (name, data, old) => { const f = files.get(key(name)); if (f && f.rev !== old && !f.data.equals(data)) throw new Error('conflict'); set(name, data); }),
        setAside: call('setAside', (name, old) => { const f = files.get(key(name)); if (!f) throw new Error('not found'); const to = `aside/${name}.${old}`; if (!files.has(key(to))) set(to, f.data); return to; }),
        fetch: call('fetch', (name) => { const f = files.get(key(name)); return f ? Buffer.from(f.data) : null; }),
    };
    return { remote, files, calls, set, on: (what, f) => { hooks[what] = f; }, data: (name) => files.get(key(name))?.data };
};
