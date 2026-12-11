# R48 release 2 round 2 (sheet FB3395 extended: sections R2-2 f-k and R2-3 a-e): the Finance > Ledger list of the BUILT app in headless Chromium
# against ONE private test server (made-up data only): tags and Edit CnP of a supplier refund row booked by Add entry, a voided
# Receive Payment row and its void row (Edit disabled with the reason, English and Arabic), the tags request follows the date range;
# and the phone width (390 px) of the Ledger page, the Add entry popup and the Edit CnP window with chips (no sideways scroll).
# Start it with (after vite build):
#   WITH_DIST=1 PY=<python with playwright> NODE=<node> TMPDIR=<folder under /home> scripts/cnp-r48/run-private.sh 9420 scripts/cnp-harness/r2ledger.py
# The page and every /api call go to BASE (loopback); any other address is refused.
import json, os, sys, urllib.request, datetime
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']
CHROME = os.environ.get('CHROME', '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome')
ONLY = os.environ.get('ONLY', '')  # 'width' = the 390 px steps only (to compare a version without the round 2 screens)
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
supp = lambda i, n: {'kind': 'supplier', 'id': i, 'name': n}
# ---- made-up movements ----
st = []
st.append(api('POST', '/api/v1/ledger', {'type': 'COST', 'amount': 1000, 'description': 'made-up multi kind', 'fromAccount': 'Main Cash', 'toAccount': 'Office Rent', 'moneyAccount': 'ma_cash',
    'payer': money('ma_cash', 'Main Cash'), 'receiver': ledger('Office Rent'), 'nature': 'EXPENSE', 'cnp': [{'cnpId': 'CUSTOMER:cu1', 'pct': 100}, {'cnpId': 'SUPPLIER:su1', 'pct': 40}, {'cnpId': 'USER:ali', 'amount': 250}]})[0])
st.append(api('POST', '/api/v1/finance/cnp/party-entry', {'payer': cust('cu1', 'Alpha Co'), 'receiver': money('ma_bank', 'Bank A'), 'amount': 1500, 'description': 'made-up party', 'nature': 'INCOME', 'cnp': [{'cnpId': 'ORDER:o1'}, {'cnpId': 'SUPPLIER:su1', 'pct': 100}]})[0])
st.append(api('POST', '/api/v1/supplierPayments', {'supplierId': 'su1', 'amount': 500, 'memo': 'made-up advance', 'moneyAccount': 'ma_cash'})[0])
s_sr, j_sr = api('POST', '/api/v1/finance/cnp/party-entry', {'payer': supp('su1', 'Supplier One'), 'receiver': money('ma_bank', 'Bank A'), 'amount': 300, 'description': 'made-up supplier refund', 'nature': 'INCOME', 'cnp': [{'cnpId': 'USER:ali', 'pct': 50}]})
st.append(s_sr); SR = (j_sr or {}).get('ledgerIds', [None])[0] if isinstance(j_sr, dict) else None
st.append(api('POST', '/api/v1/orders/o3/dispatch-action', {'action': 'record-payment', 'payload': {'amount': 400, 'moneyAccount': 'ma_bank', 'memo': 'made-up vp'}})[0])
PAY = next((l['id'] for l in sb()['ledger'] if l.get('amount') == 400 and l.get('payId')), None)
st.append(api('PUT', '/api/v1/finance/cnp/entries/%s' % PAY, {'nature': 'INCOME', 'cnp': [{'cnpId': 'USER:ali', 'pct': 50}, {'cnpId': 'cnp_tr', 'pct': 100}], 'reason': 'made-up'})[0])
o3 = next(o for o in sb()['orders'] if o['id'] == 'o3')
st.append(api('POST', '/api/v1/orders/o3/dispatch-action', {'action': 'cancel-payment', 'payload': {'index': len(o3['payments']) - 1, 'reason': 'made-up void'}})[0])
L = sb()['ledger']
VOID = next((l['id'] for l in L if l.get('voidOfPayment') and l.get('orderId') == 'o3' and l.get('type') == 'DEDUCTION'), None)
check('R2-0: the private sandbox is not empty (made-up movements booked: %s; %d ledger rows; supplier refund row %s, voided payment row %s, void row %s)' % (st, len(L), SR, PAY, VOID),
      st[0] in (200, 201) and len(L) >= 6 and (ONLY == 'width' or (SR and PAY and VOID and all(x in (200, 201) for x in st))), st)
