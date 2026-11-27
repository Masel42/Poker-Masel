from playwright.sync_api import sync_playwright
from pathlib import Path
root=Path(__file__).resolve().parents[1]
html=(root/'index.html').read_text()
# Test an entire inlined standalone HTML application. Browser harness does not permit
# file:// or localhost navigation; set_content exercises the same scripts and markup.
def fake_storage(page,initial='{}'):
    page.evaluate('''raw => {
      const data=JSON.parse(raw);
      Object.defineProperty(window,'localStorage',{configurable:true,value:{
        getItem:k=>data[k]??null,setItem:(k,v)=>{data[k]=String(v)},removeItem:k=>{delete data[k]},
        snapshot:()=>JSON.stringify(data)
      }});
    }''',initial)
with sync_playwright() as p:
    b=p.chromium.launch(headless=True, executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page=b.new_page(viewport={'width':1400,'height':950}, device_scale_factor=1)
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    fake_storage(page)
    page.set_content(html)
    assert page.title().startswith('Poker Masel')
    assert page.locator('#rangeCount').inner_text()=='169 / 169 типов'
    assert page.locator('#run').is_disabled()
    page.locator('#example').click()
    assert page.locator('#run').is_enabled()
    page.locator('#rangeMode').select_option('balanced')
    page.locator('#rangeEdit').click()
    assert page.locator('.range-cell').count()==169
    page.locator('.range-cell').first.click()
    assert page.locator('#rangeMode').input_value()=='custom'
    page.locator('#rangeMode').select_option('balanced')
    page.locator('#run').click()
    page.wait_for_function("document.getElementById('modeLabel').textContent==='Метод Монте-Карло'",timeout=60000)
    assert '%' in page.locator('#win').inner_text()
    page.screenshot(path=str(root/'preview-desktop.png'), full_page=True)
    page.locator('#save').click()
    assert page.locator('.historyitem').count()==1
    saved=page.evaluate('localStorage.snapshot()')
    page.close()
    page=b.new_page(viewport={'width':1400,'height':950}, device_scale_factor=1)
    page.on('pageerror',lambda error:errors.append(str(error)))
    fake_storage(page,saved)
    page.set_content(html)
    assert page.locator('.historyitem').count()==1
    page.locator('.historyitem button').first.click()
    assert page.locator('#rangeMode').input_value()=='balanced'
    page.locator('#stages button').nth(3).click()
    for index,card in [(3,'4♥'),(4,'5♣')]:
        page.locator('#board button').nth(index).click()
        page.locator('.pick[aria-label="'+card+'"]').click()
    assert page.locator('#run').is_enabled()
    page.locator('#run').click()
    page.wait_for_function("document.getElementById('modeLabel').textContent==='Точный перебор'",timeout=60000)
    assert page.locator('#status').inner_text().startswith('Точный перебор:')
    page.close()
    mobile=b.new_page(viewport={'width':390,'height':844},device_scale_factor=1)
    mobile.on('pageerror',lambda error:errors.append('mobile '+str(error)))
    fake_storage(mobile)
    mobile.set_content(html)
    mobile.locator('#example').click()
    mobile.screenshot(path=str(root/'preview-mobile.png'),full_page=True)
    assert mobile.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
    assert not errors,errors
    print('Browser UI PASS (desktop + mobile): ranges, Monte Carlo, exact river, history restore, no page overflow')
    b.close()
