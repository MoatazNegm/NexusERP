# FB3650 screen checks (sections A, B, B2): the real Finance Operations module (Ledger, Tax Clearances, Suppliers AP & Reporting tabs) in headless Chromium against ONE
# private test server (made-up data, scripts/fb3650/seed.mjs). Started by launch.sh (BASE, OUT_DIR, APP_DIR, SECTION, NODE, CHROME).
# The harness page (entry.tsx, page.html) is bundled from the throwaway copy; every /api and /uploads call of the page is passed to
# BASE, any other address is refused. One PASS / FAIL line per check (step id first).
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']
SEC = (os.environ.get('SECTION') or 'all').upper()
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
H = os.path.join(APP, 'scripts', 'fb3650')
sys.path.insert(0, os.path.join(APP, 'scripts'))
from side_menu import unfold  # t272: the balance sheet, the project wallets and the rows start folded
def want(s): return SEC == 'ALL' or s in SEC.split(',')
results = []
ASSETS = '58,700.00'  # total assets of the Ledger tab: 70,200.00 up to round 1 of v1.0001332; round 2 (M2) takes the 11,500 net cost of the
# parts not bought out of WIP (13,300 -> 1,800), so 58,700.00 (the equation stays balanced)
def check(sid, name, cond, info=''):
    results.append((sid, bool(cond))); print(('PASS ' if cond else 'FAIL ') + sid + ' ' + name + ((' :: ' + str(info)[:500]) if not cond else ''), flush=True)
def api(path, user='fin1'):
    req = urllib.request.Request(BASE + path, headers={'x-user': user})
    with urllib.request.urlopen(req) as r: return json.loads(r.read() or b'null')

r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entry.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundle.js'),
                    '--loader:.tsx=tsx', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL bundle :: ' + r.stderr[-400:]); print('UI 0 of 1 checks passed'); sys.exit(1)
PAGE = open(os.path.join(H, 'page.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundle.js'), 'rb').read()

def session(mode, user, fn):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        c = b.new_context(viewport={'width': 1400, 'height': 1000})
        c.add_init_script("localStorage.setItem('nexus_user', JSON.stringify(%s))" % json.dumps({'id': 'u_' + user, 'username': user, 'name': user, 'roles': []}))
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
        c.route('**/*', route)
        pg = c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        pg.goto('http://harness.invalid/?m=' + mode); pg.wait_for_timeout(2500)
        try: fn(pg)
        finally:
            if errs: print('page errors: ' + ' | '.join(errs[:3]))
            b.close()

def num(s):
    try: return float(str(s).replace(',', '').replace('+', '').strip())
    except Exception: return None

