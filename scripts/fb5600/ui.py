# FB5600 section U (t98): the refusal of an old copy on the Order Management screen in Chromium, saved language English and Arabic. Made-up
# data (seed.mjs). Prints one PASS FBnnnn or FAIL FBnnnn line per check. Env: BASE, OUT_DIR (the data folder is next to it), CHROME.
import json, os, re, urllib.request
from playwright.sync_api import sync_playwright
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
B = os.environ['BASE']; DATA = os.path.join(os.path.dirname(os.environ['OUT_DIR']), 'data')
db = lambda: json.load(open(DATA + '/db.json', encoding='utf-8'))
USERS = {u['username']: u for u in db()['users']}
order = lambda i: next(o for o in db()['orders'] if o['id'] == i)
def check(i, name, bad): print('PASS' if not bad else 'FAIL', i, name + (': ' + '; '.join(bad)[:500] if bad else ''), flush=True)
def put(i, body):
    rq = urllib.request.Request(B + '/api/v1/orders/' + i, method='PUT', data=json.dumps(body).encode(), headers={'content-type': 'application/json', 'x-user': 'sales1'})
    with urllib.request.urlopen(rq) as r: return r.status
with sync_playwright() as p:
  for lang, i, id_ in (('en', 'oen', 'FB5660'), ('ar', 'oar', 'FB5661')):
    b = p.chromium.launch(executable_path=CHROME); bad = []
    try:
      pg = b.new_context(viewport={'width': 1500, 'height': 1000}).new_page(); errs = []; saves = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
      pg.on('response', lambda r: saves.append(r.status) if r.request.method == 'PUT' and r.url.endswith('/orders/' + i) else None)
      pg.goto(B + '/'); pg.wait_for_timeout(600)
      pg.evaluate("a => { ['global','sourcing','orders'].forEach(k => localStorage.setItem('nexus_lang_'+k, a[0])); localStorage.setItem('nexus_user', JSON.stringify(a[1])); }", [lang, USERS['adm1']])
      pg.reload(); pg.wait_for_timeout(2500)
      pg.locator(':is(button,a):has(.fa-clipboard-list):visible').first.click(); pg.wait_for_timeout(1500)
      pg.locator('button:has-text("Logged"):visible').first.click(); pg.wait_for_timeout(1200)
      pg.locator(f'tr:has-text("REF-{i[1:]}") button:has-text("Resume")').first.click(); pg.wait_for_timeout(1500)
      if put(i, {'notes': 'saved by another user'}) != 200: bad.append('the save of the other user failed')
      f = pg.locator('input[placeholder="e.g. Project Alpha"]:visible').first; f.fill('typed ' + lang)
      pg.locator('button[type="submit"]:visible').first.click(); pg.wait_for_timeout(2500)
      m = pg.locator('[data-message-type="error"]'); t = m.first.text_content() if m.count() else ''
      en, ar = t.find('This order was changed by someone else'), re.search('[\u0600-\u06ff]', t)
      if saves != [409]: bad.append(f'answers {saves}')
      if en < 0 or not ar or ar.start() < en: bad.append('message: ' + (t or pg.locator('[data-message-type]').all_text_contents().__str__()))
      if not f.count() or f.input_value() != 'typed ' + lang: bad.append('the form lost what was typed')
      if order(i).get('projectName') or order(i).get('notes') != 'saved by another user': bad.append('the stored order changed')
      bad += errs
    except Exception as e: bad.append('error ' + str(e)[:300])
    check(id_, f'saved language {lang}: an old copy saved on the order screen is refused in English, then Arabic; the form stays as typed', bad); b.close()
