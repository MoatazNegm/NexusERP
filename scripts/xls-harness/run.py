import json, os, re, subprocess, sys, tempfile, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import data as D
from playwright.sync_api import sync_playwright
PORT = int(os.environ.get('XLS_PORT', '8201'))
NODE = '/home/qlean/nodebin/node'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'downloads'); os.makedirs(OUT, exist_ok=True)
import datetime, calendar
_t = datetime.date.today(); R0 = ('%04d-%02d-01' % (_t.year, _t.month), '%04d-%02d-%02d' % (_t.year, _t.month, calendar.monthrange(_t.year, _t.month)[1]))
results = []
def check(name, cond, info=''):
    results.append((name, bool(cond), info)); print(('PASS ' if cond else 'FAIL ') + name + ((' :: ' + str(info)[:300]) if (info and not cond) else ''))
def readx(p):
    return json.loads(subprocess.check_output([NODE, os.path.join(HERE, 'readxlsx.cjs'), p]))
def num(s):
    m = re.search(r'-?\d+(?:\.\d+)?', s.replace(',', '')); return float(m.group(0)) if m else None
def route(r):
    u = r.request.url
    if not u.startswith('http://127.0.0.1:%d/' % PORT): return r.abort()
    p = urllib.parse.urlparse(u).path
    j = lambda o: r.fulfill(status=200, content_type='application/json', body=json.dumps(o))
    if p.endswith('/finance/treasury-report'):
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(u).query); t = dict(D.TREASURY); t['from'] = qs.get('from', [t['from']])[0]; t['to'] = qs.get('to', [t['to']])[0]; return j(t)
    if p.endswith('/finance/money-accounts'): return j(D.MONEY_ACCOUNTS)
    if p.endswith('/finance/money-transfers'): return j([])
    if p.endswith('/api/v1/customers'): return j(D.CUSTOMERS)
    if p.endswith('/api/v1/suppliers'): return j(D.SUPPLIERS)
    if p.endswith('/api/v1/ledger'): return j([])
    if '/api/v1/supplier-ledger/' in p: return j(D.SUPLEDGER)
    if p.startswith('/api/'): return j({})
    return r.continue_()
def two_dec(x):
    bad = [(n, v) for n, rows in x['data'].items() for r in rows for v in r if isinstance(v, float) and abs(round(v, 2) - v) > 1e-9]
    return not bad, bad[:3]
def download(page, selector, tag):
    with page.expect_download(timeout=15000) as dl:
        page.click(selector)
    d = dl.value; path = os.path.join(OUT, tag + '_' + d.suggested_filename); d.save_as(path); return d.suggested_filename, path
def new_page(b, lang, hashdata=None):
    ctx = b.new_context(accept_downloads=True); ctx.add_init_script("localStorage.setItem('nexus_lang_global','%s');" % lang)
    page = ctx.new_page(); page.on('pageerror', lambda e: print('PAGEERROR', str(e)[:200])); page.route('**/*', route); return ctx, page
