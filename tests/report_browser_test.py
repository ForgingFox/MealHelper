"""Berichte im Browser: Ansicht, PDF (Druck) und CSV. Erzeugt tests/out/bericht_*.pdf"""
import subprocess, time, json, sys, os, random, datetime as dt, base64, io
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'tests', 'out'); os.makedirs(OUT, exist_ok=True)
PORT = 8795; U = f'http://localhost:{PORT}/'
def photo(i):
  im = Image.new('RGB', (480, 360), (200 - i * 9 % 120, 150 + i * 7 % 90, 110)); d = ImageDraw.Draw(im); d.ellipse([110, 60, 370, 300], fill=(240, 230, 210)); d.text((20, 20), f'Testfoto {i}', fill=(0, 0, 0))
  b = io.BytesIO(); im.save(b, 'JPEG', quality=70); return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()
random.seed(7); today = dt.date.today(); meals, glucose, gid = [], [], 0
for back in range(13, -1, -1):
  day = today - dt.timedelta(days=back); ds = day.isoformat()
  for h, typ, name in [(7, 'Frühstück', 'Haferflocken'), (12, 'Mittag', 'Nudeln'), (19, 'Abend', 'Brot')]:
    if back == 0 and h > 7: continue
    late = random.random() < 0.3; start = random.randint(95, 145); bias = {'Frühstück': 25, 'Mittag': 5, 'Abend': -5}[typ]
    peak = random.randint(40, 80) + (30 if late else 0); end = bias + random.randint(-12, 12) + (25 if late else 0)
    bt = (dt.datetime.combine(day, dt.time(h)) + dt.timedelta(minutes=40 if late else -10)).strftime('%Y-%m-%dT%H:%M')
    kh = random.choice([40, 50, 60, 75])
    meals.append({'id': f'm{ds}{h}', 'name': name, 'type': typ, 'time': f'{ds}T{h:02d}:00', 'items': [], 'extraKh': str(kh), 'certainty': random.choice(['gewogen', 'Packung', 'geschätzt']), 'fatProtein': '', 'glucose': '', 'context': [], 'note': 'Restaurant; "groß"' if back == 1 and h == 19 else '', 'photo': photo(back * 3 + h) if back < 4 else '', 'bolusTime': bt, 'bolusUnits': f'{kh / 10 * 1.1:.1f}'.replace('.', ','), 'followUps': []})
    for mins, d in [(-5, 0), (45, peak * 0.8), (90, peak), (150, (peak + end) / 2), (225, end)]:
      gid += 1; t = dt.datetime.combine(day, dt.time(h)) + dt.timedelta(minutes=mins)
      glucose.append({'id': f'g{gid:04d}', 'value': int(start + d), 'time': t.strftime('%Y-%m-%dT%H:%M'), 'source': 'Import' if back < 7 else 'Sensor', 'note': ''})
data = {'app': 'mahlzeiten', 'version': 3, 'meals': meals, 'foods': [], 'glucose': glucose,
  'activity': [{'id': 'a1', 'kind': 'Sport', 'intensity': 'hoch', 'start': f'{(today - dt.timedelta(days=2)).isoformat()}T13:00', 'end': f'{(today - dt.timedelta(days=2)).isoformat()}T14:00', 'note': ''},
               {'id': 'a2', 'kind': 'Arbeit', 'intensity': 'mittel', 'start': f'{(today - dt.timedelta(days=1)).isoformat()}T08:00', 'end': f'{(today - dt.timedelta(days=1)).isoformat()}T16:30', 'note': ''}]}
