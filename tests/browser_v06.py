from pathlib import Path
from playwright.sync_api import sync_playwright
import json
root=Path(__file__).resolve().parents[1]
html=(root/'index.html').read_text()
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    ctx=browser.new_context(viewport={'width':1360,'height':900},accept_downloads=True,device_scale_factor=1)
    page=ctx.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    # Independent lightweight storage mock for about:blank.
    page.evaluate("""() => {const data={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]}})}""")
    page.set_content(html)
    assert 'v0.7' in page.locator('footer').inner_text()
    page.locator('#plus').click();page.locator('#plus').click()
    assert page.locator('.opponent-tab').count()==3
    page.locator('#rangeMode').select_option('tight')
    page.locator('.opponent-tab').nth(1).click()
    page.locator('#rangeMode').select_option('loose')
    page.locator('.opponent-tab').nth(2).click()
    page.locator('#rangeMode').select_option('custom')
    page.locator('#rangeEdit').click()
    page.locator('#rangeAll').click()
    page.locator('#rangeGrid .range-cell.active').nth(0).click()
    assert page.locator('#rangeMode').input_value()=='custom'
    page.locator('.opponent-tab').nth(0).click()
    assert page.locator('#rangeMode').input_value()=='tight'
    page.locator('.opponent-tab').nth(1).click()
    assert page.locator('#rangeMode').input_value()=='loose'
    page.locator('.opponent-tab').nth(2).click()
    assert page.locator('#rangeMode').input_value()=='custom'
    page.locator('#example').click()
    page.locator('#iterations').select_option('2000')
    page.locator('#run').click()
    page.wait_for_function("document.getElementById('modeLabel').textContent==='Метод Монте-Карло'",timeout=120000)
    assert page.locator('#confidence').inner_text().count('ESS')==1
    assert float(page.locator('#win').inner_text().replace('%',''))>=0
    page.locator('#handName').fill('Диапазоны троих')
    page.locator('#handNotes').fill('Проверка экспорта и восстановления диапазонов')
    page.locator('#save').click()
    assert page.locator('.historyitem').count()==1
    page.locator('#historySearch').fill('ТРОИХ')
    assert page.locator('.historyitem').count()==1
    page.locator('#historySearch').fill('несуществующее слово')
    assert page.locator('.historyitem').count()==0
    page.locator('#historySearch').fill('')
    with page.expect_download() as download_info:page.locator('#exportHistory').click()
    dl=download_info.value
    backup=root/'tests/v06-backup-test.json';dl.save_as(str(backup))
    j=json.loads(backup.read_text())
    assert j['format']=='poker-masel' and j['version']==1
    assert j['history'][0]['playerRanges'][0]['mode']=='tight'
    assert j['history'][0]['playerRanges'][1]['mode']=='loose'
    assert j['history'][0]['playerRanges'][2]['mode']=='custom'
    page.screenshot(path=str(root/'preview-desktop.png'),full_page=True)
    # Import into fresh session, restore per-player presets and current analysis configuration.
    p2=ctx.new_page();p2.on('pageerror',lambda e:errors.append(str(e)))
    p2.evaluate("""() => {const data={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]}})}""")
    p2.set_content(html);p2.locator('#importFile').set_input_files(str(backup))
    p2.wait_for_function("document.getElementById('historyStatus').textContent.includes('Импортировано')")
    assert p2.locator('.historyitem').count()==1
    assert p2.locator('.opponent-tab').count()==3
    assert p2.locator('#handName').input_value()=='Диапазоны троих'
    p2.locator('.opponent-tab').nth(1).click()
    assert p2.locator('#rangeMode').input_value()=='loose'
    p2.locator('.opponent-tab').nth(2).click()
    assert p2.locator('#rangeMode').input_value()=='custom'
    p2.locator('.opponent-tab').nth(0).click()
    # Persistent card palette and direct selection as before.
    p2.locator('#hole button').nth(0).click();p2.locator('#picker .pick[aria-label="Q♣"]').click()
    assert p2.locator('#picker').is_visible()
    p2.locator('#picker .pickerhead button').click()
    # Malformed JSON or untrusted content must not damage existing history.
    malformed=root/'tests/v06-malformed.json';malformed.write_text('{"format":"other","version":1,"history":[]}')
    p2.locator('#importFile').set_input_files(str(malformed))
    p2.wait_for_function("document.getElementById('historyStatus').textContent.includes('Импорт не выполнен')")
    assert p2.locator('.historyitem').count()==1
    # Responsive layout and baseline legacy history migration.
    mobile=browser.new_page(viewport={'width':390,'height':844},device_scale_factor=1)
    mobile.on('pageerror',lambda e:errors.append('mobile '+str(e)))
    mobile.evaluate("""() => {const data={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]}})}""")
    mobile.set_content(html)
    mobile.locator('#example').click();mobile.locator('#plus').click();mobile.locator('.opponent-tab').nth(1).click()
    mobile.locator('#rangeMode').select_option('balanced')
    mobile.screenshot(path=str(root/'preview-mobile.png'),full_page=True)
    assert mobile.evaluate('document.documentElement.scrollWidth <= innerWidth+1'), 'mobile overflow'
    # Check migration of v0.5 saved record using an external JSON backup missing per-player ranges.
    legacy={"format":"poker-masel","version":1,"history":[{"cards":[51,38,50,49,26,None,None],"villain":[None,None],"stage":1,"opponents":2,"rangeMode":"tight","custom":[],"iterations":"2000","pot":"100","call":"25"}],"current":None}
    legacyfile=root/'tests/v06-legacy.json';legacyfile.write_text(json.dumps(legacy))
    mobile.locator('#importFile').set_input_files(str(legacyfile))
    mobile.wait_for_function("document.getElementById('historyStatus').textContent.includes('Импортировано')")
    mobile.locator('#history .historyitem button').first.click()
    mobile.locator('.opponent-tab').nth(1).click()
    assert mobile.locator('#rangeMode').input_value()=='tight'
    assert not errors,errors
    for f in [backup,malformed,legacyfile]:f.unlink(missing_ok=True)
    print('PASS v0.6 browser: per-player presets, weighted simulation, history search, JSON transfer, legacy, malformed input, persistent palette, mobile')
    browser.close()
