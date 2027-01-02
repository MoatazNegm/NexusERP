# FB4600 (ERP-CARD-SUPPAP-OUTSRC, money display; user ruling 2026-12-14 'an outsourcing part with no supplier is a cost, never a supplier
# payable'): the real Finance Operations screen (FinanceModule bundled from APP_DIR/scripts/fb3650 with esbuild) in headless Chromium on
# ONE private test server (made-up data seed.mjs variant s; section B adds seedB.mjs older data). Every /api call of the page goes to the
# private server. Prints PASS/FAIL lines only (C_DEBUG=1 also prints the figures read).
# SECTION C (ERP-CARD-SUPPAP-OWNSTOCK): FB4605 own-stock only orders, FB4606 own stock + supplier part on one order, FB4607 partly
#   reserved stock rows, FB4608 every card = its /api/v1/ap row and KPI 4,970.40, FB4609 Arabic / own-stock texts.
# SECTION A: FB4600 normal (ORD-X1, ORD-X2), FB4602 negative (ORD-X5, X6, X7 still payable), FB4603 regression (ORD-B1, Ledger, summary
#   Variance, KPI, supplier_ap filter), FB4604 Arabic texts.  SECTION B: FB4601 edge (partly paid: older supplier money on ORD-X1, and a
#   partial supplier payment on ORD-X4's supplier part).
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']; SEC = os.environ.get('SECTION', 'A')
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
DBG = bool(os.environ.get('C_DEBUG'))
H = os.path.join(APP, 'scripts', 'fb3650')
sys.path.insert(0, os.path.join(APP, 'scripts'))
from side_menu import unfold  # t272: the balance sheet, the project wallets and the rows start folded
def check(sid, name, cond, info=''):
    print(('PASS ' if cond else 'FAIL ') + sid + ' ' + name + (' :: ' + json.dumps(info, default=str, ensure_ascii=False)[:3000]), flush=True)
