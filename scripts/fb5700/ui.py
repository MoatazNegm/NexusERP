# FB5700 section U (t100): supplier, filter and search on the Inventory screens in Chromium, English and Arabic. Made-up data (seed.mjs).
# Prints one PASS FBnnnn or FAIL FBnnnn line per check. Env: BASE, OUT_DIR (the data folder is next to it), CHROME.
import json, os, sys, urllib.request
from playwright.sync_api import sync_playwright
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); from side_menu import side_tab
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
B = os.environ['BASE']; DATA = os.path.join(os.path.dirname(os.environ['OUT_DIR']), 'data')
USERS = {u['username']: u for u in json.load(open(DATA + '/db.json'))['users']}
failed = 0;
def check(i, name, cond, detail=''):
    global failed
    if not cond: failed += 1
    print(('PASS' if cond else 'FAIL'), i, name + ('' if cond else ': ' + str(detail)[:400]), flush=True)
def api(m, path, body=None, user='adm1'):
    rq = urllib.request.Request(B + path, method=m, data=(json.dumps(body).encode() if body is not None else None), headers={'content-type': 'application/json', 'x-user': user})
    try:
        with urllib.request.urlopen(rq) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
def lines(): return (api('GET', '/api/v1/inventory/opening-balance', None, 'inv1')[1] or {}).get('lines') or []
def inv(sku): return next((x for x in (api('GET', '/api/v1/inventory')[1] or []) if x.get('sku') == sku), None)
def settings():
    st = api('GET', '/api/v1/settings')[1] or [{}]
    return st[0] if isinstance(st, list) and st else st
def open_app(p, user, lang='en'):
    b = p.chromium.launch(executable_path=CHROME)
    ctx = b.new_context(viewport={'width': 1500, 'height': 1000})
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.goto(B + '/'); pg.wait_for_timeout(600)
    pg.evaluate("a => { ['global','finance','settings','inventory','procurement','factory','sourcing','orders'].forEach(k => localStorage.setItem('nexus_lang_'+k, a[0])); localStorage.setItem('nexus_user', JSON.stringify(a[1])); }", [lang, USERS[user]])
    pg.reload(); pg.wait_for_timeout(2500)
    return b, pg, errs
T = lambda pg, t: pg.locator(f'[data-testid="{t}"]')
def nav(pg, icon): pg.locator(f':is(button,a):has(.{icon}):visible').first.click(); pg.wait_for_timeout(1500)
def txt(pg, t): return T(pg, t).inner_text() if T(pg, t).count() else ''
body = lambda pg: pg.locator('body').inner_text()
def search(pg, s): pg.locator('input[type="text"]:visible').first.fill(s); pg.wait_for_timeout(500)
ROWS = ('OLD-A', 'TWO-B', 'NEG-C', 'DEL-D', 'USE-E')
shown = lambda pg: [s for s in ROWS if s in body(pg)]
with sync_playwright() as p:
  for lang, none, ids in (('en', 'No supplier recorded', ('FB5750', 'FB5751', 'FB5752')), ('ar', '\u0644\u0627 \u064a\u0648\u062c\u062f \u0645\u0648\u0631\u062f \u0645\u0633\u062c\u0644', ('FB5753', 'FB5754', 'FB5755'))):
    b, pg, errs = open_app(p, 'inv1', lang); nav(pg, 'fa-warehouse'); pg.wait_for_timeout(1000)
    f = T(pg, 'supplier-filter'); named = [x for x in ('Alpha', 'Delta Co.', none) if x not in body(pg)]
    f.select_option('s2'); pg.wait_for_timeout(700); one = shown(pg)
    f.select_option(label=none); pg.wait_for_timeout(700); without = shown(pg)
    f.select_option('all'); pg.wait_for_timeout(500)
    check(ids[0], lang + ': the list names the suppliers; the filter shows one supplier, then the stock without one', not named and one == ['TWO-B', 'USE-E'] and 'OLD-A' in without and not {'TWO-B', 'DEL-D', 'USE-E'} & set(without), (named, one, without))
    got = []
    for q in ('Delta', none, 'DEL-D', 'made-up part USE-E'): search(pg, q); got.append(shown(pg))
    search(pg, '')
    check(ids[1], lang + ': the search finds a supplier, the stock without one, a part number and a description', got == [['TWO-B', 'USE-E'], ['OLD-A', 'NEG-C'], ['DEL-D'], ['USE-E']], got)
    for t_ in ('reception', 'hub', 'dispatch', 'opening'): side_tab(pg, 'inventory', t_)
    check(ids[2], lang + ': every inventory tab opens without a page error', not errs, errs)
    b.close()
