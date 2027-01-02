# FB3690 screen checks (section B, ERP-AP-CONSUMED-UNKNOWN): the real Finance Operations module (Ledger, AR/AP lists of the Project Wallets tab,
# Suppliers AP & Reporting) in headless Chromium against ONE private test server (made-up data, seed.mjs). Started by launch.sh (BASE, OUT_DIR,
# APP_DIR, NODE, CHROME). First registers production through the app (as section A: ORD-M1 2 of 2, ORD-M2 2 + 2 of 4, ORD-M4 1 of 4), then
# opens the screens. The harness page (entry.tsx, page.html) is bundled from the throwaway copy; every /api call of the page goes to BASE, any
# other address is refused. One PASS / FAIL line per check (step id first).
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
H = os.path.join(APP, 'scripts', 'fb3690')
sys.path.insert(0, os.path.join(APP, 'scripts'))
from side_menu import unfold  # t272: the balance sheet, the project wallets and the rows start folded
results = []
def check(sid, name, cond, info=''):
    results.append((sid, bool(cond))); print(('PASS ' if cond else 'FAIL ') + sid + ' ' + name + ((' :: ' + str(info)[:600]) if not cond else ''), flush=True)
def api(path, user='fin1', body=None):
    req = urllib.request.Request(BASE + path, headers={'x-user': user, 'content-type': 'application/json'}, data=(json.dumps(body).encode() if body is not None else None), method=('POST' if body is not None else 'GET'))
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, None

prod = [api('/api/v1/orders/%s/dispatch-action' % o, 'adm1', {'action': 'register-manufacturing', 'payload': {'itemId': i, 'qty': q}})[0]
        for o, i, q in (('om1', 'im1', 2), ('om2', 'im2', 2), ('om2', 'im2', 2), ('om4', 'im4', 1))]
if prod != [200, 200, 200, 200]:
    print('FAIL FB3697 production steps refused :: %s' % prod); print('UI 0 of 1 checks passed'); sys.exit(1)

r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entry.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundle.js'),
                    '--loader:.tsx=tsx', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL bundle :: ' + r.stderr[-400:]); print('UI 0 of 1 checks passed'); sys.exit(1)
PAGE = open(os.path.join(H, 'page.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundle.js'), 'rb').read()

def session(user, fn):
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
        pg.goto('http://harness.invalid/?m=fin'); pg.wait_for_timeout(2500)
        try: fn(pg)
        finally:
            if errs: print('page errors: ' + ' | '.join(errs[:3]))
            b.close()

def num(s):
    try: return float(str(s).replace(',', '').replace('+', '').strip())
    except Exception: return None
def money(s):
    m = re.search(r'-?[\d,]+(?:\.\d+)?', str(s or '').replace('+', ''))
    return num(m.group(0)) if m else None

def ledger_figs(pg):
    pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(2500); unfold(pg)
    t = pg.inner_text('body')
    def tid(x):
        l = pg.locator('[data-testid="%s"]' % x)
        if l.count() == 0: return 0.0  # a ledger line with a zero value is not shown
        m = re.findall(r'(-?[\d,]+\.\d\d)', l.first.inner_text().replace('+', '')); return num(m[-1]) if m else None
    b = re.search(r'Equation Balanced \(([-\d,.]+) L\.E\.\)', t); v = re.search(r'Variance: ([\d.]+) L\.E\.', t)
    return {'ap': tid('ledger-ap'), 'nopay': tid('ledger-costs-no-payable'), 'balanced': b.group(1) if b else None, 'variance': v.group(0) if v else None}

def ap_lists(pg):
    pg.locator('[data-testid="finance-tab-project_wallets"]').first.click(); pg.wait_for_timeout(2500); unfold(pg)
    t = pg.inner_text('body')
    m = re.search(r'Accounts Payable \(we owe suppliers\)\s*:\s*([\d,.]+)', t, re.I)
    rows = pg.evaluate("""() => { const tb = Array.from(document.querySelectorAll('table')).find(x => /Payable/.test(x.innerText) && /Supplier/.test(x.innerText) && x.querySelectorAll('thead th').length === 2);
        return tb ? Array.from(tb.querySelectorAll('tbody tr')).map(tr => Array.from(tr.cells).map(td => td.innerText.trim())) : null; }""")
    return (num(m.group(1)) if m else None), {r[0]: money(r[1]) for r in (rows or []) if len(r) >= 2}

