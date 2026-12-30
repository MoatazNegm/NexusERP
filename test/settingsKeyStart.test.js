import test from 'node:test';
import assert from 'node:assert/strict';
import { createVault } from '../shared/settingsVault.js';
import { createEmergencyLogin } from '../shared/emergencyLogin.js';
import { sayKeyState, renewAndSay } from '../shared/settingsKeyStart.js';
import { KEY, OLD, recorder, first, memoryStore } from './settingsKeyHelpers.js';

// The calls of the start block in server.js.
const boot = ({ env, startedAt, store, log }) => {
  const vault = createVault({ env, log }), spare = createEmergencyLogin({ env, startedAt });
  sayKeyState({ vault, emergencyLogin: spare, log });
  return { vault, spare, renewal: renewAndSay({ store, vault, log }) };
};

const noSecrets = (log, ...secrets) => {
  const all = log.lines.map((l) => l.text).join('\n');
  for (const s of [...secrets, 'ENC:']) assert.equal(all.includes(s), false, s);
};

test('a good start renews the stores and says which', () => {
  const log = recorder();
  const store = memoryStore({ live: { settings: [{ tursoAuthToken: first('made-up-1', OLD) }] } });
  const out = boot({ env: { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD }, startedAt: 1, store, log });
  assert.deepEqual(out.renewal.done, ['live']);
  assert.equal(out.spare.reason, 'not_set');
  assert.deepEqual(log.lines, [{ level: 'info', text: '[Start] stored secrets encrypted again under SETTINGS_KEY: live' }]);
});

test('every trouble is logged in one line each, without secrets, and the start goes on', () => {
  const log = recorder();
  const lost = first('made-up-1', OLD);
  const store = {
    names: ['live', 'box.a'],
    read: (n) => { if (n === 'box.a') throw new Error('made-up-thrown'); return { settings: [{ emailConfig: { password: lost } }] }; },
    write: () => true,
  };
  const out = boot({ env: { SETTINGS_KEY: 'made-up-short', EMERGENCY_LOGIN_PASSWORD: 'made-up-pw' }, startedAt: 1, store, log });
  assert.deepEqual([out.vault.problem, out.spare.reason], ['short', 'short']);
  assert.deepEqual(log.lines.map((l) => l.level), ['error', 'warn', 'warn', 'error']);
  assert.match(log.lines[0].text, /SETTINGS_KEY.*short.*refused/);
  assert.match(log.lines[1].text, /EMERGENCY_LOGIN_PASSWORD/);
  assert.match(log.lines[2].text, /live.*emailConfig\.password.*SETTINGS_KEY_OLD/);
  assert.match(log.lines[3].text, /box\.a/);
  noSecrets(log, 'made-up-short', 'made-up-pw', 'made-up-thrown', 'made-up-1');
});

test('a reused spare password is warned about', () => {
  const log = recorder();
  boot({ env: { SETTINGS_KEY: KEY, EMERGENCY_LOGIN_PASSWORD: KEY }, startedAt: 1, store: memoryStore({}), log });
  assert.deepEqual(log.lines.map((l) => l.level), ['warn']);
  assert.match(log.lines[0].text, /EMERGENCY_LOGIN_PASSWORD/);
  noSecrets(log, KEY);
});
