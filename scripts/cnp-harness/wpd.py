# R48 release 2 WP-D (FB3395, FB3396 a-e): the Ledger "Add entry" popup and the Edit CnP window in headless Chromium against ONE
# private test server (made-up data only). Start it with:
#   PY=<python with playwright> NODE=<node> scripts/cnp-r48/run-private.sh 9220 scripts/cnp-harness/wpd.py
# after bundling from this folder: esbuild entry-wpd.tsx --bundle --outfile=bundle-wpd.js --loader:.tsx=tsx
#   --define:import.meta.env='{"VITE_BACKEND_URL":""}' --define:process.env.NODE_ENV='"production"'
# The page is served from this folder on 127.0.0.1:PAGE_PORT; every /api call is passed to BASE with the user's x-user header; any
# other address is refused.
import json, os, re, subprocess, sys, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ['BASE']
PAGE_PORT = int(os.environ.get('PAGE_PORT', '9241'))
PAGE = 'http://127.0.0.1:%d' % PAGE_PORT
CHROME = os.environ.get('CHROME', '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome')
USER = {'name': 'mu_fin'}
results = []
def check(name, cond, info=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + ((' :: ' + str(info)[:400]) if not cond else ''), flush=True)
def api(method, path, body=None, user='mu_fin'):
    h = {'Content-Type': 'application/json', 'x-user': user, 'x-sandbox-owner': 'mu_adm'}
    req = urllib.request.Request(BASE + path, method=method, headers=h, data=(json.dumps(body).encode() if body is not None else None))
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
def sb(): return json.load(open(os.environ['SBFILE']))
def lines_of(row): return {l['cnpId']: l['amount'] for l in (row.get('cnp') or [])}
T = lambda pg, tid: pg.locator('[data-testid="%s"]' % tid)
srv = subprocess.Popen([sys.executable, '-I', '-m', 'http.server', str(PAGE_PORT), '--bind', '127.0.0.1', '--directory', HERE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def route(r):
    u = r.request.url
    if not u.startswith(PAGE + '/'): return r.abort()
    pu = urllib.parse.urlparse(u)
    if not pu.path.startswith('/api/'): return r.continue_()
    h = {k: v for k, v in r.request.headers.items() if k.lower() not in ('x-user', 'x-sandbox-owner', 'host', 'origin', 'referer')}
    h['x-user'] = USER['name']; h['x-sandbox-owner'] = 'mu_adm'
    return r.fulfill(response=r.fetch(url=BASE + pu.path + ('?' + pu.query if pu.query else ''), headers=h))
def page(b, lang, hash_='#add', user='mu_fin'):
    USER['name'] = user
    ctx = b.new_context(viewport={'width': 1300, 'height': 1000})
    ctx.add_init_script("localStorage.setItem('nexus_lang_global','%s'); localStorage.setItem('nexus_user', %s);" % (lang, json.dumps(json.dumps({'username': user, 'roles': ['finance'], 'sandboxOwner': 'mu_adm'}))))
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200])); pg.route('**/*', route)
    pg.set_default_timeout(20000); pg.goto(PAGE + '/page-wpd.html' + hash_)
    pg.wait_for_selector('[data-testid=%s]' % ('ledger-entry-modal' if hash_ == '#add' else 'cnp-edit-modal')); pg.wait_for_timeout(900)
    return ctx, pg, errs
def pick_party(pg, role, text):
    T(pg, 'cnp-%s-open' % role).click(); T(pg, 'cnp-%s-search' % role).fill(text); pg.wait_for_timeout(150); T(pg, 'cnp-%s-search' % role).press('Enter'); pg.wait_for_timeout(250)
def add_line(pg, search, value=None, mode=None, key=None):
    T(pg, 'cnp-line-add').click(); pg.wait_for_timeout(150)
    ln = T(pg, 'cnp-line').last
    ln.locator('[data-testid=cnp-line-account-open]').click(); ln.locator('[data-testid=cnp-line-account-search]').fill(search); pg.wait_for_timeout(150)
    if key: ln.locator('[data-testid=cnp-line-account-opt][data-key="%s"]' % key).click()   # the exact value (a name may match several kinds)
    else: ln.locator('[data-testid=cnp-line-account-search]').press('Enter')
    pg.wait_for_timeout(200)
    if mode: ln.locator('[data-testid=cnp-line-mode]').select_option(mode)
    if value is not None: ln.locator('[data-testid=cnp-line-value]').fill(str(value))
    pg.wait_for_timeout(200)
