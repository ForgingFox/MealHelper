"""Ablauftests im Browser (Python 3 + Playwright mit Chromium).
Aufruf: python3 tests/browser_test.py  -> Bildschirmfotos landen in tests/out/"""
import subprocess, time, json, sys, os
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'tests', 'out'); os.makedirs(OUT, exist_ok=True)
PORT = 8790; U = f'http://localhost:{PORT}/'
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
shot = lambda pg, n, full=True: pg.screenshot(path=os.path.join(OUT, n + '.png'), full_page=full)
try:
  with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', accept_downloads=True, locale='de-DE')
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.route('https://fastly.jsdelivr.net/**', lambda r: r.abort())
    pg.route('https://world.openfoodfacts.org/**', lambda r: r.fulfill(json={"status": 1, "product": {"product_name": "Test <b>x</b>", "nutriments": {"fat_100g": 2}}}, headers={'Access-Control-Allow-Origin': '*'}))
    plus = lambda: (pg.goto(U + '#heute'), pg.click('#nav .plus'), pg.wait_for_selector('#tMeal'))
    # Lebensmittel
    pg.goto(U + '#lebensmittel'); pg.click('#new'); pg.fill('#name', 'Bauernbrot'); pg.fill('[data-n=kh]', '50'); pg.click('#addp'); pg.fill('[data-pn="0"]', 'Scheibe'); pg.fill('[data-pg="0"]', '50'); pg.click('#save'); pg.wait_for_selector('[data-use]')
    # Mahlzeit über das Plus
    plus(); shot(pg, 'neu_leer'); pg.click('#tMeal'); pg.click('#pick'); pg.click('[data-use]')
    pg.fill('[data-amount="0"]', '3'); assert pg.inner_text('#sum') == '75 g' and pg.inner_text('#sumKe') == '7,5 KE'
    pg.click('[data-certainty=gewogen]'); pg.click('#save'); assert 'Bolus' in pg.inner_text('#err')
    pg.click('[data-bolus=now]'); assert 'Bolus' in pg.inner_text('#gap'); pg.fill('#bzBefore', '110'); shot(pg, 'erfassen')
    pg.click('#save'); pg.wait_for_selector('#daykh'); t = pg.inner_text('#view'); assert '75 g' in t and 'Zucker 110 mg/dl' in t and 'Bolus pünktlich' in t, t
    # Zuletzt gegessen, Bolus kommt noch -> Erinnerung
    plus(); pg.wait_for_selector('[data-recent]'); shot(pg, 'neu'); pg.click('[data-recent]'); assert pg.inner_text('#sum') == '75 g'
    pg.click('[data-bolus=later]'); assert 'Erinnerung' in pg.inner_text('#gap'); pg.click('#save'); pg.wait_for_selector('.remind')
    assert 'Bolus für Bauernbrot noch eintragen' in pg.inner_text('.remind'); shot(pg, 'heute')
    pg.click('.remind'); pg.wait_for_selector('#bolusNowD'); pg.click('#bolusNowD'); pg.wait_for_selector('.ring'); shot(pg, 'detail')
    pg.goto(U + '#heute'); pg.wait_for_selector('#daykh'); assert pg.locator('.remind').count() == 0
    # Bearbeiten übernimmt den Bolus als "gegeben"
    pg.click('a.meal >> nth=0'); pg.click('#edit'); pg.wait_for_selector('[data-bolus=given][aria-pressed=true]'); assert pg.locator('#bolusTime').count() == 1; pg.click('#cancel')
    # Mahlzeit mit Aktivität über "Mehr"
    plus(); pg.click('#tMeal'); pg.fill('#extra', '20'); pg.click('[data-bolus=given]'); pg.click('details.more summary'); pg.check('#actOn'); pg.click('[data-akind=Arbeit]'); pg.click('[data-alevel=hoch]')
    assert pg.locator('details.more[open]').count() == 1; pg.click('#save'); pg.wait_for_selector('#daykh'); assert 'Arbeit · hoch' in pg.inner_text('#view')
    # Zucker- und Aktivitätskachel
    plus(); pg.click('text=Zucker'); pg.wait_for_selector('#value'); assert 'Zeitpunkt' in pg.inner_text('#view'); pg.fill('#value', '12,5'); pg.click('#save'); assert 'ganzen Wert' in pg.inner_text('#err'); pg.fill('#value', '140'); pg.click('#save'); pg.wait_for_selector('#daykh')
    plus(); pg.click('a.tile >> text=Aktivität'); pg.wait_for_selector('[data-kind]'); pg.click('#save'); pg.wait_for_selector('text=Sport · mittel')
    # Barcode ohne KH-Angabe
    pg.goto(U + '#scan'); pg.fill('#code', '4000000000000'); pg.click('#find'); pg.wait_for_selector('[data-n=kh]'); assert pg.input_value('[data-n=kh]') == ''; pg.click('#save'); assert 'nötig' in pg.inner_text('#err')
    # Auswertung lädt
    pg.goto(U + '#auswertung'); pg.wait_for_selector('.legend')
    # Sicherung
    pg.goto(U + '#daten'); pg.wait_for_selector('#export')
    with pg.expect_download() as dl: pg.click('#export')
    path = os.path.join(OUT, 'backup.json'); dl.value.save_as(path); j = json.load(open(path))
    assert len(j['meals']) == 3 and len(j['glucose']) == 2 and len(j['activity']) == 2 and len(j['foods']) == 1, {k: len(v) for k, v in j.items() if isinstance(v, list)}
    assert not any(k in m for m in j['meals'] for k in ('bolusMode', 'bzBefore', 'act', 'editing', 'moreOpen'))
    q = b.new_context().new_page(); q.on('dialog', lambda d: d.accept()); q.goto(U + '#daten'); q.set_input_files('#import', path); q.wait_for_selector('text=Sicherung eingelesen')
    # Offline-Start
    c3 = b.new_context(); o = c3.new_page(); o.goto(U); o.evaluate('navigator.serviceWorker.ready.then(() => 1)'); o.wait_for_function('navigator.serviceWorker.controller !== null', timeout=15000); c3.set_offline(True); o.reload(); o.wait_for_selector('#nav .plus')
    assert not errs, errs
    print('BROWSER OK')
finally: srv.kill()
