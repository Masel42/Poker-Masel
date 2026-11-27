"""Desktop Chromium/WebKit regression QA. This is not a physical iPhone test."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
import argparse, contextlib, json, shutil, tempfile, traceback
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--output', type=Path, default=ROOT/'qa-results')
args = parser.parse_args()
OUT = args.output.resolve()
OUT.mkdir(parents=True, exist_ok=True)
results = []

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

def check(label, condition=True):
    assert condition, label
    print('PASS', label, flush=True)

def calculate(page, exact=True):
    page.locator('#run').click()
    page.wait_for_function("document.querySelector('#modeLabel').textContent !== '—'", timeout=120000)
    check('calculation method', ('Точный' if exact else 'Монте-Карло') in page.locator('#modeLabel').inner_text())
    values = [float(page.locator('#'+x).inner_text().strip('%')) for x in ('win','tie','lose')]
    check('win/tie/loss sum to 100%', abs(sum(values)-100)<.3)

def pick_cards(page, cards, use_touch=False):
    interact = (lambda target: target.tap()) if use_touch else (lambda target: target.click())
    interact(page.locator('#hole button').first)
    for card in cards:
        interact(page.locator(f'#picker .pick[aria-label="{card}"]'))
    interact(page.locator('#picker .pickerhead button'))

def exercise(p, name, base):
    browser = getattr(p, name).launch(headless=True)
    ctx = browser.new_context(viewport={'width':390,'height':844}, accept_downloads=True, service_workers='allow', has_touch=True)
    page = ctx.new_page()
    errors, workers = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('worker', lambda w: workers.append(w.url))
    page.goto(base+'/Other-App/')
    page.evaluate("""async () => {
      const c = await caches.open('poker-masel-v-other');
      await c.put('/Other-App/index.html', new Response('unrelated project'));
    }""")
    url = base+'/Poker-Masel/'
    check(name+' HTTP entry', page.goto(url).status==200)
    page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=30000)
    page.wait_for_function("document.querySelector('#offlineStatus').textContent.startsWith('Готово')", timeout=30000)
    check('relative SW scope', page.evaluate('navigator.serviceWorker.controller.scriptURL')==url+'sw.js')
    check('unrelated project cache preserved', page.evaluate("caches.has('poker-masel-v-other')"))
    manifest = page.evaluate("fetch('./manifest.webmanifest').then(r=>r.json())")
    for key in ('id','start_url','scope'):
        check('manifest '+key+' remains relative', manifest[key].startswith('./'))
    for icon in manifest['icons']:
        check('icon '+icon['sizes']+' available', page.evaluate('(path)=>fetch(path).then(r=>r.ok)', icon['src']))
    check('Apple standalone metadata', page.locator('meta[name="apple-mobile-web-app-capable"]').get_attribute('content')=='yes')
    check('hidden install prompt is hidden', not page.locator('#installApp').is_visible())
    check('no horizontal overflow at 390px', page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    check('input does not trigger iOS focus zoom', page.locator('#handName').evaluate('(el)=>parseFloat(getComputedStyle(el).fontSize)')>=16)
    check('no card text input', page.locator('#quickCards, #applyQuick').count()==0)
    page.locator('#hole button').first.tap()
    check('picker scrolls into view on touch', page.locator('#picker').evaluate('(el)=>{const r=el.getBoundingClientRect();return r.top>=-1&&r.bottom<=innerHeight+1}'))
    page.locator('#picker .pick[aria-label="A♠"]').tap()
    check('duplicate card disabled on next slot', page.locator('#picker .pick[aria-label="A♠"]').is_disabled())
    check('picker advances to next empty hero card', 'Ваша карта 2' in page.locator('#picker h3').inner_text())
    page.locator('#undo').tap()
    check('undo restores empty cards', page.locator('#hole .empty').count()==2 and page.locator('#picker').is_hidden())
    pick_cards(page, ('A♠','K♠','Q♠','J♠','2♦','A♥','A♦'), use_touch=True)
    check('touch entry sets hero, board, and opponent cards', page.locator('#hole .empty, #board .empty, #villain .empty').count()==0)
    page.locator('#hole button').first.click()
    page.locator('#picker .pick[aria-label="10♠"]').click()
    check('persistent card picker', page.locator('#picker').is_visible())
    page.locator('#picker .pickerhead button').click()
    page.locator('#undo').click()
    calculate(page)
    check('background worker started', len(workers)>0)
    check('next-card map', page.locator('#nextMap .nextcard').count()==52)
    check('EV scenarios and equity timeline', page.locator('#evScenarios .ev-row').count()==5 and page.locator('#trailPlot svg circle').count()==1)
    page.locator('#handName').fill('QA synthetic hand')
    page.locator('#handNotes').fill('Synthetic test data only')
    page.locator('#save').click()
    check('local history saved', page.locator('.historyitem').count()==1)
    with page.expect_download() as dl:
        page.locator('#exportHistory').click()
    payload = json.loads(Path(dl.value.path()).read_text(encoding='utf-8'))
    check('JSON export', payload['format']=='poker-masel' and len(payload['history'])==1)
    page.reload()
    check('history survives reload', page.locator('.historyitem').count()==1)
    page.locator('#historySearch').fill('no such hand')
    check('history search', page.locator('.historyitem').count()==0)
    page.locator('#historySearch').fill('')
    for width, height in ((320,568),(375,667),(430,932),(844,390),(1280,900)):
        page.set_viewport_size({'width':width,'height':height})
        if not page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'):
            print(page.evaluate("""() => [...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,15).map(el=>({tag:el.tagName,id:el.id,cls:el.className,right:el.getBoundingClientRect().right}))"""), flush=True)
            page.screenshot(path=str(OUT/(name+'-overflow.png')), full_page=True)
        check(f'no horizontal overflow at {width}x{height}', page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    page.set_viewport_size({'width':390,'height':844})
    page.locator('#history .historyitem button').first.click()
    for _ in range(3): page.locator('#plus').click()
    page.locator('#iterations').select_option('50000')
    page.locator('#run').click()
    page.locator('#cancel').click()
    page.wait_for_function("document.querySelector('#cancel').classList.contains('hidden')", timeout=15000)
    check('calculation cancellation', 'остановлен' in page.locator('#status').inner_text())
    page.screenshot(path=str(OUT/(name+'-mobile.png')), full_page=True)
    # Neither a missing URL nor an unrelated HTML file may poison the app shell.
    check('missing URL remains 404 online', page.goto(url+'missing.html').status==404)
    page.goto(url+'other.html')
    ctx.set_offline(True)
    page.goto(url+'index.html', wait_until='domcontentloaded')
    check('offline app shell preserved', page.locator('#hole button').first.is_visible() and page.locator('#quickCards').count()==0)
    pick_cards(page, ('A♠','K♥','Q♦','J♥','2♣'), use_touch=True)
    page.locator('#iterations').select_option('2000')
    calculate(page, exact=False)
    page.goto(url, wait_until='domcontentloaded')
    check('offline directory entry reload', page.locator('#hole button').first.is_visible())
    ctx.set_offline(False)
    # Import into a clean origin storage context; user browser data is never opened.
    fresh = browser.new_context(service_workers='allow', accept_downloads=True)
    other = fresh.new_page()
    other.on('pageerror', lambda e: errors.append(str(e)))
    other.goto(url)
    other.locator('#importFile').set_input_files({'name':'synthetic.json','mimeType':'application/json','buffer':json.dumps(payload).encode()})
    other.wait_for_function("document.querySelector('#historyStatus').textContent.includes('Импортировано')")
    check('JSON import into fresh context', other.locator('.historyitem').count()==1)
    other.locator('#importFile').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'{broken'})
    other.wait_for_function("document.querySelector('#historyStatus').textContent.includes('Импорт не выполнен')")
    check('bad import preserves history', other.locator('.historyitem').count()==1)
    fresh.close()
    check('no JavaScript page errors', not errors)
    ctx.close()
    # Standalone file mode remains supported without a server or external scripts.
    filectx = browser.new_context()
    filepage = filectx.new_page()
    filepage.on('pageerror', lambda e: errors.append(str(e)))
    filepage.goto((ROOT/'index.html').as_uri())
    pick_cards(filepage, ('A♠','K♠','Q♠','J♠','2♦','A♥','A♦'))
    calculate(filepage)
    check('standalone file mode has no script errors', not errors)
    filectx.close()
    browser.close()

with tempfile.TemporaryDirectory(prefix='poker-qa-') as temporary:
    directory = Path(temporary)
    app = directory/'Poker-Masel'
    app.mkdir()
    for asset in ('index.html','sw.js','manifest.webmanifest'):
        shutil.copy2(ROOT/asset, app/asset)
    shutil.copytree(ROOT/'icons', app/'icons')
    (app/'other.html').write_text('<!doctype html><title>Other document</title>Not the app', encoding='utf-8')
    (directory/'Other-App').mkdir()
    (directory/'Other-App'/'index.html').write_text('<!doctype html><title>Unrelated app</title>', encoding='utf-8')
    server = ThreadingHTTPServer(('127.0.0.1',0), partial(Handler,directory=str(directory)))
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as p:
            for engine in ('chromium','webkit'):
                print('\nENGINE', engine, flush=True)
                try:
                    exercise(p, engine, f'http://127.0.0.1:{server.server_port}')
                    results.append({'engine':engine,'status':'PASS'})
                except Exception:
                    traceback.print_exc()
                    results.append({'engine':engine,'status':'FAIL'})
    finally:
        server.shutdown()
        server.server_close()
(OUT/'browser-results.json').write_text(json.dumps({'physical_iPhone_tested':False,'results':results},indent=2),encoding='utf-8')
assert all(r['status']=='PASS' for r in results), results
