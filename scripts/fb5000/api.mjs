// FB5000 checks (critical C5: ERP-SETTINGS-ANY-ROLE; C6: ERP-MODULES-ANY-ROLE, N1, N2, other config writes), identity gate ON. Env: BASE, DBFILE, SECTION (A..Q). Made-up users only (seed.mjs).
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
  res('FB5042', 'first-login bootstrap: a user with a role creates the record while none exists (C6 N2: bare record, his contents not stored)', ok2(c.s) && recs().length === 1 && rec() && rec().companyName !== 'FB5000 Boot', `status ${c.s} records ${recs().length} company ${rec() && rec().companyName}`);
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
  res('FB5050', 'first-login bootstrap through PUT system_settings works while no record exists (C6 N2: bare record, his contents not stored)', ok2(a.s) && recs().length === 1 && rec() && rec().companyName !== 'FB5000 Boot PUT', `status ${a.s} records ${recs().length} company ${rec() && rec().companyName}`);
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
// ---- C6 (ERP-MODULES-ANY-ROLE X1, V-CRIT5 N1 / N2, other collections) ----
const mrecs = () => (db().modules || []).filter(m => m && m.id);
const mrec = () => mrecs().find(m => m.id === 'system_modules') || null;
const msnap = () => JSON.stringify(db().modules || []);
const MOD_TEXT = 'Admin privileges are required to change the modules.';
const putM = (u, body, id = 'system_modules') => call(u, 'PUT', '/api/v1/modules/' + id, { id, ...body });
const NONADMIN = [['FB5080', 'inv1', 'inventory'], ['FB5081', 'om1', 'order_management'], ['FB5082', 'fin1', 'finance'], ['FB5083', 'mgr1', 'management'], ['FB5084', 'proc1', 'procurement'], ['FB5085', 'crm1', 'crm'], ['FB5086', 'sales1', 'sales']];
S.I = async () => { // seeded record system_modules; each non-admin role tries the V-CRIT5 P8 change and single switches
  for (const [id, u, role] of NONADMIN) {
    const bad = [];
    for (const [n, b] of [['P8', { finance: false, orderManagement: false }], ['inventory', { inventory: false }], ['shipping', { shipping: true }], ['all', { orderManagement: false, procurement: false, crm: false, inventory: false, technicalReview: false, suppliers: false, reception: false, finance: false, factory: false, govEInvoice: false }]]) {
      const before = msnap(); const r = await putM(u, b);
      if (r.s !== 403) bad.push(`${n} status ${r.s}`); else if (!r.t.includes(MOD_TEXT)) bad.push(`${n} text not the modules admin text`);
      if (msnap() !== before) bad.push(`${n} STORED`);
    }
    res(id, `${role} user ${u} cannot switch app modules (403, nothing stored)`, bad.length === 0, bad.join('; '));
  }
};
S.J = async () => { // other write paths to the modules record
  const n0 = mrecs().length; let before = msnap();
  const a = await call('om1', 'POST', '/api/v1/modules', { id: 'second_modules', finance: false });
  res('FB5090', 'non-admin cannot create a second modules record (POST)', a.s === 403 && mrecs().length === n0 && msnap() === before, `status ${a.s} records ${n0}->${mrecs().length}`);
  before = msnap();
  const b = await call('inv1', 'POST', '/api/v1/modules', { id: 'system_modules', finance: false });
  res('FB5091', 'non-admin POST with the existing id is refused, nothing stored', b.s === 403 && msnap() === before, `status ${b.s} changed ${msnap() !== before}`);
  before = msnap();
  const c = await putM('fin1', { finance: false }, 'other_modules');
  res('FB5092', 'non-admin PUT to a new modules id (create) is refused', c.s === 403 && mrecs().length === n0 && msnap() === before, `status ${c.s} records ${mrecs().length}`);
  before = msnap();
  const d1 = await call('inv1', 'PUT', '/api/v1/Modules/system_modules', { id: 'system_modules', finance: false });
  const d2 = await call('inv1', 'PUT', '/api/v1/modules/system_modules/', { id: 'system_modules', finance: false });
  const d3 = await call('inv1', 'PUT', '/api/v1/modules/system_modules?x=1', { id: 'system_modules', finance: false });
  res('FB5093', 'non-admin PUT with another letter case, a trailing slash or a query is refused, nothing stored', !ok2(d1.s) && !ok2(d2.s) && !ok2(d3.s) && msnap() === before, `status ${d1.s}/${d2.s}/${d3.s} changed ${msnap() !== before}`);
  before = msnap();
  const e = await putM('', { finance: false });
  const f = await putM('nr1', { finance: false });
  res('FB5094', 'no session (401) and a user with no role are refused, nothing stored', e.s === 401 && !ok2(f.s) && msnap() === before, `anon ${e.s} nr1 ${f.s} changed ${msnap() !== before}`);
  let j = {}; const g = await putM('crm1', { finance: false }); try { j = JSON.parse(g.t); } catch {}
  res('FB5095', 'the modules refusal carries the English and the Arabic text', g.s === 403 && j.error === MOD_TEXT && typeof j.errorAr === 'string' && /[؀-ۿ]/.test(j.errorAr), `status ${g.s} error ${j.error} ar ${!!j.errorAr}`);
  const h1 = await call('inv1', 'GET', '/api/v1/modules'); const h2 = await call('inv1', 'GET', '/api/v1/settings');
  res('FB5096', 'reads unchanged: a non-admin still reads modules and settings (200)', h1.s === 200 && h1.t.includes('system_modules') && h2.s === 200, `modules ${h1.s} settings ${h2.s}`);
};
S.K = async () => { // admin keeps saving modules
  const a = await putM('adm1', { finance: false });
  res('FB5100', 'admin switches the finance module off (200, stored)', a.s === 200 && mrec() && mrec().finance === false, `status ${a.s} finance ${mrec() && mrec().finance}`);
  const b = await call('inv1', 'GET', '/api/v1/modules'); let arr = []; try { arr = JSON.parse((await (await fetch(BASE + '/api/v1/modules', { headers: { cookie: await login('inv1') } })).text())); } catch {}
  const seen = Array.isArray(arr) && arr.find(m => m.id === 'system_modules');
  res('FB5101', 'a non-admin reads the admin\'s change (finance off)', b.s === 200 && seen && seen.finance === false, `status ${b.s} finance ${seen && seen.finance}`);
  let before = msnap(); const c = await putM('fin1', { finance: true });
  res('FB5102', 'after the admin\'s change the finance user cannot switch it back on (403, unchanged)', c.s === 403 && msnap() === before && mrec().finance === false, `status ${c.s} finance ${mrec().finance}`);
  const d = await putM('adm1', { finance: true, shipping: true });
  res('FB5103', 'admin switches finance back on and shipping on (200, stored)', d.s === 200 && mrec().finance === true && mrec().shipping === true, `status ${d.s}`);
  const e = await call('adm1', 'POST', '/api/v1/modules', { id: 'system_modules', finance: false });
  res('FB5104', 'admin write is not blocked by the modules guard on POST (status is not the modules refusal)', !(e.s === 403 && e.t.includes(MOD_TEXT)), `status ${e.s}`);
  before = snap(); const f = await putS('inv1', { companyName: 'FB5000 inv after C6' });
  res('FB5105', 'the Settings refusal keeps its own text (settings, not modules)', f.s === 403 && f.t.includes(ADMIN_TEXT) && !f.t.includes(MOD_TEXT) && snap() === before, `status ${f.s}`);
};
S.L = async () => { // seed variant empty: no modules record; the app's first-login bootstrap POSTs id system_modules
  const a = await call('nr1', 'POST', '/api/v1/modules', { id: 'system_modules', finance: false });
  res('FB5110', 'modules first-login: a user with no role cannot create the record', !ok2(a.s) && mrecs().length === 0, `status ${a.s} records ${mrecs().length}`);
  const b = await call('inv1', 'POST', '/api/v1/modules', { id: 'other_modules', finance: false });
  res('FB5111', 'modules first-login: only the id system_modules is accepted', b.s === 403 && mrecs().length === 0, `status ${b.s} records ${mrecs().length}`);
  const c = await call('inv1', 'POST', '/api/v1/modules', { id: 'system_modules', finance: false, orderManagement: false });
  res('FB5112', 'modules first-login: a user with a role creates the record while none exists, his switches not stored (defaults apply)', ok2(c.s) && mrecs().length === 1 && mrec() && mrec().finance !== false && mrec().orderManagement !== false, `status ${c.s} records ${mrecs().length} rec ${JSON.stringify(mrec())}`);
  let before = msnap(); const d = await putM('inv1', { finance: false });
  res('FB5113', 'once the modules record exists the same user cannot change it (403)', d.s === 403 && msnap() === before, `status ${d.s}`);
  before = msnap(); const e = await call('fin1', 'POST', '/api/v1/modules', { id: 'system_modules', finance: false });
  res('FB5114', 'a second modules bootstrap is refused (no overwrite, no second record)', e.s === 403 && msnap() === before && mrecs().length === 1, `status ${e.s} records ${mrecs().length}`);
  const f = await putM('adm1', { finance: false });
  res('FB5115', 'admin saves the bootstrapped modules record (200, stored)', f.s === 200 && mrec().finance === false, `status ${f.s}`);
};
S.M = async () => { // seed variant empty; N1: a blank body id never becomes the stored id
  const a = await call('inv1', 'PUT', '/api/v1/settings/system_settings', { id: '', companyName: 'FB5000 blank' });
  res('FB5120', 'first-login PUT settings with a blank body id stores the id system_settings', ok2(a.s) && (db().settings || []).length === 1 && !!rec(), `status ${a.s} ids ${JSON.stringify((db().settings || []).map(x => x.id))}`);
  const b = await putS('adm1', { companyName: 'FB5000 admin after blank' });
  res('FB5121', 'admin saves Settings after that bootstrap (200, no 409)', b.s === 200 && rec() && rec().companyName === 'FB5000 admin after blank', `status ${b.s}`);
  const c = await call('om1', 'PUT', '/api/v1/modules/system_modules', { id: '', finance: false });
  res('FB5122', 'first-login PUT modules with a blank body id stores the id system_modules', ok2(c.s) && (db().modules || []).length === 1 && !!mrec(), `status ${c.s} ids ${JSON.stringify((db().modules || []).map(x => x.id))}`);
  const d = await putM('adm1', { finance: false });
  res('FB5123', 'admin saves Modules after that bootstrap (200, stored)', d.s === 200 && mrec() && mrec().finance === false, `status ${d.s}`);
  const e = await call('adm1', 'PUT', '/api/v1/settings/system_settings', { id: '', companyName: 'FB5000 admin blank id' });
  const f = await putS('adm1', { companyName: 'FB5000 admin next' });
  res('FB5124', 'admin PUT settings with a blank body id keeps the stored id; the next save works', e.s === 200 && f.s === 200 && (db().settings || []).length === 1 && rec() && rec().companyName === 'FB5000 admin next', `status ${e.s}/${f.s} ids ${JSON.stringify((db().settings || []).map(x => x.id))}`);
  const g = await call('adm1', 'PUT', '/api/v1/modules/system_modules', { id: 'other_modules', finance: true });
  const h = await putM('adm1', { shipping: true });
  res('FB5125', 'admin PUT modules with another body id keeps the stored id; the next save works', g.s === 200 && h.s === 200 && (db().modules || []).length === 1 && mrec() && mrec().shipping === true, `status ${g.s}/${h.s} ids ${JSON.stringify((db().modules || []).map(x => x.id))}`);
};
S.N = async () => { // seed variant empty; N2: a non-admin bootstrap cannot choose the contents
  const bodyMaps = { ...BASEMAPS, crm: ['crm', 'inventory'], orders: ['order_management', 'inventory'] };
  const a = await putS('inv1', { companyName: 'FB5000 inv boot', roleMappings: bodyMaps, inventoryDeliveryOverrideEnabled: true, minimumMarginPct: 1 });
  const r = rec() || {};
  res('FB5130', 'non-admin settings bootstrap stores a bare record: none of his keys (company, roleMappings, switch, margin) stored', ok2(a.s) && !!rec() && r.companyName === undefined && r.roleMappings === undefined && r.inventoryDeliveryOverrideEnabled === undefined && r.minimumMarginPct === undefined, `status ${a.s} keys ${Object.keys(r).join(',')}`);
  const b = await call('inv1', 'POST', '/api/v1/customers', { name: 'FB5000 inv boot cust' });
  res('FB5131', 'no escalation through the bootstrap: the keeper still cannot create a customer (403)', b.s === 403, `status ${b.s}`);
  const c = await call('crm1', 'POST', '/api/v1/customers', { name: 'FB5000 crm boot cust' });
  res('FB5132', 'usable system: with the server default role mappings the crm user creates a customer (2xx)', ok2(c.s), `status ${c.s}`);
  const d = await putM('fin1', { finance: false, orderManagement: false });
  const m = mrec() || {};
  res('FB5133', 'non-admin modules bootstrap stores a bare record: no module switched off', ok2(d.s) && !!mrec() && m.finance === undefined && m.orderManagement === undefined, `status ${d.s} keys ${Object.keys(m).join(',')}`);
  const getJ = async (u, path) => { const r = await fetch(BASE + path, { headers: { cookie: await login(u) } }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
  const e1 = await getJ('mgr1', '/api/v1/settings'); const e2 = await getJ('mgr1', '/api/v1/modules');
  const sid = Array.isArray(e1.j) && e1.j[0] ? e1.j[0].id : null, mid = Array.isArray(e2.j) && e2.j[0] ? e2.j[0].id : null;
  det(`settings[0].id ${sid} modules[0].id ${mid}`);
  res('FB5134', 'the screen finds both records (ids system_settings, system_modules), so the bootstrap is not repeated', e1.s === 200 && sid === 'system_settings' && e2.s === 200 && mid === 'system_modules', `settings ${e1.s} id ${sid} modules ${e2.s} id ${mid}`);
  const f = await putS('adm1', { companyName: 'FB5000 Admin Co', minimumMarginPct: 9 });
  res('FB5135', 'admin then saves his settings over the bare record (200, stored)', f.s === 200 && rec().companyName === 'FB5000 Admin Co' && Number(rec().minimumMarginPct) === 9, `status ${f.s}`);
  const g = await putM('adm1', { orderManagement: true, finance: true, shipping: false, inventory: true });
  res('FB5136', 'admin then saves his modules over the bare record (200, stored)', g.s === 200 && mrec().finance === true && mrec().shipping === false, `status ${g.s}`);
};
S.Q = async () => { // seed variant empty; an admin bootstrap keeps its body, blank or missing id gets the fixed id (N1)
  const a = await call('adm1', 'POST', '/api/v1/settings', { id: '', companyName: 'FB5000 admin boot' });
  res('FB5140', 'admin first create of Settings with a blank id: stored as system_settings with his values', ok2(a.s) && rec() && rec().companyName === 'FB5000 admin boot' && (db().settings || []).length === 1, `status ${a.s} ids ${JSON.stringify((db().settings || []).map(x => x.id))}`);
  const b = await call('adm1', 'POST', '/api/v1/modules', { finance: false });
  res('FB5141', 'admin first create of Modules without an id: stored as system_modules with his values', ok2(b.s) && mrec() && mrec().finance === false && (db().modules || []).length === 1, `status ${b.s} ids ${JSON.stringify((db().modules || []).map(x => x.id))}`);
  const c = await putS('adm1', { companyName: 'FB5000 admin next' }); const d = await putM('adm1', { finance: true });
  res('FB5142', 'admin saves both again (200, no 409)', c.s === 200 && d.s === 200 && rec().companyName === 'FB5000 admin next' && mrec().finance === true, `status ${c.s}/${d.s}`);
};
S.O = async () => { // other app-wide configuration writes (audit): still admin only, normal non-admin work unchanged
  const a = await call('inv1', 'POST', '/api/v1/api-keys', { name: 'FB5000 key' });
  res('FB5150', 'non-admin cannot create an API key (403)', a.s === 403 && (db().apiKeys || []).length === 0, `status ${a.s}`);
  const b1 = await call('fin1', 'PUT', '/api/v1/api-keys/k1', { name: 'x' }); const b2 = await call('fin1', 'DELETE', '/api/v1/api-keys/k1');
  res('FB5151', 'non-admin cannot change or delete an API key (403)', b1.s === 403 && b2.s === 403, `put ${b1.s} delete ${b2.s}`);
  const c = await call('om1', 'POST', '/api/v1/users', { username: 'fb5000new', name: 'New', roles: ['admin'], password: 'x' });
  res('FB5152', 'non-admin cannot create a user (403)', c.s === 403 && !db().users.some(x => x.username === 'fb5000new'), `status ${c.s}`);
  const before = msnap(); const d = await call('inv1', 'POST', '/api/v1/restore', { customers: [], orders: [], inventory: [], suppliers: [], procurement: [], userGroups: [], users: [], settings: [], modules: [{ id: 'system_modules', finance: false }] });
  res('FB5153', 'non-admin restore (a path that writes modules) is refused (403, modules unchanged)', d.s === 403 && msnap() === before, `status ${d.s}`);
  const e = await call('inv1', 'POST', '/api/v1/finance/cnp-accounts', { name: 'FB5000 inv cnp' });
  res('FB5154', 'CnP accounts stay finance work: the keeper is refused (403)', e.s === 403 && !(db().cnpAccounts || []).some(x => x.name === 'FB5000 inv cnp'), `status ${e.s}`);
  const f = await call('fin1', 'POST', '/api/v1/finance/cnp-accounts', { name: 'FB5000 fin cnp' });
  res('FB5155', 'normal work unchanged: the finance user still creates a CnP account (201)', f.s === 201 && (db().cnpAccounts || []).some(x => x.name === 'FB5000 fin cnp'), `status ${f.s}`);
  const g = await call('adm1', 'POST', '/api/v1/api-keys', { name: 'FB5000 admin key' });
  res('FB5156', 'admin still creates an API key (2xx)', ok2(g.s), `status ${g.s}`);
};
if (!S[SEC]) { console.log('unknown section ' + SEC); process.exit(2); }
await S[SEC]();