if want('A'):
    def a_flow(pg):
        pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(2500); unfold(pg)
        t = pg.inner_text('body')
        m = re.search(r'Net Tax Liability \(VAT 14%\)\s*Output VAT billed to customers \(([\d,.]+)\) - Deductible Input VAT \(([\d,.]+)\)\s*(-?[\d,.]+) L\.E\.', t)
        out_, in_, net_ = (num(m.group(1)), num(m.group(2)), num(m.group(3))) if m else (None, None, None)
        srv = api('/api/v1/finance/position')
        sv = next((a.get('balance') for a in srv.get('accounts', []) if a.get('key') == 'TAX_VAT'), None)
        check('FB3654', 'Finance > Ledger: Net Tax Liability 1,303.00 L.E. (Output VAT 2,100 - Deductible Input VAT 697 - tax paid 100), the same figure as the server TAX_VAT',
              (out_, in_, net_) == (2100, 697, 1303) and sv == 1303, [m.group(0)[-160:] if m else t[t.find('Net Tax'):t.find('Net Tax') + 200], sv])
        b = re.search(r'Equation Balanced \(([-\d,.]+) L\.E\.\)', t); v = re.search(r'Variance: ([\d.]+) L\.E\.', t)
        cb = re.search(r'Cash / Bank[^\n]*\n(?:[^\n]*\n)?\s*(-?[\d,.]+) L\.E\.', t)
        check('FB3655', 'Finance > Ledger stays balanced: "Equation Balanced (%s L.E.)" (WIP 1,800: parts not bought are no cost, round 2 M2), no Variance line' % ASSETS,
              bool(b) and b.group(1) == ASSETS and not v, [b.group(0) if b else None, v.group(0) if v else None])
        pg.locator('[data-testid="finance-tab-tax_clearances"]').first.click(); pg.wait_for_timeout(2500)
        rows = pg.evaluate("Array.from(document.querySelectorAll('tr')).map(tr => Array.from(tr.cells).map(td => td.innerText.trim()))")
        def iv(po):
            for r in rows:
                if any(po in c for c in r[:3]):
                    for i, c in enumerate(r):
                        if c.startswith('+') and i + 1 < len(r) and r[i + 1].startswith('-'): return (num(c), num(r[i + 1][1:]))
            return None
        v1, v2, v3, v4, v5 = iv('ORD-V1'), iv('ORD-V2'), iv('ORD-V3'), iv('ORD-V4'), iv('ORD-V5')
        check('FB3656', 'Tax Clearances, ORD-V2 (CX14 shape, both parts only AWARDED, no supplier PO): Input VAT 0.00 (before the fix 840.00)', v2 is not None and v2[1] == 0, v2)
        check('FB3657', 'Tax Clearances, ORD-V3 (one part CANCELLED 400 at 14 percent, one ORDERED 600 at 14 percent): Input VAT 84.00 (before the fix 140.00)', v3 is not None and v3[1] == 84, v3)
        check('FB3658', 'Tax Clearances, ORD-V4 (NEW 100, PENDING_OFFER 200, RFP_SENT 300, AWARDED 1,000, STOCK 500, RECEIVED 700, all 14 percent): Input VAT 168.00 = STOCK 70 + RECEIVED 98 (before the fix 392.00)', v4 is not None and v4[1] == 168, v4)
        check('FB3659', 'Tax Clearances, bought-only and foreign-currency orders: ORD-V1 Output 1,400.00 / Input 305.00 (unchanged); ORD-V5 (USD, rate 50) Output 700.00 / Input 140.00 (AWARDED 2,000 part left out, the L.E. input VAT is not converted)',
              v1 == (1400, 305) and v5 == (700, 140), [v1, v5])
        # the detail of ORD-V4 lists only the parts whose input VAT is credited
        pg.locator('tr:has-text("ORD-V4") button[title="View tax audit details"]').first.click(); pg.wait_for_timeout(1200)
        t2 = pg.inner_text('body'); a = t2.find('Sourced Input VAT Credit'); seg = t2[a:a + 600] if a >= 0 else ''
        parts = re.findall(r'part (cv4[a-z])', seg)
        check('FB3660', 'Tax Clearances, ORD-V4 detail "Sourced Input VAT Credit" lists only the credited parts (part cv4s -70.00 at 14 percent, part cv4r -98.00 at 14 percent), not the NEW, PENDING_OFFER, RFP_SENT or AWARDED parts',
              sorted(parts) == ['cv4r', 'cv4s'] and '-70.00' in seg and '-98.00' in seg, [parts, seg[:300]])
    session('fin', 'fin1', a_flow)

def money(s):
    m = re.search(r'-?[\d,]+(?:\.\d+)?', str(s or '').replace('+', ''))
    return num(m.group(0)) if m else None

def ap_rows(pg):
    pg.locator('[data-testid="finance-tab-supplier_reporting"]').first.click(); pg.wait_for_timeout(2000)
    pg.locator('button:has-text("Supplier Accounts & Ledgers")').first.click(); pg.wait_for_timeout(1500)
    t = pg.inner_text('body')
    card = re.search(r'Open AP Balance \(Due\)\s*([\d,.]+)', t, re.I)
    rows = pg.evaluate("""() => { const tb = Array.from(document.querySelectorAll('table')).find(x => /Supplier Name & Contact/i.test(x.innerText));
        return tb ? Array.from(tb.querySelectorAll('tbody tr')).map(tr => Array.from(tr.cells).map(td => td.innerText.trim())) : null; }""")
    out = {}
    for r in rows or []:
        if len(r) < 9: continue
        out[r[0].split('\n')[0].strip()] = {'comps': num(r[1]), 'committed': money(r[2]), 'delivered': money(r[3]), 'paid': money(r[4]),
                                            'fulfilled': money(r[5]), 'total': money(r[6]), 'vat': money(r[7]), 'status': r[8].strip().lower()}
    return out, (num(card.group(1)) if card else None)

def ledger_figs(pg):
    pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(2500); unfold(pg)
    t = pg.inner_text('body')
    def after(label):
        i = t.find(label)
        if i < 0: return None
        m = re.search(r'(-?[\d,]+\.\d\d) L\.E\.', t[i:i + 600]); return num(m.group(1)) if m else None
    def tid(x):
        l = pg.locator('[data-testid="%s"]' % x)
        if l.count() == 0: return 0.0  # a ledger line with a zero value is not shown
        m = re.findall(r'(-?[\d,]+\.\d\d) L\.E\.', l.first.inner_text().replace('+', '')); return num(m[-1]) if m else None
    pp = re.search(r'Pipeline Projected: (-?[\d,.]+) L\.E\.', t)
    b = re.search(r'Equation Balanced \(([-\d,.]+) L\.E\.\)', t); v = re.search(r'Variance: ([\d.]+) L\.E\.', t)
    nt = re.search(r'Net Tax Liability \(VAT 14%\)[\s\S]{0,200}?(-?[\d,]+\.\d\d) L\.E\.', t)
    return {'wip': after('Work In Progress (WIP Inventory)'), 'realized': tid('ledger-realized-profit'), 'projected': num(pp.group(1)) if pp else None,
            'nopay': tid('ledger-costs-no-payable'), 'kept': tid('ledger-kept-po-cost'), 'balanced': b.group(1) if b else None,
            'variance': v.group(0) if v else None, 'ar': tid('ledger-ar'), 'cash': after('Cash in Bank / Liquid Funds'), 'nettax': num(nt.group(1)) if nt else None}

