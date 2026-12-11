# R48 release 2 WP-D (FB3396 d-h): the Finance > Ledger list of the BUILT app (chips of every analysis kind, locked "from the
# document" chips, per-kind Unallocated, Edit CnP on customer / supplier entry rows, Print / Excel column "Analysis tags", Arabic,
# R47 rows unchanged) in headless Chromium against ONE private test server (made-up data only). Start it with (after vite build):
#   WITH_DIST=1 PY=<python with playwright> NODE=<node> scripts/cnp-r48/run-private.sh 9230 scripts/cnp-harness/wpdledger.py
# The page and every /api call go to BASE (loopback); any other address is refused.
import json, os, re, subprocess, sys, urllib.request
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ['BASE']; NODE = os.environ.get('NODE', 'node'); OUT = os.environ.get('OUT_DIR', HERE)
CHROME = os.environ.get('CHROME', '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome')
results = []
def check(name, cond, info=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + ((' :: ' + str(info)[:500]) if not cond else ''), flush=True)
def api(method, path, body=None, user='mu_fin'):
    h = {'Content-Type': 'application/json', 'x-user': user, 'x-sandbox-owner': 'mu_adm'}
    req = urllib.request.Request(BASE + path, method=method, headers=h, data=(json.dumps(body).encode() if body is not None else None))
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
def sb(): return json.load(open(os.environ['SBFILE']))
money = lambda i, n: {'kind': 'money', 'id': i, 'name': n}
ledger = lambda n: {'kind': 'ledger', 'id': n, 'name': n}
cust = lambda i, n: {'kind': 'customer', 'id': i, 'name': n}
def cost(amount, desc, extra):
    b = {'type': 'COST', 'amount': amount, 'description': desc, 'fromAccount': 'Main Cash', 'toAccount': 'Office Rent', 'moneyAccount': 'ma_cash'}; b.update(extra)
    return api('POST', '/api/v1/ledger', b)
# ---- made-up movements ----
s1, _ = cost(400, 'made-up r47 transport', {'payer': money('ma_cash', 'Main Cash'), 'receiver': ledger('Office Rent'), 'nature': 'EXPENSE', 'cnp': [{'cnpId': 'cnp_tr', 'amount': 100}]})
s2, _ = cost(1000, 'made-up multi kind', {'payer': money('ma_cash', 'Main Cash'), 'receiver': ledger('Office Rent'), 'nature': 'EXPENSE',
            'cnp': [{'cnpId': 'CUSTOMER:cu1', 'pct': 100}, {'cnpId': 'SUPPLIER:su1', 'pct': 40}, {'cnpId': 'USER:ali', 'amount': 250}]})
s3, _ = api('POST', '/api/v1/finance/cnp/party-entry', {'payer': cust('cu1', 'Alpha Co'), 'receiver': money('ma_bank', 'Bank A'), 'amount': 1500, 'description': 'made-up party', 'nature': 'INCOME',
            'cnp': [{'cnpId': 'ORDER:o1'}, {'cnpId': 'SUPPLIER:su1', 'pct': 100}]})
s2b, s3b = s2, s3
# a version that refuses the new kinds (v1.0001322) books the same movements without them, so every later check still runs there
if s2 != 201: s2b, _ = cost(1000, 'made-up multi kind', {'payer': money('ma_cash', 'Main Cash'), 'receiver': ledger('Office Rent'), 'nature': 'EXPENSE'})
if s3 != 201: s3b, _ = api('POST', '/api/v1/finance/cnp/party-entry', {'payer': cust('cu1', 'Alpha Co'), 'receiver': money('ma_bank', 'Bank A'), 'amount': 1500, 'description': 'made-up party', 'nature': 'INCOME', 'cnp': [{'cnpId': 'ORDER:o1'}]})
d = sb(); L = d['ledger']
multi = [l for l in L if l.get('description') == 'made-up multi kind'][0]['id']
parts = [l['id'] for l in L if l.get('cnpEntryId')]
check('FB3396 d0: the private sandbox is not empty (3 movements booked with their new-kind lines: 201 / 201 / 201; %d ledger rows, 2 customer entry parts)' % len(L), (s1, s2, s3) == (201, 201, 201) and len(parts) == 2 and len(L) >= 4, [s1, s2, s3, s2b, s3b, len(L)])
if len(L) < 3: print('EMPTY SANDBOX: stop'); sys.exit(2)
T = lambda pg, tid: pg.locator('[data-testid="%s"]' % tid)
def open_ledger(b, lang='en', user='mu_fin', roles=('finance',)):
    pg = b.new_page(viewport={'width': 1700, 'height': 1100}, accept_downloads=True); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE + '/') else r.abort())
    pg.add_init_script("['global','finance'].forEach(function(k){localStorage.setItem('nexus_lang_'+k, %s)}); localStorage.setItem('nexus_user', %s)" % (json.dumps(lang), json.dumps(json.dumps({'id': user, 'username': user, 'name': user, 'roles': list(roles), 'sandbox': True, 'sandboxOwner': 'mu_adm'}))))
    pg.goto(BASE + '/'); pg.wait_for_timeout(2500)
    if T(pg, 'finance-tab-ledger').count() == 0:
        pg.locator(':is(button,a):has(.fa-hand-holding-dollar):visible').first.click(); pg.wait_for_timeout(1500)
    T(pg, 'finance-tab-ledger').click(); pg.wait_for_timeout(2500)
    return pg, errs
