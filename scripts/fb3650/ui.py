# FB3650 screen checks (section A): the real Finance Operations module (Ledger and Tax Clearances tabs) in headless Chromium against ONE
# private test server (made-up data, scripts/fb3650/seed.mjs). Started by launch.sh (BASE, OUT_DIR, APP_DIR, SECTION, NODE, CHROME).
# The harness page (entry.tsx, page.html) is bundled from the throwaway copy; every /api and /uploads call of the page is passed to
# BASE, any other address is refused. One PASS / FAIL line per check (step id first).
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']
SEC = (os.environ.get('SECTION') or 'all').upper()
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
H = os.path.join(APP, 'scripts', 'fb3650')
def want(s): return SEC == 'ALL' or s in SEC.split(',')
results = []
ASSETS = '70,200.00'  # total assets of the Ledger tab on v1.0001330 (same made-up data); the fix must not move it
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
        pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(2500)
        t = pg.inner_text('body')
        m = re.search(r'Net Tax Liability \(VAT 14%\)\s*Output VAT billed to customers \(([\d,.]+)\) - Deductible Input VAT \(([\d,.]+)\)\s*(-?[\d,.]+) L\.E\.', t)
        out_, in_, net_ = (num(m.group(1)), num(m.group(2)), num(m.group(3))) if m else (None, None, None)
        srv = api('/api/v1/finance/position')
        sv = next((a.get('balance') for a in srv.get('accounts', []) if a.get('key') == 'TAX_VAT'), None)
        check('FB3654', 'Finance > Ledger: Net Tax Liability 1,303.00 L.E. (Output VAT 2,100 - Deductible Input VAT 697 - tax paid 100), the same figure as the server TAX_VAT',
              (out_, in_, net_) == (2100, 697, 1303) and sv == 1303, [m.group(0)[-160:] if m else t[t.find('Net Tax'):t.find('Net Tax') + 200], sv])
        b = re.search(r'Equation Balanced \(([-\d,.]+) L\.E\.\)', t); v = re.search(r'Variance: ([\d.]+) L\.E\.', t)
        cb = re.search(r'Cash / Bank[^\n]*\n(?:[^\n]*\n)?\s*(-?[\d,.]+) L\.E\.', t)
        check('FB3655', 'Finance > Ledger stays balanced: "Equation Balanced (%s L.E.)" with the same total assets as v1.0001330, no Variance line' % ASSETS,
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

passed = sum(1 for _, ok in results if ok)
json.dump(results, open(os.path.join(OUT, 'ui-results.json'), 'w'))
print('UI %d of %d checks passed' % (passed, len(results)))
sys.exit(0 if passed == len(results) else 1)
