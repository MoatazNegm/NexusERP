"""fb4100 shared helpers: start the private server, API calls with a made-up user, a headless browser."""
import json, os, subprocess, sys, time, urllib.request, urllib.error

PORT = int(os.environ.get('FBPORT', '5481'))
BASE = 'http://127.0.0.1:%d' % PORT

class Server:
    def __init__(self, tree, run):
        self.tree, self.run = tree, run

    def __enter__(self):
        self.stop_log = open(os.path.join(self.run, 'server.log'), 'w')
        env = dict(os.environ, PORT=str(PORT), DB_PATH=os.path.join(self.run, 'db.json'),
                   UPLOADS_PATH=os.path.join(self.run, 'uploads'), TURSO_ENABLED='0')
        self.p = subprocess.Popen(['node', 'server.js'], cwd=self.tree, env=env, stdout=self.stop_log,
                                  stderr=subprocess.STDOUT)
        for _ in range(120):
            try:
                urllib.request.urlopen(BASE + '/', timeout=2)
                return self
            except urllib.error.HTTPError:
                return self
            except Exception:
                if self.p.poll() is not None:
                    break
                time.sleep(0.5)
        self.p.kill()
        raise SystemExit('server did not start, see %s/server.log' % self.run)

    def __exit__(self, *a):
        self.p.terminate()
        try:
            self.p.wait(15)
        except subprocess.TimeoutExpired:
            self.p.kill()

_cookies = {}

def _send(method, path, body, cookie):
    req = urllib.request.Request(BASE + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json', 'Cookie': cookie})
    try:
        r = urllib.request.urlopen(req, timeout=30)
        return r.status, json.loads(r.read() or b'null'), r.headers
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw), e.headers
        except Exception:
            return e.code, raw[:300].decode('utf8', 'replace'), e.headers

def api(run, user, method, path, body=None):
    """API call as a made-up user, signed in with its made-up password."""
    if user not in _cookies:
        s, r, h = _send('POST', '/api/v1/login', {'username': user, 'password': open(os.path.join(run, 'pw')).read()}, '')
        if s != 200:
            raise SystemExit('sign-in failed for the made-up user %s: %s' % (user, s))
        _cookies[user] = h.get('Set-Cookie', '').split(';')[0]
    return _send(method, path, body, _cookies[user])[:2]

def act(run, user, oid, action, payload=None):
    return api(run, user, 'POST', '/api/v1/orders/%s/dispatch-action' % oid, {'action': action, 'payload': payload or {}})

CHROME = '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'

def login(browser, run, user, width=1400, height=1000, lang=None):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, accept_downloads=True, locale='en-US')
    # no outside network: the icon stylesheet is replaced by boxes of the usual icon size, so layout widths stay close to real
    ctx.route('https://cdnjs.cloudflare.com/**', lambda r: r.fulfill(content_type='text/css',
              body='.fa-solid{display:inline-block;width:1.25em;height:1em;flex-shrink:0}'))
    page = ctx.new_page()
    page.set_default_timeout(20000)
    page.goto(BASE + '/')
    pw = open(os.path.join(run, 'pw')).read()
    page.locator('input[type=password]').first.wait_for()
    page.locator('input[type=text], input:not([type])').first.fill(user)
    page.locator('input[type=password]').first.fill(pw)
    page.locator('input[type=password]').first.press('Enter')
    page.locator('input[type=password]').first.wait_for(state='detached')
    page.wait_for_timeout(1500)
    page.mouse.move(width - 5, height // 2)  # the menu opens on hover; keep the pointer off it
    return page

def nav(page, icon):
    page.locator('nav button:has(i.%s)' % icon).first.click()
    size = page.viewport_size
    page.mouse.move(size['width'] - 5, size['height'] // 2)
    page.wait_for_timeout(1500)

def flat(s):
    return ' '.join(str(s).split())