if len(L) < 3: print('EMPTY SANDBOX: stop'); sys.exit(2)
T = lambda pg, tid: pg.locator('[data-testid="%s"]' % tid)
tag_urls = []
def open_ledger(b, lang='en', width=1700):
    pg = b.new_page(viewport={'width': width, 'height': 1000}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.on('request', lambda r: tag_urls.append(r.url) if '/cnp/ledger-tags' in r.url else None)
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE + '/') else r.abort())
    pg.add_init_script("['global','finance'].forEach(function(k){localStorage.setItem('nexus_lang_'+k, %s)}); localStorage.setItem('nexus_user', %s)" % (json.dumps(lang), json.dumps(json.dumps({'id': 'mu_fin', 'username': 'mu_fin', 'name': 'mu_fin', 'roles': ['finance'], 'sandbox': True, 'sandboxOwner': 'mu_adm'}))))
    pg.goto(BASE + '/'); pg.wait_for_timeout(2500)
    if T(pg, 'finance-tab-ledger').count() == 0:
        pg.locator(':is(button,a):has(.fa-hand-holding-dollar):visible').first.click(); pg.wait_for_timeout(1500)
    T(pg, 'finance-tab-ledger').click(); pg.wait_for_timeout(2500)
    return pg, errs
def row(pg, text): return pg.locator('[data-testid=ledger-gl-table] tbody tr', has_text=text).first
def row_id(pg, lid): return pg.locator('[data-testid=ledger-gl-table] tbody tr:has([data-testid=ledger-correct-%s]), [data-testid=ledger-gl-table] tbody tr:has([data-ledger-id="%s"])' % (lid, lid)).first
def tags(r): return sorted(r.locator('[data-testid=ledger-cnp-tag]').evaluate_all('els => els.map(e => e.dataset.id + ":" + e.dataset.source)'))
def chipids(r): return sorted(r.locator('[data-testid=ledger-cnp-chip]').evaluate_all('els => els.map(e => e.dataset.cnpId)'))
def allids(r): return sorted(set(chipids(r)) | set(x.rsplit(':', 1)[0] for x in tags(r)))
def nat(r): return r.locator('[data-testid=ledger-nature-badge]').get_attribute('data-nature') if r.locator('[data-testid=ledger-nature-badge]').count() else None
def width(pg): return pg.evaluate('() => ({ sw: document.scrollingElement.scrollWidth, cw: document.scrollingElement.clientWidth, vw: window.innerWidth })')
def sr_inside(pg):  # every screen-reader text of a chip lies inside its chip box
    return pg.evaluate('''() => Array.from(document.querySelectorAll('[data-testid=ledger-cnp-tag] .sr-only, [data-testid=cnp-auto-chip] .sr-only, [data-testid=cnp-edit-auto-chip] .sr-only')).map(s => {
      const c = s.parentElement.getBoundingClientRect(), r = s.getBoundingClientRect(); return r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1; })''')
