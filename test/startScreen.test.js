// The first screen after a sign-in and the way out of a screen the user may not see (t271): shared/startScreen.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { screenToOpen } from '../shared/startScreen.js';

const FIN = ['finance', 'financeDashboard', 'help'], ask = (view, ids, roles, starting = true, own = roles) => screenToOpen({ view, ids, roles, own, starting });

test('a finance user starts on the Finance Dashboard, also with other roles and when the dashboard of orders is open to finance', () => {
    assert.equal(ask('dashboard', FIN, ['finance']), 'financeDashboard');
    assert.equal(ask('dashboard', ['dashboard', ...FIN], ['management', 'finance']), 'financeDashboard');
    assert.equal(ask('financeDashboard', FIN, ['finance']), null);
});
test('every other role starts where it did: the first entry of its menu', () => {
    assert.equal(ask('dashboard', ['dashboard', 'orders', ...FIN], ['admin']), null);
    assert.equal(ask('dashboard', ['dashboard', 'orders', ...FIN], ['admin', 'finance']), null);
    assert.equal(ask('dashboard', ['dashboard', 'accountStatus'], ['management']), null);
    assert.equal(ask('dashboard', ['inventory', 'help'], ['inventory']), 'inventory');
    assert.equal(ask('dashboard', FIN, ['crm', 'finance'], true, ['crm']), 'finance'); // finance through a group: the server refuses the dashboard
    assert.equal(ask('dashboard', ['dashboard', ...FIN], ['finance', 'admin'], true, ['finance']), null); // admin through a group
});
test('once started, nobody is moved from an allowed screen', () => {
    assert.equal(ask('finance', FIN, ['finance'], false), null);
    assert.equal(ask('financeDashboard', FIN, ['finance'], false), null);
});
test('without the finance module a finance user starts on the first entry left', () => assert.equal(ask('dashboard', ['help'], ['finance']), 'help'));
test('a user without any menu entry never keeps the screen of the user before', () => {
    for (const view of ['financeDashboard', 'finance', 'orders']) for (const starting of [true, false]) assert.equal(ask(view, [], ['sales'], starting), 'dashboard');
    assert.equal(ask('dashboard', [], [], false), null);
});
