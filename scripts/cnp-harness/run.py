# R48 WP-C (FB3345-FB3369): the Finance > CnP tab in headless Chromium against ONE private test server (made-up data only).
# Start it with: SEED=cnpmany PY=<python with playwright> NODE=<node> scripts/cnp-r48/run-private.sh 8620 scripts/cnp-harness/run.py
# (the launcher gives BASE = the private server). Bundle first from this folder (see DEVELOPMENT.md "R48 CnP analysis dimensions").
# The page is served from this folder on 127.0.0.1:PAGE_PORT; every /api call of the page is passed to BASE with the user's x-user
# header; any other address is refused. Downloads go to downloads/ (build output, not committed).
import json, os, re, subprocess, sys, urllib.request, urllib.parse, datetime, calendar
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ['BASE']
NODE = os.environ.get('NODE', 'node')
PAGE_PORT = int(os.environ.get('PAGE_PORT', '8621'))
PAGE = 'http://127.0.0.1:%d' % PAGE_PORT
CHROME = os.environ.get('CHROME', '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome')
OUT = os.path.join(HERE, 'downloads'); os.makedirs(OUT, exist_ok=True)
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
def nums(s): return [float(x.replace(',', '')) for x in re.findall(r'-?[\d,]+\.\d\d', s)]
def readx(p): return json.loads(subprocess.check_output([NODE, os.path.join(HERE, 'readxlsx.cjs'), p]))

# ---- made-up movements of this month (hand-checked figures in the sheet) ----
st = [api('POST', '/api/v1/orders/o1/dispatch-action', {'action': 'record-payment', 'payload': {'amount': 1000, 'moneyAccount': 'ma_bank', 'memo': 'made-up'}})[0],
      api('POST', '/api/v1/customers/cu1/advance-payment', {'amount': 500, 'memo': 'made-up', 'moneyAccount': 'ma_cash', 'projectName': 'Tower'})[0],
      api('POST', '/api/v1/customers/cu2/advance-payment', {'amount': 250, 'memo': 'made-up', 'moneyAccount': 'ma_cash'})[0]]
s, sp = api('POST', '/api/v1/supplierPayments', {'supplierId': 'su1', 'amount': 800, 'memo': 'made-up', 'moneyAccount': 'ma_bank'}); st.append(s)
spid = (sp or {}).get('id') or ((sp or {}).get('payment') or {}).get('id')
st.append(api('POST', '/api/v1/supplierPayments/%s/allocate' % spid, {'orderId': 'o1', 'amount': 300})[0])
st.append(api('POST', '/api/v1/ledger', {'type': 'COST', 'amount': 300, 'category': 'Tax Settlement', 'description': 'Tax Authority Settlement: made-up', 'fromAccount': 'Bank A', 'toAccount': 'Tax Authority / مصلحة الضرائب', 'moneyAccount': 'ma_bank'})[0])
st.append(api('POST', '/api/v1/ledger', {'type': 'COST', 'amount': 200, 'description': 'fuel made-up', 'fromAccount': 'Main Cash', 'toAccount': 'Fuel', 'moneyAccount': 'ma_cash'})[0])
st.append(api('POST', '/api/v1/ledger', {'type': 'COST', 'amount': 150, 'description': 'custody made-up', 'fromAccount': 'Main Cash', 'toAccount': 'User ali', 'moneyAccount': 'ma_cash'})[0])
check('setup: 8 made-up movements recorded through the app routes', all(x < 300 for x in st), st)

