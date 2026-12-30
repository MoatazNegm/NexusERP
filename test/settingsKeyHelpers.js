import crypto from 'node:crypto';

export const KEY = 'made-up-key-for-tests-only-1';
export const OLD = 'made-up-former-key-number-one';
export const OLD2 = 'made-up-former-key-number-two';

export const quiet = { info() {}, warn() {}, error() {} };

export const recorder = () => {
  const lines = [];
  const add = (level) => (text) => lines.push({ level, text });
  return { lines, info: add('info'), warn: add('warn'), error: add('error') };
};

// A value in the first format, as it is found in existing stores.
export const first = (plain, keyText, iv = crypto.randomBytes(16)) => {
  const key = crypto.createHash('sha256').update(keyText, 'utf8').digest();
  const c = crypto.createCipheriv('aes-256-cbc', key, iv);
  return 'ENC:' + iv.toString('hex') + ':' + Buffer.concat([c.update(plain), c.final()]).toString('hex');
};

export const memoryStore = (data) => {
  const writes = [];
  return {
    data,
    writes,
    names: Object.keys(data),
    read: (name) => data[name],
    write: (name, next) => { writes.push(name); data[name] = next; return true; },
  };
};

export const freeze = (value) => {
  if (value && typeof value === 'object') Object.values(value).forEach(freeze);
  return Object.freeze(value);
};
