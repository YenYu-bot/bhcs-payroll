"""Ledger sync with compressed parts, against an in-page stand-in for Firestore. Synthetic data only; no network."""
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

PW='Synthetic sync passphrase only'
FAKE="""()=>{
  const docs=new Map();window.fakeDocs=docs;
  const snap=id=>({exists:()=>docs.has(id),data:()=>structuredClone(docs.get(id))});
  cloud.fs={
    doc:(_,__,id)=>({id}),
    getDocFromServer:async r=>snap(r.id),
    serverTimestamp:()=>'synthetic-time',
    onSnapshot:()=>()=>{},
    runTransaction:async(_,fn)=>{
      const writes=[];
      const out=await fn({get:async r=>snap(r.id),set:(r,v)=>writes.push(['set',r.id,structuredClone(v)]),delete:r=>writes.push(['delete',r.id])});
      for(const [op,id,v] of writes){if(op==='set')docs.set(id,v);else docs.delete(id);}
      return out;
    }
  };
  cloud.db={};cloud.uncertain=false;cloud.conflict=false;cloud.rev=0;cloud.baseline=null;
  cloud.user={uid:'syn-owner',email:'synthetic@example.test'};
}"""

def check(browser, url):
    page=browser.new_page(viewport={'width':1280,'height':900})
    try:
        errs=[]
        page.on('pageerror',lambda e:errs.append(str(e)))
        page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
        page.goto(url);page.evaluate('async()=>{await storageReady}')
        page.on('dialog',lambda d:d.accept())
        page.get_by_role('button',name='建立全新空白資料').click()
        expect(page.locator('#storageSetup')).to_be_hidden()
        page.locator('#stepNav [data-v=emp]').click();page.locator('#secBtn').click()
        page.locator('#secNew').fill(PW);page.locator('#secNew2').fill(PW);page.locator('#secSet').click()
        expect(page.locator('#secStatus')).to_contain_text('已啟用')
        page.locator('#secModal').get_by_role('button',name='關閉',exact=True).click()
        # 合成帳冊：兩個月、八個人，內容重複度接近真實薪資紀錄，含中文與表情符號
        page.evaluate("""async()=>{
          state.employees=Array.from({length:8},(_,i)=>({id:'e'+i,name:'合成員工'+i+'🙂',payType:'monthly',base:36000+i,hire:'2020-01-01',sched:defaultSched()}));
          for(const ym of ['2026-10','2026-11'])for(const e of state.employees){
            const r=mrec(e.id,ym);r.confirmed=true;r.confirmedAt=ym+'-28T00:00:00.000Z';
            r.days=Array.from({length:22},(_,d)=>({date:ym+'-'+String(d+1).padStart(2,'0'),in:'09:00',out:'18:00',hours:8,status:'work',note:'合成出勤紀錄'}));
            r.snapshot={gross:36000,totalDed:1500,net:34500,payrollIdentity:{name:e.name},earnings:[['底薪',36000]],deducts:[['勞保費',900],['健保費',600]],
              reviews:Array.from({length:12},(_,k)=>({key:'k'+k,label:'核對計薪工時與休息',detail:'合成審核說明'.repeat(20),sig:JSON.stringify({v:1,ym,sched:e.sched})}))};
          }
          await save();
        }""")
        page.evaluate(FAKE)
        page.evaluate("async()=>{await commitValues({[CLOUD_WRITE]:null});}")
        original=page.evaluate('JSON.stringify(state)')
        # 1. 上傳：文件只有 ct、iv；月份分片是壓縮格式且明顯變小
        assert page.evaluate('cloudPush(true)') is True, page.evaluate('cloud.status')
        info=page.evaluate("""async()=>{
          const meta=fakeDocs.get('meta'),out={rev:meta.rev,parts:meta.parts,keys:{},magic:{},stored:{},raw:{}};
          const P=cloudParts(state);
          for(const id of meta.parts){const d=fakeDocs.get(id);out.keys[id]=Object.keys(d).sort().join(',');
            const pt=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:ub64(d.iv)},sec.key,ub64(d.ct)));
            out.magic[id]=String.fromCharCode(...pt.slice(0,4));out.stored[id]=JSON.stringify(d).length;out.raw[id]=new TextEncoder().encode(P[id]).length;}
          out.loads=await cloudMonthLoads();return out;
        }""")
        assert info['rev']==1 and sorted(info['parts'])==['core','m_2026-10','m_2026-11'],info
        assert set(info['keys'].values())=={'ct,iv'},info['keys']
        assert info['magic']['m_2026-11']=='BHZ1',info['magic']
        assert info['stored']['m_2026-11']*4<info['raw']['m_2026-11'],(info['stored'],info['raw'])
        for row in info['loads']:
            actual=info['stored']['m_'+row['ym']]
            assert abs(row['bytes']-actual)<=max(200,actual*0.05),(row,actual)
        # 2. 另一台電腦下載：清掉本機月份後，從雲端還原成一模一樣
        def pull_matches(label):
            page.evaluate("async()=>{state.months={};state.employees=[];await save();cloud.rev=0;}")
            ok=page.evaluate("async()=>cloudPull(fakeDocs.get('meta'),sec.key,true)")
            assert ok is True,(label,page.evaluate('cloud.status'))
            # 還原後欄位順序可能不同，內容必須逐項相同
            assert json.loads(page.evaluate('JSON.stringify(state)'))==json.loads(original),label
        pull_matches('compressed')
        # 3. 舊格式（未壓縮）仍可讀，新舊混用也可讀
        page.evaluate("""async original=>{
          const P=cloudParts(JSON.parse(original)),meta=fakeDocs.get('meta');
          for(const id of ['core','m_2026-10']){const e=await encStr(P[id],sec.key,sec.salt);fakeDocs.set(id,{ct:e.ct,iv:e.iv});}
          fakeDocs.set('meta',{...meta,rev:meta.rev+1});
        }""",original)
        pull_matches('legacy and compressed mixed')
        # 4. 沒有壓縮功能的瀏覽器：照舊格式上傳，之後仍讀得回來
        page.evaluate("()=>{window.savedCS=CompressionStream;CompressionStream=undefined;state.employees[0].role='合成改動';}")
        page.evaluate("async()=>{await save();}")
        assert page.evaluate('cloudPush(true)') is True, page.evaluate('cloud.status')
        assert page.evaluate("""async()=>{const d=fakeDocs.get('core');const pt=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:ub64(d.iv)},sec.key,ub64(d.ct)));return String.fromCharCode(pt[0]);}""")=='{'
        page.evaluate("()=>{CompressionStream=window.savedCS;}")
        original=page.evaluate('JSON.stringify(state)')
        pull_matches('written without compression')
        # 5. 壓不小的超大月份：拒絕上傳，雲端維持原樣
        before=page.evaluate("JSON.stringify([...fakeDocs])")
        page.evaluate("""async()=>{
          const noise=Array.from(crypto.getRandomValues(new Uint8Array(60000)),b=>b.toString(36)).join('');
          mrec('e0','2026-11').note=Array.from({length:16},(_,i)=>noise.slice(i)+i).join('');await save();
        }""")
        assert page.evaluate('cloudPush(true)') is False
        assert '超過安全上傳容量' in page.evaluate('cloud.status'),page.evaluate('cloud.status')
        assert page.evaluate("JSON.stringify([...fakeDocs])")==before
        # 6. 損壞的壓縮內容：下載失敗，本機不變
        page.evaluate("async()=>{delete mrec('e0','2026-11').note;await save();}")
        assert page.evaluate('cloudPush(true)') is True, page.evaluate('cloud.status')
        local=page.evaluate('JSON.stringify(state)')
        page.evaluate("""async()=>{
          const iv=crypto.getRandomValues(new Uint8Array(12)),bad=new Uint8Array([66,72,90,49,1,2,3,4,5]);
          const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},sec.key,bad));
          fakeDocs.set('m_2026-11',{ct:b64(ct),iv:b64(iv)});
        }""")
        assert page.evaluate("async()=>cloudPull(fakeDocs.get('meta'),sec.key,true)") is False
        assert page.evaluate('JSON.stringify(state)')==local
        assert not errs,errs
        print('PASS cloud parts: compressed upload keeps {ct,iv}; pull restores identical state; legacy and mixed readable; no-compression fallback; oversize refused; corrupt part leaves local data untouched')
    finally: page.close()

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server, sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try: check(browser,f'http://127.0.0.1:{server.server_port}/')
        finally: browser.close();server.shutdown()