path = os.path.join(OUT, 'bericht.json'); json.dump(data, open(path, 'w'))
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
try:
  with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', accept_downloads=True, locale='de-DE')
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.goto(U + '#daten'); pg.set_input_files('#import', path); pg.wait_for_selector('text=Sicherung eingelesen')
    pg.click('a[href="#bericht"]'); pg.wait_for_selector('.report')
    t = pg.inner_text('.report')
    for x in ['Zusammenfassung', 'Mahlzeiten an 14 Tagen', 'Bolus-Zeitpunkt', 'KE-Faktor nach Tageszeit', 'Frühstück', 'eher zu schwach', 'Gegebenes Insulin je KE', 'Sensor-Export', 'Arbeit']:
      assert x in t, (x, t[:1500])
    assert 'Alle Mahlzeiten' not in t
    def make_pdf(name):
      pg.click('#rPdf'); pg.wait_for_selector('#rDl')
      with pg.expect_download() as dl: pg.click('#rDl')
      assert dl.value.suggested_filename.startswith('mealhelper-bericht-') and dl.value.suggested_filename.endswith('.pdf')
      dl.value.save_as(os.path.join(OUT, name))
      info = subprocess.run(['pdfinfo', os.path.join(OUT, name)], capture_output=True, text=True); assert info.returncode == 0, info.stderr
      return subprocess.run(['pdftotext', '-layout', os.path.join(OUT, name), '-'], capture_output=True, text=True).stdout
    txt = make_pdf('bericht_kurz.pdf')
    for x in ['MealHelper · Bericht', 'Zusammenfassung', 'Bolus-Zeitpunkt', 'KE-Faktor nach Tageszeit', 'Frühstück', 'eher zu schwach', 'Seite 1 von', 'Mahlzeiten an 14 Tagen']:
      assert x in txt, (x, txt[:800])
    assert 'Alle Mahlzeiten' not in txt
    pg.screenshot(path=os.path.join(OUT, 'bericht_handy.png'), full_page=True)
    pg.click('[data-rfull="1"]'); pg.wait_for_selector('text=Alle Mahlzeiten'); pg.check('#rPhotos'); pg.wait_for_selector('#rPhotos:checked')
    txt = make_pdf('bericht_ausfuehrlich.pdf')
    assert 'Alle Mahlzeiten' in txt and 'Restaurant' not in txt and 'Haferflocken' in txt
    imgs = subprocess.run(['pdfimages', '-list', os.path.join(OUT, 'bericht_ausfuehrlich.pdf')], capture_output=True, text=True).stdout.strip().split('\n')[2:]
    assert len(imgs) >= 9, imgs
    # Zeitraum ändern
    d0 = (today - dt.timedelta(days=2)).isoformat(); pg.fill('#rFrom', d0); pg.dispatch_event('#rFrom', 'change'); pg.wait_for_selector('text=Mahlzeiten an 3 Tagen')
    pg.fill('#rTo', (today - dt.timedelta(days=5)).isoformat()); pg.dispatch_event('#rTo', 'change'); assert 'gültigen Zeitraum' in pg.inner_text('#rErr')
    pg.fill('#rTo', today.isoformat()); pg.dispatch_event('#rTo', 'change'); pg.wait_for_selector('text=Mahlzeiten an 3 Tagen'); time.sleep(0.3)
    # CSV
    for btn, name in [('#rCsvMeals', 'mahlzeiten.csv'), ('#rCsvValues', 'werte.csv')]:
      with pg.expect_download() as dl: pg.click(btn)
      dl.value.save_as(os.path.join(OUT, name))
    m = open(os.path.join(OUT, 'mahlzeiten.csv'), encoding='utf-8-sig', newline='').read().strip().split('\r\n')
    assert m[0].startswith('Datum;Uhrzeit;Art;Bezeichnung') and len(m) == 1 + 7, len(m)
    assert '"Restaurant; ""groß"""' in open(os.path.join(OUT, 'mahlzeiten.csv'), encoding='utf-8-sig', newline='').read()
    w = open(os.path.join(OUT, 'werte.csv'), encoding='utf-8-sig', newline='').read().strip().split('\r\n'); assert w[0].startswith('Typ;Datum') and len(w) > 30
    # Leerer Zeitraum
    pg.fill('#rFrom', '2020-01-01'); pg.fill('#rTo', '2020-01-02'); pg.dispatch_event('#rTo', 'change'); pg.wait_for_selector('text=keine Mahlzeiten erfasst')
    assert not errs, errs; print('BERICHT-BROWSER OK')
finally: srv.kill()
