import os
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from functools import partial
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect

def check(browser,url,width):
    ctx=browser.new_context(viewport={'width':width,'height':850})
    p=ctx.new_page()
    p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    p.on('dialog',lambda d:d.accept())
    p.goto(url);p.evaluate('async()=>{await storageReady}')
    p.get_by_role('button',name='建立全新空白資料').click()
    expect(p.locator('#storageSetup')).to_be_hidden()
    p.evaluate("""async()=>{
        state.employees=['a','b','c'].map((id,i)=>({id,name:['合成甲','合成乙','合成丙'][i],payType:'monthly',base:35000,hire:'2024-01-01',sched:defaultSched()}));
        $('pYear').value='2026';$('pMonth').value='11';
        for(const [id,ym,net,bonus] of [['a','2026-10',35000,0],['a','2026-11',36000,1000],['b','2026-11',35000,0],['c','2026-10',35000,0]]){
          const e=emp(id),r=mrec(id,ym),s=computeLive(e,ym,r);
          r.snapshot={...s,gross:net,net,totalDed:0,earnings:[['底薪',35000],['其他獎金',bonus]],deducts:[],payrollIdentity:{name:e.name}};
          r.confirmed=true;r.confirmedAt='2026-12-02T12:00:00.000Z';
        }
        await save();renderWorkbench();
    }""")
    before=p.evaluate('JSON.stringify(state)')
    p.locator('#wbPayDiff summary').filter(has_text='本月與上月薪資差異').click()
    view=p.locator('#wbPayDiffBody')
    expect(view).to_contain_text('資料不足 2 人')
    expect(view.locator('details')).to_have_count(1)
    view.get_by_text('合成甲｜實發差 +1,000 元',exact=True).click()
    expect(view).to_contain_text('應發・其他獎金：0 → 1,000 元')
    assert p.evaluate('JSON.stringify(state)')==before
    assert p.evaluate('window.innerWidth===document.documentElement.scrollWidth')
    view.get_by_role('button',name='查看本月薪資單').click()
    expect(p.locator('#slipEmployee')).to_have_value('a')
    p.locator('#stepNav [data-v=workbench]').click()
    view.get_by_role('combobox').select_option('missing')
    expect(view.locator('details')).to_have_count(2)
    view.get_by_text('合成乙｜不可比較',exact=True).click()
    expect(view).to_contain_text('上月沒有已確認紀錄')
    view.get_by_text('合成丙｜不可比較',exact=True).click()
    expect(view).to_contain_text('本月有待辦，暫不比較')
    p.evaluate('showLock()')
    expect(view).to_be_empty()
    ctx.close()

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server,sync_playwright() as api:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=api.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        for width in (390,1280):
            check(browser,f'http://127.0.0.1:{server.server_port}/',width)
            print(f'PASS monthly difference workbench {width}px; totals, items, missing, forward link, lock')
        browser.close()