def row_is(r, comps, committed, delivered, total, vat, status):
    return r is not None and (r['comps'], r['committed'], r['delivered'], r['total'], r['vat']) == (comps, committed, delivered, total, vat) and r['status'] == status

if want('B'):
    # section B, section A data (scripts/fb3650/seed.mjs): M1 supplier AP master table and M2 Ledger cost lines
    st = {}
    def b_fin(pg):
        st['ap'], st['card'] = ap_rows(pg); st['lg'] = ledger_figs(pg)
    def b_mgr(pg):
        st['ap_m'], _ = ap_rows(pg); st['lg_m'] = ledger_figs(pg)
    session('fin', 'fin1', b_fin); session('fin', 'mgr1', b_mgr)
    ap, lg = st.get('ap') or {}, st.get('lg') or {}
    fv, zv, fp = ap.get('Full Vat Supplies'), ap.get('Zero Vat Supplies'), ap.get('Five Pct Supplies')
    check('FB3661', 'AP master table, Full Vat Supplies (bought parts on ORD-V1, V3, V4, V5; its AWARDED, CANCELLED, NEW / PENDING_OFFER / RFP_SENT, STOCK and REJECTED-order parts left out): Components 4, Committed POs 4,902.00, Delivered 798.00, Total Open AP 4,902.00, Input VAT 602.00, Payment Due = /api/v1/ap bySupplier (before the fix 18,012.00 / 2,212.00)',
          row_is(fv, 4, 4902, 798, 4902, 602, 'payment due'), fv)
    check('FB3662', 'AP master table, Zero Vat Supplies (its only part is AWARDED on ORD-V2, no supplier PO): Components 0, Committed 0.00, Total Open AP 0.00, Input VAT 0.00, No Orders (before the fix 3,500.00 In Production)',
          row_is(zv, 0, 0, 0, 0, 0, 'no orders'), zv)
    check('FB3663', 'AP master table, Five Pct Supplies (one RECEIVED part 1 x 500 at 5 percent, unchanged): Components 1, Committed 525.00, Delivered 525.00, Fulfilled AP 525.00, Total Open AP 525.00, Input VAT 25.00, Payment Due',
          row_is(fp, 1, 525, 525, 525, 25, 'payment due') and fp['fulfilled'] == 525, fp)
    apm = st.get('ap_m') or {}
    check('FB3667', 'role variant: as mgr1 (management) the AP master table shows the same rows as fin1 (Full Vat Supplies 4,902.00 / 602.00, Zero Vat Supplies 0.00 No Orders, Five Pct Supplies 525.00)',
          bool(apm) and all(apm.get(k) == ap.get(k) for k in ('Full Vat Supplies', 'Zero Vat Supplies', 'Five Pct Supplies')) and row_is(apm.get('Full Vat Supplies'), 4, 4902, 798, 4902, 602, 'payment due'),
          {k: apm.get(k) for k in ('Full Vat Supplies', 'Zero Vat Supplies')})
    apt = api('/api/v1/ap').get('total')
    rsum = round(sum((r['total'] or 0) for r in ap.values()), 2)
    check('FB3668', 'neighbour: the Total Open AP column adds up to 5,427.00 = the "Open AP Balance (Due)" card of the same tab = /api/v1/ap total (both unchanged)',
          rsum == 5427 and st.get('card') == 5427 and apt == 5427, [rsum, st.get('card'), apt])
    check('FB3669', 'Finance > Ledger, Work In Progress (WIP Inventory) 1,800.00 = bought parts of the open orders only (ORD-V3 ORDERED 600 + ORD-V4 STOCK 500 + RECEIVED 700; ORD-V2 AWARDED, the CANCELLED part and the NEW / PENDING_OFFER / RFP_SENT / AWARDED parts are no cost) (before the fix 13,300.00)',
          lg.get('wip') == 1800, lg)
    rep = api('/api/v1/reports/orders').get('grossProfit')
    check('FB3670', 'Finance > Ledger, Company Realized Profit +11,500.00 = Profitability (GET /api/v1/reports/orders grossProfit 11,500): ORD-V1 10,000 - 2,500 + ORD-V5 5,000 - 1,000 (its AWARDED 2,000 part is no cost) (before the fix 9,500.00)',
          lg.get('realized') == 11500 and rep == 11500, [lg.get('realized'), rep])
    check('FB3671', 'Finance > Ledger, "Pipeline Projected: 44,700 L.E." = revenue 50,000 - bought cost 5,300 over all orders but the REJECTED one (before the fix 31,200 = 50,000 - 18,800)',
          lg.get('projected') == 44700, lg.get('projected'))
    check('FB3672', 'Finance > Ledger, "Costs without a supplier payable" 570.00 = the STOCK part of ORD-V4 (500 + its 70 input VAT): a part not bought is no cost, so it no longer sits here (before the fix 14,070.00)',
          lg.get('nopay') == 570, lg.get('nopay'))
    lm = st.get('lg_m') or {}
    check('FB3673', 'role variant: as mgr1 (management) the Ledger tab shows the same WIP 1,800.00, Realized +11,500.00, Pipeline Projected 44,700 and "Equation Balanced (58,700.00 L.E.)"',
          (lm.get('wip'), lm.get('realized'), lm.get('projected'), lm.get('balanced'), lm.get('variance')) == (1800, 11500, 44700, '58,700.00', None), lm)
    ar = api('/api/v1/ar').get('total')
    check('FB3675', 'neighbours unchanged on the Ledger tab: Net Tax Liability 1,303.00 (round 1), Customer Accounts Receivable 57,000.00 = /api/v1/ar total, Cash in Bank -100.00, "Equation Balanced (58,700.00 L.E.)" with no Variance line',
          (lg.get('nettax'), lg.get('ar'), lg.get('cash'), lg.get('balanced'), lg.get('variance')) == (1303, 57000, -100, '58,700.00', None) and ar == 57000, [lg, ar])