srv = subprocess.Popen([sys.executable, '-I', '-m', 'http.server', str(PAGE_PORT), '--bind', '127.0.0.1', '--directory', HERE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def route(r):
    u = r.request.url
    if not u.startswith(PAGE + '/'): return r.abort()
    pu = urllib.parse.urlparse(u)
    if not pu.path.startswith('/api/'): return r.continue_()
    h = {k: v for k, v in r.request.headers.items() if k.lower() not in ('x-user', 'x-sandbox-owner', 'host', 'origin', 'referer')}
    h['x-user'] = USER['name']; h['x-sandbox-owner'] = 'mu_adm'
    resp = r.fetch(url=BASE + pu.path + ('?' + pu.query if pu.query else ''), headers=h)
    return r.fulfill(response=resp)
T = lambda pg, tid: pg.locator('[data-testid="%s"]' % tid)
def wait_idle(pg): pg.wait_for_timeout(700)
def row_nums(pg, tid): return nums(T(pg, tid).inner_text()) if T(pg, tid).count() else []
def pick(pg, kind):
    T(pg, 'cnp-dim-kind').select_option(kind); wait_idle(pg)
def download(pg, tid, tag):
    with pg.expect_download(timeout=15000) as dl: T(pg, tid).click()
    d = dl.value; p = os.path.join(OUT, tag + '_' + d.suggested_filename); d.save_as(p); return d.suggested_filename, p
def new_page(b, lang, user='mu_fin', width=1500):
    USER['name'] = user
    ctx = b.new_context(accept_downloads=True, viewport={'width': width, 'height': 1000})
    ctx.add_init_script("localStorage.setItem('nexus_lang_global','%s'); localStorage.setItem('nexus_user', %s);" % (lang, json.dumps(json.dumps({'username': user, 'roles': ['finance'], 'sandboxOwner': 'mu_adm'}))))
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200])); pg.route('**/*', route)
    pg.set_default_timeout(int(os.environ.get('PW_TIMEOUT', '30000'))); pg.goto(PAGE + '/page.html'); pg.wait_for_selector('[data-testid=cnp-positions-view]'); wait_idle(pg)
    return ctx, pg, errs
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, executable_path=CHROME, args=['--no-sandbox'])
        ctx, pg, errs = new_page(b, 'en')
        # FB3345 kind selector, default and totals per kind
        opts = T(pg, 'cnp-dim-kind').locator('option').all_inner_texts()
        check('FB3345 a: "Analyse by" lists 10 kinds (CnP accounts, Customers, Suppliers, Orders (POs), Projects, Wallets, Cash boxes and banks, Ledger accounts, Tax, Users); default CnP accounts',
              opts == ['CnP accounts', 'Customers', 'Suppliers', 'Orders (POs)', 'Projects', 'Wallets', 'Cash boxes and banks', 'Ledger accounts', 'Tax', 'Users'] and T(pg, 'cnp-dim-kind').input_value() == 'CUSTOM', opts)
        tot0 = row_nums(pg, 'cnp-pos-total')
        check('FB3345 b: default view = the R47 list (PO-101 row from the payment), Total income 1,750.00 expense 1,450.00 net 300.00', T(pg, 'cnp-pos-row-ORDER:o1').count() == 1 and tot0 == [1750.0, 1450.0, 300.0], tot0)
        totals, recs = {}, {}
        for k in ['CUSTOMER', 'SUPPLIER', 'ORDER', 'PROJECT', 'WALLET', 'MONEY', 'LEDGER', 'TAX', 'USER', 'CUSTOM']:
            pick(pg, k); totals[k] = row_nums(pg, 'cnp-pos-total'); recs[k] = T(pg, 'cnp-pos-reconcile').get_attribute('data-equal') if T(pg, 'cnp-pos-reconcile').count() else None
        check('FB3345 c: the Total line is the same for every kind (1,750.00 / 1,450.00 / 300.00)', all(v == [1750.0, 1450.0, 300.0] for v in totals.values()), totals)
        pick(pg, 'CUSTOMER')
        a, bb, un = row_nums(pg, 'cnp-pos-row-CUSTOMER:cu1'), row_nums(pg, 'cnp-pos-row-CUSTOMER:cu2'), row_nums(pg, 'cnp-pos-row-UNALLOCATED')
        check('FB3345 d: Customers: Alpha Co 1,500.00, Beta Ltd 250.00, "Unallocated (this kind)" expense 1,450.00; value column header "Value"',
              a[:3] == [1500.0, 0.0, 1500.0] and bb[:3] == [250.0, 0.0, 250.0] and un[:3] == [0.0, 1450.0, -1450.0] and 'Unallocated (this kind)' in T(pg, 'cnp-pos-row-UNALLOCATED').inner_text() and 'Value' in T(pg, 'cnp-pos-table').locator('thead').inner_text(), (a, bb, un))
        pick(pg, 'MONEY')
        check('FB3345 e: Cash boxes and banks: Bank A income 1,000.00 expense 1,100.00; Main Cash income 750.00 expense 350.00', row_nums(pg, 'cnp-pos-row-MONEY:ma_bank')[:2] == [1000.0, 1100.0] and row_nums(pg, 'cnp-pos-row-MONEY:ma_cash')[:2] == [750.0, 350.0],
              (row_nums(pg, 'cnp-pos-row-MONEY:ma_bank'), row_nums(pg, 'cnp-pos-row-MONEY:ma_cash')))
        # FB3346 reconcile line
        rt = T(pg, 'cnp-pos-reconcile').inner_text()
        check('FB3346 a: reconcile line under the table on every kind says yes: "Equals the operations log for the counted money of the range (in 1,750.00 L.E., out 1,450.00 L.E.): yes"',
              all(v == 'yes' for v in recs.values()) and 'in 1,750.00 L.E., out 1,450.00 L.E.' in rt and rt.endswith('yes'), (recs, rt))
        pick(pg, 'CUSTOM')
        check('FB3346 b: the default CnP accounts view shows the same reconcile line (yes)', T(pg, 'cnp-pos-reconcile').get_attribute('data-equal') == 'yes', T(pg, 'cnp-pos-reconcile').count())
        # FB3347 show values with no movement, paging, server search
        pick(pg, 'CUSTOMER'); T(pg, 'cnp-dim-zero').check(); wait_idle(pg)
        n1 = T(pg, 'cnp-pos-table').locator('tbody tr').count(); ptxt = T(pg, 'cnp-dim-page').inner_text() if T(pg, 'cnp-dim-page').count() else ''
        check('FB3347 a: "Show values with no movement" on Customers lists 200 rows on page 1, "Page 1 of 2 (212 values)"', n1 == 200 and ptxt == 'Page 1 of 2 (212 values)', (n1, ptxt))
        T(pg, 'cnp-dim-next').click(); wait_idle(pg)
        n2 = T(pg, 'cnp-pos-table').locator('tbody tr').count()
        check('FB3347 b: Next shows page 2 with the last 12 values; the Total stays 300.00', n2 == 12 and 'Page 2 of 2' in T(pg, 'cnp-dim-page').inner_text() and row_nums(pg, 'cnp-pos-total') == [1750.0, 1450.0, 300.0], n2)
        T(pg, 'cnp-pos-search').fill('customer 02'); pg.wait_for_timeout(1400)
        names = [x.split('\n')[0].strip() for x in T(pg, 'cnp-pos-table').locator('tbody tr td:first-child').all_inner_texts()]
        check('FB3347 c: search "customer 02" asks the server and lists Made Up Customer 020 to 029 (10 values, one page, no paging bar)', len(names) == 10 and names[0].endswith('020') and names[-1].endswith('029') and T(pg, 'cnp-dim-paging').count() == 0, names)
        z = row_nums(pg, 'cnp-pos-row-CUSTOMER:cum20')
        check('FB3347 d: a value with no movement shows 0.00 / 0.00 / 0.00 and 0 entries', z == [0.0, 0.0, 0.0], z)
        T(pg, 'cnp-pos-search').fill(''); T(pg, 'cnp-dim-zero').uncheck(); wait_idle(pg)
        # FB3348 slice project Tower grouped by supplier
        pick(pg, 'SUPPLIER'); T(pg, 'cnp-dim-slice').focus(); pg.wait_for_timeout(500)
        T(pg, 'cnp-dim-slice-search').fill('tower'); pg.wait_for_timeout(300)
        T(pg, 'cnp-dim-slice').select_option('PROJECT:cu1:Tower'); wait_idle(pg)
        s1, su, stt = row_nums(pg, 'cnp-pos-row-SUPPLIER:su1'), row_nums(pg, 'cnp-pos-row-UNALLOCATED'), row_nums(pg, 'cnp-pos-total')
        check('FB3348 a: slice "Projects: Alpha Co / Project Tower" grouped by Suppliers: Supplier One expense 300.00 (the part of the 800.00 payment allocated to PO-101), Unallocated income 1,500.00, Total net 1,200.00',
              s1[:3] == [0.0, 300.0, -300.0] and su[:2] == [1500.0, 0.0] and stt == [1500.0, 300.0, 1200.0], (s1, su, stt))
        groups = T(pg, 'cnp-dim-slice').locator('optgroup').evaluate_all('els => els.map(e => e.label)')
        check('FB3348 b: the slice list offers values of the other kinds only (no Suppliers group) and the reconcile line still says yes', 'Suppliers' not in groups and 'Projects' in groups and T(pg, 'cnp-pos-reconcile').get_attribute('data-equal') == 'yes', groups)
        T(pg, 'cnp-dim-slice').select_option(''); wait_idle(pg)
        # FB3349 drill-down: money account, counter account, order, project, tags, links
        pick(pg, 'MONEY'); T(pg, 'cnp-pos-row-MONEY:ma_bank').click(); pg.wait_for_selector('[data-testid=cnp-dim-entries]'); wait_idle(pg)
        rows = T(pg, 'cnp-dim-entries').locator('tbody tr').all_inner_texts()
        rp = next((r for r in rows if 'PO-101' in r and '1,000.00' in r and 'Alpha Co' in r), '')
        spr = next((r for r in rows if 'Supplier One' in r), '')
        tx = next((r for r in rows if 'Tax' in r and '300.00' in r and 'Supplier' not in r), '')
        check('FB3349 a: Bank A drill-down, Receive Payment row: cash box / bank Bank A, counter account Alpha Co, order PO-101, project Tower, locked tags Customer / Order / Project / Cash box',
              rp and 'Bank A' in rp and 'Tower' in rp and all(x in rp for x in ['Customers: Alpha Co', 'Orders (POs): PO-101', 'Cash boxes and banks: Bank A']), rows)
        check('FB3349 b: supplier payment row: Bank A, counter account Supplier One, order PO-101 (by allocation 300.00), wallet rest 500.00', spr and 'Bank A' in spr and 'PO-101' in spr and '300.00' in spr and '500.00' in spr, spr)
        check('FB3349 c: tax row: Bank A, counter account Tax authority, tag Tax', tx and 'Bank A' in tx and 'Tax: ' in tx, tx)
        T(pg, 'cnp-dim-open-ledger-0').click(); ol = pg.evaluate('() => window.__openLedger')
        check('FB3349 d: "Open in Ledger" hands the row\'s ledger id to the Finance module (Ledger tab, search by that id)', len(ol) == 1 and len(ol[0]) > 4, ol)
        dn = row_nums(pg, 'cnp-pos-entries-total-net')
        check('FB3349 e: drill-down net equals the Bank A row net (-100.00)', dn == [-100.0], dn)
        # FB3350 print and Excel of the kind view
        fname, path = download(pg, 'cnp-pos-excel', 'money_en')
        x = readx(path); sh = x['sheets']; d0 = x['data'][sh[0]]; flat = [str(c) for r in d0 for c in r]
        hdr = next((r for r in d0 if r and r[0] == 'Value'), None)
        body = {r[0]: r[2:5] for r in d0 if r and r[0] in ('Bank A', 'Main Cash')}
        check('FB3350 a: Excel of the kind view: header lines "Analysed by: Cash boxes and banks" and the reconcile line; columns Value / Kind / Income / Expense / Net / Entries; rows = screen (Bank A 1000 / 1100 / -100, Main Cash 750 / 350 / 400); money cells numbers with 2 decimals',
              any('Analysed by: Cash boxes and banks' in c for c in flat) and any(c.startswith('Equals the operations log') and c.endswith('yes') for c in flat) and hdr == ['Value', 'Kind', 'Income', 'Expense', 'Net', 'Entries']
              and body.get('Bank A') == [1000, 1100, -100] and body.get('Main Cash') == [750, 350, 400] and fname.startswith('cnp-Cash_boxes_and_banks_'), (fname, d0[:12]))
        check('FB3350 b: with the drill-down open the Excel file also holds its sheet with Date / Description / Cash box / bank / Counter account / Order / Project / Nature / Entry amount / Counted / Tags', len(sh) == 2 and x['data'][sh[1]] and any(r[:4] == ['Date', 'Description', 'Cash box / bank', 'Counter account'] and r[9] == 'Tags' for r in x['data'][sh[1]]), sh)
        T(pg, 'cnp-pos-print').click(); pg.wait_for_timeout(400); ph = pg.evaluate('() => (window.__nexusLastPrint || {}).html || ""')
        check('FB3350 c: Print of the kind view has the same header lines, columns and rows (Bank A, Main Cash) and the Total', 'Analysed by: Cash boxes and banks' in ph and 'Equals the operations log' in ph and 'Bank A' in ph and 'Main Cash' in ph and '>Value<' in ph, ph[:300])
        pick(pg, 'CUSTOM'); fn0, p0 = download(pg, 'cnp-pos-excel', 'default_en'); x0 = readx(p0); f0 = [str(c) for r in x0['data'][x0['sheets'][0]] for c in r]
        check('FB3350 d: Excel of the default CnP accounts view is the R47 file (name cnp-positions_..., no "Analysed by" line, first column "CnP account")', fn0.startswith('cnp-positions_') and not any('Analysed by' in c for c in f0) and 'CnP account' in f0, (fn0, f0[:12]))
        # FB3351 Edit CnP from the drill-down (unlocked kinds only)
        pick(pg, 'CUSTOMER'); T(pg, 'cnp-pos-row-CUSTOMER:cu1').click(); pg.wait_for_selector('[data-testid=cnp-dim-entries]'); wait_idle(pg)
        rws = T(pg, 'cnp-dim-entries').locator('tbody tr').all_inner_texts(); i = next((k for k, r in enumerate(rws) if 'PO-101' in r and '1,000.00' in r), -1)
        T(pg, 'cnp-dim-edit-%d' % i).click(); pg.wait_for_selector('[data-testid=cnp-edit-modal]')
        T(pg, 'cnp-edit-add-line').click(); T(pg, 'cnp-edit-line-account').last.select_option('cnp_tr'); T(pg, 'cnp-edit-line-mode').last.select_option('pct'); T(pg, 'cnp-edit-line-value').last.fill('40')
        T(pg, 'cnp-edit-reason').fill('made-up transport share'); T(pg, 'cnp-edit-save').click(); pg.wait_for_timeout(1500)
        pick(pg, 'CUSTOM'); T(pg, 'cnp-dim-zero').check(); wait_idle(pg)
        tr = row_nums(pg, 'cnp-pos-row-cnp_tr')
        check('FB3351 a: Edit CnP from the CnP tab adds Transport 40 % of the 1,000.00 payment (400.00); the payment keeps its locked tags (Customers still 1,500.00 for Alpha Co)', tr[:1] == [400.0], tr)
        T(pg, 'cnp-dim-zero').uncheck(); pick(pg, 'CUSTOMER')
        check('FB3351 b: Alpha Co still 1,500.00 after the edit (analysis only, no money moved)', row_nums(pg, 'cnp-pos-row-CUSTOMER:cu1')[:1] == [1500.0], row_nums(pg, 'cnp-pos-row-CUSTOMER:cu1'))
        # FB3352 empty range
        T(pg, 'cnp-pos-from').fill('2020-01-01'); T(pg, 'cnp-pos-to').fill('2020-01-31'); T(pg, 'cnp-pos-apply').click(); wait_idle(pg)
        check('FB3352 a: an empty range on Customers says "No values of this kind in this range"; reconcile line yes (0.00 / 0.00)', T(pg, 'cnp-pos-empty').inner_text() == 'No values of this kind in this range' and 'in 0.00 L.E., out 0.00 L.E.' in T(pg, 'cnp-pos-reconcile').inner_text(), T(pg, 'cnp-positions-view').inner_text()[:300])
        check('FB3352 b: no page error in English', not errs, errs)
        ctx.close()
        # FB3353 Arabic
        ctx, pg, errs = new_page(b, 'ar')
        optsAr = T(pg, 'cnp-dim-kind').locator('option').all_inner_texts()
        pick(pg, 'CUSTOMER'); rtAr = T(pg, 'cnp-pos-reconcile').inner_text()
        check('FB3353 a: Arabic: kinds in Arabic (حسابات التكلفة والربح، العملاء ...، المستخدمون), column "القيمة", "غير مخصص (لهذا النوع)", reconcile line in Arabic ending "نعم"',
              optsAr[0] == 'حسابات التكلفة والربح' and optsAr[1] == 'العملاء' and optsAr[-1] == 'المستخدمون' and 'القيمة' in T(pg, 'cnp-pos-table').locator('thead').inner_text() and 'غير مخصص (لهذا النوع)' in T(pg, 'cnp-pos-row-UNALLOCATED').inner_text() and rtAr.startswith('يساوي سجل العمليات') and rtAr.endswith('نعم'), (optsAr, rtAr))
        T(pg, 'cnp-pos-row-CUSTOMER:cu1').click(); pg.wait_for_selector('[data-testid=cnp-dim-entries]'); wait_idle(pg)
        fA, pA = download(pg, 'cnp-pos-excel-entries', 'cust_ar'); xa = readx(pA); da = xa['data'][xa['sheets'][0]]; fa = [str(c) for r in da for c in r]
        check('FB3353 b: Arabic Excel of the drill-down: Arabic header lines (التحليل حسب: العملاء), columns الخزينة / البنك and الحساب المقابل and الروابط, right-to-left sheet',
              any('التحليل حسب: العملاء' in c for c in fa) and 'الخزينة / البنك' in fa and 'الحساب المقابل' in fa and 'الروابط' in fa and xa['rtl'], (fA, da[:8]))
        check('FB3353 c: no page error in Arabic', not errs, errs)
        ctx.close()
        # FB3354 roles
        ctx, pg, errs = new_page(b, 'en', 'mu_crm')
        et = T(pg, 'cnp-pos-error').inner_text() if T(pg, 'cnp-pos-error').count() else ''
        check('FB3354 a: a CRM user gets the server refusal (finance / management / admin only) and no table', 'is for finance / management / admin' in et and T(pg, 'cnp-pos-table').count() == 0, et)
        ctx.close()
        # FB3355 (R48 round 2) wallet help line (design D3 / risk 8) and the drill-down on a phone (390 px, English)
        # the app's own built CSS (vite build, copied to app.css; not committed) so the layout classes apply on this page
        ctx, pg, errs = new_page(b, 'en', width=390)
        cssOk = os.path.exists(os.path.join(HERE, 'app.css'))
        if cssOk: pg.add_style_tag(path=os.path.join(HERE, 'app.css')); wait_idle(pg)
        noHelp = T(pg, 'cnp-dim-wallet-help').count() == 0 and T(pg, 'cnp-dim-money-help').count() == 0
        pick(pg, 'WALLET'); hl = T(pg, 'cnp-dim-wallet-help').inner_text() if T(pg, 'cnp-dim-wallet-help').count() else ''
        pick(pg, 'CUSTOMER'); noHelpC = T(pg, 'cnp-dim-wallet-help').count() == 0 and T(pg, 'cnp-dim-money-help').count() == 0
        pick(pg, 'MONEY'); mh = T(pg, 'cnp-dim-money-help').inner_text() if T(pg, 'cnp-dim-money-help').count() else ''
        noWalletOnMoney = T(pg, 'cnp-dim-wallet-help').count() == 0
        check('FB3355 a: the default CnP accounts view (R47 list) and the Customers view have no help line; the Wallets view shows "Using wallet money (paying a PO from a wallet, moving money between wallets) moves no cash, so it is not a money event and shows no CnP figure. ..."; the Cash boxes and banks view shows only its own line "Each cash box and bank shows the account Treasury shows ... except money transfers between accounts and opening balances, which CnP leaves out on purpose ... Four kinds of old rows ... counted only under \\"Unassigned (older rows)\\", so the total still equals the operations log: a payment that exists only in an order\'s history (+), a payment row left after its payment was removed, with no void (+), an old void row with no payment row (-), and a Customer Advance ledger entry that names no existing order (+)." (R48 round 5)',
              noHelp and noHelpC and hl.startswith('Using wallet money (paying a PO from a wallet') and 'shows no CnP figure' in hl and 'not wallet balances' in hl
              and noWalletOnMoney and mh.startswith('Each cash box and bank shows the account Treasury shows') and 'Unassigned (older rows)' in mh and 'equals the operations log' in mh and "exists only in an order's history (+)" in mh and 'payment was removed, with no void (+)' in mh and 'old void row with no payment row (-)' in mh and 'money transfers between accounts and opening balances' in mh and 'Four kinds of old rows' in mh and 'Customer Advance ledger entry that names no existing order (+)' in mh, (noHelp, noHelpC, hl, noWalletOnMoney, mh))
        W = "(() => { const t = document.querySelector('[data-testid=cnp-pos-table]'); return [document.documentElement.scrollWidth, t ? t.getBoundingClientRect().width : -1]; })()"
        w0 = pg.evaluate(W)
        T(pg, 'cnp-pos-row-MONEY:ma_bank').click(); pg.wait_for_selector('[data-testid=cnp-dim-entries]'); wait_idle(pg)
        w1 = pg.evaluate(W)
        box = pg.evaluate("(() => { const b = document.querySelector('[data-testid^=cnp-pos-drill-box-]'); const w = document.querySelector('[data-testid=cnp-pos-table-wrap]'); const s = document.querySelector('[data-testid=cnp-dim-entries]').parentElement; return [b ? b.getBoundingClientRect().width : -1, w ? w.clientWidth : -1, s.scrollWidth, s.clientWidth]; })()")
        check('FB3355 b: at 390 px (English) opening the Bank A drill-down does not widen the page or the positions table (same widths as before opening); the drill-down is no wider than the visible table area and its entry table scrolls inside it',
              cssOk and w1 == w0 and 0 < box[0] <= box[1] and box[2] > box[3], (cssOk, w0, w1, box))
        check('FB3355 c: no page error at 390 px', not errs, errs)
        ctx.close()
        ctx, pg, errs = new_page(b, 'ar')
        pick(pg, 'WALLET'); hla = T(pg, 'cnp-dim-wallet-help').inner_text() if T(pg, 'cnp-dim-wallet-help').count() else ''
        check('FB3355 d: Arabic help line on the Wallets view: "استخدام أموال المحفظة ... لا يحرك نقدية، فهو ليس حركة مال ولا يظهر له رقم في التكلفة والربح ..."',
              hla.startswith('استخدام أموال المحفظة') and 'ليس حركة مال' in hla, hla)
        ctx.close()
        b.close()
finally:
    srv.terminate(); srv.wait()
f = [r for r in results if not r[1]]
print('TOTAL %d PASS %d FAIL %d' % (len(results), len(results) - len(f), len(f)))
sys.exit(1 if f else 0)