with sync_playwright() as pw:
    b = pw.chromium.launch(headless=True, executable_path='/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome', args=['--no-sandbox'])
    for lang in ('en', 'ar'):
        ctx, page = new_page(b, lang)
        page.goto('http://127.0.0.1:%d/page.html?v=treasury' % PORT); page.wait_for_selector('[data-testid=tb-row-cash1]')
        isAr = lang == 'ar'
        # money cells: numeric, rounded to 2 decimals (floating-point noise removed); money:false columns and text stay as they are
        aoa = page.evaluate("() => window.__reportAoa({company:'C',title:'T',printedBy:'u',isAr:false,printedAt:new Date(2026,11,1)}, {columns:[{label:'A'},{label:'Amt',align:'end'},{label:'Qty',money:false}],rows:[['x',3*333.1,0.1+0.2],['y',2.675,1.005]],footer:[['t',11617.879500000001,7]]})")
        body = [r for r in aoa if r and r[0] in ('x', 'y', 't')]
        check('export helper[%s] money cells are numbers rounded to 2 decimals, money:false column untouched' % lang, [r[1] for r in body] == [999.3, 2.68, 11617.88] and all(isinstance(r[1], (int, float)) for r in body) and body[0][2] == 0.1 + 0.2, body)
        # per-account Excel exists next to every per-account Print
        prints = page.locator('[data-testid^=tb-print-]').count(); excels = page.locator('[data-testid^=tb-excel-]').count()
        check('treasury[%s] one Excel button per account row (same count as Print)' % lang, prints == 3 and excels == 3 + 0, (prints, excels))
        # tb-excel (list) also matches ^=tb-excel- ? no: 'tb-excel' has no dash suffix; list button separate
        check('treasury[%s] list Excel button present' % lang, page.locator('[data-testid=tb-excel]').count() == 1)
        for acc in ('cash1', 'bank1', 'bank2'):
            name_en = {'cash1': 'Main cash box', 'bank1': 'Made Up Bank', 'bank2': 'Second Bank'}[acc]
            name_ar = {'cash1': 'الخزينة الرئيسية', 'bank1': 'بنك وهمي', 'bank2': 'البنك الثاني'}[acc]
            fn, path = download(page, '[data-testid=tb-excel-%s]' % acc, 'tb_%s_%s' % (lang, acc))
            check('treasury[%s,%s] file name = treasury_account_<name>_<range>.xlsx' % (lang, acc), fn.startswith('treasury_account_') and fn.endswith('_%s_%s.xlsx' % R0), fn)
            x = readx(path); sh = list(x['data'].values())[0]; ty = list(x['types'].values())[0]
            check('treasury[%s,%s] RTL workbook flag follows the screen language' % (lang, acc), x['rtl'] == isAr)
            nm = name_ar if isAr else name_en
            check('treasury[%s,%s] header carries the account name and the range' % (lang, acc), any(nm in map(str, r) for r in sh[:6]) and any(('%s → %s' % R0) in map(str, r) for r in sh[:6]), sh[:6])
            hi = next(i for i, r in enumerate(sh) if r and r[0] == ('التاريخ' if isAr else 'Date'))
            body = sh[hi + 1:]
            # displayed rows: open the row, read the moves table
            page.click('[data-testid=tb-row-%s]' % acc); page.wait_for_selector('[data-testid=tb-moves-%s]' % acc)
            dom = page.eval_on_selector_all('[data-testid=tb-moves-%s] tbody tr' % acc, 'rs=>rs.map(r=>[...r.children].map(c=>c.innerText.trim()))')
            page.click('[data-testid=tb-row-%s]' % acc)
            moves = [r for r in dom if len(r) >= 5]
            exp_moves = body[1:1 + len(moves)]
            ok = len(moves) == len(exp_moves)
            for d, e in zip(moves, exp_moves):
                ok = ok and d[0] == e[0] and (num(d[2]) or 0) == (e[2] or 0) and (num(d[3]) or 0) == (e[3] or 0) and abs((num(d[4]) or 0) - e[4]) < 0.006
            check('treasury[%s,%s] exported movement rows == displayed rows (%d)' % (lang, acc, len(moves)), ok, (moves, exp_moves))
            acct = [a for a in D.TREASURY['accounts'] if a['id'] == acc][0]
            check('treasury[%s,%s] opening row and Total footer carry the account figures' % (lang, acc), body[0][4] == acct['openingBalance'] and body[-1][2] == acct['entered'] and body[-1][3] == acct['paid'] and body[-1][4] == acct['closingBalance'], (body[0], body[-1]))
            check('treasury[%s,%s] money cells are numbers, not text' % (lang, acc), all(t == 'n' for t in ty[hi + 1][4:5]) and ty[len(sh) - 1][4] == 'n', ty[hi + 1])
        fn, path = download(page, '[data-testid=tb-excel]', 'tb_%s_list' % lang)
        check('treasury[%s] list Excel file name now ends .xlsx' % lang, fn.endswith('.xlsx'), fn)
        x = readx(path); check('treasury[%s] list workbook: list sheet + one sheet per account with movements (2)' % lang, len(x['sheets']) == 3, x['sheets'])
        # range: typed but not applied dates are not used; applied dates are
        page.fill('[data-testid=tb-from]', '2026-12-03'); page.fill('[data-testid=tb-to]', '2026-12-06')
        fn, path = download(page, '[data-testid=tb-excel-cash1]', 'tb_%s_range1' % lang)
        check('treasury[%s] unapplied dates are not used (file still carries the applied range)' % lang, fn.endswith('_%s_%s.xlsx' % R0), fn)
        page.click('[data-testid=tb-apply]'); page.wait_for_function("document.querySelector('[data-testid=tb-apply]').disabled === true"); page.wait_for_timeout(300)
        fn, path = download(page, '[data-testid=tb-excel-cash1]', 'tb_%s_range2' % lang)
        x = readx(path); sh = list(x['data'].values())[0]
        check('treasury[%s] applied range used in file name and header' % lang, fn.endswith('_2026-12-03_2026-12-06.xlsx') and any('2026-12-03 → 2026-12-06' in map(str, r) for r in sh[:6]), (fn, sh[:6]))
        ctx.close()
    # ---- Reporting (profit) ----
    orders = urllib.parse.quote(json.dumps(D.ORDERS))
    for lang in ('en',):
        ctx, page = new_page(b, lang)
        page.goto('http://127.0.0.1:%d/page.html?v=prof#%s' % (PORT, orders)); page.wait_for_selector('[data-testid=prof-excel]')
        page.wait_for_selector('[data-testid=prof-rev-o1]')
        fn, path = download(page, '[data-testid=prof-excel]', 'prof_audit')
        check('reporting audit: file name financial-audit_<date>.xlsx', re.match(r'financial-audit_\d{4}-\d{2}-\d{2}\.xlsx$', fn), fn)
        x = readx(path); check('reporting audit: two sheets (Active Pipeline, Realized Performance)', x['sheets'] == ['Active Pipeline', 'Realized Performance'], x['sheets'])
        ok2, bad2 = two_dec(x); check('reporting audit: every number cell has at most 2 decimals (money rounded like the screen)', ok2, bad2)
        for sheet, ids in (('Active Pipeline', ['o1', 'o5', 'o4']), ('Realized Performance', ['o2', 'o3'])):
            sh = x['data'][sheet]; hi = next(i for i, r in enumerate(sh) if r and r[0] == 'PO Identifier'); rows = sh[hi + 1:hi + 1 + len(ids)]
            check('reporting audit[%s]: row count == displayed rows (%d)' % (sheet, len(ids)), len(rows) == len(ids) and sh[hi + 1 + len(ids)][0].startswith('Section Totals'), rows)
            ok = True
            for oid, r in zip(ids, rows):
                rev = num(page.inner_text('[data-testid=prof-rev-%s]' % oid).split('\n')[0]); cost = num(page.inner_text('[data-testid=prof-cost-%s]' % oid)); mar = num(page.inner_text('[data-testid=prof-margin-%s]' % oid)); mk = num(page.inner_text('[data-testid=prof-markup-%s]' % oid))
                ok = ok and abs(r[4] - rev) < 0.01 and abs(r[6] - cost) < 0.01 and abs(r[7] - mar) < 0.01 and abs(r[9] - mk) < 0.051
            check('reporting audit[%s]: revenue/cost/margin/markup equal the figures on screen' % sheet, ok, rows)
        # pending cost mark: o3 has an unbought part
        r3 = [r for r in x['data']['Realized Performance'] if r and r[0] == 'MU-003'][0]
        check('reporting audit: foreign-currency order keeps rate and order-currency revenue; unbought part shows Pending', r3[2] == 'EUR' and r3[3] == 50 and r3[5] == 400 and r3[4] == 20000 and r3[10] == 'Pending', r3)
        ft = x['types']['Active Pipeline']; check('reporting audit: revenue/cost/margin cells are numbers', all(ft[next(i for i, r in enumerate(x['data']['Active Pipeline']) if r[0] == 'MU-001')][c] == 'n' for c in (4, 6, 7, 8, 9)))
        # analysis tab
        page.click('text=Customer Performance'); page.wait_for_selector('[data-testid=ca-rev-o1]')
        fn, path = download(page, '[data-testid=prof-excel]', 'prof_analysis')
        check('reporting analysis: file name customer-performance_<customer>_<period>.xlsx', fn.startswith('customer-performance_Global_Portfolio_This_Year') and fn.endswith('.xlsx'), fn)
        x = readx(path); sh = list(x['data'].values())[0]; hi = next(i for i, r in enumerate(sh) if r and r[0] == 'PO Identifier')
        shown = page.eval_on_selector_all('[data-testid^=ca-rev-]', 'els=>els.map(e=>e.getAttribute("data-testid").slice(7))')
        rows = [r for r in sh[hi + 1:] if r[0] and not str(r[0]).startswith('Totals')]
        check('reporting analysis: exported rows == displayed rows (%d, same order)' % len(shown), [r[0] for r in rows] == [next(o['internalOrderNumber'] for o in D.ORDERS if o['id'] == s) for s in shown], (shown, [r[0] for r in rows]))
        ok = all(abs(r[4] - num(page.inner_text('[data-testid=ca-rev-%s]' % s).split('\n')[0])) < 0.01 and abs(r[6] - num(page.inner_text('[data-testid=ca-cost-%s]' % s))) < 0.01 and abs(r[7] - num(page.inner_text('[data-testid=ca-profit-%s]' % s))) < 0.01 for r, s in zip(rows, shown))
        check('reporting analysis: revenue/cost/profit equal the figures on screen', ok)
        tot = [r for r in sh if r and str(r[0]).startswith('Totals')][0]
        check('reporting analysis: totals row equals the cards (revenue, cost, profit)', abs(tot[4] - num(page.inner_text('[data-testid=ca-total-revenue]').split('\n')[0])) < 0.01 and abs(tot[6] - num(page.inner_text('[data-testid=ca-total-cost]'))) < 0.01 and abs(tot[7] - num(page.inner_text('[data-testid=ca-total-profit]'))) < 0.01, tot)
        # filter respected: choose customer 'Other Made Up'
        page.select_option('select >> nth=0', 'c2'); page.wait_for_timeout(300)
        fn, path = download(page, '[data-testid=prof-excel]', 'prof_analysis_c2')
        x = readx(path); sh = list(x['data'].values())[0]; rows = [r for r in sh if r and str(r[0]).startswith('MU-')]
        check('reporting analysis: customer filter respected (only Other Made Up rows)', len(rows) == 3 and all(r[1] == 'Other Made Up' for r in rows) and 'Other_Made_Up' in fn, (fn, rows))
        # supplier tab
        page.click('text=Supplier Performance'); page.wait_for_selector('text=Payment History')
        fn, path = download(page, '[data-testid=prof-excel]', 'prof_supplier')
        x = readx(path)
        check('reporting supplier: file name + 4 sheets (Summary, Payment History, FIFO Allocations, Component Orders)', fn.startswith('supplier-performance_ALL_SUPPLIERS') and x['sheets'] == ['Summary', 'Payment History', 'FIFO Allocations', 'Component Orders'], (fn, x['sheets']))
        pay_dom = page.eval_on_selector_all('text=/^\\s*first\\s*$/', 'e=>e.length')
        ph = x['data']['Payment History']; hi = next(i for i, r in enumerate(ph) if r and r[0] == 'Date')
        check('reporting supplier: payments == displayed payments (2) with amounts as numbers', [r[1] for r in ph[hi + 1:hi + 3]] == [700.5, 3299.75] and x['types']['Payment History'][hi + 1][1] == 'n', ph)
        check('reporting supplier: payment dates are ISO text YYYY-MM-DD (like Treasury/Ledger), not locale strings', [r[0] for r in ph[hi + 1:hi + 3]] == ['2026-12-02', '2026-12-04'], ph[hi + 1:hi + 3])
        ok2, bad2 = two_dec(x); check('reporting supplier: every number cell has at most 2 decimals', ok2, bad2)
        cs = x['data']['Component Orders']; hi = next(i for i, r in enumerate(cs) if r and r[0] == 'Order#')
        dom = page.eval_on_selector_all('table:has(th:text("Paid/Allocated")) tbody tr', 'rs=>rs.map(r=>[...r.children].map(c=>c.innerText.trim()))')
        okc = len(dom) == 2 and all(abs(num(d[5]) - e[5]) < 0.01 and abs(num(d[8]) - e[8]) < 0.01 and d[9].upper() == str(e[9]).upper() for d, e in zip(dom, cs[hi + 1:hi + 3]))
        check('reporting supplier: component rows == displayed rows (2)', okc, (dom, cs[hi + 1:hi + 3]))
        sm = x['data']['Summary']; check('reporting supplier: summary figures == cards (Overall Balance = ordered - paid)', any(r[0] == 'Overall Balance' and abs(r[1] - (10000.5 - 4000.25)) < 0.001 for r in sm), sm)
        ctx.close()
    b.close()
bad = [r for r in results if not r[1]]
print('TOTAL', len(results), 'PASS', len(results) - len(bad), 'FAIL', len(bad))
open(os.path.join(HERE, 'last-run.txt'), 'w').write('\n'.join(('PASS ' if c else 'FAIL ') + n for n, c, i in results) + '\nTOTAL %d PASS %d FAIL %d\n' % (len(results), len(results) - len(bad), len(bad)))
sys.exit(1 if bad else 0)
