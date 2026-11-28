"""Desktop Chromium/WebKit regression QA. This is not a physical iPhone test."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
import argparse, json, shutil, tempfile, traceback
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

def pick_cards(page, cards, use_touch=False, slot='#hole button'):
    interact = (lambda target: target.tap()) if use_touch else (lambda target: target.click())
    interact(page.locator(slot).first)
    for card in cards:
        interact(page.locator(f'#picker .pick[aria-label="{card}"]'))
    interact(page.locator('#picker .pickerhead button'))

def exercise(p, name, base):
    browser = getattr(p, name).launch(headless=True)
    ctx = browser.new_context(viewport={'width':390,'height':844}, service_workers='allow', has_touch=True)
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
    check('only the calculator and two references are shown', page.locator('.grid > section').count()==4)
    check('no text input or advanced controls', page.locator('input, select, textarea, #history, #evScenarios').count()==0)
    check('starts at preflop', page.locator('#stages .active').inner_text()=='Префлоп')
    check('board is visually above hero cards', page.locator('#board').bounding_box()['y']<page.locator('#hole').bounding_box()['y'])
    check('opponent odds hidden before calculation', page.locator('#threatSection').is_hidden())
    cells=page.locator('#preflop-table td')
    check('169 distinct types in preflop table', len(set(cells.all_text_contents()))==169)
    check('13 pairs, 78 suited and 78 offsuit types', [page.locator(f'#preflop-table td.{group}').count() for group in ('pair','suited','offsuit')]==[13,78,78])
    check('ten correctly ordered five-card examples', page.locator('.rank-example').evaluate_all("""rows => {
      const examples = rows.map(row => PokerCore.evaluate([...row.children].map(card => PokerCore.parseCard(card.textContent))));
      return examples.length === 10 && examples[0][0] === 8 && examples[0][1] === 14 && examples.every((rank, i) => !i || PokerCore.compare(examples[i-1], rank) > 0);
    }"""))
    page.locator('#hole button').first.tap()
    check('picker scrolls into view on touch', page.locator('#picker').evaluate('(el)=>{const r=el.getBoundingClientRect();return r.top>=-1&&r.bottom<=innerHeight+1}'))
    page.locator('#picker .pick[aria-label="A♠"]').tap()
    check('duplicate card disabled on next slot', page.locator('#picker .pick[aria-label="A♠"]').is_disabled())
    check('picker advances to next empty hero card', 'Ваша карта 2' in page.locator('#picker h3').inner_text())
    page.locator('#undo').tap()
    check('undo restores empty cards', page.locator('#hole .empty').count()==2 and page.locator('#picker').is_hidden())
    pick_cards(page, ('A♠','K♠','A♥','A♦'), use_touch=True)
    check('selected hand is highlighted in preflop matrix', page.locator('#preflop-table [aria-current="true"]').inner_text()=='AKs')
    calculate(page, exact=False)
    check('preflop plot has a first point', page.locator('#trailPlot circle').count()==1)
    page.get_by_role('button', name='Флоп', exact=True).tap()
    check('preflop point stays visible while entering the flop', page.locator('#trailPlot circle').count()==1)
    pick_cards(page, ('Q♠','J♠','2♦'), use_touch=True, slot='#board button')
    check('touch entry sets hero, board, and opponent cards', page.locator('#hole .empty, #board .empty, #villain .empty').count()==0)
    page.locator('#hole button').first.click()
    page.locator('#picker .pick[aria-label="10♠"]').click()
    check('persistent card picker', page.locator('#picker').is_visible())
    page.locator('#picker .pickerhead button').click()
    page.locator('#undo').click()
    calculate(page)
    check('exact opponent win odds by combination', page.locator('#threatList dt').all_text_contents()==['Пара','Две пары','Тройка','Фулл-хаус'] and
          [''.join(value.split()) for value in page.locator('#threatList dd').all_text_contents()]==['25,45%','23,64%','2,42%','1,82%'])
    check('background worker started', len(workers)>0)
    check('next-card map', page.locator('#nextMap .nextcard').count()==52)
    check('equity chart joins preflop and flop', page.locator('#trailPlot circle').count()==2)
    percentages=[float(value.strip('%')) for value in page.locator('#handdist strong').all_text_contents()]
    check('final hand distribution sums to 100%', bool(percentages) and abs(sum(percentages)-100)<.5)
    page.locator('#nextMap .nextcard:not(:disabled)').first.tap()
    check('next-card map advances to turn', page.locator('#stages .active').inner_text()=='Тёрн')
    check('opponent odds reset when cards change', page.locator('#threatSection').is_hidden())
    calculate(page)
    check('turn adds third equity point', page.locator('#trailPlot circle').count()==3)
    page.locator('header').click();page.keyboard.press('Control+z')
    check('Ctrl+Z returns to flop', page.locator('#stages .active').inner_text()=='Флоп')
    calculate(page)
    for width, height in ((320,568),(375,667),(430,932),(844,390),(1280,900)):
        page.set_viewport_size({'width':width,'height':height})
        if not page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'):
            print(page.evaluate("""() => [...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,15).map(el=>({tag:el.tagName,id:el.id,cls:el.className,right:el.getBoundingClientRect().right}))"""), flush=True)
            page.screenshot(path=str(OUT/(name+'-overflow.png')), full_page=True)
        check(f'no horizontal overflow at {width}x{height}', page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    page.set_viewport_size({'width':390,'height':844})
    page.screenshot(path=str(OUT/(name+'-mobile.png')), full_page=True)
    for _ in range(8): page.locator('#plus').click()
    page.locator('#run').click()
    page.locator('#cancel').click()
    page.wait_for_function("document.querySelector('#cancel').classList.contains('hidden')", timeout=15000)
    check('calculation cancellation', 'остановлен' in page.locator('#status').inner_text())
    # Neither a missing URL nor an unrelated HTML file may poison the app shell.
    check('missing URL remains 404 online', page.goto(url+'missing.html').status==404)
    page.goto(url+'other.html')
    ctx.set_offline(True)
    page.goto(url+'index.html', wait_until='domcontentloaded')
    check('offline app shell preserved', page.locator('#hole button').first.is_visible() and page.locator('#quickCards').count()==0)
    pick_cards(page, ('A♠','K♥'), use_touch=True)
    calculate(page, exact=False)
    check('both reference tables are available offline', page.locator('#preflop-table td').count()==169 and page.locator('#ranking-list li').count()==10)
    page.goto(url, wait_until='domcontentloaded')
    check('offline directory entry reload', page.locator('#hole button').first.is_visible())
    ctx.set_offline(False)
    check('no JavaScript page errors', not errors)
    ctx.close()
    # Standalone file mode remains supported without a server or external scripts.
    filectx = browser.new_context()
    filepage = filectx.new_page()
    filepage.on('pageerror', lambda e: errors.append(str(e)))
    filepage.goto((ROOT/'index.html').as_uri())
    filepage.get_by_role('button', name='Флоп', exact=True).click()
    pick_cards(filepage, ('A♠','K♠','Q♠','J♠','2♦','A♥','A♦'))
    calculate(filepage)
    filepage.locator('#clear').click()
    filepage.get_by_role('button', name='Ривер', exact=True).click()
    pick_cards(filepage, ('A♠','K♠','Q♠','J♠','10♠','2♦','4♥','A♥','A♦'))
    calculate(filepage)
    check('unbeatable royal flush shows no opponent combinations', filepage.locator('#threatList').is_hidden() and
          'не могут вас обыграть' in filepage.locator('#threatNote').inner_text())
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
