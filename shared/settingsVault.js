import crypto from 'node:crypto';
import { mapFields } from './settingsFields.js';

export const PREFIX = 'ENC:';
const PREFIX_V2 = `${PREFIX}v2:`;
const MIN_KEY_LENGTH = 16;
// Part of the format, not a secret: the same key text must always give the same key.
const SALT = 'stored-settings/v2';
const V2 = /^ENC:v2:([0-9a-f]{8}):([0-9a-f]{24}):([0-9a-f]{32}):((?:[0-9a-f]{2})*)$/;
// The data length is checked apart: a repeated group overflows the regex stack on a huge value.
const FIRST = /^ENC:([0-9a-fA-F]{32}):([0-9a-fA-F]+)$/;
const CONTROL = /[^\P{Cc}\t\n\r]/u;

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');
const isSealed = (value) => typeof value === 'string' && value.startsWith(PREFIX);

// The key text in force and the former ones, '' and [] when not set.
export const readKeys = (env) => ({
  current: trimmed(env?.SETTINGS_KEY),
  former: Object.keys(env || {})
    .filter((name) => /^SETTINGS_KEY_OLD(_\d+)?$/.test(name))
    .map((name) => trimmed(env[name]))
    .filter(Boolean),
});

const derive = (text) => {
  const key = crypto.scryptSync(text, SALT, 32);
  return { key, id: crypto.createHash('sha256').update('key-id').update(key).digest('hex').slice(0, 8) };
};

const seal = (plain, { key, id }) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return PREFIX_V2 + [id, iv.toString('hex'), c.getAuthTag().toString('hex'), data.toString('hex')].join(':');
};

// The plain text, or null when this key does not open the value.
const openV2 = ({ key }, [, , iv, tag, data]) => {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'), { authTagLength: 16 });
    d.setAuthTag(Buffer.from(tag, 'hex'));
    return Buffer.concat([d.update(Buffer.from(data, 'hex')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
};

// The first format has no check value: a result counts only when it reads as text.
const openFirst = (key, [, iv, data]) => {
  try {
    const d = crypto.createDecipheriv('aes-256-cbc', key, Buffer.from(iv, 'hex'));
    const bytes = Buffer.concat([d.update(Buffer.from(data, 'hex')), d.final()]);
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return text && !CONTROL.test(text) ? text : null;
  } catch {
    return null;
  }
};

export const createVault = ({ env = {}, log = console } = {}) => {
  const keys = readKeys(env);
  let problem = '';
  if (!keys.current) problem = 'missing';
  else if (keys.current.length < MIN_KEY_LENGTH) problem = 'short';
  else if (keys.former.includes(keys.current)) problem = 'former';
  const ready = !problem;

  const current = ready ? derive(keys.current) : null;
  const former = keys.former.map((text) => ({
    ...derive(text),
    first: crypto.createHash('sha256').update(text, 'utf8').digest(),
  }));

  // { plain, inForce } for a stored ENC value, or null when it cannot be opened.
  const open = (value) => {
    if (value.startsWith(PREFIX_V2)) {
      const parts = V2.exec(value);
      if (!parts) return null;
      for (const entry of current ? [current, ...former] : former) {
        const plain = entry.id === parts[1] ? openV2(entry, parts) : null;
        if (plain !== null) return { plain, inForce: entry === current };
      }
      return null;
    }
    const parts = FIRST.exec(value);
    if (!parts || parts[2].length % 32 !== 0) return null;
    for (const entry of former) {
      const plain = openFirst(entry.first, parts);
      if (plain !== null) return { plain, inForce: false };
    }
    return null;
  };

  const plainOf = (value) => {
    if (!isSealed(value)) return value;
    const opened = open(value);
    return opened ? opened.plain : value;
  };

  const refuse = () => {
    const error = new Error('SETTINGS_KEY is not usable: a new secret value cannot be stored until it is set');
    error.code = 'SETTINGS_KEY_MISSING';
    return error;
  };

  const encrypt = (plain) => {
    if (typeof plain !== 'string' || !plain || isSealed(plain)) return plain;
    if (!ready) throw refuse();
    return seal(plain, current);
  };

  const decrypt = (value) => {
    if (!isSealed(value)) return value;
    const opened = open(value);
    if (opened) return opened.plain;
    log.error('[Vault] a stored value cannot be opened; it is kept as it is');
    return value;
  };

  const encryptSettings = (settings, stored) => mapFields(settings, (value, name) => {
    if (ready) return encrypt(value);
    const saved = name.split('.').reduce((record, part) => record?.[part], stored);
    if (saved !== undefined && plainOf(saved) === value) return saved;
    return encrypt(value);
  });

  const renewSettings = (settings) => {
    let renewed = 0;
    const unreadable = [];
    const next = mapFields(settings, (value, name) => {
      if (!isSealed(value)) return value;
      const opened = open(value);
      if (!opened) {
        unreadable.push(name);
        return value;
      }
      if (!ready || opened.inForce) return value;
      // seal, not encrypt: a plain text may itself start with the prefix
      const fresh = seal(opened.plain, current);
      if (open(fresh)?.plain !== opened.plain) return value;
      renewed += 1;
      return fresh;
    });
    return { settings: next, renewed, unreadable };
  };

  return {
    ready,
    problem,
    encrypt,
    decrypt,
    encryptSettings,
    decryptSettings: (settings) => mapFields(settings, decrypt),
    renewSettings,
  };
};
