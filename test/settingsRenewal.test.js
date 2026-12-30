import test from 'node:test';
import assert from 'node:assert/strict';
import { createVault } from '../shared/settingsVault.js';
import { renewAll } from '../shared/settingsRenewal.js';
import { KEY, OLD, quiet, first, memoryStore, freeze } from './settingsKeyHelpers.js';

const vault = createVault({ env: { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD }, log: quiet });
const old = (plain) => first(plain, OLD);
const lost = first('made-up-lost', 'made-up-key-that-nobody-has');
const run = (store) => renewAll({ ...store, vault, log: quiet });

test('every shape of settings is handled, and only changed stores are written, once', () => {
  const data = freeze({
    list: { settings: [null, { id: 'a', tursoAuthToken: old('made-up-1') }, { id: 'b', tursoAuthToken: old('made-up-2') }], items: [{ id: 1 }] },
    single: { settings: { emailConfig: { password: old('made-up-3') } } },
    empty: { settings: [] },
    missing: { items: [] },
    plain: { settings: [{ tursoAuthToken: 'made-up-plain' }] },
  });
  const written = {};
  const result = renewAll({
    names: Object.keys(data), read: (n) => data[n], write: (n, d) => { assert.equal(written[n], undefined); written[n] = d; return true; }, vault, log: quiet,
  });
  assert.deepEqual(result, { done: ['list', 'single'], unchanged: ['empty', 'missing', 'plain'], failed: [], unreadable: [] });
  assert.deepEqual(written.list.items, [{ id: 1 }]);
  assert.equal(written.list.settings[0], null);
  assert.equal(vault.decrypt(written.list.settings[2].tursoAuthToken), 'made-up-2');
  assert.equal(Array.isArray(written.single.settings), false);
  assert.equal(vault.decrypt(written.single.settings.emailConfig.password), 'made-up-3');
});

test('failing stores do not stop the others, and the next run finishes', () => {
  const data = {
    noread: { settings: [] },
    nowrite: { settings: [{ tursoAuthToken: old('made-up-1'), emailConfig: { password: lost } }] },
    throws: { settings: [{ tursoAuthToken: old('made-up-2') }] },
    good: { settings: [{ tursoAuthToken: old('made-up-3'), emailConfig: { password: lost } }, { emailConfig: { password: lost } }] },
  };
  freeze(data.nowrite);
  freeze(data.throws);
  const store = memoryStore(data);
  const result = renewAll({
    names: store.names,
    read: (n) => { if (n === 'noread') throw new Error('made-up-secret'); return data[n]; },
    write: (n, d) => {
      if (n === 'nowrite') return false;
      if (n === 'throws') throw new Error('made-up-secret');
      return store.write(n, d);
    },
    vault,
    log: quiet,
  });
  assert.deepEqual(result, {
    done: ['good'],
    unchanged: [],
    failed: ['noread', 'nowrite', 'throws'],
    unreadable: [{ name: 'nowrite', fields: ['emailConfig.password'] }, { name: 'good', fields: ['emailConfig.password'] }],
  });
  assert.equal(JSON.stringify(result).includes('made-up'), false);
  const next = run(memoryStore({ good: data.good }));
  assert.deepEqual([next.done, next.unchanged], [[], ['good']]);
});
