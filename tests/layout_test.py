"""Layout bei verschiedenen Breiten: nichts darf überlappen oder über den Rand ragen.
Datumsfelder bekommen wie auf dem iPhone eine feste Mindestbreite. 300 px ≈ iPhone mit vergrößerter Schrift."""
import subprocess, time, json, sys, os
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'tests', 'out'); os.makedirs(OUT, exist_ok=True)
PORT = 8794; U = f'http://localhost:{PORT}/'
WIDTHS = [300, 320, 375, 390, 430, 768, 1280]
IOS_LIKE = 'input[type=date]{min-width:140px !important} input[type=datetime-local]{min-width:245px !important} input[type=time]{min-width:110px !important}'
CHECK = """() => {
  const W = innerWidth, bad = [];
  const name = el => el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') + (el.dataset && Object.keys(el.dataset)[0] ? `[${Object.keys(el.dataset)[0]}]` : '');
  const inScroller = el => { for (let p = el.parentElement; p; p = p.parentElement) if (['auto', 'scroll'].includes(getComputedStyle(p).overflowX)) return true; return false; };
  for (const el of document.querySelectorAll('main *, nav *')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || inScroller(el)) continue;
    if (r.right > W + 1 || r.left < -1) bad.push('über den Rand: ' + name(el) + ` (${Math.round(r.left)}–${Math.round(r.right)} bei ${W})`);
  }
  for (const el of document.querySelectorAll('main input, main select, main textarea, main button, main img, main svg, main .btn')) {
    const r = el.getBoundingClientRect(), pr = el.parentElement.getBoundingClientRect(); if (!r.width) continue;
    if (r.right > pr.right + 1 || r.left < pr.left - 1) bad.push('ragt aus seinem Feld: ' + name(el) + ` (${Math.round(r.width)} px in ${Math.round(pr.width)} px)`);
  }
  for (const box of document.querySelectorAll('.two, .three, .tiles, .seg, .row, .chips, nav, .hero')) {
    const kids = [...box.children].filter(k => getComputedStyle(k).position !== 'absolute').map(k => [k, k.getBoundingClientRect()]).filter(([, r]) => r.width && r.height);
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const a = kids[i][1], b = kids[j][1];
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 1 && oy > 1) bad.push('überlappt: ' + name(kids[i][0]) + ' / ' + name(kids[j][0]) + ' in ' + name(box));
    }
  }
  return [...new Set(bad)];
}"""
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
data = {'app': 'mahlzeiten', 'version': 3,
  'foods': [{'id': 'f1', 'name': 'Bauernbrot vom Bäcker am Markt', 'kh': 50, 'portions': [{'name': 'Scheibe', 'grams': 50}], 'source': 'selbst'}],
  'meals': [{'id': 'm1', 'name': 'Nudeln Bolognese mit Parmesan', 'type': 'Mittag', 'time': time.strftime('%Y-%m-%dT12:00'), 'items': [{'foodId': 'f1', 'name': 'Bauernbrot vom Bäcker am Markt', 'per100': 50, 'portions': [{'name': 'Scheibe', 'grams': 50}], 'mode': 'portion', 'portion': {'name': 'Scheibe', 'grams': 50}, 'amount': 3}],
    'extraKh': '', 'certainty': 'gewogen', 'fatProtein': '', 'glucose': '', 'context': [], 'note': '', 'photo': '', 'bolusTime': time.strftime('%Y-%m-%dT12:10'), 'bolusUnits': '', 'followUps': [{'kind': 'kh', 'amount': 15, 'time': time.strftime('%Y-%m-%dT13:00')}]}],
  'glucose': [{'id': 'g1', 'value': 118, 'time': time.strftime('%Y-%m-%dT11:55'), 'source': 'Sensor', 'note': ''}, {'id': 'g2', 'value': 160, 'time': time.strftime('%Y-%m-%dT13:30'), 'source': 'Sensor', 'note': ''}],
  'activity': [{'id': 'a1', 'kind': 'Leichte Aktivität', 'intensity': 'niedrig', 'start': time.strftime('%Y-%m-%dT14:00'), 'end': time.strftime('%Y-%m-%dT15:00'), 'note': ''}]}
path = os.path.join(OUT, 'layout.json'); json.dump(data, open(path, 'w'))
problems = {}
try:
  with sync_playwright() as p:
    b = p.chromium.launch()
    for w in WIDTHS:
      ctx = b.new_context(viewport={'width': w, 'height': 800}, service_workers='block', locale='de-DE'); pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
      pg.route('https://fastly.jsdelivr.net/**', lambda r: r.abort())
      pg.goto(U + '#daten'); pg.set_input_files('#import', path); pg.wait_for_selector('text=Sicherung eingelesen')
      pg.add_style_tag(content=IOS_LIKE)
      screens = {
        'heute': lambda: pg.goto(U + '#heute'), 'neu': lambda: pg.goto(U + '#neu'),
        'erfassen': lambda: (pg.goto(U + '#neu'), pg.click('[data-recent]'), pg.click('[data-bolus=given]'), pg.click('details.more summary'), pg.check('#actOn')),
        'detail': lambda: pg.goto(U + '#detail/m1'), 'mahlzeiten': lambda: pg.goto(U + '#mahlzeiten'), 'auswertung': lambda: pg.goto(U + '#auswertung'),
        'lebensmittel': lambda: pg.goto(U + '#lebensmittel'), 'lm': lambda: (pg.goto(U + '#lebensmittel'), pg.click('[data-use]')),
        'scan': lambda: pg.goto(U + '#scan'), 'bericht': lambda: pg.goto(U + '#bericht'), 'bericht_voll': lambda: (pg.goto(U + '#bericht'), pg.click('[data-rfull="1"]'), pg.wait_for_selector('text=Alle Mahlzeiten')), 'daten': lambda: pg.goto(U + '#daten'), 'bz': lambda: pg.goto(U + '#bz/g1'), 'akt': lambda: pg.goto(U + '#akt/a1')}
      for n, open_ in screens.items():
        open_(); pg.add_style_tag(content=IOS_LIKE); time.sleep(0.25)
        bad = pg.evaluate(CHECK)
        if bad: problems[f'{w}px {n}'] = bad
        if n in ('erfassen', 'detail', 'heute') and w in (300, 390, 768): pg.screenshot(path=os.path.join(OUT, f'layout_{n}_{w}.png'), full_page=True)
      ctx.close()
  for k, v in problems.items(): print(k); [print('   ', x) for x in v[:6]]
  print('LAYOUT OK' if not problems else f'{len(problems)} Ansichten mit Problemen'); sys.exit(1 if problems else 0)
finally: srv.kill()