def pick(pg, role, text):
    T(pg, 'cnp-%s-open' % role).click(); pg.wait_for_timeout(300); T(pg, 'cnp-%s-search' % role).fill(text); pg.wait_for_timeout(300); T(pg, 'cnp-%s-search' % role).press('Enter'); pg.wait_for_timeout(600)
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, executable_path=CHROME, args=['--no-sandbox'])
        errs_all = []
        if ONLY != 'width':
            pg, errs = open_ledger(b); errs_all += errs
            [print('ROW', x[:160].replace('\n',' | ')) for x in pg.locator('[data-testid=ledger-gl-table] tbody tr').all_inner_texts()] if os.environ.get('DBG') else None
            rs = row(pg, 'Supplier Refund received: Supplier One')
            check('R2-2 f: the supplier refund row booked by Add entry (Supplier One -> Bank A 300.00, ali 50 %%) shows its ali chip and the locked chips from the document (Supplier One, its wallet, Bank A) and offers Edit CnP for its own row',
                  chipids(rs) == ['USER:ali'] and tags(rs) == ['MONEY:ma_bank:auto', 'PARTY:supplier:su1:auto', 'SUPPLIER:su1:auto'] and rs.locator('[data-testid=ledger-cnp-edit][data-ledger-id="%s"]' % SR).count() == 1,
                  [chipids(rs), tags(rs), rs.locator('[data-testid=ledger-cnp-edit]').count()])
            if rs.locator('[data-testid=ledger-cnp-edit]').count(): rs.locator('[data-testid=ledger-cnp-edit]').click(); pg.wait_for_timeout(800)
            auto = sorted(T(pg, 'cnp-edit-auto-chip').evaluate_all('els => els.map(e => e.dataset.kind)'))
            T(pg, 'cnp-edit-cancel').click() if T(pg, 'cnp-edit-cancel').count() else pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
            check('R2-2 g: Edit CnP on that supplier refund row opens the window with its locked chips (supplier, wallet, cash box / bank)', auto == ['MONEY', 'SUPPLIER', 'WALLET'], auto)
            rp = row(pg, 'Customer Payment: Beta Ltd')
            check('R2-2 h: the voided Receive Payment row (PO-201, 400.00) shows its nature Income, its PO-201, ali 200 and Transport 400 chips and the locked chips (Beta Ltd, PO-201, project Mall, Bank A); Edit CnP is shown disabled with the reason "Voided payment: CnP is fixed" (full reason on the button)',
                  nat(rp) == 'INCOME' and chipids(rp) == ['ORDER:o3', 'USER:ali', 'cnp_tr'] and 'CUSTOMER:cu2:auto' in tags(rp) and 'MONEY:ma_bank:auto' in tags(rp)
                  and rp.locator('[data-testid=ledger-cnp-edit]').count() == 0 and rp.locator('[data-testid=ledger-cnp-edit-off]').count() == 1 and rp.locator('[data-testid=ledger-cnp-edit-off]').is_disabled() and rp.locator('[data-testid=ledger-cnp-edit-off-reason]').count() == 1 and 'Voided payment: CnP is fixed' in rp.locator('[data-testid=ledger-cnp-edit-off-reason]').inner_text()
                  and 'Record the payment again' in (rp.locator('[data-testid=ledger-cnp-edit-off]').get_attribute('title') or ''),
                  [chipids(rp), tags(rp), rp.locator('[data-testid=ledger-cnp-edit-off]').count()])
            rv = row(pg, 'Payment VOIDED: Beta Ltd')
            check('R2-2 i: the void row of that payment (Payment VOIDED, 400.00) shows the mirrored tags of the voided payment (ali, Transport, Beta Ltd, PO-201, Mall, Bank A) and Edit CnP disabled with the same reason',
                  allids(rv) == allids(rp) and len(allids(rv)) == 6 and rv.locator('[data-testid=ledger-cnp-edit]').count() == 0 and rv.locator('[data-testid=ledger-cnp-edit-off]').count() == 1,
                  [tags(rv), tags(rp), chipids(rp)])
            n0 = len(tag_urls)
            today = datetime.date.today().isoformat()
            pg.locator('[data-testid=gl-from]').fill(today) if pg.locator('[data-testid=gl-from]').count() else None
            pg.wait_for_timeout(1500)
            u = tag_urls[n0:]
            rp2 = row(pg, 'Customer Payment: Beta Ltd')
            check('R2-2 j: with a From date on the Ledger the tags are asked only for that range (from = the day before, compact answer) and the rows of today still show their chips',
                  len(u) >= 1 and 'compact=1' in u[-1] and ('from=' + (datetime.date.today() - datetime.timedelta(days=1)).isoformat()) in u[-1] and chipids(rp2) == ['ORDER:o3', 'USER:ali', 'cnp_tr'], [u[-1:] , chipids(rp2)])
            pg.close()
            pg, errs = open_ledger(b, 'ar'); errs_all += errs
            rpa = row(pg, 'Customer Payment: Beta Ltd'); rva = row(pg, 'Payment VOIDED: Beta Ltd')
            check('R2-2 k: Arabic: the voided payment row and its void row show their chips and the disabled Edit CnP with the Arabic reason (دفعة ملغاة: البنود ثابتة)',
                  chipids(rpa) == ['ORDER:o3', 'USER:ali', 'cnp_tr'] and len(tags(rva)) >= 4 and rpa.locator('[data-testid=ledger-cnp-edit-off-reason]').count() == 1 and 'دفعة ملغاة' in rpa.locator('[data-testid=ledger-cnp-edit-off-reason]').inner_text() and rva.locator('[data-testid=ledger-cnp-edit-off]').count() == 1,
                  [chipids(rpa), tags(rva)])
            pg.close()
        # ---- phone width (390 px) ----
        for lang, sid in (('en', 'a'), ('ar', 'b')):
            pg, errs = open_ledger(b, lang, 390); errs_all += errs
            n = pg.locator('[data-testid=ledger-cnp-tag]').count(); w = width(pg); ins = sr_inside(pg)
            check('R2-3 %s: %s Ledger page at 390 px with %s chips: no sideways scroll (page width = 390) and every "(from the document)" screen-reader text sits inside its chip' % (sid, 'English' if lang == 'en' else 'Arabic', 'many' if n else 'NO'),
                  n >= 5 and w['sw'] <= w['vw'] and ins and all(ins), [n, w, ins.count(False) if ins else None])
            if lang == 'en':
                pg.locator('button:has(.fa-plus)', has_text='Add').first.click(); pg.wait_for_timeout(1200)
                pick(pg, 'payer', 'Main Cash'); pick(pg, 'receiver', 'Office Rent')
                n2 = T(pg, 'cnp-auto-chip').count(); w2 = width(pg); ins2 = sr_inside(pg)
                check('R2-3 c: English Add entry popup at 390 px with the locked chips (Main Cash, Office Rent): no sideways scroll, screen-reader text inside the chips',
                      n2 >= 2 and w2['sw'] <= w2['vw'] and ins2 and all(ins2), [n2, w2, ins2])
            else:
                rm = row(pg, 'made-up multi kind'); rm.locator('[data-testid=ledger-cnp-edit]').first.click(); pg.wait_for_timeout(1000)
                n3 = T(pg, 'cnp-edit-auto-chip').count(); w3 = width(pg); ins3 = sr_inside(pg)
                check('R2-3 d: Arabic Edit CnP window at 390 px with the locked chips (cash box, ledger account): no sideways scroll, screen-reader text inside the chips',
                      n3 >= 2 and w3['sw'] <= w3['vw'] and ins3 and all(ins3), [n3, w3, ins3])
            pg.close()
        pg, errs = open_ledger(b, 'en', 1700); errs_all += errs
        rm = row(pg, 'made-up multi kind'); w4 = width(pg)
        txt = rm.locator('[data-testid=ledger-cnp-tag]').first.text_content() if rm.locator('[data-testid=ledger-cnp-tag]').count() else ''
        check('R2-3 e: wide screen (1700 px) unchanged: the multi-kind row still shows its locked chips, each chip\'s text still names "(from the document)" for screen readers, no sideways scroll',
              rm.locator('[data-testid=ledger-cnp-tag]').count() == 2 and '(from the document)' in txt and w4['sw'] <= w4['vw'], [txt, w4])
        pg.close()
        check('R2-p: no page script error on the Ledger runs', not errs_all, errs_all)
        b.close()
except Exception as e:
    check('r2 runner finished without an exception', False, repr(e)[:300])
f = [r for r in results if not r[1]]
print('TOTAL %d PASS %d FAIL %d' % (len(results), len(results) - len(f), len(f)))
sys.exit(1 if f else 0)
