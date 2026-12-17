# FB5000 sheet (critical C5: ERP-SETTINGS-ANY-ROLE; C6: ERP-MODULES-ANY-ROLE, N1, N2, other config writes): writes test-sheets/FB5000.md and FB5000.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001353 that carries the critical fix ERP-SETTINGS-ANY-ROLE (the Settings record, with its role mappings, '
     'switches such as the delivery override, thresholds, company name, Turso / Dropbox / storage keys and ledger accounts, is changed by an '
     'admin only, on POST /api/v1/settings and PUT /api/v1/settings/:id; one exception: the first-login create of the record system_settings '
     'while no settings record exists yet, by a signed-in user with at least one role; it never overwrites a record). Refusal: 403 '
     '"Admin privileges are required to change the settings." and nothing stored. Private test copy only, made-up data (runner seed.mjs), '
     'Turso / Dropbox / mail off, no outside network, identity gate ON: every user signs in with POST /api/v1/login and sends only the '
     'session cookie. Stored values are read back from the copy\'s data file. C6 adds: the Modules record (which app modules are on for everyone) '
     'has the same rule on POST /api/v1/modules and PUT /api/v1/modules/:id, refusal 403 "Admin privileges are required to change the modules." '
     '(with an Arabic text), first-login create of system_modules only; on the first-login create a non-admin stores only the bare record {id} '
     '(server and app defaults apply, his values are ignored) while an admin keeps his values; the stored id is always system_settings / '
     'system_modules (a PUT keeps the path id, a blank id on the first create gets the fixed id).')
DATA = ('made-up users adm1 admin, inv1 inventory, om1 order_management, fin1 finance, mgr1 management, proc1 procurement, crm1 crm, '
        'sales1 sales, nr1 (no role); settings record system_settings (company Made Up Trading, margin 5, delivery override off, storage '
        'local, made-up tursoUrl and Dropbox app key, ledger accounts [Office Rent], base role mappings: crm [crm], orders '
        '[order_management], inventory [inventory]); modules record system_modules (all modules on except shipping); customer c1 Alpha Trading. '
        'Sections E, F, L, M, N and Q start with NO settings record and NO modules record')
KEYS = ('the delivery override switch, minimumMarginPct, companyName, tursoUrl, useTurso, dropboxConfig.appKey, storageBackend, roleMappings '
        '(crm and orders widened to every role) and ledgerAccounts (one more account)')
S = []
def st(sid, sec, title, desc, sym): S.append((sid, sec, title, desc, sym))
for sid, u, role in [('FB5000', 'inv1', 'inventory'), ('FB5001', 'om1', 'order management'), ('FB5002', 'fin1', 'finance'), ('FB5003', 'mgr1', 'management'),
                     ('FB5004', 'proc1', 'procurement'), ('FB5005', 'crm1', 'crm'), ('FB5006', 'sales1', 'sales')]:
    st(sid, 'section A', '%s user cannot change any Settings key' % role,
       'As %s send PUT /api/v1/settings/system_settings once per key: %s.' % (u, KEYS),
       'Every save 403 with "Admin privileges are required to change the settings."; the stored settings are byte-for-byte unchanged after each. Before the fix: 200 and stored.')
for sid, u, what in [('FB5010', 'inv1', 'customer and order'), ('FB5011', 'fin1', 'customer'), ('FB5012', 'proc1', 'customer'), ('FB5013', 'crm1', 'order')]:
    st(sid, 'section B', '%s: no escalation through roleMappings' % u,
       'As %s try POST /api/v1/customers and POST /api/v1/orders (Alpha Trading, no lines); then PUT settings roleMappings adding his role to crm and orders; then try the %s create again.' % (u, what),
       'The %s create is 403 before and after; the roleMappings save is 403 and nothing is stored. Before the fix: the save 200 and the create 403 -> 201.' % what)
