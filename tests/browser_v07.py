from pathlib import Path
from playwright.sync_api import sync_playwright
import socket,subprocess,time,os,json
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    context=browser.new_context(viewport={'width':1280,'height':900},accept_downloads=True)
    page=context.new_page();errors=[];workers=[]
    page.on('pageerror',lambda exc:errors.append(str(exc)))
    page.on('worker',lambda w:workers.append(w.url))
    page.evaluate("""() => {const data={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]}})}""")
    page.set_content((root/'index.html').read_text(encoding='utf-8'))
    assert page.locator('footer').inner_text().find('v0.7')!=-1
    assert 'Префлоп' in page.locator('#stages').inner_text()
    # Batch card entry and undo should restore the state exactly.
    page.locator('#quickCards').fill('As Kh | Qd Jh 2c | 9s 8s')
    page.locator('#applyQuick').click()
    assert page.locator('#quickStatus').inner_text().startswith('Карты применены')
    assert page.locator('#hole').inner_text().count('♠')==1
    assert page.locator('#villain').inner_text().count('♠')==2
    assert page.locator('#board .playing:not(.closed)').count()==3
    page.locator('#undo').click()
    assert page.locator('#hole .empty').count()==2
    assert page.locator('#board .empty').count()==3
    # Invalid or duplicate input must leave current cards unchanged.
    page.locator('#quickCards').fill('As As | Qd Jh 2c')
    page.locator('#applyQuick').click()
    assert 'Ошибка' in page.locator('#quickStatus').inner_text()
    assert page.locator('#hole .empty').count()==2
    # Automatic stage detection and nonclosing picker.
    page.locator('#quickCards').fill('As Ks | Qs Js 2d | Ah Ad')
    page.locator('#quickCards').press('Enter')
    assert page.locator('#board .playing:not(.closed)').count()==3
    page.locator('#hole button').nth(0).click()
    page.locator('#picker .pick[aria-label="10♠"]').click()
    assert page.locator('#picker').is_visible()
    page.locator('#picker .pickerhead button').click()
    page.locator('#undo').click()
    assert 'A♠' in page.locator('#hole button').first.get_attribute('aria-label')
    # Exact result against known opponent is computed off the UI thread.
    page.locator('#run').click()
    page.wait_for_function("document.querySelector('#modeLabel').textContent==='Точный перебор'",timeout=120000)
    assert len(workers)>=1, 'no worker started for standalone inline HTML'
    assert 'Точный перебор' in page.locator('#status').inner_text()
    vals=[float(page.locator('#'+x).inner_text().strip('%')) for x in ('win','tie','lose')]
    assert abs(sum(vals)-100)<.3, vals
    assert page.locator('#nextMap .nextcard').count()==52
    page.locator('#save').click()
    assert page.locator('.historyitem').count()==1
    # Undo with Ctrl+Z outside text inputs; change stage and undo.
    page.locator('#stages button').last.click()
    assert page.locator('#board .playing:not(.closed)').count()==5
    page.locator('header').click()
    page.keyboard.press('Control+z')
    assert page.locator('#board .playing:not(.closed)').count()==3
    # Cancel should respond even if the calculation is CPU-bound.
    page.locator('#plus').click();page.locator('#plus').click();page.locator('#plus').click()
    page.locator('#iterations').select_option('50000')
    page.locator('#run').click()
    page.locator('#cancel').click()
    page.wait_for_function("document.querySelector('#cancel').classList.contains('hidden')",timeout=15000)
    assert 'остановлен' in page.locator('#status').inner_text()
    page.screenshot(path=str(root/'preview-desktop.png'),full_page=True)
    # Responsive and keyboard flow.
    mobile=browser.new_page(viewport={'width':390,'height':844},device_scale_factor=1)
    mobile.on('pageerror',lambda exc:errors.append('mobile '+str(exc)))
    mobile.evaluate("""() => {const data={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]}})}""")
    mobile.set_content((root/'index.html').read_text(encoding='utf-8'))
    mobile.locator('#quickCards').fill('Ah Kd Qh Jh 10h')
    mobile.locator('#applyQuick').click()
    assert mobile.locator('#stages .active').inner_text()=='Флоп'
    assert mobile.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), 'mobile overflow'
    mobile.screenshot(path=str(root/'preview-mobile.png'),full_page=True)
    # Optional localhost PWA check (not every automated browser allows network navigation).
    if os.environ.get("POKER_TEST_HTTP") == "1":
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        server=subprocess.Popen(['python','-m','http.server',str(port),'--bind','127.0.0.1'],cwd=str(root),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            time.sleep(.7)
            c2=browser.new_context(service_workers='allow')
            online=c2.new_page()
            online.on('pageerror',lambda exc:errors.append('pwa '+str(exc)))
            online.goto(f'http://127.0.0.1:{port}/')
            online.wait_for_function("navigator.serviceWorker.controller!==null",timeout=20000)
            manifest=online.evaluate("fetch('./manifest.webmanifest').then(r=>r.json())")
            assert manifest['short_name']=='Poker Masel'
            c2.set_offline(True)
            online.reload(wait_until='domcontentloaded',timeout=10000)
            assert 'Poker Masel' in online.title()
            online.locator('#quickCards').fill('As Kh | Qd Jh 2c')
            online.locator('#applyQuick').click()
            online.locator('#run').click()
            online.wait_for_function("document.querySelector('#modeLabel').textContent==='Метод Монте-Карло'",timeout=120000)
            c2.close()
        finally:server.terminate();server.wait(timeout=5)
    else:
        manifest=json.loads((root/"manifest.webmanifest").read_text(encoding="utf-8"))
        assert manifest["short_name"]=="Poker Masel"
        for asset in ("index.html","sw.js","icons/icon-192.png","icons/icon-512.png"):
            assert (root/asset).is_file(),asset
        print("SKIP live PWA browser check: run with POKER_TEST_HTTP=1 where localhost navigation is permitted")
    assert not errors, errors
    browser.close()
    print('PASS v0.7 browser: file offline worker, batch entry, duplicate validation, undo, persistent picker, exact run, cancellation, mobile; PWA manifest/assets verified (live install not tested)')
