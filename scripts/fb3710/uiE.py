# FB3710 section E1 (round 3, M3, ERP-MFG-RELEASE-PO-AP-DROP): the client Profitability screen (Financial Audit and Customer Performance
# tabs) counts a released PO lot whole (quantity + released units), the same order cost as the Finance card, the Ledger tab and the
# server report (/api/v1/reports/orders, ruling R31 2026-10-22: order cost is everything dedicated to the order). Started by launch.sh
# (BASE, APP_DIR, OUT_DIR) on ONE private test server (made-up data seed.mjs). The real ProfitabilityReport is bundled from
# APP_DIR/scripts/fb3710/entryE.tsx (esbuild) and read in a headless Chromium; every /api call of the page goes to the private server.
# Prints PASS/FAIL lines only.
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
H = os.path.join(APP, 'scripts', 'fb3710')
results = []
def check(sid, name, cond, info=''):
    results.append(bool(cond))
    print(('PASS ' if cond else 'FAIL ') + sid + ' ' + name + ('' if cond else ' :: ' + json.dumps(info)[:900]), flush=True)
def call(method, path, body=None, user='adm1'):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, method=method, data=data, headers={'x-user': user, 'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'null')
        except Exception: return e.code, None
act = lambda oid, a, p, u='adm1': call('POST', '/api/v1/orders/%s/dispatch-action' % oid, {'action': a, 'payload': p}, u)[0]
r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entryE.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundleE.js'),
                    '--loader:.tsx=tsx', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL FB3744 bundle of the Profitability screen :: ' + r.stderr[-300:]); sys.exit(1)
PAGE = open(os.path.join(H, 'pageE.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundleE.js'), 'rb').read()
def num(s):
    m = re.search(r'-?[\d,]+(\.\d+)?', s or '')
    return float(m.group(0).replace(',', '')) if m else None
IDS = ('oa1', 'ob1', 'ob2', 'ob3', 'ob4')
def read_ui(user='fin1', uid='u3'):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        c = b.new_context(viewport={'width': 1600, 'height': 1200})
        c.add_init_script("localStorage.setItem('nexus_user', JSON.stringify(%s))" % json.dumps({'id': uid, 'username': user, 'name': user, 'roles': []}))
        def route(rt):
            u = rt.request.url; rest = u.split('//', 1)[1]; path = rest.split('/', 1)[1] if '/' in rest else ''
            if path.startswith('api/') or path.startswith('uploads/'):
                hd = {k: v for k, v in rt.request.headers.items() if k.lower() in ('content-type', 'x-user', 'x-sandbox-owner')}
                hd.setdefault('x-user', user)
                req = urllib.request.Request(BASE + '/' + path, method=rt.request.method, data=rt.request.post_data_buffer, headers=hd)
                try:
                    with urllib.request.urlopen(req) as res: rt.fulfill(status=res.status, body=res.read(), headers={'content-type': res.headers.get('content-type', 'application/json')})
                except urllib.error.HTTPError as e: rt.fulfill(status=e.code, body=e.read(), headers={'content-type': 'application/json'})
            elif path.startswith('bundle.js'): rt.fulfill(status=200, body=BUNDLE, headers={'content-type': 'text/javascript'})
            elif path == '' or path.startswith('?'): rt.fulfill(status=200, body=PAGE, headers={'content-type': 'text/html'})
            else: rt.fulfill(status=404, body='')
        c.route('**/*', route)
        pg = c.new_page(); pg.goto('http://harness.invalid/'); pg.wait_for_timeout(3000)
        def tid(t):
            l = pg.locator('[data-testid="%s"]' % t)
            return num(l.first.inner_text()) if l.count() else None
        out = {'cost': {}, 'margin': {}, 'breach': {}, 'ca': {}}
        for i in IDS:
            out['cost'][i] = tid('prof-cost-' + i); out['margin'][i] = tid('prof-margin-' + i)
            l = pg.locator('[data-testid="prof-markup-%s"]' % i); out['breach'][i] = l.first.get_attribute('data-breach') if l.count() else None
        out['portfolio_margin'] = tid('prof-margin-le')
        pg.locator('button', has_text='Customer').first.click(); pg.wait_for_timeout(800)
        sel = pg.locator('select:has(option[value="all_time"])')
        if sel.count(): sel.first.select_option('all_time'); pg.wait_for_timeout(800)
        for i in IDS: out['ca'][i] = tid('ca-cost-' + i)
        out['ca_total'] = tid('ca-total-cost')
        b.close()
        return out
def server_cost():
    s, j = call('GET', '/api/v1/reports/orders', None, 'fin1')
    lst = j if isinstance(j, list) else ((j or {}).get('orders') or [])
    return {x.get('id'): x.get('totalRealCost') for x in lst if isinstance(x, dict) and x.get('id') in IDS}
def part(oid, cid):
    s, j = call('GET', '/api/v1/orders')
    for o in (j or []):
        if o.get('id') != oid: continue
        for it in o.get('items') or []:
            for c in it.get('components') or []:
                if c and c.get('id') == cid: return [c.get('quantity'), c.get('poReleasedQty', 0) or 0]
    return None

u0 = read_ui(); s0 = server_cost()
check('FB3744', 'E1 before any release: Profitability > Financial Audit ORD-B1 cost 1,000 (4 x 250), margin 5,000; Customer Performance ORD-B1 cost 1,000; the same as the server report 1,000; ORD-B3 300, ORD-A1 300 (ruling 6: unbought parts no cost), portfolio margin 15,550',
      u0['cost']['ob1'] == 1000 and u0['margin']['ob1'] == 5000 and u0['ca']['ob1'] == 1000 and s0.get('ob1') == 1000 and u0['cost']['ob3'] == 300 and u0['cost']['oa1'] == 300 and u0['portfolio_margin'] == 15550, {'ui': u0, 'server': s0})
a1 = [act('ob1', 'consume-factory-component', {'itemId': 'ib1', 'compId': 'b1', 'qty': 2}), act('ob1', 'register-manufacturing', {'itemId': 'ib1', 'qty': 2, 'confirmRelease': True})]
u1 = read_ui(); s1 = server_cost(); p1 = part('ob1', 'b1')
check('FB3745', 'E2 after consume 2 and register-manufacturing with confirmRelease (PO-B1-1 lot 4 x 250: 2 used, 2 released): ORD-B1 cost stays 1,000 and margin 5,000 on Financial Audit (was 500 / 5,500), Customer Performance 1,000 (was 500), the server report 1,000; part quantity 2 with 2 released',
      a1 == [200, 200] and p1 == [2, 2] and u1['cost']['ob1'] == 1000 and u1['margin']['ob1'] == 5000 and u1['ca']['ob1'] == 1000 and s1.get('ob1') == 1000, {'act': a1, 'part': p1, 'ui': u1, 'server': s1})
check('FB3746', 'E3 the portfolio margin is not changed by a release: Total Margin stays 15,550 (was 16,050), Customer Performance total cost unchanged; the other orders unchanged (ORD-B2 600, ORD-B3 300, ORD-B4 200, ORD-A1 300)',
      u1['portfolio_margin'] == 15550 and u1['ca_total'] == u0['ca_total'] and all(u1['cost'][i] == u0['cost'][i] for i in ('oa1', 'ob2', 'ob3', 'ob4')), {'before': u0, 'after': u1})
a3 = [act('ob3', 'consume-factory-component', {'itemId': 'ib3', 'compId': 'b3', 'qty': 1}), act('ob3', 'register-manufacturing', {'itemId': 'ib3', 'qty': 1, 'confirmRelease': True})]
u3 = read_ui(); s3 = server_cost()
check('FB3747', 'E4 a lot paid in full before its release (ORD-B3, PO-B3-1 3 x 100 paid 342; 1 used, 2 released): ORD-B3 cost stays 300 on both tabs (was 100) = the server report 300; portfolio margin still 15,550',
      a3 == [200, 200] and u3['cost']['ob3'] == 300 and u3['ca']['ob3'] == 300 and s3.get('ob3') == 300 and u3['portfolio_margin'] == 15550, {'act': a3, 'ui': u3, 'server': s3})
a4 = [act('ob4', 'consume-factory-component', {'itemId': 'ib4', 'compId': 'b4', 'qty': 2}), act('ob4', 'register-manufacturing', {'itemId': 'ib4', 'qty': 1, 'confirmRelease': True})]
u4 = read_ui(); p4 = part('ob4', 'b4')
check('FB3748', 'E5 own-stock part (ORD-B4 b4, 4 x 50 from the own stock, no PO; 2 used, 2 released back to free stock): unchanged by this fix: no released PO units recorded (0), Financial Audit and Customer Performance both show 100 (2 x 50), as the Finance card (behaviour before this fix), so the portfolio margin is 15,650; ORD-A1 unbought parts still no cost (300); ORD-B1 still 1,000',
      a4 == [200, 200] and p4 == [2, 0] and u4['cost']['ob4'] == 100 and u4['ca']['ob4'] == 100 and u4['cost']['oa1'] == 300 and u4['cost']['ob1'] == 1000 and u4['portfolio_margin'] == 15650, {'act': a4, 'part': p4, 'ui': u4})
r5 = [call('POST', '/api/v1/orders/ob1/dispatch-action', {'action': 'update-component', 'payload': {'itemId': 'ib1', 'compId': 'b1', 'updates': {'quantity': 1}}})[0]]
u5a = read_ui(); p5a = part('ob1', 'b1')
r5.append(call('POST', '/api/v1/orders/ob1/dispatch-action', {'action': 'update-component', 'payload': {'itemId': 'ib1', 'compId': 'b1', 'updates': {'quantity': 3}}})[0])
u5b = read_ui(); p5b = part('ob1', 'b1')
r5.append(call('POST', '/api/v1/orders/ob1/dispatch-action', {'action': 'update-component', 'payload': {'itemId': 'ib1', 'compId': 'b1', 'updates': {'quantity': 5}}})[0])
u5c = read_ui(); p5c = part('ob1', 'b1')
# v1.0001335 (ERP-P1-LINE-LOWER-STOCK): b1 has 2 units used by production, so quantity 1 is refused now (before: 200, 1 with 3 released,
# one used unit counted as released to free stock); lowering back to the 2 used units still passes
r5.append(call('POST', '/api/v1/orders/ob1/dispatch-action', {'action': 'update-component', 'payload': {'itemId': 'ib1', 'compId': 'b1', 'updates': {'quantity': 2}}})[0])
u5d = read_ui(); p5d = part('ob1', 'b1'); s5 = server_cost()
check('FB3749', 'E6 lower and raise the released part (update-component quantity 1, then 3, then 5, then 2): 400 (1 is below the 2 used units, nothing changed: 2 with 2 released), 200 (3 with 1 released), 400 (above the PO lot 4), 200 (2 with 2 released); ORD-B1 cost stays 1,000 on both tabs after each step = the server report; portfolio margin stays 15,650 (the figure after step E5)',
      r5 == [400, 200, 400, 200] and p5a == [2, 2] and p5b == [3, 1] and p5c == [3, 1] and p5d == [2, 2] and all(u['cost']['ob1'] == 1000 and u['ca']['ob1'] == 1000 for u in (u5a, u5b, u5c, u5d)) and s5.get('ob1') == 1000 and all(u['portfolio_margin'] == 15650 for u in (u5a, u5b, u5c, u5d)),
      {'r': r5, 'p': [p5a, p5b, p5c, p5d], 'cost': [(u['cost']['ob1'], u['ca']['ob1']) for u in (u5a, u5b, u5c, u5d)], 'server': s5, 'pm': [u['portfolio_margin'] for u in (u5a, u5b, u5c, u5d)]})
u6 = read_ui('mgr1', 'u2')
check('FB3750', 'E7 role variant: mgr1 (management) sees the same Profitability figures as fin1 (ORD-B1 1,000, ORD-B3 300, portfolio margin 15,650 on Financial Audit; Customer Performance ORD-B1 1,000); the minimum-margin alert flag of ORD-B1 is the same as before the release (planned cost kept as before)',
      u6['cost'] == u5c['cost'] and u6['ca'] == u5c['ca'] and u6['portfolio_margin'] == 15650 and u6['cost']['ob1'] == 1000 and u6['breach']['ob1'] == u0['breach']['ob1'], {'mgr': u6, 'fin': u5c, 'breach0': u0['breach']})
ok = sum(1 for x in results if x)
print('UI E %d of %d checks passed' % (ok, len(results)))
sys.exit(0 if ok == len(results) else 1)