st('FB5020', 'section C', 'admin still saves', 'As adm1 PUT settings: switch the delivery override, margin 12, company "FB5000 Admin Co", a made-up tursoUrl.', 'Each 200 and stored.')
st('FB5021', 'section C', 'admin role-mapping change takes effect', 'inv1 POST customer; adm1 PUT roleMappings crm [crm, inventory]; inv1 POST customer again; adm1 restores the mappings.', 'inv1 403 before, the admin save 200, inv1 201 after.')
st('FB5022', 'section C', 'admin saves Settings > Ledger accounts', 'As adm1 PUT ledgerAccounts [Office Rent, FB5000 Fees] with ledgerAccountsBefore [Office Rent].', '200; FB5000 Fees stored.')
st('FB5023', 'section C', 'no session', 'PUT settings companyName without any session cookie.', '401; nothing stored.')
st('FB5030', 'section D', 'no second settings record', 'As om1 POST /api/v1/settings {id: second_settings, roleMappings widened}.', '403; still one record; nothing stored. Before the fix: a second record was stored.')
st('FB5031', 'section D', 'POST over the existing id', 'As om1 POST /api/v1/settings {id: system_settings, companyName}.', '403; nothing stored.')
st('FB5032', 'section D', 'create through PUT', 'As om1 PUT /api/v1/settings/other_settings {companyName}.', '403; still one record. Before the fix: a new record was created.')
st('FB5033', 'section D', 'path in another letter case', 'As om1 PUT /api/v1/Settings/system_settings {companyName}.', 'Not 2xx; nothing stored.')
st('FB5034', 'section D', 'path with a trailing slash', 'As om1 PUT /api/v1/settings/system_settings/ {companyName}.', 'Not 2xx; nothing stored.')
st('FB5040', 'section E', 'bootstrap: no-role user refused', 'No settings record. As nr1 POST /api/v1/settings {id: system_settings}.', 'Not 2xx; still no record.')
st('FB5041', 'section E', 'bootstrap: only the id system_settings', 'As inv1 POST /api/v1/settings {id: other_settings}.', '403; still no record. Before the fix: stored.')
st('FB5042', 'section E', 'bootstrap works', 'As inv1 POST /api/v1/settings {id: system_settings, companyName "FB5000 Boot"} (what the app does at first login).', '2xx; one record system_settings; the company is NOT FB5000 Boot (C6 N2: a non-admin bootstrap stores the bare record).')
st('FB5043', 'section E', 'after the bootstrap the same user is refused', 'As inv1 PUT settings roleMappings crm [crm, inventory].', '403; nothing stored.')
st('FB5044', 'section E', 'no second bootstrap', 'As inv1 POST /api/v1/settings {id: system_settings} again.', '403; one record, unchanged.')
st('FB5045', 'section E', 'admin saves the bootstrapped record', 'As adm1 PUT settings companyName.', '200; stored.')
st('FB5050', 'section F', 'bootstrap through PUT', 'No settings record. As om1 PUT /api/v1/settings/system_settings {companyName "FB5000 Boot PUT"}.', '2xx; one record; the company is NOT FB5000 Boot PUT (C6 N2).')
st('FB5051', 'section F', 'after the PUT bootstrap another non-admin is refused', 'As fin1 PUT settings roleMappings.', '403; nothing stored.')
st('FB5052', 'section F', 'no-role user refused', 'As nr1 PUT settings companyName.', 'Not 2xx; nothing stored.')
st('FB5060', 'section G', 'users check unchanged: own roles', 'As inv1 PUT his own user record with roles [admin].', '403; roles unchanged.')
st('FB5061', 'section G', 'users check unchanged: another user', 'As inv1 PUT crm1 with roles [crm, finance].', '403; unchanged.')
st('FB5062', 'section G', 'groups check unchanged', 'As inv1 POST /api/v1/userGroups {roles [admin]}.', '403; no group.')
st('FB5063', 'section G', 'mail settings still refused', 'As fin1 PUT settings emailConfig (made-up server).', '403; nothing stored.')
st('FB5064', 'section G', 'AI provider still refused', 'As fin1 PUT settings aiProvider claude.', '403; nothing stored.')
st('FB5065', 'section G', 'admin still creates a group', 'As adm1 POST /api/v1/userGroups {roles [finance]}.', '2xx.')
st('FB5070', 'section H', 'keeper cannot switch the delivery override on', 'As inv1 PUT settings inventoryDeliveryOverrideEnabled true.', '403; stays off. Before the fix: 200, switched on.')
st('FB5071', 'section H', 'keeper cannot switch it off', 'adm1 switches it on (200); then inv1 PUT it false.', '403; stays on.')
MODS = 'finance and orderManagement off (the V-CRIT5 probe), inventory off, shipping on, every module off'
for sid, u, role in [('FB5080', 'inv1', 'inventory'), ('FB5081', 'om1', 'order management'), ('FB5082', 'fin1', 'finance'), ('FB5083', 'mgr1', 'management'),
                     ('FB5084', 'proc1', 'procurement'), ('FB5085', 'crm1', 'crm'), ('FB5086', 'sales1', 'sales')]:
    st(sid, 'section I', '%s user cannot switch app modules' % role,
       'As %s send PUT /api/v1/modules/system_modules four times: %s.' % (u, MODS),
       'Every save 403 with "Admin privileges are required to change the modules."; the stored modules are unchanged after each. Before the fix: 200 and stored.')