if want('B2'):
    # section B, second data set (seed.mjs B): the section A data plus ORD-V7 (REJECTED), ORD-V8 (REJECTED, delivered PO kept) and ORD-V9
    # (open, CANCELLED + AWARDED parts only)
    st = {}
    def b2_fin(pg):
        st['ap'], st['card'] = ap_rows(pg); st['lg'] = ledger_figs(pg)
    session('fin', 'fin1', b2_fin)
    ap, lg = st.get('ap') or {}, st.get('lg') or {}
    rj, kp, cn = ap.get('Rejected Only Supplies'), ap.get('Kept Po Supplies'), ap.get('Cancelled Only Supplies')
    check('FB3664', 'AP master table, Rejected Only Supplies (its only part, ORDERED 1 x 800 at 14 on PO-V7-1, is on the cancelled (REJECTED) order ORD-V7, PO not kept): Committed 0.00, Total Open AP 0.00, Input VAT 0.00, No Orders (before the fix 912.00 In Production)',
          row_is(rj, 0, 0, 0, 0, 0, 'no orders'), rj)
    check('FB3665', 'AP master table, Kept Po Supplies (REJECTED order ORD-V8 whose cancel KEPT the delivered PO-V8-1, RECEIVED 1 x 1,000 at 14): still owed: Components 1, Committed 1,140.00, Delivered 1,140.00, Total Open AP 1,140.00, Input VAT 140.00, Payment Due (= /api/v1/ap)',
          row_is(kp, 1, 1140, 1140, 1140, 140, 'payment due'), kp)
    check('FB3666', 'AP master table, Cancelled Only Supplies (open order ORD-V9: one CANCELLED part 900 at 14 on PO-V9-X, one AWARDED part 400 at 14): Committed 0.00, Total Open AP 0.00, Input VAT 0.00, No Orders (before the fix 1,482.00 In Production)',
          row_is(cn, 0, 0, 0, 0, 0, 'no orders'), cn)
    apt = api('/api/v1/ap').get('total')
    rsum = round(sum((r['total'] or 0) for r in ap.values()), 2)
    check('FB3674', 'Finance > Ledger and AP on the second data set: WIP stays 1,800.00 (ORD-V9 has no bought part; REJECTED orders are no WIP), Pipeline Projected 47,700 (+ ORD-V9 3,000 revenue, no cost), Kept delivered PO cost -1,140.00, "Equation Balanced" with no Variance line; the Total Open AP column adds up to 6,567.00 = the "Open AP Balance (Due)" card = /api/v1/ap total',
          (lg.get('wip'), lg.get('projected'), lg.get('kept'), lg.get('variance')) == (1800, 47700, -1140, None) and lg.get('balanced') and rsum == 6567 and st.get('card') == 6567 and apt == 6567,
          [lg, rsum, st.get('card'), apt])

passed = sum(1 for _, ok in results if ok)
json.dump(results, open(os.path.join(OUT, 'ui-results.json'), 'w'))
print('UI %d of %d checks passed' % (passed, len(results)))
sys.exit(0 if passed == len(results) else 1)
