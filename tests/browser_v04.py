from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
html=(root/'index.html').read_text()
with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  page=browser.new_page(viewport={'width':1390,'height':920},device_scale_factor=1)
  errors=[]
  page.on('pageerror',lambda error:errors.append(str(error)))
  page.evaluate("""() => {const data={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]}})}""")
  page.set_content(html)
  assert 'v0.7' in page.locator('footer').inner_text()
  # The palette must stay open and automatically target the next empty card.
  page.locator('#hole button').nth(0).click()
  page.locator('#picker .pick[aria-label="A♠"]').click()
  assert page.locator('#picker').is_visible(),'palette unexpectedly closed'
  assert 'Ваша карта 2' in page.locator('#picker h3').inner_text()
  page.locator('#picker .pick[aria-label="A♥"]').click()
  assert 'Общая карта 1' in page.locator('#picker h3').inner_text()
  for card in ['2♠','3♠','4♣']:
    page.locator(f'#picker .pick[aria-label="{card}"]').click()
    assert page.locator('#picker').is_visible()
  assert 'Карта соперника 1' in page.locator('#picker h3').inner_text()
  for card in ['K♦','K♥']:
    page.locator(f'#picker .pick[aria-label="{card}"]').click()
    assert page.locator('#picker').is_visible()
  page.locator('#picker .pickerhead button').click()
  assert not page.locator('#picker').is_visible()
  assert page.locator('#run').is_enabled()
  page.locator('#run').click()
  page.wait_for_function("document.getElementById('modeLabel').textContent==='Точный перебор'",timeout=60000)
  assert '1980' in page.locator('#status').inner_text().replace('\u00a0','').replace(' ',''), page.locator('#status').inner_text()
  assert page.locator('#nextMap button').count()==52
  assert page.locator('#nextMap button').nth(0).is_disabled() # Known 2♠ cannot be dealt again.
  page.screenshot(path=str(root/'preview-desktop.png'),full_page=True)
  page.locator('#save').click()
  assert page.locator('.historyitem').count()==1
  page.locator('#nextMap .nextcard[aria-label^="Q♣"]').click()
  assert page.locator('#stages .active').inner_text()=='Тёрн'
  assert page.locator('#run').is_enabled()
  page.locator('#run').click()
  page.wait_for_function("document.getElementById('modeLabel').textContent==='Точный перебор'",timeout=60000)
  assert '44 исход' in page.locator('#status').inner_text()
  page.locator('#history .historyitem button').first.click()
  assert page.locator('#stages .active').inner_text()=='Флоп'
  assert page.locator('#villain').inner_text().count('K')==2
  assert not errors,errors
  page.close()
  mobile=browser.new_page(viewport={'width':390,'height':844},device_scale_factor=1)
  mobile.on('pageerror',lambda e:errors.append('mobile '+str(e)))
  mobile.evaluate("""() => {const data={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]}})}""")
  mobile.set_content(html)
  mobile.locator('#example').click()
  mobile.screenshot(path=str(root/'preview-mobile.png'),full_page=True)
  assert mobile.evaluate('document.documentElement.scrollWidth <= innerWidth+1'), 'mobile horizontal overflow'
  mobile.locator('#hole button').first.click()
  mobile.locator('#picker .pick[aria-label="Q♥"]').click()
  assert mobile.locator('#picker').is_visible()
  assert not errors,errors
  print('PASS v0.4 browser: persistent palette, exact flop/turn, next-card click, history, mobile, no JS errors')
  browser.close()