st('FB5090', 'section J', 'no second modules record', 'As om1 POST /api/v1/modules {id: second_modules, finance false}.', '403; still one record. Before the fix: a second record.')
st('FB5091', 'section J', 'modules POST over the existing id', 'As inv1 POST /api/v1/modules {id: system_modules, finance false}.', '403; nothing stored.')
st('FB5092', 'section J', 'modules create through PUT', 'As fin1 PUT /api/v1/modules/other_modules {finance false}.', '403; still one record.')
st('FB5093', 'section J', 'modules path variants', 'As inv1 PUT /api/v1/Modules/system_modules, /api/v1/modules/system_modules/ and /api/v1/modules/system_modules?x=1 {finance false}.', 'None 2xx; nothing stored.')
st('FB5094', 'section J', 'no session and no role', 'PUT modules {finance false} without a session cookie, then as nr1.', '401 without a session, nr1 not 2xx; nothing stored.')
st('FB5095', 'section J', 'refusal texts', 'As crm1 PUT modules {finance false}.', '403 with error "Admin privileges are required to change the modules." and an Arabic errorAr.')
st('FB5096', 'section J', 'reads unchanged', 'As inv1 GET /api/v1/modules and GET /api/v1/settings.', 'Both 200; the modules list shows system_modules.')
st('FB5100', 'section K', 'admin switches a module off', 'As adm1 PUT modules {finance false}.', '200; finance false stored.')
st('FB5101', 'section K', 'non-admin reads the admin change', 'As inv1 GET /api/v1/modules.', '200; system_modules has finance false.')
st('FB5102', 'section K', 'non-admin cannot switch it back', 'As fin1 PUT modules {finance true}.', '403; finance stays false.')
st('FB5103', 'section K', 'admin switches modules on', 'As adm1 PUT modules {finance true, shipping true}.', '200; both stored.')
st('FB5104', 'section K', 'admin POST is not refused by the guard', 'As adm1 POST /api/v1/modules {id: system_modules, finance false}.', 'Not the 403 modules refusal (admin write passes the guard).')
st('FB5105', 'section K', 'settings refusal keeps its own text', 'As inv1 PUT settings companyName.', '403 with the settings text (not the modules text); nothing stored.')
st('FB5110', 'section L', 'modules bootstrap: no-role user refused', 'No modules record. As nr1 POST /api/v1/modules {id: system_modules, finance false}.', 'Not 2xx; still no record.')
st('FB5111', 'section L', 'modules bootstrap: only the id system_modules', 'As inv1 POST /api/v1/modules {id: other_modules}.', '403; still no record.')
st('FB5112', 'section L', 'modules bootstrap works with defaults', 'As inv1 POST /api/v1/modules {id: system_modules, finance false, orderManagement false} (what the app does at first login).', '2xx; one record system_modules; finance and orderManagement are NOT false (defaults apply). Before the fix: switched off.')
st('FB5113', 'section L', 'after the modules bootstrap the same user is refused', 'As inv1 PUT modules {finance false}.', '403; nothing stored.')
st('FB5114', 'section L', 'no second modules bootstrap', 'As fin1 POST /api/v1/modules {id: system_modules} again.', '403; one record, unchanged.')
st('FB5115', 'section L', 'admin saves the bootstrapped modules', 'As adm1 PUT modules {finance false}.', '200; stored.')
st('FB5120', 'section M', 'N1: blank body id on the settings bootstrap', 'No records. As inv1 PUT /api/v1/settings/system_settings {id: "", companyName}.', '2xx; the one stored record has id system_settings. Before: id "" stored.')
st('FB5121', 'section M', 'N1: admin saves after it', 'As adm1 PUT settings companyName.', '200 (not 409); stored.')
st('FB5122', 'section M', 'N1: blank body id on the modules bootstrap', 'As om1 PUT /api/v1/modules/system_modules {id: "", finance false}.', '2xx; the one stored record has id system_modules.')
st('FB5123', 'section M', 'N1: admin saves modules after it', 'As adm1 PUT modules {finance false}.', '200; stored.')
st('FB5124', 'section M', 'N1: admin blank body id on settings', 'As adm1 PUT /api/v1/settings/system_settings {id: "", companyName}; then a normal save.', 'Both 200; still one record with id system_settings; the second save stored.')
st('FB5125', 'section M', 'N1: admin other body id on modules', 'As adm1 PUT /api/v1/modules/system_modules {id: other_modules}; then {shipping true}.', 'Both 200; still one record with id system_modules; shipping stored.')
st('FB5130', 'section N', 'N2: bare settings bootstrap', 'No records. As inv1 PUT settings {companyName, roleMappings giving inventory crm and orders, delivery override on, margin 1}.', '2xx; the record has none of these keys. Before: all stored.')
st('FB5131', 'section N', 'N2: no escalation through the bootstrap', 'As inv1 POST /api/v1/customers.', '403.')
st('FB5132', 'section N', 'N2: usable system with server default mappings', 'As crm1 POST /api/v1/customers.', '2xx.')
st('FB5133', 'section N', 'N2: bare modules bootstrap', 'As fin1 PUT modules {finance false, orderManagement false}.', '2xx; the record has neither key (no module switched off). Before: both off.')
st('FB5134', 'section N', 'N2: records found by the screen', 'As mgr1 GET /api/v1/settings and /api/v1/modules.', 'Both 200; first records have ids system_settings and system_modules (the app does not bootstrap again).')
st('FB5135', 'section N', 'N2: admin saves settings after it', 'As adm1 PUT settings {companyName "FB5000 Admin Co", margin 9}.', '200; both stored.')
st('FB5136', 'section N', 'N2: admin saves modules after it', 'As adm1 PUT modules {orderManagement true, finance true, shipping false, inventory true}.', '200; stored.')
st('FB5140', 'section Q', 'admin first settings create with blank id', 'No records. As adm1 POST /api/v1/settings {id: "", companyName "FB5000 admin boot"}.', '2xx; one record system_settings with his company.')
st('FB5141', 'section Q', 'admin first modules create without id', 'As adm1 POST /api/v1/modules {finance false}.', '2xx; one record system_modules with finance false.')
st('FB5142', 'section Q', 'admin saves both again', 'As adm1 PUT settings companyName and PUT modules {finance true}.', 'Both 200 (no 409); stored.')
st('FB5150', 'section O', 'API key create stays admin only', 'As inv1 POST /api/v1/api-keys {name}.', '403; no key.')
st('FB5151', 'section O', 'API key change / delete stay admin only', 'As fin1 PUT and DELETE /api/v1/api-keys/k1.', 'Both 403.')
st('FB5152', 'section O', 'user create stays admin only', 'As om1 POST /api/v1/users {roles [admin]}.', '403; no user.')
st('FB5153', 'section O', 'restore (writes modules) stays admin only', 'As inv1 POST /api/v1/restore with a modules list switching finance off.', '403; modules unchanged.')
st('FB5154', 'section O', 'CnP accounts stay finance work', 'As inv1 POST /api/v1/finance/cnp-accounts {name}.', '403; no account.')
st('FB5155', 'section O', 'finance still creates a CnP account', 'As fin1 POST /api/v1/finance/cnp-accounts {name}.', '201; stored.')
st('FB5156', 'section O', 'admin still creates an API key', 'As adm1 POST /api/v1/api-keys {name}.', '2xx.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec, t, V + ' Seed: ' + DATA + '.' if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB5000.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB5000 Critical C5 + C6: Settings and Modules changes are admin-only (no privilege escalation, no module switch-off, safe first-login)', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB5000-FB5006, FB5010-FB5013, FB5020-FB5023, FB5030-FB5034, FB5040-FB5045, FB5050-FB5052, FB5060-FB5065, FB5070-FB5071, FB5080-FB5086, FB5090-FB5096, FB5100-FB5105, FB5110-FB5115, FB5120-FB5125, FB5130-FB5136, FB5140-FB5142, FB5150-FB5156 (%d steps, one grouped sheet, 16 sections); each section starts from the seed data on its own private copy; within a section the steps run in order.' % len(S),
      '- **Runner:** scripts/fb5000/run.sh <app tree> <out dir> [A..Q|all] (summary only; full detail in <out dir>/full-<section>.log). Expect %d of %d.' % (len(S), len(S)), '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB5000.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
