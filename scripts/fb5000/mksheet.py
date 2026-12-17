# FB5000 sheet (critical C5: ERP-SETTINGS-ANY-ROLE): writes test-sheets/FB5000.md and FB5000.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001353 that carries the critical fix ERP-SETTINGS-ANY-ROLE (the Settings record, with its role mappings, '
     'switches such as the delivery override, thresholds, company name, Turso / Dropbox / storage keys and ledger accounts, is changed by an '
     'admin only, on POST /api/v1/settings and PUT /api/v1/settings/:id; one exception: the first-login create of the record system_settings '
     'while no settings record exists yet, by a signed-in user with at least one role; it never overwrites a record). Refusal: 403 '
     '"Admin privileges are required to change the settings." and nothing stored. Private test copy only, made-up data (runner seed.mjs), '
     'Turso / Dropbox / mail off, no outside network, identity gate ON: every user signs in with POST /api/v1/login and sends only the '
     'session cookie. Stored values are read back from the copy\'s data file.')
DATA = ('made-up users adm1 admin, inv1 inventory, om1 order_management, fin1 finance, mgr1 management, proc1 procurement, crm1 crm, '
        'sales1 sales, nr1 (no role); settings record system_settings (company Made Up Trading, margin 5, delivery override off, storage '
        'local, made-up tursoUrl and Dropbox app key, ledger accounts [Office Rent], base role mappings: crm [crm], orders '
        '[order_management], inventory [inventory]); customer c1 Alpha Trading. Sections E and F start with NO settings record')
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
st('FB5042', 'section E', 'bootstrap works', 'As inv1 POST /api/v1/settings {id: system_settings, companyName "FB5000 Boot"} (what the app does at first login).', '2xx; one record, company FB5000 Boot.')
st('FB5043', 'section E', 'after the bootstrap the same user is refused', 'As inv1 PUT settings roleMappings crm [crm, inventory].', '403; nothing stored.')
st('FB5044', 'section E', 'no second bootstrap', 'As inv1 POST /api/v1/settings {id: system_settings} again.', '403; one record, unchanged.')
st('FB5045', 'section E', 'admin saves the bootstrapped record', 'As adm1 PUT settings companyName.', '200; stored.')
st('FB5050', 'section F', 'bootstrap through PUT', 'No settings record. As om1 PUT /api/v1/settings/system_settings {companyName "FB5000 Boot PUT"}.', '2xx; one record.')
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
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec, t, V + ' Seed: ' + DATA + '.' if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB5000.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB5000 Critical C5: Settings changes are admin-only (no privilege escalation through role mappings)', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB5000-FB5006, FB5010-FB5013, FB5020-FB5023, FB5030-FB5034, FB5040-FB5045, FB5050-FB5052, FB5060-FB5065, FB5070-FB5071 (%d steps, one grouped sheet, 8 sections); each section starts from the seed data on its own private copy; within a section the steps run in order.' % len(S),
      '- **Runner:** scripts/fb5000/run.sh <app tree> <out dir> [A..H|all] (summary only; full detail in <out dir>/full-<section>.log). Expect %d of %d.' % (len(S), len(S)), '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB5000.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
