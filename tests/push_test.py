"""Push-Ablauf der App mit nachgebildeter Erlaubnis, Abo und Server (kein echtes iPhone nötig)."""
import subprocess, time, json, sys, os
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PORT = 8793; U = f'http://localhost:{PORT}/'
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
FAKE = """
Object.defineProperty(navigator, 'standalone', { get: () => true });
Object.defineProperty(Notification, 'permission', { get: () => window.__perm || 'default' });
Notification.requestPermission = async () => (window.__perm = 'granted');
const fake = { endpoint: 'https://web.push.apple.com/QFAKE', options: {}, toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) } }; }, unsubscribe: async () => true };
PushManager.prototype.subscribe = async () => fake; PushManager.prototype.getSubscription = async () => window.__perm === 'granted' ? fake : null;
"""
try:
  with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(FAKE)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: d.accept())
    calls = []
    pg.route('**/push-config.json', lambda r: r.fulfill(json={'pushServer': 'https://push.example.workers.dev'}))
    def server(r):
      body = json.loads(r.request.post_data) if r.request.post_data else None
      calls.append((r.request.url.split('.dev')[1], body)); r.fulfill(json={'publicKey': 'B' + 'A' * 86} if 'vapid' in r.request.url else {'ok': True}, headers={'Access-Control-Allow-Origin': '*'})
    pg.route('https://push.example.workers.dev/**', server)
    pg.goto(U + '#daten'); pg.wait_for_selector('#pushOn'); pg.click('#pushOn'); pg.wait_for_selector('#pushTest')
    pg.screenshot(path=os.path.join(ROOT, 'tests', 'out', 'push.png'), full_page=True)
    pg.click('#pushTest'); pg.wait_for_selector('text=Test verschickt')
    assert calls[0][0] == '/vapid' and calls[1][0] == '/schedule' and calls[1][1]['id'] == 'test', calls
    # Mahlzeit mit "Bolus kommt noch"
    calls.clear(); t0 = time.time() * 1000
    pg.goto(U + '#heute'); pg.click('#nav .plus'); pg.click('#tMeal'); pg.fill('#extra', '40'); pg.click('[data-bolus=later]'); pg.click('#save'); pg.wait_for_selector('.remind'); time.sleep(0.5)
    sched = {c[1]['id'].split(':')[0]: c[1] for c in calls if c[0] == '/schedule'}
    assert set(sched) == {'bolus', 'nach'}, calls
    assert abs(sched['bolus']['at'] - (t0 + 20 * 60000)) < 30000 and sched['nach']['at'] > t0 + 115 * 60000
    assert all('40' not in x['title'] + x['body'] and set(x) == {'subscription', 'id', 'at', 'title', 'body'} for x in sched.values()), 'keine Gesundheitsdaten an den Server'
    assert sched['bolus']['subscription']['endpoint'].startswith('https://web.push.apple.com/')
    mid = sched['bolus']['id'].split(':')[1]
    # Bolus nachgetragen -> Erinnerung aufheben
    calls.clear(); pg.click('.remind'); pg.wait_for_selector('#bolusNowD'); pg.click('#bolusNowD'); pg.wait_for_selector('#bolusNowD', state='detached'); time.sleep(1);
    assert ('/cancel', ) == (calls[0][0],) and calls[0][1]['id'] == f'bolus:{mid}', calls
    # Zucker 2 h später -> 2-h-Erinnerung aufheben
    calls.clear(); pg.goto(U + '#bz'); pg.fill('#value', '130')
    later = time.strftime('%Y-%m-%dT%H:%M', time.localtime(time.time() + 2 * 3600)); pg.fill('#time', later); pg.click('#save'); pg.wait_for_selector('#daykh'); time.sleep(0.5)
    assert any(c[0] == '/cancel' and c[1]['id'] == f'nach:{mid}' for c in calls), calls
    # Ausschalten
    pg.goto(U + '#daten'); pg.click('#pushOff'); pg.wait_for_selector('#pushOn')
    calls.clear(); pg.goto(U + '#heute'); pg.click('#nav .plus'); pg.click('#tMeal'); pg.fill('#extra', '10'); pg.click('[data-bolus=later]'); pg.click('#save'); pg.wait_for_selector('#daykh'); time.sleep(0.5)
    assert not [c for c in calls if c[0] == '/schedule'], 'nach dem Ausschalten keine Erinnerungen'
    # Ohne Server: Speichern klappt trotzdem
    pg.unroute('https://push.example.workers.dev/**'); pg.route('https://push.example.workers.dev/**', lambda r: r.abort())
    pg.goto(U + '#heute'); pg.click('#nav .plus'); pg.click('#tMeal'); pg.fill('#extra', '5'); pg.click('[data-bolus=now]'); pg.click('#save'); pg.wait_for_selector('#daykh')
    assert not errs, errs; print('PUSH OK')
finally: srv.kill()