def call(method, path, body=None, user='adm1'):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, method=method, data=data, headers={'x-user': user, 'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'null')
        except Exception: return e.code, None
r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entry.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundleC.js'),
                    '--loader:.tsx=tsx', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL FB4600 bundle of the Finance screen :: ' + r.stderr[-300:]); sys.exit(1)
PAGE = open(os.path.join(H, 'page.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundleC.js'), 'rb').read()
num = lambda s: None if s is None else float(s.replace(',', ''))
def route(rt):
    u = rt.request.url; rest = u.split('//', 1)[1]; path = rest.split('/', 1)[1] if '/' in rest else ''
    if path.startswith('api/') or path.startswith('uploads/'):
        hd = {k: v for k, v in rt.request.headers.items() if k.lower() in ('content-type', 'x-user', 'x-sandbox-owner')}
        req = urllib.request.Request(BASE + '/' + path, method=rt.request.method, data=rt.request.post_data_buffer, headers=hd)
        try:
            with urllib.request.urlopen(req) as res: rt.fulfill(status=res.status, body=res.read(), headers={'content-type': res.headers.get('content-type', 'application/json')})
        except urllib.error.HTTPError as e: rt.fulfill(status=e.code, body=e.read(), headers={'content-type': 'application/json'})
    elif path.startswith('bundle.js'): rt.fulfill(status=200, body=BUNDLE, headers={'content-type': 'text/javascript'})
    elif path == '' or path.startswith('?'): rt.fulfill(status=200, body=PAGE, headers={'content-type': 'text/html'})
    else: rt.fulfill(status=404, body='')
IDS = ('ox1', 'ox2', 'ox4', 'ox5', 'ox6', 'ox7', 'ob1')
def tid_num(pg, tid):
    l = pg.locator('[data-testid="%s"]' % tid)
    if not l.count(): return None
    m = re.search(r':\s*([-\d,.]+)', l.first.inner_text()); return num(m.group(1)) if m else None
def read_ui(lang='en', filt=False, ledger=True, expand=None):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        c = b.new_context(viewport={'width': 1600, 'height': 1200})
        c.add_init_script("localStorage.setItem('nexus_user', JSON.stringify(%s)); localStorage.setItem('nexus_lang_finance', %s)"
                          % (json.dumps({'id': 'u3', 'username': 'fin1', 'name': 'fin1', 'roles': []}), json.dumps(lang)))
        c.route('**/*', route)
        pg = c.new_page(); pg.goto('http://harness.invalid/?m=fin'); pg.wait_for_timeout(3000); unfold(pg)
        t = pg.inner_text('body')
        res = {'lang': lang, 'cards': {}, 'cost': {}, 'balanced': {}, 'cardText': {}}
        for oid in IDS:
            res['cards'][oid] = tid_num(pg, 'card-supp-ap-' + oid); res['cost'][oid] = tid_num(pg, 'card-cost-nosupp-' + oid)
            l = pg.locator('[data-testid="card-supp-ap-%s"]' % oid)
            if l.count():
                row = l.first.locator('xpath=..').inner_text(); res['cardText'][oid] = row
                res['balanced'][oid] = ('Balanced' in row) or ('متوازن' in row)
        var = re.search(r'([\d,.]+) Variance', t); ok = re.search(r'(\d+)/(\d+) OK', t)
        res['variance'] = num(var.group(1)) if var else None; res['ok'] = (int(ok.group(1)), int(ok.group(2))) if ok else None
        if lang == 'en':
            m = re.search(r'Committed Supplier AP\n(.*?)\nFormula:([^\n]*)\n([\d,]+)\nOwed for Sourced Parts', t, re.S)
        else:
            m = re.search(r'مستحقات الموردين \(AP\)\n(.*?)\nالمعادلة:([^\n]*)\n([\d,]+)\nالتزامات للموردين', t, re.S)
        res['kpi'] = num(m.group(3)) if m else None; res['kpiDesc'] = m.group(1) if m else None; res['kpiFormula'] = m.group(2) if m else None
        if expand:
            i0 = pg.locator('[data-testid="card-supp-ap-%s"]' % expand)
            if i0.count():
                i0.first.click(); pg.wait_for_timeout(1500)
                e = pg.locator('[data-testid="eq-cost-nosupp-%s"]' % expand)
                res['eqCost'] = num(re.search(r':\s*([-\d,.]+)', e.first.inner_text()).group(1)) if e.count() else None
                tb = pg.inner_text('body'); em = re.search(r'Equation: Assets \(([-\d,.]+)\)[^\n]*?\(([-\d,.]+)\)', tb)
                res['eq'] = (num(em.group(1)), num(em.group(2))) if em else None
                tl = re.search(r'Total Liabilities\s*\n?\s*([-\d,.]+)', tb); res['totLiab'] = num(tl.group(1)) if tl else None
        if filt:
            k = pg.get_by_text('Committed Supplier AP', exact=True)
            if k.count():
                k.first.click(); pg.wait_for_timeout(1500)
                res['filtered'] = sorted(oid for oid in IDS if pg.locator('[data-testid="card-supp-ap-%s"]' % oid).count())
        if ledger and lang == 'en':
            pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(2500); unfold(pg)
            t2 = pg.inner_text('body')
            i = t2.find('Supplier Accounts Payable (AP)'); seg = t2[i:i + 400] if i >= 0 else ''
            apm = re.search(r'([-\d,]+\.\d\d)\s*L\.E\.', seg)
            l = pg.locator('[data-testid="ledger-costs-no-payable"]')
            cm = re.search(r'([-\d,.]+)\s*L\.E\.', l.first.inner_text()) if l.count() else None
            eb = re.search(r'Equation Balanced \(([-\d,.]+) L\.E\.\)', t2)
            res['apCard'] = num(apm.group(1)) if apm else None; res['cnp'] = num(cm.group(1)) if cm else None
            res['ledgerBalanced'] = num(eb.group(1)) if eb else None
        b.close()
        return res
def ap_rows():
    s, ap = call('GET', '/api/v1/ap', None, 'fin1')
    rows = {x.get('orderId'): x.get('payable') for x in ((ap or {}).get('byOrder') or [])}
    return (ap or {}).get('total'), rows
ok_all = lambda u: u['variance'] == 0 and u['ok'] is not None and u['ok'][0] == u['ok'][1]
if SEC == 'A':
    tot, rows = ap_rows()
    u = read_ui('en', filt=False, ledger=True, expand='ox1')
    if DBG: print('DEBUG A en', json.dumps(u, ensure_ascii=False)[:2500], 'ap', tot, rows)
    check('FB4600', 'A normal: ORD-X1 (outsourcing part x1 10,000 + 14% VAT, no supplier) card Supp. AP 0 and Cost w/o supplier 11,400, Balanced; '
          'ORD-X2 (older data, no noRfpNeeded flag) Supp. AP 0, Cost w/o supplier 2,280, Balanced; neither has an /api/v1/ap row; the expanded '
          'ORD-X1 equation lists Costs without a supplier payable 11,400 and Assets = Liabilities + Profit (before the fix: Supp. AP 11,400 / 2,280)',
          u['cards'].get('ox1') == 0 and u['cost'].get('ox1') == 11400 and u['balanced'].get('ox1') is True and u['cards'].get('ox2') == 0
          and u['cost'].get('ox2') == 2280 and u['balanced'].get('ox2') is True and 'ox1' not in rows and 'ox2' not in rows
          and u.get('eqCost') == 11400 and u.get('eq') is not None and abs(u['eq'][0] - u['eq'][1]) < 0.05,
          {k: u.get(k) for k in ('cards', 'cost', 'balanced', 'eqCost', 'eq', 'totLiab')} | {'apRows': rows})
    check('FB4602', 'A negative: real debts stay supplier payables: ORD-X5 (PO-X5-1, no supplier, no outsourcing mark: data fault) 342, ORD-X6 '
          '(deleted supplier Zeta Old) 228, ORD-X7 (outsourcing line bought on an RFP from Gamma Tools) 1,140, each = its /api/v1/ap row, no '
          'Cost w/o supplier text, Balanced; ORD-X4 mixed: Supp. AP 228 = its AP row (supplier part x4b only), Cost w/o supplier 5,700 (part x4a)',
          u['cards'].get('ox5') == 342 and rows.get('ox5') == 342 and u['cards'].get('ox6') == 228 and rows.get('ox6') == 228
          and u['cards'].get('ox7') == 1140 and rows.get('ox7') == 1140 and all(u['cost'].get(k) is None for k in ('ox5', 'ox6', 'ox7', 'ob1'))
          and all(u['balanced'].get(k) is True for k in ('ox4', 'ox5', 'ox6', 'ox7')) and u['cards'].get('ox4') == 228 and rows.get('ox4') == 228
          and u['cost'].get('ox4') == 5700, {k: u.get(k) for k in ('cards', 'cost', 'balanced')} | {'apRows': rows})
    uf = read_ui('en', filt=True, ledger=False)
    if DBG: print('DEBUG A filter', json.dumps(uf, ensure_ascii=False)[:1500])
    check('FB4603', 'A regression: ORD-B1 card Supp. AP 1,140 Balanced; Ledger Supplier Accounts Payable 11,582.40 = /api/v1/ap and Costs without a '
          'supplier payable 20,964.60, Equation Balanced; orders summary 0.00 Variance, every order OK; Committed Supplier AP 4,970 (4,970.40: 25,935 '
          'before the fixes less the supplier-less outsourcing gross 11,400 + 2,280 + 5,700 and the own-stock gross 1,584.60), formula names supplier parts; its filter lists ORD-X4..X7 and ORD-B1, '
          'not ORD-X1 / ORD-X2',
          u['cards'].get('ob1') == 1140 and u['balanced'].get('ob1') is True and u.get('apCard') == 11582.4 and tot == 11582.4 and u.get('cnp') == 20964.6
          and u.get('ledgerBalanced') is not None and ok_all(u) and u['kpi'] == 4970 and 'Supplier Parts' in (u['kpiFormula'] or '')
          and uf.get('filtered') is not None and 'ox1' not in uf['filtered'] and 'ox2' not in uf['filtered']
          and all(k in uf['filtered'] for k in ('ox4', 'ox5', 'ox6', 'ox7', 'ob1')),
          {k: u.get(k) for k in ('apCard', 'cnp', 'ledgerBalanced', 'variance', 'ok', 'kpi', 'kpiFormula')} | {'ap': tot, 'filtered': uf.get('filtered'), 'b1': (u['cards'].get('ob1'), u['balanced'].get('ob1'))})
    ua = read_ui('ar', filt=False, ledger=False)
    if DBG: print('DEBUG A ar', json.dumps(ua, ensure_ascii=False)[:2500])
    x1 = ua['cardText'].get('ox1') or ''
    check('FB4604', 'A Arabic: ORD-X1 card reads "دائنو الموردين: 0" and "تكلفة بلا مورد: 11,400" with "متوازن"; the Committed Supplier AP card '
          '(مستحقات الموردين (AP)) reads 4,970, its description no longer names services (والخدمات المنفذة) and says outsourcing parts with no '
          'supplier are a cost (أجزاء التعهيد بلا مورد تكلفة); the English description no longer says "outsourced services"',
          ua['cards'].get('ox1') == 0 and 'دائنو الموردين' in x1 and 'تكلفة بلا مورد' in x1 and ua['cost'].get('ox1') == 11400 and ua['balanced'].get('ox1') is True
          and ua['kpi'] == 4970 and ua['kpiDesc'] is not None and 'والخدمات المنفذة' not in ua['kpiDesc'] and 'أجزاء التعهيد بلا مورد تكلفة' in ua['kpiDesc']
          and u['kpiDesc'] is not None and 'outsourced services' not in u['kpiDesc'] and 'no supplier are a cost' in u['kpiDesc'],
          {'x1': x1, 'kpi': ua['kpi'], 'desc': ua['kpiDesc'], 'en': u['kpiDesc']})
elif SEC == 'B':
    st = call('POST', '/api/v1/supplierPayments', {'supplierId': 'supb', 'amount': 100, 'moneyAccount': 'ma_bank', 'date': '2026-12-13', 'poNumber': 'PO-X4-1'}, 'fin1')[0]
    tot, rows = ap_rows()
    u = read_ui('en', filt=False, ledger=False, expand='ox1')
    if DBG: print('DEBUG B', st, json.dumps(u, ensure_ascii=False)[:2500], 'ap', tot, rows)
    check('FB4601', 'B edge (partly paid): ORD-X1 carries 4,000 of older Beta Metals money on its supplier-less part (made-up data stored before '
          'the ruling): card Supp. AP 0, Cost w/o supplier 7,400 (11,400 - 4,000), Balanced, the expanded equation lists 7,400 and balances; a '
          'partial payment of 100 on PO-X4-1 (200): ORD-X4 Supp. AP 128 = its /api/v1/ap row, Cost w/o supplier 5,700, Balanced; summary 0.00 Variance',
          st in (200, 201) and u['cards'].get('ox1') == 0 and u['cost'].get('ox1') == 7400 and u['balanced'].get('ox1') is True and u.get('eqCost') == 7400
          and u.get('eq') is not None and abs(u['eq'][0] - u['eq'][1]) < 0.05 and u['cards'].get('ox4') == 128 and rows.get('ox4') == 128
          and u['cost'].get('ox4') == 5700 and u['balanced'].get('ox4') is True and ok_all(u),
          {'st': st} | {k: u.get(k) for k in ('cards', 'cost', 'balanced', 'eqCost', 'eq', 'variance', 'ok')} | {'apRows': rows})

elif SEC == 'C':
    # ERP-CARD-SUPPAP-OWNSTOCK: own-stock parts (source STOCK RESERVED, or CONSUMED with no PO; no supplier, no PO number) are a cost, never a
    # supplier payable: every order card's Supp. AP equals its /api/v1/ap row (0 where none) and their gross shows as 'Cost w/o supplier'.
    tot, rows = ap_rows()
    def read_all(lang='en', expand=None, filt=False, ledger=False):
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            c = b.new_context(viewport={'width': 1600, 'height': 1200})
            c.add_init_script("localStorage.setItem('nexus_user', JSON.stringify(%s)); localStorage.setItem('nexus_lang_finance', %s)"
                              % (json.dumps({'id': 'u3', 'username': 'fin1', 'name': 'fin1', 'roles': []}), json.dumps(lang)))
            c.route('**/*', route)
            pg = c.new_page(); pg.goto('http://harness.invalid/?m=fin'); pg.wait_for_timeout(3000); unfold(pg)
            t = pg.inner_text('body')
            r = {'cards': {}, 'cost': {}, 'balanced': {}, 'text': {}, 'title': {}}
            for el in pg.locator('[data-testid^="card-supp-ap-"]').all():
                oid = el.get_attribute('data-testid')[len('card-supp-ap-'):]; mm = re.search(r':\s*([-\d,.]+)', el.inner_text())
                r['cards'][oid] = num(mm.group(1)) if mm else None
                row = el.locator('xpath=..').inner_text(); r['text'][oid] = row; r['balanced'][oid] = ('Balanced' in row) or ('متوازن' in row)
            for el in pg.locator('[data-testid^="card-cost-nosupp-"]').all():
                oid = el.get_attribute('data-testid')[len('card-cost-nosupp-'):]; mm = re.search(r':\s*([-\d,.]+)', el.inner_text())
                r['cost'][oid] = num(mm.group(1)) if mm else None; r['title'][oid] = el.get_attribute('title') or ''
            var = re.search(r'([\d,.]+) Variance', t); ok = re.search(r'(\d+)/(\d+) OK', t)
            r['variance'] = num(var.group(1)) if var else None; r['ok'] = (int(ok.group(1)), int(ok.group(2))) if ok else None
            if lang == 'en': m = re.search(r'Committed Supplier AP\n(.*?)\nFormula:([^\n]*)\n([\d,]+)\nOwed for Sourced Parts', t, re.S)
            else: m = re.search(r'مستحقات الموردين \(AP\)\n(.*?)\nالمعادلة:([^\n]*)\n([\d,]+)\nالتزامات للموردين', t, re.S)
            r['kpi'] = num(m.group(3)) if m else None; r['kpiDesc'] = m.group(1) if m else None
            if expand:
                r['eqCost'] = {}; r['eq'] = {}
                for oid in expand:
                    i0 = pg.locator('[data-testid="card-supp-ap-%s"]' % oid)
                    if not i0.count(): continue
                    i0.first.click(); pg.wait_for_timeout(1500)
                    e = pg.locator('[data-testid="eq-cost-nosupp-%s"]' % oid)
                    r['eqCost'][oid] = num(re.search(r':\s*([-\d,.]+)', e.first.inner_text()).group(1)) if e.count() else None
                    tb = pg.inner_text('body'); em = re.search(r'Equation: Assets \(([-\d,.]+)\)[^\n]*?\(([-\d,.]+)\)', tb)
                    r['eq'][oid] = (num(em.group(1)), num(em.group(2))) if em else None
                    i0.first.click(); pg.wait_for_timeout(1000)
            if filt:
                k = pg.get_by_text('Committed Supplier AP', exact=True)
                if k.count():
                    k.first.click(); pg.wait_for_timeout(1500)
                    r['filtered'] = sorted(el.get_attribute('data-testid')[len('card-supp-ap-'):] for el in pg.locator('[data-testid^="card-supp-ap-"]').all())
            if ledger:
                pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(2500); unfold(pg)
                t2 = pg.inner_text('body')
                i = t2.find('Supplier Accounts Payable (AP)'); seg = t2[i:i + 400] if i >= 0 else ''
                apm = re.search(r'([-\d,]+\.\d\d)\s*L\.E\.', seg)
                l = pg.locator('[data-testid="ledger-costs-no-payable"]')
                cm = re.search(r'([-\d,.]+)\s*L\.E\.', l.first.inner_text()) if l.count() else None
                eb = re.search(r'Equation Balanced \(([-\d,.]+) L\.E\.\)', t2)
                r['apCard'] = num(apm.group(1)) if apm else None; r['cnp'] = num(cm.group(1)) if cm else None
                r['ledgerBalanced'] = num(eb.group(1)) if eb else None
            b.close()
            return r
    u = read_all('en', expand=('ob4', 'oa1'))
    if DBG: print('DEBUG C en', json.dumps({k: u.get(k) for k in ('cards', 'cost', 'eqCost', 'eq', 'kpi', 'variance', 'ok')}, ensure_ascii=False)[:3000], 'ap', tot, rows)
    def own(oid, cost):  # an order whose only parts are own stock: card 0, cost shown, Balanced, no /api/v1/ap row
        return u['cards'].get(oid) == 0 and u['cost'].get(oid) == cost and u['balanced'].get(oid) is True and (rows.get(oid) or 0) == 0
    pick = lambda ids: {i: (u['cards'].get(i), u['cost'].get(i), u['balanced'].get(i), rows.get(i)) for i in ids}
    check('FB4605', 'C normal: own-stock only orders: ORD-A9 (a9_stk 1 x 100 RESERVED) Supp. AP 0, Cost w/o supplier 114; ORD-B4 (b4 4 x 50) 0 / 228; '
          'ORD-J2 (j2_stk 3 x 60) 0 / 205.2; ORD-H3 (h3_stk used whole, CONSUMED, no PO) 0 / 114; all Balanced, none has an /api/v1/ap row; the '
          'expanded ORD-B4 equation lists Costs without a supplier payable 228 and balances (before the fix: Supp. AP 114 / 228 / 205.2 / 114)',
          own('oa9', 114) and own('ob4', 228) and own('oj2', 205.2) and own('oh3', 114) and (u.get('eqCost') or {}).get('ob4') == 228
          and (u.get('eq') or {}).get('ob4') is not None and abs(u['eq']['ob4'][0] - u['eq']['ob4'][1]) < 0.05,
          pick(('oa9', 'ob4', 'oj2', 'oh3')) | {'eqCost': (u.get('eqCost') or {}).get('ob4'), 'eq': (u.get('eq') or {}).get('ob4')})
    check('FB4606', 'C mixed: ORD-A1 carries a bought part a_buy (2 x 100 of Alpha Parts on PO-A1-1, 228) and an own-stock part a_stk (1 x 100, 114): '
          'card Supp. AP 228 = its /api/v1/ap row, Cost w/o supplier 114, Balanced; the expanded equation lists 114 and balances (before: 342)',
          u['cards'].get('oa1') == 228 and rows.get('oa1') == 228 and u['cost'].get('oa1') == 114 and u['balanced'].get('oa1') is True
          and (u.get('eqCost') or {}).get('oa1') == 114 and (u.get('eq') or {}).get('oa1') is not None and abs(u['eq']['oa1'][0] - u['eq']['oa1'][1]) < 0.05,
          pick(('oa1',)) | {'eqCost': (u.get('eqCost') or {}).get('oa1'), 'eq': (u.get('eq') or {}).get('oa1')})
    bought = lambda oid, v: u['cards'].get(oid) == v and rows.get(oid) == v and u['cost'].get(oid) is None and u['balanced'].get(oid) is True
    check('FB4607', 'C partly reserved stock rows: ORD-H1 (6 of 10 on inH) 0 / 342, ORD-H2 (4 of 10) 0 / 228, ORD-M1 / ORD-M2 (3 of 5 on inM) 0 / 45.6 and '
          '0 / 22.8, ORD-T1 / ORD-T2 (4 of 6 on inT) 0 / 45.6 each; rows shared with a bought part: ORD-J3 68.4, ORD-R1 45.6, ORD-U1 34.2 = their '
          'AP rows with no Cost w/o supplier, their own-stock neighbours ORD-J4 0 / 34.2, ORD-R2 0 / 22.8, ORD-U2 0 / 22.8; all Balanced',
          own('oh1', 342) and own('oh2', 228) and own('om1', 45.6) and own('om2', 22.8) and own('ot1', 45.6) and own('ot2', 45.6)
          and bought('oj3', 68.4) and bought('or1', 45.6) and bought('ou1', 34.2) and own('oj4', 34.2) and own('or2', 22.8) and own('ou2', 22.8),
          pick(('oh1', 'oh2', 'om1', 'om2', 'ot1', 'ot2', 'oj3', 'oj4', 'or1', 'or2', 'ou1', 'ou2')))
    uf = read_all('en', filt=True, ledger=True)
    diff = {k: (v, rows.get(k, 0)) for k, v in u['cards'].items() if v is None or abs(v - (rows.get(k) or 0)) > 0.005}
    csum = round(sum(v or 0 for v in u['cards'].values()), 2)
    pos = sorted(k for k, v in u['cards'].items() if (v or 0) > 0.001)
    stockonly = ('oa9', 'ob4', 'oh1', 'oh2', 'oh3', 'oj2', 'oj4', 'om1', 'om2', 'or2', 'ot1', 'ot2', 'ou2')
    check('FB4608', 'C regression: every order card Supp. AP = its /api/v1/ap row (0 where none; 72 cards), the cards sum 4,970.40 and Committed '
          'Supplier AP reads 4,970; its filter lists exactly the orders with a Supp. AP above 0 (none of the 13 own-stock-only orders); orders summary '
          '0.00 Variance, every order OK; Ledger Supplier AP 11,582.40 = /api/v1/ap total, Costs without a supplier payable 20,964.60, Equation Balanced',
          len(u['cards']) == 72 and not diff and csum == 4970.4 and u['kpi'] == 4970 and uf.get('filtered') == pos and not any(k in pos for k in stockonly)
          and ok_all(u) and uf.get('apCard') == 11582.4 and tot == 11582.4 and uf.get('cnp') == 20964.6 and uf.get('ledgerBalanced') is not None,
          {'n': len(u['cards']), 'diff': diff, 'sum': csum, 'kpi': u['kpi'], 'filtered': uf.get('filtered'), 'pos': pos, 'variance': u['variance'], 'ok': u['ok'],
           'apCard': uf.get('apCard'), 'ap': tot, 'cnp': uf.get('cnp'), 'eb': uf.get('ledgerBalanced')})
    ua = read_all('ar')
    if DBG: print('DEBUG C ar', json.dumps({k: ua.get(k) for k in ('kpi', 'kpiDesc')}, ensure_ascii=False)[:1500], ua['text'].get('oa9'), ua['title'].get('oa9'))
    a9 = ua['text'].get('oa9') or ''
    check('FB4609', 'C Arabic and texts: ORD-A9 card reads "دائنو الموردين: 0", "تكلفة بلا مورد: 114", "متوازن" and its hint names own stock '
          '(مخزون الشركة); ORD-A1 "دائنو الموردين: 228"; the AP card reads 4,970 and its Arabic description says own-stock parts are a cost '
          '(أجزاء مخزون الشركة); the English hint and description name parts from own stock',
          ua['cards'].get('oa9') == 0 and 'دائنو الموردين' in a9 and 'تكلفة بلا مورد' in a9 and ua['cost'].get('oa9') == 114 and ua['balanced'].get('oa9') is True
          and 'مخزون الشركة' in ua['title'].get('oa9', '') and ua['cards'].get('oa1') == 228 and ua['kpi'] == 4970
          and 'أجزاء مخزون الشركة' in (ua['kpiDesc'] or '') and 'own stock' in u['title'].get('oa9', '') and 'Parts from own stock' in (u['kpiDesc'] or ''),
          {'a9': a9, 'titleAr': ua['title'].get('oa9'), 'titleEn': u['title'].get('oa9'), 'kpi': ua['kpi'], 'descAr': ua['kpiDesc'], 'descEn': u['kpiDesc']})
