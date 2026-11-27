from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
html=(root/'index.html').read_text()
with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  context=browser.new_context(viewport={'width':1350,'height':1000},device_scale_factor=1)
  page=context.new_page()
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.evaluate("""() => {const data={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]}})}""")
  page.set_content(html)
  assert 'v0.7' in page.locator('footer').inner_text()
  assert page.locator('#evCall').inner_text()=='—'
  page.locator('#hole button').first.click()
  for card in ['A♠','A♥','2♠','3♠','4♣','K♦','K♥']:
    page.locator(f'#picker .pick[aria-label="{card}"]').click()
    assert page.locator('#picker').is_visible(), 'persistent palette unexpectedly closed'
  page.locator('#picker .pickerhead button').click()
  page.locator('#run').click()
  page.wait_for_function("document.getElementById('status').textContent.includes('Точный перебор:')",timeout=60000)
  assert page.locator('#modeLabel').inner_text()=='Точный перебор'
  assert page.locator('#confidence').inner_text()=='Точный расчёт'
  equity=float(page.locator('#equity').inner_text().replace('%','').replace(',','.'))/100
  ev=float(page.locator('#evCall').inner_text().replace('−','-').replace(',','.').replace(' ',''))
  assert abs(ev-(equity*150-25))<.1,(equity,ev)
  assert page.locator('#evScenarios .ev-row').count()==5
  assert page.locator('#trailValues .trail-stage').count()==4
  assert page.locator('#trailValues .trail-stage').nth(1).locator('b').inner_text().endswith('%')
  assert page.locator('#trailValues .trail-stage').nth(2).locator('b').inner_text()=='—'
  page.locator('#call').fill('45')
  ev2=float(page.locator('#evCall').inner_text().replace('−','-').replace(',','.').replace(' ',''))
  assert abs(ev2-(equity*190-45))<.1
  page.locator('#call').fill('-2')
  assert page.locator('#evCall').inner_text()=='—'
  page.locator('#call').fill('25')
  # Exact known villain: clicking next card must retain past flop equity on turn.
  page.locator('#nextMap .nextcard[aria-label^="Q♣"]').click()
  assert page.locator('#stages .active').inner_text()=='Тёрн'
  assert page.locator('#trailValues .trail-stage').nth(1).locator('b').inner_text().endswith('%')
  page.locator('#run').click()
  page.wait_for_function("document.getElementById('status').textContent.includes('Точный перебор:')",timeout=60000)
  assert page.locator('#trailValues .trail-stage').nth(2).locator('b').inner_text().endswith('%')
  assert page.locator('#trailPlot svg circle').count()==2
  page.screenshot(path=str(root/'preview-desktop.png'),full_page=True)
  # Changing hero's hand invalidates old graph signature.
  page.locator('#hole button').nth(0).click()
  page.locator('#picker .pick[aria-label="A♦"]').click()
  page.locator('#picker .pickerhead button').click()
  assert page.locator('#trailPlot svg circle').count()==0
  assert not errors,errors
  mobile=browser.new_page(viewport={'width':390,'height':844},device_scale_factor=1)
  mobile.on('pageerror',lambda e:errors.append('mobile '+str(e)))
  mobile.evaluate("""() => {const data={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]}})}""")
  mobile.set_content(html)
  mobile.locator('#example').click()
  mobile.locator('#run').click()
  mobile.wait_for_function("document.getElementById('modeLabel').textContent !== '—'",timeout=60000)
  mobile.screenshot(path=str(root/'preview-mobile.png'),full_page=True)
  assert mobile.evaluate('document.documentElement.scrollWidth <= innerWidth+1'), 'mobile horizontal overflow'
  assert not errors,errors
  print('PASS v0.5 browser: EV comparison, confidence label, street timeline, palette, mobile, no JS errors')
  browser.close()
