import test from 'node:test';
import assert from 'node:assert/strict';
import { keepAnAdmin, keepUserSecrets, withoutPassword, withoutUserSecrets } from '../shared/userSecrets.js';

// t295: the stored password of a user and the stored form of an API key in backups and restores
const data = () => ({ users: [{ id: 'u1', username: 'Ada ', password: 'h1', name: 'A' }, { id: 'u2', username: 'bo' }, null], apiKeys: [{ id: 'k1', keyHash: 'x1', name: 'K' }], settings: [{ emailConfig: { username: 'm', password: 's' } }], orders: [{ id: 'o1' }] });
test('without: users and keys lose only the secret, the rest and the data itself stay', () => {
    const d = data(), out = withoutUserSecrets(d);
    assert.deepEqual(out, { ...data(), users: [{ id: 'u1', username: 'Ada ', name: 'A' }, { id: 'u2', username: 'bo' }, null], apiKeys: [{ id: 'k1', name: 'K' }] });
    assert.deepEqual(d, data());
    assert.deepEqual(withoutPassword({ id: 1, password: 'p' }), { id: 1 });
});
test('without: odd data passes as it is', () => {
    for (const odd of [null, undefined, 'text', {}, { users: 'x' }, { users: {}, apiKeys: null }]) assert.deepEqual(withoutUserSecrets(odd), odd);
});
test('keep: a record without the secret gets the stored one, by name or key id, upper and lower case and spaces alike', () => {
    const d = keepUserSecrets({ users: [{ username: 'ada' }, { username: 'new' }, null], apiKeys: [{ id: 'k1' }, { id: 'k2' }] }, data());
    assert.deepEqual(d, { users: [{ username: 'ada', password: 'h1' }, { username: 'new' }, null], apiKeys: [{ id: 'k1', keyHash: 'x1' }, { id: 'k2' }] });
});
test('keep: a secret in the restored data stays, another user with the same id gets nothing', () => {
    const d = keepUserSecrets({ users: [{ username: 'ada', password: 'h9' }, { id: 'u1', username: 'eve' }, { username: '' }] }, { users: [...data().users, { username: ' ', password: 'h0' }] });
    assert.deepEqual(d.users, [{ username: 'ada', password: 'h9' }, { id: 'u1', username: 'eve' }, { username: '' }]);
});
test('keep: odd data passes as it is', () => {
    for (const odd of [null, {}, { users: 'x' }]) assert.deepEqual(keepUserSecrets(odd, data()), odd);
    for (const odd of [null, undefined, {}, { users: {} }]) assert.deepEqual(keepUserSecrets({ users: [{ username: 'ada' }] }, odd), { users: [{ username: 'ada' }] });
});
test('an admin of live: the stored ones stay only when nobody in the restored data could sign in to live as an admin', () => {
    const root = { username: 'root', password: 'h', roles: ['admin'] }, grp = { username: 'gina', password: 'h', roles: ['sales'], groupIds: ['g'] }, groups = [{ id: 'g', roles: ['admin'] }], names = d => d.users.map(u => u.username);
    const stored = { users: [root, { username: 'off', password: 'h', roles: ['admin'], liveAccess: false }, { username: 'bo', password: 'h', roles: ['sales'] }] };
    for (const u of [{ username: 'x', roles: ['admin'] }, { username: 'x', password: 'h', roles: ['admin'], liveAccess: false }, { username: 'x', password: 'h', roles: ['sales'] }]) assert.deepEqual(names(keepAnAdmin({ users: [u] }, stored)), ['x', 'root']);
    assert.deepEqual(keepAnAdmin({ users: [{ username: 'Root ', password: 'h', roles: [] }] }, stored).users, [root]);
    for (const d of [{ users: [{ username: 'x', password: 'h', roles: ['admin'] }] }, { users: [grp], userGroups: groups }]) assert.deepEqual(keepAnAdmin(structuredClone(d), stored), d);
    assert.deepEqual(keepAnAdmin({ users: [] }, { users: [grp], userGroups: groups }).users, [{ ...grp, roles: ['sales', 'admin'] }]);
    for (const odd of [null, {}, { users: 'x' }]) assert.deepEqual(keepAnAdmin(odd, stored), odd);
    for (const odd of [null, {}, { users: {} }]) assert.deepEqual(keepAnAdmin({ users: [] }, odd), { users: [] });
});
