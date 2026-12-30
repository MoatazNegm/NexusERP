import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createVault } from '../shared/settingsVault.js';
import { KEY, OLD, OLD2, quiet, first, freeze } from './settingsKeyHelpers.js';

const make = (env) => createVault({ env, log: quiet });
const FORMAT = /^ENC:v2:[0-9a-f]{8}:[0-9a-f]+:[0-9a-f]{32}:[0-9a-f]+$/;

test('the source holds no fixed key text', () => {
  for (const file of ['server.js', 'server_backup.js', 'server_test.js', ...readdirSync(new URL('../shared/', import.meta.url)).map((f) => `shared/${f}`)]) {
    assert.equal(/FACTORY_PASS|CIPHER_KEY|createHash\('sha256'\)\.update\(['"`]/.test(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace("update('key-id')", '')), false, file);
  }
});

test('ready and problem follow the key in force', () => {
  const cases = [
    [{}, false, 'missing'],
    [{ SETTINGS_KEY: '   ' }, false, 'missing'],
    [{ SETTINGS_KEY: 'x'.repeat(15) }, false, 'short'],
    [{ SETTINGS_KEY: `  ${'x'.repeat(15)}  ` }, false, 'short'],
    [{ SETTINGS_KEY: 'x'.repeat(16) }, true, ''],
    [{ SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: ` ${KEY} ` }, false, 'former'],
    [{ SETTINGS_KEY: KEY, SETTINGS_KEY_OLD_7: KEY }, false, 'former'],
    [{ SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD, SETTINGS_KEY_OLD_2: '' }, true, ''],
  ];
  for (const [env, ready, problem] of cases) {
    const v = make(env);
    assert.deepEqual([v.ready, v.problem], [ready, problem], JSON.stringify(env));
  }
  assert.doesNotThrow(() => createVault());
});

test('the new format: fresh iv, same key id for the same key text, opens again', () => {
  const v = make({ SETTINGS_KEY: KEY });
  const a = v.encrypt('made-up-1 \u00e9\u4e2d');
  const b = make({ SETTINGS_KEY: `  ${KEY}\n` }).encrypt('made-up-1 \u00e9\u4e2d');
  assert.match(a, FORMAT);
  assert.notEqual(a, b);
  assert.equal(a.split(':')[2], b.split(':')[2]);
  assert.notEqual(a.split(':')[2], make({ SETTINGS_KEY: OLD }).encrypt('x').split(':')[2]);
  assert.equal(v.decrypt(a), 'made-up-1 \u00e9\u4e2d');
  assert.equal(v.decrypt(b), 'made-up-1 \u00e9\u4e2d');
});

test('encrypt passes empty, non-text and ENC values through, and refuses others while not ready', () => {
  for (const env of [{}, { SETTINGS_KEY: 'short' }, { SETTINGS_KEY: OLD, SETTINGS_KEY_OLD: OLD }]) {
    const v = make(env);
    for (const value of ['', null, undefined, 0, 7, true, 'ENC:whatever']) assert.equal(v.encrypt(value), value);
    const object = { a: 1 };
    assert.equal(v.encrypt(object), object);
    assert.throws(() => v.encrypt('made-up-1'), (e) => e.code === 'SETTINGS_KEY_MISSING'
      && e.message.includes('SETTINGS_KEY') && !e.message.includes('made-up-1') && !e.message.includes(OLD));
  }
});

test('former keys open new and first-format values, also while not ready', () => {
  const sealed = make({ SETTINGS_KEY: OLD2 }).encrypt('made-up-2');
  for (const SETTINGS_KEY of [KEY, undefined, 'short']) {
    const v = make({ SETTINGS_KEY, SETTINGS_KEY_OLD: OLD, SETTINGS_KEY_OLD_3: OLD2 });
    assert.equal(v.decrypt(sealed), 'made-up-2');
    assert.equal(v.decrypt(first('made-up-3', OLD2)), 'made-up-3');
    assert.equal(v.decrypt(first('a\tb\r\nc', OLD)), 'a\tb\r\nc');
  }
});

test('a first-format value is never tried with the key in force', () => {
  const value = first('made-up-1', KEY);
  assert.equal(make({ SETTINGS_KEY: KEY }).decrypt(value), value);
});

test('a first-format result that is rubbish, empty or has control characters does not count', () => {
  const v = make({ SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD });
  for (const plain of [Buffer.from([0xff, 0xfe, 0x41]), '', 'a\u0000b', 'a\u001bb', 'a\u007fb', 'a\u0085b']) {
    const value = first(plain, OLD);
    assert.equal(v.decrypt(value), value, JSON.stringify(plain));
  }
  // a wrong key that happens to give a valid padding
  const wrongKey = crypto.createHash('sha256').update(OLD).digest();
  let lucky = '';
  for (let n = 0; !lucky && n < 20000; n += 1) {
    const iv = Buffer.alloc(16);
    iv.writeUInt32BE(n);
    const value = first('made-up-1', OLD2, iv);
    try {
      const d = crypto.createDecipheriv('aes-256-cbc', wrongKey, iv);
      d.update(value.split(':')[2], 'hex');
      d.final();
      lucky = value;
    } catch { /* the usual case */ }
  }
  assert.ok(lucky);
  assert.equal(v.decrypt(lucky), lucky);
});

test('damaged, changed or unknown values come back exactly as stored', () => {
  const v = make({ SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD });
  const good = v.encrypt('made-up-1');
  const [, , id, iv, tag, data] = good.split(':');
  const flip = (hex) => (hex[0] === '0' ? '1' : '0') + hex.slice(1);
  const build = (...parts) => ['ENC', 'v2', ...parts].join(':');
  const bad = [
    build(flip(id), iv, tag, data), build(id, flip(iv), tag, data), build(id, iv, flip(tag), data),
    build(id, iv, tag, flip(data)), build(id, iv, tag.slice(0, 8), data), build(id, iv, tag, `${data}zz`),
    build(id, iv, tag), `${good}:00`, good.slice(0, -1), 'ENC:', 'ENC:v2:', 'ENC:v3:abc', 'ENC:zz:yy',
    `${first('made-up-1', OLD)}zz`, first('made-up-1', OLD).slice(0, -2), first('made-up-1', OLD2),
    make({ SETTINGS_KEY: OLD2 }).encrypt('made-up-1'),
  ];
  for (const value of bad) assert.equal(v.decrypt(value), value, value);
  for (const value of ['', 'plain', null, undefined, 5]) assert.equal(v.decrypt(value), value);
});

test('encryptSettings while not ready keeps unchanged fields byte for byte', () => {
  const v = make({ SETTINGS_KEY_OLD: OLD });
  const stored = freeze({
    emailConfig: { host: 'h', password: first('made-up-1', OLD) },
    googleDriveConfig: { clientSecret: 'made-up-plain', refreshToken: first('made-up-2', OLD2) },
    tursoAuthToken: first('made-up-3', OLD),
  });
  const next = freeze({
    emailConfig: { host: 'other', password: 'made-up-1' },
    googleDriveConfig: { clientSecret: 'made-up-plain', refreshToken: stored.googleDriveConfig.refreshToken },
    tursoAuthToken: 'made-up-3',
    geminiConfig: { apiKey: '' },
  });
  assert.deepEqual(v.encryptSettings(next, stored), { ...stored, emailConfig: { host: 'other', password: stored.emailConfig.password }, geminiConfig: { apiKey: '' } });
  for (const changed of [{ tursoAuthToken: 'made-up-new' }, { openaiConfig: { apiKey: 'made-up-new' } }]) {
    for (const old of [stored, undefined, null, 'text', 5, []]) {
      assert.throws(() => v.encryptSettings(changed, old), { code: 'SETTINGS_KEY_MISSING' });
    }
  }
});

test('encryptSettings while ready encrypts as before', () => {
  const v = make({ SETTINGS_KEY: KEY });
  const settings = freeze({ emailConfig: { password: 'made-up-1' } });
  const out = v.encryptSettings(settings, { emailConfig: { password: 'made-up-1' } });
  assert.match(out.emailConfig.password, FORMAT);
  assert.equal(v.encryptSettings(undefined), undefined);
});

test('renewSettings renews former values once and reports what it cannot open', () => {
  const v = make({ SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD, SETTINGS_KEY_OLD_2: OLD2 });
  const current = v.encrypt('made-up-now');
  const lost = first('made-up-lost', 'made-up-key-that-nobody-has');
  const settings = freeze({
    id: 's1',
    geminiConfig: { apiKey: first('made-up-1', OLD) },
    openaiConfig: { apiKey: first('ENC:looks-encrypted', OLD2) },
    emailConfig: { password: lost },
    googleDriveConfig: { clientSecret: current, refreshToken: 'made-up-plain' },
    tursoAuthToken: lost,
  });
  const out = v.renewSettings(settings);
  assert.equal(out.renewed, 2);
  assert.deepEqual(out.unreadable, ['emailConfig.password', 'tursoAuthToken']);
  assert.match(out.settings.geminiConfig.apiKey, FORMAT);
  assert.equal(v.decrypt(out.settings.geminiConfig.apiKey), 'made-up-1');
  assert.equal(v.decrypt(out.settings.openaiConfig.apiKey), 'ENC:looks-encrypted');
  assert.equal(out.settings.googleDriveConfig.clientSecret, current);
  assert.equal(out.settings.googleDriveConfig.refreshToken, 'made-up-plain');
  assert.equal(out.settings.emailConfig.password, lost);
  const again = v.renewSettings(out.settings);
  assert.equal(again.renewed, 0);
  assert.deepEqual(again.settings, out.settings);
});

test('renewSettings renews nothing while not ready but still lists what cannot be opened', () => {
  const v = make({ SETTINGS_KEY_OLD: OLD });
  const settings = { emailConfig: { password: make({ SETTINGS_KEY: OLD }).encrypt('made-up-1') }, tursoAuthToken: first('made-up-2', OLD2) };
  const out = v.renewSettings(settings);
  assert.deepEqual(out, { settings, renewed: 0, unreadable: ['tursoAuthToken'] });
  assert.equal(v.renewSettings(null).settings, null);
});

test('a huge first-format value never throws', () => {
  const v = make({ SETTINGS_KEY: KEY, SETTINGS_KEY_OLD: OLD });
  const plain = 'a'.repeat(4_000_000);
  const good = first(plain, OLD);
  assert.equal(v.decrypt(good) === plain, true);
  const renewed = v.renewSettings({ tursoAuthToken: good });
  assert.equal(renewed.renewed, 1);
  assert.equal(v.decrypt(renewed.settings.tursoAuthToken) === plain, true);
  for (const bad of [good.slice(0, -2), `${good}zz`]) {
    assert.equal(v.decrypt(bad) === bad, true);
    assert.deepEqual(v.renewSettings({ tursoAuthToken: bad }).unreadable, ['tursoAuthToken']);
  }
});