def master(pg):
    pg.locator('[data-testid="finance-tab-supplier_reporting"]').first.click(); pg.wait_for_timeout(2000)
    pg.locator('button:has-text("Supplier Accounts & Ledgers")').first.click(); pg.wait_for_timeout(1500)
    t = pg.inner_text('body')
    card = re.search(r'Open AP Balance \(Due\)\s*([\d,.]+)', t, re.I)
    rows = pg.evaluate("""() => { const tb = Array.from(document.querySelectorAll('table')).find(x => /Supplier Name & Contact/i.test(x.innerText));
        return tb ? Array.from(tb.querySelectorAll('tbody tr')).map(tr => Array.from(tr.cells).map(td => td.innerText.trim())) : null; }""")
    out = {}
    for r in rows or []:
        if len(r) < 9: continue
        out[r[0].split('\n')[0].strip()] = {'comps': num(r[1]), 'committed': money(r[2]), 'paid': money(r[4]), 'total': money(r[6])}
    return out, (num(card.group(1)) if card else None), ('unknown' in t.lower())

st = {}
def fin(pg):
    st['lg'] = ledger_figs(pg); st['apl'] = ap_lists(pg); st['ms'] = master(pg)
def mgr(pg):
    st['lgm'] = ledger_figs(pg)
session('fin1', fin); session('mgr1', mgr)
apt = api('/api/v1/ap')[1]['total']
lg = st['lg']
check('FB3697', "Finance > Ledger after production used the own-stock parts: 'Supplier Accounts Payable (AP)' 2,080.00 (= /api/v1/ap total; was 2,650.00 with 'Unknown'), 'Costs without a supplier payable' 570.00 (the used own stock 228 + 342 is a cost with no supplier payable; was 0), Equation Balanced, no Variance line",
      lg.get('ap') == 2080 and apt == 2080 and lg.get('nopay') == 570 and lg.get('balanced') and lg.get('variance') is None, [lg, apt])
tot, rows = st['apl']
check('FB3698', "Project Wallets tab AR / AP lists: 'Accounts Payable (we owe suppliers): 2,080.00' with exactly Alpha Parts 1,140 and Beta Metals 940, no 'Unknown' row",
      tot == 2080 and rows == {'Alpha Parts': 1140, 'Beta Metals': 940}, [tot, rows])
ms, card, unk = st['ms']
a, bm = ms.get('Alpha Parts'), ms.get('Beta Metals')
check('FB3699', "Suppliers AP & Reporting: master table rows unchanged (neighbour): Alpha Parts 1 part, Committed 1,140, Total Open AP 1,140; Beta Metals 1 part (the NEW part is not counted), Committed 1,140, Paid 200, Total Open AP 940; 'Open AP Balance (Due)' 2,080 = /api/v1/ap; no 'Unknown' anywhere on the tab (v1.0001332 showed 'Unknown' from the supplier ledger rows of the used own stock)",
      a and bm and (a['comps'], a['committed'], a['total']) == (1, 1140, 1140) and (bm['comps'], bm['committed'], bm['paid'], bm['total']) == (1, 1140, 200, 940) and card == 2080 and not unk, [ms, card, unk])
lm = st['lgm']
check('FB3700', "role variant: as mgr1 (management) the Ledger tab shows the same 'Supplier Accounts Payable (AP)' 2,080.00, 'Costs without a supplier payable' 570.00 and Equation Balanced",
      (lm.get('ap'), lm.get('nopay'), lm.get('variance')) == (2080, 570, None) and lm.get('balanced') == lg.get('balanced'), lm)

passed = sum(1 for _, ok in results if ok)
json.dump(results, open(os.path.join(OUT, 'ui-results.json'), 'w'))
print('UI %d of %d checks passed' % (passed, len(results)))
sys.exit(0 if passed == len(results) else 1)