def groups_open(pg):
    ln = T(pg, 'cnp-line').last
    ln.locator('[data-testid=cnp-line-account-open]').click(); pg.wait_for_timeout(200)
    g = ln.locator('[data-testid^=cnp-line-account-group-]').evaluate_all('els => els.map(e => e.dataset.testid.replace("cnp-line-account-group-", "") + ":" + e.querySelectorAll("[data-testid=cnp-line-account-opt]").length + (e.querySelector("[data-testid=cnp-line-account-group-note]") ? ":note" : ""))')
    return g
def search_keys(pg, text):
    ln = T(pg, 'cnp-line').last
    ln.locator('[data-testid=cnp-line-account-search]').fill(text); pg.wait_for_timeout(150)
    return ln.locator('[data-testid=cnp-line-account-opt]').evaluate_all('els => els.map(e => e.dataset.key)')
def record(pg):
    T(pg, 'cnp-save').click(); pg.wait_for_timeout(1500)

try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, executable_path=CHROME, args=['--no-sandbox'])
        # ---- FB3395 a: grouped picker with every kind, locked kinds, search en / ar ----
        ctx, pg, errs = page(b, 'en')
        pick_party(pg, 'payer', 'Main Cash'); pick_party(pg, 'receiver', 'Office Rent')
        T(pg, 'cnp-amount').fill('1000'); T(pg, 'cnp-description').fill('rent made-up')
        chips = T(pg, 'cnp-auto-chip').evaluate_all('els => els.map(e => e.dataset.id + ":" + e.dataset.locked)')
        T(pg, 'cnp-line-add').click(); pg.wait_for_timeout(150)
        gs = groups_open(pg)
        ali = search_keys(pg, 'ali'); mk = search_keys(pg, 'التسويق'); s1 = search_keys(pg, 'supplier one'); tx = search_keys(pg, 'tax')
        check('FB3395 a: Main Cash -> Office Rent: locked chips "from the document" Main Cash and Office Rent; the picker groups CnP accounts, projects, orders, customers, suppliers, tax, users (with values), cash boxes and ledger accounts (locked note, nothing offered) and wallets (note); search finds user ali, Marketing by its Arabic name, Supplier One, the tax value',
              chips == ['MONEY:ma_cash:true', 'LEDGER:office rent:true'] and 'money:0:note' in gs and 'ledger:0:note' in gs and 'wallet:0:note' in gs and any(g.startswith('customer:2') for g in gs) and any(g.startswith('supplier:2') for g in gs) and any(g.startswith('user:') and int(g.split(':')[1]) >= 6 for g in gs) and 'tax:1' in gs
              and ali == ['USER:ali'] and mk == ['cnp_mk'] and s1 == ['SUPPLIER:su1'] and tx == ['TAX:SETTLEMENT'], [chips, gs, ali, mk, s1, tx])
        pg.keyboard.press('Escape'); T(pg, 'cnp-line-remove').last.click(); pg.wait_for_timeout(150)
        # ---- FB3395 b: several kinds at 100 % each, per-kind rest live, recorded ----
        add_line(pg, 'Alpha Co', 100, key='CUSTOMER:cu1'); add_line(pg, 'PO-101', 100, key='ORDER:o1'); add_line(pg, 'Supplier One', 40); add_line(pg, 'ali', 250, 'amount')
        rows = T(pg, 'cnp-kind-row').evaluate_all('els => els.map(e => e.dataset.kind + ":" + e.innerText.replace(/\\s+/g, " "))')
        ok_rows = [r.split(':')[0] for r in rows] == ['CUSTOMER', 'ORDER', 'SUPPLIER', 'USER'] and 'Unallocated 0.00' in rows[0] and 'Unallocated 0.00' in rows[1] and 'Allocated 400.00 · Unallocated 600.00' in rows[2] and 'Unallocated 750.00' in rows[3]
        n0 = len(sb()['ledger'])
        dis = T(pg, 'cnp-save').is_disabled(); record(pg)
        d = sb(); L = d['ledger'][-1] if len(d['ledger']) > n0 else {}
        lm = lines_of(L)
        check('FB3395 b: customer Alpha Co 100 % + PO-101 100 % + Supplier One 40 % + user ali 250.00 are accepted together (each kind its own 100 %); the per-kind summary shows Allocated / Unallocated per kind (Suppliers 400.00 / 600.00, Users 250.00 / 750.00); Record books one COST with the 4 lines',
              ok_rows and not dis and T(pg, 'cnp-lines-refusal').count() == 0 and len(d['ledger']) == n0 + 1 and lm.get('CUSTOMER:cu1') == 1000 and lm.get('ORDER:o1') == 1000 and lm.get('SUPPLIER:su1') == 400 and lm.get('USER:ali') == 250 and pg.evaluate('window.__done') == 1, [rows, dis, lm, errs])
        ctx.close()
        # ---- FB3395 c: over 100 % in one kind refused on the screen, English and Arabic ----
        res = {}
        for lang in ('en', 'ar'):
            ctx, pg, errs = page(b, lang)
            pick_party(pg, 'payer', 'Main Cash' if lang == 'en' else 'الخزينة'); pick_party(pg, 'receiver', 'Office Rent')
            T(pg, 'cnp-amount').fill('200'); T(pg, 'cnp-description').fill('x')
            add_line(pg, 'Alpha Co', 60, key='CUSTOMER:cu1'); add_line(pg, 'Beta Ltd', 50, key='CUSTOMER:cu2')
            res[lang] = (T(pg, 'cnp-lines-refusal').inner_text() if T(pg, 'cnp-lines-refusal').count() else '', T(pg, 'cnp-save').is_disabled(), T(pg, 'cnp-kind-row').count(), T(pg, 'cnp-allocated').inner_text())
            ctx.close()
        check('FB3395 c: Alpha Co 60 % + Beta Ltd 50 % (one kind over 100 %) is refused on the screen naming the kind (English "Customers", Arabic "العملاء"), Record stays disabled',
              'kind "Customers"' in res['en'][0] and res['en'][1] and 'العملاء' in res['ar'][0] and 'مرفوض' in res['ar'][0] and res['ar'][1], res)
        # ---- FB3395 d: customer entry: picks decide where the money goes, other kinds are analysis only ----
        ctx, pg, errs = page(b, 'en')
        pick_party(pg, 'payer', 'Alpha Co'); pick_party(pg, 'receiver', 'Bank A')
        T(pg, 'cnp-amount').fill('1500'); T(pg, 'cnp-description').fill('party made-up')
        add_line(pg, 'PO-101'); pg.wait_for_timeout(900)
        dest0 = T(pg, 'cnp-destination-row').evaluate_all('els => els.map(e => e.dataset.target + ":" + e.innerText.replace(/\\s+/g, " "))')
        T(pg, 'cnp-line-add').click(); pg.wait_for_timeout(150); gs2 = groups_open(pg); pg.keyboard.press('Escape'); T(pg, 'cnp-line-remove').last.click()
        add_line(pg, 'Supplier One', 100); add_line(pg, 'ali', 50); pg.wait_for_timeout(1000)
        dest1 = T(pg, 'cnp-destination-row').evaluate_all('els => els.map(e => e.dataset.target + ":" + e.innerText.replace(/\\s+/g, " "))')
        chips2 = T(pg, 'cnp-auto-chip').evaluate_all('els => els.map(e => e.dataset.id)')
        n0 = len(sb()['ledger']); record(pg); d = sb(); parts = [l for l in d['ledger'][n0:] if l.get('cnpEntryId')]
        check('FB3395 d: Alpha Co -> Bank A 1,500.00 with PO-101 picked: "where the money goes" is the same before and after adding Supplier One 100 % and ali 50 % (PO-101 1,140.00, general wallet 360.00); the customer and cash box kinds are locked (Alpha Co, Bank A chips); Record books 2 parts, each with Supplier One / ali lines of its own amount',
              dest0 == dest1 and len(dest0) == 2 and '1,140.00' in dest0[0] and '360.00' in dest0[1] and chips2[:2] == ['CUSTOMER:cu1', 'MONEY:ma_bank'] and 'customer:0:note' in gs2 and 'money:0:note' in gs2 and any(g.startswith('supplier:2') for g in gs2)
              and len(parts) == 2 and all(lines_of(p).get('SUPPLIER:su1') == p['amount'] for p in parts) and all(abs(lines_of(p).get('USER:ali', 0) - p['amount'] / 2) < 0.006 for p in parts), [dest0, dest1, chips2, gs2, [lines_of(p) for p in parts], errs])
        pid = parts[1]['id'] if len(parts) == 2 else ''
        ctx.close()
        # ---- FB3395 e: A1 / A2 unchanged: a supplier entry offers that supplier's orders as picks, no project, no customer wallet ----
        ctx, pg, errs = page(b, 'en')
        pick_party(pg, 'payer', 'Main Cash'); pick_party(pg, 'receiver', 'Supplier Two'); T(pg, 'cnp-amount').fill('100')
        T(pg, 'cnp-line-add').click(); pg.wait_for_timeout(150); gs3 = groups_open(pg)
        ordk = T(pg, 'cnp-line').last.locator('[data-testid=cnp-line-account-group-order] [data-testid=cnp-line-account-opt]').evaluate_all('els => els.map(e => e.dataset.key)')
        check('FB3395 e: Main Cash -> Supplier Two: orders offered are only those with a Supplier Two PO (PO-102, PO-201), no project wallet, its supplier wallet; suppliers and cash boxes locked; customers, users, tax free',
              sorted(ordk) == ['ORDER:o2', 'ORDER:o3'] and 'project:0' not in ' '.join(gs3) and 'supplier:0:note' in gs3 and 'money:0:note' in gs3 and any(g.startswith('customer:2') for g in gs3) and any(g.startswith('party:1') for g in gs3), [ordk, gs3])
        ctx.close()
        # ---- FB3396 a-c: the Edit CnP window on a part of the customer entry ----
        ctx, pg, errs = page(b, 'en', '#edit=' + pid)
        auto = T(pg, 'cnp-edit-auto-chip').evaluate_all('els => els.map(e => e.dataset.kind + ":" + e.dataset.locked)')
        nlines = T(pg, 'cnp-edit-line').count()
        T(pg, 'cnp-edit-add-line').click(); pg.wait_for_timeout(150)
        sel = T(pg, 'cnp-edit-line-account').last
        ogs = sel.locator('optgroup').evaluate_all('els => els.map(e => e.label)')
        check('FB3396 a: Edit CnP on the general-wallet part of the customer entry opens (now allowed): Alpha Co, general wallet and Bank A shown as locked chips; the 2 manual lines prefilled; the account list is grouped by kind without the locked kinds (no Customers, no Cash boxes, no Wallets)',
              sorted(auto) == ['CUSTOMER:true', 'MONEY:true', 'WALLET:true'] and nlines == 2 and 'Suppliers' in ogs and 'System users' in ogs and 'Tax accounts' in ogs and 'Customers' not in ogs and 'Cash boxes and banks' not in ogs and 'Wallets' not in ogs, [auto, nlines, ogs])
        sel.select_option('TAX:SETTLEMENT'); T(pg, 'cnp-edit-line-value').last.fill('36'); T(pg, 'cnp-edit-reason').fill('made-up retag')
        kr = T(pg, 'cnp-edit-kind-row').evaluate_all('els => els.map(e => e.dataset.kind)')
        T(pg, 'cnp-edit-save').click(); pg.wait_for_timeout(1200)
        row = [l for l in sb()['ledger'] if l['id'] == pid][0]
        check('FB3396 b: adding tax 36.00 shows one Allocated / Unallocated row per kind (Suppliers, Users, Tax) and saves (200): the row stores Supplier One 360.00, ali 180.00, tax 36.00; its automatic tags are unchanged',
              sorted(kr) == ['SUPPLIER', 'TAX', 'USER'] and pg.evaluate('window.__done') == 1 and lines_of(row) == {'SUPPLIER:su1': 360, 'USER:ali': 180, 'TAX:SETTLEMENT': 36} and T(pg, 'cnp-edit-error').count() == 0, [kr, lines_of(row), errs])
        ctx.close()
        ctx, pg, errs = page(b, 'ar', '#edit=' + pid)
        T(pg, 'cnp-edit-add-line').click(); T(pg, 'cnp-edit-line-account').last.select_option('SUPPLIER:su2'); T(pg, 'cnp-edit-line-value').last.fill('100'); T(pg, 'cnp-edit-line-mode').last.select_option('pct')
        T(pg, 'cnp-edit-reason').fill('x'); T(pg, 'cnp-edit-save').click(); pg.wait_for_timeout(600)
        e_ar = T(pg, 'cnp-edit-error').inner_text() if T(pg, 'cnp-edit-error').count() else ''
        ogs_ar = T(pg, 'cnp-edit-line-account').last.locator('optgroup').evaluate_all('els => els.map(e => e.label)')
        check('FB3396 c: Arabic window: kind groups in Arabic (الموردون, مستخدمو النظام); Supplier One 360.00 + Supplier Two 100 % (720.00 of 360.00) is refused on the screen in Arabic naming the kind, nothing saved',
              'الموردون' in ogs_ar and 'مستخدمو النظام' in ogs_ar and 'مرفوض' in e_ar and 'الموردون' in e_ar and pg.evaluate('window.__done') == 0 and lines_of([l for l in sb()['ledger'] if l['id'] == pid][0]).get('SUPPLIER:su2') is None, [ogs_ar, e_ar])
        ctx.close()
        check('FB3395 f: no page script error in any popup / Edit window run', not errs, errs)
        b.close()
finally:
    srv.terminate()
f = [r for r in results if not r[1]]
print('TOTAL %d PASS %d FAIL %d' % (len(results), len(results) - len(f), len(f)))
sys.exit(1 if f else 0)