def row(pg, text): return pg.locator('[data-testid=ledger-gl-table] tbody tr', has_text=text).first
def row_of_edit(pg, lid): return pg.locator('[data-testid=ledger-gl-table] tbody tr:has([data-testid=ledger-cnp-edit][data-ledger-id="%s"])' % lid).first
def tags(r): return r.locator('[data-testid=ledger-cnp-tag]').evaluate_all('els => els.map(e => e.dataset.kind + ":" + e.dataset.source)')
def chips(r): return r.locator('[data-testid=ledger-cnp-chip]').count()
def unal(r): return r.locator('[data-testid=ledger-cnp-unallocated]').evaluate_all('els => els.map(e => (e.dataset.kind || "") + "|" + e.innerText.replace(/\\s+/g, " "))')
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, executable_path=CHROME, args=['--no-sandbox'])
        pg, errs = open_ledger(b)
        r47 = row(pg, 'made-up r47 transport')
        check('FB3396 d: an R47-only row (Transport 100.00 of 400.00) keeps its R47 chip and one "Unallocated 300" chip; the cash box and ledger account show as locked "from the document" chips next to it',
              chips(r47) == 1 and unal(r47) == ['|Unallocated 300'] and sorted(tags(r47)) == ['LEDGER:auto', 'MONEY:auto'], [chips(r47), unal(r47), tags(r47)])
        rm = row(pg, 'made-up multi kind')
        check('FB3396 e: the multi-kind row shows its 3 manual chips, one Unallocated chip per kind used (Suppliers 600, System users 750; none for Customers at 100 %) and the 2 locked chips; it has Edit CnP',
              chips(rm) == 3 and sorted(unal(rm)) == ['SUPPLIER|Suppliers: Unallocated 600', 'USER|System users: Unallocated 750'] and sorted(tags(rm)) == ['LEDGER:auto', 'MONEY:auto'] and rm.locator('[data-testid=ledger-cnp-edit]').count() == 1, [chips(rm), unal(rm), tags(rm)])
        ok_parts = len(parts) == 2 and all(row_of_edit(pg, p).count() == 1 for p in parts)
        pt = row_of_edit(pg, parts[0]) if ok_parts else None
        check('FB3396 f: both rows of the customer entry (PO-101 part and general wallet part) now offer Edit CnP; the PO-101 part shows Alpha Co, Bank A and project Tower (the project of PO-101) as locked chips, its PO-101 pick chip with a lock (where the money went) and its Supplier One line as an unlocked chip',
              ok_parts and sorted(tags(pt)) == ['CUSTOMER:auto', 'MONEY:auto', 'PROJECT:auto'] and pt.locator('[data-testid=ledger-cnp-chip]').evaluate_all('els => els.map(e => e.dataset.cnpId + ":" + e.dataset.locked)') == ['ORDER:o1:true', 'SUPPLIER:su1:false'], [ok_parts, tags(pt) if pt else None])
        if ok_parts: row_of_edit(pg, parts[1]).locator('[data-testid=ledger-cnp-edit]').click(); pg.wait_for_timeout(800)
        auto = T(pg, 'cnp-edit-auto-chip').evaluate_all('els => els.map(e => e.dataset.kind)')
        T(pg, 'cnp-edit-cancel').click() if T(pg, 'cnp-edit-cancel').count() else pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        check('FB3396 g: Edit CnP on the general-wallet part opens the window with its locked chips (customer, wallet, cash box / bank)', sorted(auto) == ['CUSTOMER', 'MONEY', 'WALLET'], auto)
        with pg.expect_download() as dl: T(pg, 'gl-excel').click()
        f = os.path.join(OUT, 'ledger-en.xlsx'); dl.value.save_as(f)
        x = json.loads(subprocess.run([NODE, os.path.join(HERE, 'readxlsx.cjs'), f], capture_output=True, text=True).stdout)
        rows = x['data'][x['sheets'][0]]
        hi = next((i for i, r in enumerate(rows) if 'Analysis tags (from the document / derived)' in r), -1)
        col = rows[hi].index('Analysis tags (from the document / derived)') if hi >= 0 else -1
        mrow = next((r for r in rows if 'made-up multi kind' in ' '.join(map(str, r))), [])
        cnpcol = mrow[col - 3] if mrow and col >= 3 else ''
        check('FB3396 h: Excel has the new last column "Analysis tags (from the document / derived)"; the multi-kind row lists "Cash boxes and banks: Main Cash 1,000.00 (from the document)" and the Office Rent tag there, and its CnP column names the per-kind Unallocated (Suppliers 600, System users 750)',
              col == len(rows[hi]) - 1 and 'Main Cash 1,000.00 (from the document)' in str(mrow[col]) and 'Office Rent' in str(mrow[col]) and 'Suppliers: Unallocated 600' in ' '.join(map(str, mrow)) and 'System users: Unallocated 750' in ' '.join(map(str, mrow)), [rows[hi] if hi >= 0 else None, mrow])
        pg.close()
        pg, errs2 = open_ledger(b, 'ar')
        rma = row(pg, 'made-up multi kind')
        ua = unal(rma); ta = rma.locator('[data-testid=ledger-cnp-tag]').all_inner_texts()
        check('FB3396 i: Arabic: the same row shows the per-kind Unallocated chips and the locked chips with Arabic kind names (الموردون, الخزائن والبنوك)',
              len(ua) == 2 and any('الموردون' in u for u in ua) and any('الخزائن' in t or 'الخزينة' in t for t in ta), [ua, ta])
        pg.close()
        check('FB3396 j: no page script error on the Ledger runs', not errs and not errs2, errs + errs2)
        b.close()
except Exception as e:
    check('FB3396 runner finished without an exception', False, repr(e)[:300])
f = [r for r in results if not r[1]]
print('TOTAL %d PASS %d FAIL %d' % (len(results), len(results) - len(f), len(f)))
sys.exit(1 if f else 0)
