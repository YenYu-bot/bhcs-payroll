"""Test historical salary and cost views using synthetic ledger and mock Storage."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

def check(browser, url, width):
    ctx=browser.new_context(viewport={'width':width,'height':900})
    page=ctx.new_page()
    errs=[]
    page.on('pageerror',lambda e:errs.append(str(e)))
    page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    page.on('dialog',lambda d:d.accept())
    page.goto(url);page.evaluate('async()=>{await storageReady}')
    page.get_by_role('button',name='建立全新空白資料').click()
    expect(page.locator('#storageSetup')).to_be_hidden()
    page.wait_for_function('payrollOutputSessionReady()')
    page.evaluate("""async()=>{
      const p=(name,gross,net,pensionEr)=>({confirmed:true,confirmedAt:'2020-03-01T00:00:00.000Z',days:[],snapshot:{
          payrollIdentity:{name},gross,net,totalDed:gross-net,pensionEr,earnings:[['底薪',gross]],deducts:[['測試扣款',gross-net]],
          slipAttendance:{leave:[{date:'2020-01-07',h:8,full:true,type:'sick'}],late:[]}
      }});
      const a=p('合成員甲',36000,32000,2160),b=p('合成員乙',9500,9000,0),draft={...p('草稿',900000,900000,0),confirmed:false};
      state.employees=['a','b','draft'].map(id=>({id,name:'合成 '+id,payType:'monthly',base:36000,hire:'2020-01-01',sched:defaultSched()}));
      state.months={'2020-01':{a,b},'2020-02':{a,draft}};
      window.fixture=p('合成員甲',1000,970,60);
      await save();
    }""")
    page.set_default_timeout(6000)
    nav=page.locator('#stepNav')
    nav.locator('[data-v=history]').click()
    page.locator('#payHistoryMonth').select_option('2020-01')
    page.locator('#payHistoryPerson').select_option('b')
    expect(page.locator('#payHistorySlip')).to_contain_text('實發 9,000')
    expect(page.locator('#payHistorySlip')).to_contain_text('2020-01-07')
    page.locator('[data-history-tab=annual]').click()
    page.locator('#payCostPerson').select_option('a')
    expect(page.locator('#payCostSummary')).to_contain_text('72,000')
    expect(page.locator('#payCostSummary')).not_to_contain_text('900,000')
    expect(page.locator('#payCostSummary')).to_contain_text('尚未核對')
    expect(page.locator('#payCostLabor')).to_have_count(0)
    page.locator('[data-next-premium]').click()
    expect(page.locator('#premiumMonth')).to_have_value('2020-01')
    expect(page.locator('#premiumPerson')).to_have_value('a')
    nav.locator('[data-v=emp]').click()
    expect(page.locator('#payCostSummary')).to_be_empty()
    nav.locator('[data-v=history]').click()
    expect(page.locator('#payCostLabor')).to_have_count(0)
    page.evaluate("""async()=>{
      const uid='mock',account={uid,emailVerified:true};
      setCloudUser(account);cloud.auth={currentUser:account};
      sec.salt=crypto.getRandomValues(new Uint8Array(16));sec.key=await deriveKey('current-test-only',sec.salt);
      const oldSalt=crypto.getRandomValues(new Uint8Array(16)),oldKey=await deriveKey('old-test-only',oldSalt);
      const month='2020-03',created='2020-04-03T00:00:00Z',payload=monthArchivePayload(
        {employees:[],months:{[month]:{a:fixture}},log:[]},month,created);
      const make=async (key,salt,data=payload)=>{
        const {iv,ct,salt:s}=await encStr(JSON.stringify(data),key,salt);
        return new TextEncoder().encode(JSON.stringify({format:MONTH_ARCHIVE_KIND,version:1,salt:s,ct,iv}));
      };
      const bytes={newfile:await make(sec.key,sec.salt),oldfile:await make(oldKey,oldSalt),wrongym:await make(sec.key,sec.salt,{...payload,ym:'2020-01'})};
      connectedMonthArchive=async()=>({
        list:async(ym)=>({files:ym===month?[{name:'newfile',created},{name:'oldfile',created},{name:'wrongym',created}]:[]}),
        inspect:async(ym,name)=>({reason:name==='oldfile'?'password':name==='wrongym'?'decode':null}),
        read:async(ym,name)=>{if(window.deferHistoryRead)await new Promise(resolve=>window.resumeHistoryRead=resolve);return bytes[name];},
        storeVersion:()=>{throw Error('unexpected write');}
      });
    }""")
    before=page.evaluate('JSON.stringify(state)')
    page.locator('[data-history-tab=month]').click()
    page.locator('#monthArchiveCloud summary').click()
    page.locator('#monthCloudMonth').fill('2020-03')
    page.locator('#monthCloudList').click()
    views=page.locator('#monthCloudFiles').get_by_role('button',name='直接查看')
    expect(views).to_have_count(2)
    views.first.click()
    expect(page.locator('#monthCloudPreview')).to_contain_text('實發 970')
    assert page.evaluate("document.querySelector('#monthCloudPreview select').getBoundingClientRect().right<=innerWidth")
    page.get_by_role('button',name='將缺少的薪資納入年度查詢').click()
    page.locator('[data-history-tab=annual]').click()
    page.locator('#payCostPerson').select_option('a')
    expect(page.locator('#payCostSummary')).to_contain_text('73,000')
    page.locator('#payCostClearArchives').click()
    expect(page.locator('#payCostSummary')).to_contain_text('72,000')
    page.locator('[data-history-tab=month]').click()
    page.locator('#monthCloudList').click()
    expect(views).to_have_count(2)
    views.last.click()
    page.locator('#askPass').fill('wrong-test-only');page.locator('#askOk').click()
    expect(page.locator('#monthCloudStatus')).to_contain_text('密碼錯誤')
    expect(page.locator('#monthCloudPreview')).to_be_empty()
    views.last.click()
    page.locator('#askPass').fill('old-test-only');page.locator('#askOk').click()
    expect(page.locator('#monthCloudPreview')).to_contain_text('實發 970')
    page.evaluate('window.deferHistoryRead=true')
    views.first.click()
    page.wait_for_function('!!window.resumeHistoryRead')
    page.locator('#monthCloudMonth').fill('2020-02')
    page.locator('#monthCloudMonth').fill('2020-03')
    page.evaluate('window.resumeHistoryRead()')
    expect(page.locator('#monthCloudList')).to_be_enabled()
    expect(page.locator('#monthCloudPreview')).to_be_empty()
    assert page.evaluate('JSON.stringify(state)')==before
    assert not errs,errs
    ctx.close()
    print(f'PASS Chromium {width}px: monthly employee lookup, annual costs, cloud current/old key, annual inclusion, no writes, navigation cancellation')

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server,sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for width in [390,1280]:
                check(browser,f'http://127.0.0.1:{server.server_port}/',width)
        finally:
            browser.close();server.shutdown()
