import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentityGate } from '../shared/requestIdentity.js';

// t295: a session opened with the data of a sandbox only is never the session of a live user
const setup = (live) => {
    const state = { live }, gate = createIdentityGate({ findApiKey: s => (state.live.apiKeys || []).find(k => k.secret === s) || null, readLiveDb: () => state.live, writeLiveDb: () => true, secret: 'made-up' });
    const res = (locals = {}) => ({ locals, statusCode: 200, head: {}, set(k, v) { this.head[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
    const signIn = (body, answer, locals) => { const r = res(locals); gate({ method: 'POST', path: '/api/v1/login', headers: {}, body }, r, () => r.json(answer)); return String(r.head['Set-Cookie']).split(';')[0]; };
    const ask = (cookie) => { const req = { method: 'GET', path: '/api/v1/customers', headers: { cookie } }, r = res(); let passed = false; gate(req, r, () => { passed = true; }); return passed ? req.headers['x-sandbox-owner'] || 'live' : r.statusCode; };
    return { state, signIn, ask };
};
const box = (username) => ({ username, sandbox: true, sandboxOwner: 'lima' }), ada = { username: 'Ada', password: 'h1', roles: ['admin'] };
test('a user of the sandbox only stays in it, and the session ends when live gets that name', () => {
    const { state, signIn, ask } = setup({ users: [] }), c = signIn({ password: 'p' }, box('ada'), { sandboxOnly: true });
    assert.equal(ask(c), 'lima'); state.live = { users: [ada] }; assert.equal(ask(c), 401);
});
test('live not there at the sign-in, and back before the answer: no session of the live user', () => {
    const { ask, signIn } = setup({ users: [ada] }); assert.equal(ask(signIn({ password: 'p' }, box('ada'), { sandboxOnly: true })), 401);
});
test('a live user signed in to a sandbox keeps live access, also without locals', () => {
    for (const locals of [{}, { sandboxOnly: false }, undefined]) { const { ask, signIn } = setup({ users: [ada] }); assert.equal(ask(signIn({ password: 'p' }, box('Ada'), locals)), 'live'); }
});
test('a key session reaches live only while the user of the key is in live', () => {
    const k = { id: 'k1', secret: 's1', username: 'Ada', allowLive: true }, { state, signIn, ask } = setup({ users: [ada], apiKeys: [k] }), c = signIn({ apiKey: 's1' }, box('Ada'));
    assert.equal(ask(c), 'live'); state.live = { users: [], apiKeys: [k] }; assert.equal(ask(c), 401); assert.equal(ask(signIn({ apiKey: 's1' }, box('Ada'), { sandboxOnly: true })), 'lima');
});
