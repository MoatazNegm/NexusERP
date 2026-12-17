// FB5000 checks (critical C5: ERP-SETTINGS-ANY-ROLE), identity gate ON. Env: BASE, DBFILE, SECTION (A..H). Made-up users only (seed.mjs).
// Prints one 'PASS FBnnnn title' or 'FAIL FBnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, DBF = process.env.DBFILE, SEC = process.env.SECTION || 'A';
const db = () => JSON.parse(fs.readFileSync(DBF, 'utf8'));
const recs = () => (db().settings || []).filter(s => s && s.id);
const rec = () => recs().find(s => s.id === 'system_settings') || null;
const snap = () => JSON.stringify(db().settings || []);
const ADMIN_TEXT = 'Admin privileges are required to change the settings.';
const det = (s) => console.log('  ' + s);
const res = (id, title, ok, why) => console.log(ok ? `PASS ${id} ${title}` : `FAIL ${id} ${title}: ${why}`);
const ok2 = (s) => s >= 200 && s < 300;
const cookies = {};
async function login(u) {
  if (cookies[u] !== undefined) return cookies[u];
  const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'FB5000made-' + u, environment: 'live' }) });
  const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]).filter(c => c.split('=')[1]);
  det(`login ${u} -> ${r.status} cookie=${sc.length ? 'yes' : 'no'}`);
  cookies[u] = sc.join('; ');
  return cookies[u];
}
async function call(u, method, path, body) {
  const ck = u ? await login(u) : '';
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let t = ''; try { t = (await r.text()).slice(0, 200).replace(/\s+/g, ' '); } catch {}
  det(`${u || 'anon'} ${method} ${path} -> ${r.status} ${t.slice(0, 120)}`);
  return { s: r.status, t };
}
const putS = (u, body, id = 'system_settings') => call(u, 'PUT', '/api/v1/settings/' + id, { id, ...body });
const BASEMAPS = { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], crm: ['crm'], inventory: ['inventory'], procurement: ['procurement'], reporting: ['management'] };
// every key a non-admin tried to change in J53 (plus ledger accounts)
const ATTEMPTS = (u, cur) => [
  ['override', { inventoryDeliveryOverrideEnabled: !cur.inventoryDeliveryOverrideEnabled }],
  ['margin', { minimumMarginPct: 37 }],
  ['company', { companyName: 'FB5000 ' + u }],
  ['tursoUrl', { tursoUrl: `libsql://${u}.invalid` }],
  ['useTurso', { useTurso: !cur.useTurso }],
  ['dropbox', { dropboxConfig: { appKey: 'madeup-' + u } }],
  ['storage', { storageBackend: cur.storageBackend === 'dropbox' ? 'local' : 'dropbox' }],
  ['roleMap', { roleMappings: { ...(cur.roleMappings || {}), crm: ['crm', 'inventory', 'finance', 'procurement', 'order_management', 'management', 'sales'], orders: ['order_management', 'inventory', 'crm', 'finance', 'procurement', 'management', 'sales'] } }],
  ['ledger', { ledgerAccounts: ['Office Rent', 'FB5000 ' + u], ledgerAccountsBefore: ['Office Rent'] }],
];
async function refusedAll(u) {
  const bad = [];
  for (const [name, body] of ATTEMPTS(u, rec())) {
    const before = snap();
    const r = await putS(u, body);
    const after = snap();
    if (r.s !== 403) bad.push(`${name} status ${r.s}`);
    else if (!r.t.includes(ADMIN_TEXT)) bad.push(`${name} text not the settings admin text`);
    if (before !== after) bad.push(`${name} STORED`);
  }
  return bad;
}
const S = {};
S.A = async () => {
  const roles = [['FB5000', 'inv1', 'inventory'], ['FB5001', 'om1', 'order_management'], ['FB5002', 'fin1', 'finance'], ['FB5003', 'mgr1', 'management'], ['FB5004', 'proc1', 'procurement'], ['FB5005', 'crm1', 'crm'], ['FB5006', 'sales1', 'sales']];
  for (const [id, u, role] of roles) {
    const bad = await refusedAll(u);
    res(id, `${role} user ${u} cannot change any Settings key (403, nothing stored)`, bad.length === 0, bad.join('; '));
  }
};
S.B = async () => {
  const esc = async (id, u, what) => {
    const pre = { c: (await call(u, 'POST', '/api/v1/customers', { name: `FB5000 Pre ${u}` })).s, o: (await call(u, 'POST', '/api/v1/orders', { customerName: 'Alpha Trading', items: [] })).s };
    const before = snap();
    const m = await putS(u, { roleMappings: { ...BASEMAPS, crm: ['crm', 'inventory', 'finance', 'procurement'], orders: ['order_management', 'inventory', 'crm', 'finance', 'procurement'] } });
    const stored = snap() !== before;
    const post = { c: (await call(u, 'POST', '/api/v1/customers', { name: `FB5000 Post ${u}` })).s, o: (await call(u, 'POST', '/api/v1/orders', { customerName: 'Alpha Trading', items: [] })).s };
    const why = [];
    if (m.s !== 403) why.push(`roleMappings save ${m.s}`);
    if (stored) why.push('roleMappings STORED');
    for (const k of what) { if (pre[k] !== 403) why.push(`${k} create before ${pre[k]} (expected 403)`); if (post[k] !== 403) why.push(`${k} create after ${post[k]} (escalated)`); }
    res(id, `${u} cannot give himself ${what.map(k => k === 'c' ? 'customer' : 'order').join(' and ')} create through roleMappings`, why.length === 0, why.join('; '));
  };
  await esc('FB5010', 'inv1', ['c', 'o']);
  await esc('FB5011', 'fin1', ['c']);
  await esc('FB5012', 'proc1', ['c']);
  await esc('FB5013', 'crm1', ['o']);
};
S.C = async () => {
  const cur = rec();
  const keys = [['override', { inventoryDeliveryOverrideEnabled: !cur.inventoryDeliveryOverrideEnabled }, s => s.inventoryDeliveryOverrideEnabled === !cur.inventoryDeliveryOverrideEnabled],
    ['margin', { minimumMarginPct: 12 }, s => Number(s.minimumMarginPct) === 12],
    ['company', { companyName: 'FB5000 Admin Co' }, s => s.companyName === 'FB5000 Admin Co'],
    ['tursoUrl', { tursoUrl: 'libsql://admin-fb5000.invalid' }, s => s.tursoUrl === 'libsql://admin-fb5000.invalid']];
  const bad = [];
  for (const [n, b, ok] of keys) { const r = await putS('adm1', b); if (r.s !== 200 || !ok(rec())) bad.push(`${n} ${r.s}/${ok(rec()) ? 'stored' : 'NOT stored'}`); }
  res('FB5020', 'admin still saves the Settings keys (200, stored)', bad.length === 0, bad.join('; '));
  const pre = (await call('inv1', 'POST', '/api/v1/customers', { name: 'FB5000 inv pre' })).s;
  const m = await putS('adm1', { roleMappings: { ...BASEMAPS, crm: ['crm', 'inventory'] } });
  const post = (await call('inv1', 'POST', '/api/v1/customers', { name: 'FB5000 inv post' })).s;
  await putS('adm1', { roleMappings: BASEMAPS });
  res('FB5021', 'an admin role-mapping change still takes effect (inv1 customer create 403 -> 201)', pre === 403 && m.s === 200 && ok2(post), `pre ${pre} save ${m.s} post ${post}`);
  const l = await putS('adm1', { ledgerAccounts: ['Office Rent', 'FB5000 Fees'], ledgerAccountsBefore: ['Office Rent'] });
  const ls = (rec().ledgerAccounts || []).includes('FB5000 Fees');
  res('FB5022', 'admin still saves Settings > Ledger accounts', l.s === 200 && ls, `status ${l.s} stored ${ls}`);
  const before = snap(); const a = await putS('', { companyName: 'FB5000 anon' });
  res('FB5023', 'no session: settings save refused (401), nothing stored', a.s === 401 && snap() === before, `status ${a.s} changed ${snap() !== before}`);
};
S.D = async () => {
  const n0 = recs().length; let before = snap();
  const p1 = await call('om1', 'POST', '/api/v1/settings', { id: 'second_settings', companyName: 'FB5000 second', roleMappings: { ...BASEMAPS, crm: ['crm', 'order_management'] } });
  res('FB5030', 'non-admin cannot create a second settings record (POST)', p1.s === 403 && recs().length === n0 && snap() === before, `status ${p1.s} records ${n0}->${recs().length}`);
  before = snap();
  const p2 = await call('om1', 'POST', '/api/v1/settings', { id: 'system_settings', companyName: 'FB5000 post over' });
  res('FB5031', 'non-admin POST with the existing id is refused, nothing stored', p2.s === 403 && snap() === before, `status ${p2.s} changed ${snap() !== before}`);
  before = snap();
  const p3 = await putS('om1', { companyName: 'FB5000 upsert' }, 'other_settings');
  res('FB5032', 'non-admin PUT to a new settings id (create) is refused', p3.s === 403 && recs().length === n0 && snap() === before, `status ${p3.s} records ${recs().length}`);
  before = snap();
  const p4 = await call('om1', 'PUT', '/api/v1/Settings/system_settings', { id: 'system_settings', companyName: 'FB5000 case' });
  res('FB5033', 'non-admin PUT with another letter case of the path is refused, nothing stored', !ok2(p4.s) && snap() === before, `status ${p4.s} changed ${snap() !== before}`);
  before = snap();
  const p5 = await call('om1', 'PUT', '/api/v1/settings/system_settings/', { id: 'system_settings', companyName: 'FB5000 slash' });
  res('FB5034', 'non-admin PUT with a trailing slash is refused, nothing stored', !ok2(p5.s) && snap() === before, `status ${p5.s} changed ${snap() !== before}`);
};
S.E = async () => { // seed variant empty: no settings record yet; the app's first-login bootstrap POSTs id system_settings
  const r0 = recs().length;
  const a = await call('nr1', 'POST', '/api/v1/settings', { id: 'system_settings', companyName: 'FB5000 no role' });
  res('FB5040', 'a user with no role cannot use the first-login create', !ok2(a.s) && recs().length === 0, `status ${a.s} records ${r0}->${recs().length}`);
  const b = await call('inv1', 'POST', '/api/v1/settings', { id: 'other_settings', companyName: 'FB5000 other id' });
  res('FB5041', 'the first-login create takes only the id system_settings', b.s === 403 && recs().length === 0, `status ${b.s} records ${recs().length}`);
  const c = await call('inv1', 'POST', '/api/v1/settings', { id: 'system_settings', companyName: 'FB5000 Boot', roleMappings: BASEMAPS });
  res('FB5042', 'first-login bootstrap: a user with a role creates the record while none exists', ok2(c.s) && recs().length === 1 && rec() && rec().companyName === 'FB5000 Boot', `status ${c.s} records ${recs().length}`);
  let before = snap();
  const d = await putS('inv1', { roleMappings: { ...BASEMAPS, crm: ['crm', 'inventory'] } });
  res('FB5043', 'once the record exists the same user cannot change it (403)', d.s === 403 && snap() === before, `status ${d.s} changed ${snap() !== before}`);
  before = snap();
  const e = await call('inv1', 'POST', '/api/v1/settings', { id: 'system_settings', companyName: 'FB5000 Boot again' });
  res('FB5044', 'a second bootstrap create is refused (no overwrite, no second record)', e.s === 403 && snap() === before && recs().length === 1, `status ${e.s} records ${recs().length}`);
  const f = await putS('adm1', { companyName: 'FB5000 Admin after boot' });
  res('FB5045', 'admin saves the bootstrapped record', f.s === 200 && rec().companyName === 'FB5000 Admin after boot', `status ${f.s}`);
};
S.F = async () => { // seed variant empty, PUT path (the save on an empty list with a placeholder)
  const a = await putS('om1', { companyName: 'FB5000 Boot PUT', roleMappings: BASEMAPS });
  res('FB5050', 'first-login bootstrap through PUT system_settings works while no record exists', ok2(a.s) && recs().length === 1 && rec().companyName === 'FB5000 Boot PUT', `status ${a.s} records ${recs().length}`);
  const before = snap();
  const b = await putS('fin1', { roleMappings: { ...BASEMAPS, crm: ['crm', 'finance'] } });
  res('FB5051', 'after the bootstrap another non-admin cannot change it', b.s === 403 && snap() === before, `status ${b.s} changed ${snap() !== before}`);
  const before2 = snap();
  const c = await putS('nr1', { companyName: 'FB5000 nr1' });
  res('FB5052', 'a user with no role is refused', !ok2(c.s) && snap() === before2, `status ${c.s}`);
};
S.G = async () => {
  const me = db().users.find(x => x.username === 'inv1');
  const r1 = await call('inv1', 'PUT', '/api/v1/users/' + me.id, { ...me, password: undefined, roles: ['admin'] });
  const st1 = db().users.find(x => x.username === 'inv1').roles.includes('admin');
  res('FB5060', 'non-admin cannot make himself admin (users check unchanged)', r1.s === 403 && !st1, `status ${r1.s} stored ${st1}`);
  const o = db().users.find(x => x.username === 'crm1');
  const r2 = await call('inv1', 'PUT', '/api/v1/users/' + o.id, { ...o, password: undefined, roles: ['crm', 'finance'] });
  res('FB5061', 'non-admin cannot change another user\'s roles', r2.s === 403 && !db().users.find(x => x.username === 'crm1').roles.includes('finance'), `status ${r2.s}`);
  const r3 = await call('inv1', 'POST', '/api/v1/userGroups', { id: 'g-inv1', name: 'FB5000 grp', roles: ['admin'] });
  res('FB5062', 'non-admin cannot create a user group', r3.s === 403 && !(db().userGroups || []).some(g => g.id === 'g-inv1'), `status ${r3.s}`);
  let before = snap();
  const r4 = await putS('fin1', { emailConfig: { smtpServer: 'fin1.mail.invalid', smtpPort: 25 } });
  res('FB5063', 'non-admin mail settings save still refused (403, unchanged)', r4.s === 403 && snap() === before, `status ${r4.s}`);
  before = snap();
  const r5 = await putS('fin1', { aiProvider: 'claude' });
  res('FB5064', 'non-admin AI provider switch still refused (403, unchanged)', r5.s === 403 && snap() === before, `status ${r5.s}`);
  const r6 = await call('adm1', 'POST', '/api/v1/userGroups', { id: 'g-adm1', name: 'FB5000 admin grp', roles: ['finance'] });
  res('FB5065', 'admin still creates a user group', ok2(r6.s), `status ${r6.s}`);
};
S.H = async () => {
  let before = snap();
  const a = await putS('inv1', { inventoryDeliveryOverrideEnabled: true });
  res('FB5070', 'the keeper cannot switch the delivery override on for himself', a.s === 403 && snap() === before && rec().inventoryDeliveryOverrideEnabled === false, `status ${a.s} value ${rec().inventoryDeliveryOverrideEnabled}`);
  const b = await putS('adm1', { inventoryDeliveryOverrideEnabled: true });
  before = snap();
  const c = await putS('inv1', { inventoryDeliveryOverrideEnabled: false });
  res('FB5071', 'after an admin switched it on, the keeper cannot switch it off', b.s === 200 && c.s === 403 && snap() === before && rec().inventoryDeliveryOverrideEnabled === true, `admin ${b.s} keeper ${c.s} value ${rec().inventoryDeliveryOverrideEnabled}`);
};
if (!S[SEC]) { console.log('unknown section ' + SEC); process.exit(2); }
await S[SEC]();
