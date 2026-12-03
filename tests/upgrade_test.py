"""Alte Datenbank (Version 1) muss beim Start ohne Datenverlust übernommen werden."""
import subprocess, time, sys, os
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PORT = 8791
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
try:
  with sync_playwright() as p:
    pg = p.chromium.launch().new_context(service_workers='block').new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'http://localhost:{PORT}/blank')
    pg.evaluate("""() => new Promise(ok => { const r = indexedDB.open('mahlzeiten', 1); r.onupgradeneeded = () => { r.result.createObjectStore('meals',{keyPath:'id'}).put({id:'m1',name:'Alt',type:'Mittag',time:'2026-11-01T12:00',items:[],extraKh:'40',certainty:'geschätzt',fatProtein:'',glucose:'120',context:[],note:'',photo:''}); r.result.createObjectStore('foods',{keyPath:'id'}).put({id:'f1',name:'Altes Brot',kh:50,portions:[]}); }; r.onsuccess = () => { r.result.close(); ok(); }; })""")
    pg.goto(f'http://localhost:{PORT}/#lebensmittel'); pg.wait_for_selector('text=Altes Brot')
    pg.goto(f'http://localhost:{PORT}/#detail/m1'); pg.wait_for_selector('#bolusNowD'); pg.click('#edit'); pg.wait_for_selector('[data-bolus=later][aria-pressed=true]')
    pg.goto(f'http://localhost:{PORT}/#mahlzeiten'); pg.wait_for_selector('a.meal')
    assert not errs, errs; print('UPGRADE OK')
finally: srv.kill()
