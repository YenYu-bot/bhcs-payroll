import {submitFormalLeave} from './formal-submit.mjs?v=leave-notes-1';
import {datesBetween,elapsedMinutes,occupiedMessage} from './request-dates.mjs';
const sdk='https://www.gstatic.com/firebasejs/10.12.2/';
const types={annual:'特休',personal:'一般事假',sick:'普通傷病假',family:'家庭照顧假',carePersonal:'照顧家人事假',paidLeave:'婚／喪／公假',menstrual:'生理假',protectedSick:'其他不扣全勤病假（由主管核對）',prenatal:'產檢假',paternity:'陪產檢及陪產假',maternity:'產假／流產假',parentalCare:'育兒假'};
// 2027 年的產育假別：只開放給正式帳號；說明依手冊附錄，日數與給薪由主管核對。
const newTypes=['prenatal','paternity','maternity','parentalCare'];
const typeHints={annual:'',personal:'一般事假要寫明理由。',sick:'事由可留空，不必寫病名。',menstrual:'不必寫事由，也不必附證明。',
  prenatal:'7 日，工資照給。請備妥媽媽手冊或產檢證明。',paternity:'14 日，工資照給。請備妥媽媽手冊或出生證明。',
  maternity:'產假依曆連續計算，一次最多送 14 天。請先送第一段，並在交接說明寫整段起訖日，主管會跟你確認後續日期。',
  parentalCare:'以整日請。請在事由寫明子女出生日期、已請過的育兒假日數，以及需要親自照顧的原因。'};
// 依法給予的假別不受同日名額限制
const noQuota=new Set(['sick','menstrual','family','carePersonal','paidLeave','protectedSick',...newTypes]);
const labels={pending:'待審核',needsProof:'待補證明',approved:'已核准，待核對考勤',applied:'已核准，已帶入考勤',manual:'已核准，主管已人工處理',rejected:'未核准',withdrawn:'已撤回'};
const rejectionReasons=Object.freeze({"wrongDateOrHours":"日期或時段有誤，請修正後重新申請。","wrongLeaveType":"假別有誤，請改用正確假別重新申請。","duplicateRequest":"這張假單與既有申請重複，請查看原假單。","discussWithManager":"這張假單需要另行確認，請聯絡主管。"});
const rejectionLabel=code=>Object.hasOwn(rejectionReasons,code)?rejectionReasons[code]:'';
const limit=650000;
// Same length as leaseMs in leave-functions/identity.cjs.
const journalLeaseMs=10*60*1000;
const value=(x)=>String(x??'');
const validMonth=ym=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(ym);
const make=(tag,content)=>{const e=document.createElement(tag);if(content!=null)e.textContent=content;return e;};
const button=(title,action,alt=false)=>{const b=make('button',title);b.type='button';if(alt)b.className='alt';b.addEventListener('click',action);return b;};
function field(form,title,input){const l=make('label',title);l.append(input);form.append(l);return input;}
const selectedPhoto=(camera=false)=>{const p=make('input');p.type='file';p.accept='image/*';if(camera)p.setAttribute('capture','environment');return p;};
function photoFields(form){
  const camera=field(form,'用手機拍照',selectedPhoto(true)),library=field(form,'或選擇相簿照片',selectedPhoto());
  camera.onchange=()=>{if(camera.files.length)library.value='';};
  library.onchange=()=>{if(library.files.length)camera.value='';};
  return {file:()=>camera.files[0]||library.files[0],clear:()=>{camera.value=library.value='';}};
}
async function jpeg(file){
  if(!file||!/^image\/(jpeg|png|heic|heif|webp|avif|bmp)$/i.test(file.type)||file.size>20*1024*1024)throw Error('請用手機拍一張照片，或選擇 20 MB 以下的 JPEG／PNG 等相片。');
  let im;
  try{im=await createImageBitmap(file);}catch{throw Error('這張照片無法讀取，請重新拍攝，或另存成 JPEG／PNG。');}
  try{
    const c=make('canvas');
    let edge=1800;
    while(edge>=850){
      const scale=Math.min(1,edge/Math.max(im.width,im.height));
      c.width=Math.max(1,Math.round(im.width*scale));c.height=Math.max(1,Math.round(im.height*scale));
      const ctx=c.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(im,0,0,c.width,c.height);
      for(const q of [.88,.76,.64]){
        const b=await new Promise(done=>c.toBlob(done,'image/jpeg',q));
        if(b?.size<=limit&&b.type==='image/jpeg')return new Uint8Array(await b.arrayBuffer());
      }
      edge-=280;
    }
    throw Error('照片過大，請裁切到證明範圍後再試。');
  }finally{im.close();}
}
export function leaveTaipeiMonth(date=new Date()){
  const parts=new Intl.DateTimeFormat('en-US',{year:'numeric',month:'2-digit',timeZone:'Asia/Taipei'}).formatToParts(date);
  return parts.find(p=>p.type==='year').value+'-'+parts.find(p=>p.type==='month').value;
}
export async function readLeaveCloseCounts(fs,requests,ym,hasApplied){
  if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(ym))throw Error('薪資月份格式不正確。');
  const counts={pending:0,needsProof:0,approved:0,unknown:0,...(hasApplied?{appliedMismatch:0}:{})};
  const criteria=[fs.where('scope','==','production'),fs.where('date','>=',ym+'-01'),fs.where('date','<=',ym+'-31'),fs.orderBy('date','desc')];
  let cursor=null;
  for(let page=0;page<100;page++){
    const {docs}=await fs.getDocsFromServer(fs.query(requests,...criteria,...(cursor?[fs.startAfter(cursor)]:[]),fs.limit(50)));
    for(const row of docs){
      const request=row.data(),status=request.status;
      if(status==='applied'&&hasApplied&&!hasApplied(request,row.id))counts.appliedMismatch++;
      if(['applied','manual','rejected','withdrawn'].includes(status))continue;
      counts[['pending','needsProof','approved'].includes(status)?status:'unknown']++;
    }
    if(docs.length<50)return counts;
    cursor=docs.at(-1);
  }
  throw Error('正式假單數超過本次核對上限，尚未查完，不可月結。');
}
export async function readApprovedAttendancePlan(fs,requests,ym,inspect,hasApplied){
  if(!validMonth(ym))throw Error('請先選擇有效的計薪月份。');
  const criteria=[fs.where('scope','==','production'),fs.where('date','>=',ym+'-01'),fs.where('date','<=',ym+'-31'),fs.orderBy('date','desc')];
  const rows=[];
  let cursor=null;
  for(let page=0;page<100;page++){
    const {docs}=await fs.getDocsFromServer(fs.query(requests,...criteria,...(cursor?[fs.startAfter(cursor)]:[]),fs.limit(50)));
    rows.push(...docs.map(row=>({...row.data(),id:row.id})).filter(d=>d.scope==='production'&&typeof d.date==='string'&&d.date.slice(0,7)===ym));
    if(docs.length<50)return planApprovedAttendance(rows,inspect,hasApplied);
    cursor=docs.at(-1);
  }
  throw Error('正式假單太多，未能核對完畢。這次不會帶入任何假單。');
}
export function planApprovedAttendance(rows,inspect,hasApplied){
  const open=rows.filter(d=>!['rejected','withdrawn'].includes(d.status));
  const count=new Map(), keys=new Map();
  for(const d of open){
    const checked=inspect(d.status==='approved'?d:{...d,status:'approved'},d.id);
    const name=typeof d.employeeLabel==='string'?d.employeeLabel.trim().normalize('NFC'):'';
    const matches=[d.owner&&JSON.stringify(['owner',d.owner,d.date]),name&&JSON.stringify(['name',name,d.date]),checked?.key].filter(Boolean);
    keys.set(d,{matches,checked});
    for(const k of new Set(matches))count.set(k,(count.get(k)||0)+1);
  }
  const ready=[],exceptions=[];
  for(const d of open){
    if(d.status==='applied'&&hasApplied&&!hasApplied(d,d.id)){
      exceptions.push({id:d.id,label:d.employeeLabel,date:d.date,type:d.type,reason:'假單已標為帶入，但這份帳冊沒有一致的請假紀錄。請核對帳冊版本，不要重複登記。'});
      continue;
    }
    if(d.status!=='approved')continue;
    const {matches,checked}=keys.get(d);
    const reason=matches.some(k=>count.get(k)>1)?'同一員工同日有多筆假單，請先核對。':checked?.error||(!checked?.basis?'缺少可核對的考勤。':'');
    const row={id:d.id,label:d.employeeLabel,date:d.date,type:d.type,basis:checked?.basis,reason};
    (reason?exceptions:ready).push(row);
  }
  const stamp=JSON.stringify(ready.map(x=>[x.id,x.basis]).sort((a,b)=>a[0].localeCompare(b[0])));
  return {ready,exceptions,stamp};
}
const sameAttendanceRequest=(a,b)=>['scope','status','owner','employeeId','employeeLabel','payrollMatch','date','type','minutes','start','end'].every(k=>a[k]===b[k]);
// 待審清單：跨月份，只用兩個等於條件，不需要新的複合索引。
export async function readPendingRequests(fs,requests){
  const read=status=>fs.getDocsFromServer(fs.query(requests,fs.where('scope','==','production'),fs.where('status','==',status),fs.limit(200)));
  const found=await Promise.all(['pending','needsProof'].map(read));
  return {rows:found.flatMap(x=>x.docs).sort((a,b)=>a.data().date<b.data().date?-1:a.data().date>b.data().date?1:0),full:found.some(x=>x.docs.length===200)};
}
// pendingOnly：手機用的待審假單頁，只列出等主管處理的假單，不分月份、不碰薪資。
export async function mountLeave(root,mode,integrate,settlement,{pendingOnly=false}={}){
  const cfg=await import('./config.mjs');
  const { staffOrigin, managerOrigin, config }=cfg;
  if(!config?.apiKey||config.projectId!=='bhcs-leave'||!/^https:\/\//.test(staffOrigin)||!/^https:\/\//.test(managerOrigin)||staffOrigin===managerOrigin||
      location.origin!==(mode==='staff'?staffOrigin:managerOrigin))throw Error('入口或專案設定不正確。');
  const [fa,au,fs]=await Promise.all(['app','auth','firestore'].map(n=>import(sdk+'firebase-'+n+'.js')));
  const name='bhcs-leave-'+mode;
  const app=fa.getApps().find(x=>x.name===name)||fa.initializeApp(config,name);
  const auth=au.getAuth(app),db=fs.getFirestore(app);
  await au.setPersistence(auth,au.inMemoryPersistence);
  let journalAuth=null,journalDb=null,leaseTimer=null,renewing=false,loginRev=0;
  if(mode==='staff'){
    if(cfg.journalConfig?.projectId!=='bhcs-system'||!/^https:\/\/asia-east1-bhcs-leave\.cloudfunctions\.net\/exchangeJournalLogin$/.test(cfg.journalExchangeUrl??''))throw Error('教室日誌登入尚未開通。');
    const j=fa.getApps().find(x=>x.name==='bhcs-journal-signin-for-leave')||fa.initializeApp(cfg.journalConfig,'bhcs-journal-signin-for-leave');
    journalAuth=au.getAuth(j);journalDb=fs.getFirestore(j);
    await au.setPersistence(journalAuth,au.inMemoryPersistence);
  }
  async function signOutAll(){
    settlement?.invalidate();loginRev++;clearTimeout(leaseTimer);leaseTimer=null;
    await Promise.all([au.signOut(auth),journalAuth?au.signOut(journalAuth):Promise.resolve()]);
  }
  let closed=false,epoch=0,rev=0,member=null,urls=new Set(),busy=false;
  const objectsClear=()=>{for(const url of urls)URL.revokeObjectURL(url);urls.clear();};
  const alive=(token)=>!closed&&root.isConnected&&token===epoch;
  const uiError=(e)=>e?.code==='permission-denied'?'權限或假單狀態已變更，請重新整理。':e?.code?.startsWith('auth/')?'登入未完成，請用已開通的 Google 帳號再試一次。':!e?.code&&e?.message?e.message:'連線或儲存未完成，請再試一次。';
  let note,staffLoginMessage='';
  const say=(s)=>{if(note&&note.isConnected)note.textContent=s;};
  const action=async(fn,submission)=>{
    if(busy||closed)return;
    const token=epoch;busy=true;
    const controls=Array.from(new Set([...root.querySelectorAll('button, [data-leave-month]'),
      ...(submission?.fields??[])])).filter(b=>!b.disabled);
    for(const b of controls)b.disabled=true;
    if(submission)submission.show('pending','正在送出假單…','請稍候，不必再按一次。');
    else say('處理中…');
    try{
      const msg=await fn(token);
      if(alive(token)){
        if(submission)submission.show(msg.state,msg.title,msg.detail,msg.dates);
        else say(msg||'已完成。');
      }
    }catch(e){
      if(alive(token)){
        if(submission)submission.error(e);else say(uiError(e));
      }
    }finally{
      busy=false;for(const b of controls)b.disabled=false;
    }
  };
  const requests=fs.collection(db,'leaveRequests');
  const person=(id)=>fs.doc(db,'leaveMembers',id);
  const ref=(id)=>fs.doc(requests,id);
  const proof=(id)=>fs.doc(db,'leaveProof',id);
  const sent=()=>fs.serverTimestamp();
  const get=fs.getDocFromServer;
  function base(){
    objectsClear();root.replaceChildren();
    note=make('p');note.setAttribute('role','status');root.append(note);
  }
  function list(head,container){root.append(make('h3',head),container);}
  function scheduleRefresh(until){
    clearTimeout(leaseTimer);
    leaseTimer=setTimeout(async()=>{
      if(closed||renewing||!auth.currentUser||!journalAuth?.currentUser)return;
      renewing=true;
      try{await exchange(true);}catch{if(!closed){await signOutAll();showLogin('登入已逾時或帳號已停用，請重新登入。');}}
      finally{renewing=false;}
    },Math.max(500,until-Date.now()-90_000));
  }
  async function exchange(forceRefresh){
    if(closed||!journalAuth?.currentUser)throw Error('請重新登入教室日誌帳號。');
    const current=journalAuth.currentUser,started=loginRev;
    const idToken=await current.getIdToken(forceRefresh);
    // Count the lease from this phone's own clock, taken before the request leaves.
    // The server enforces the real expiry with its own time; a phone clock that is off must not block login.
    const sentAt=Date.now();
    const response=await fetch(cfg.journalExchangeUrl,{method:'POST',headers:{Authorization:'Bearer '+idToken},
      credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error(response.status===401?'帳號未開通請假或需要更新教室日誌密碼，請洽主管。':'驗證服務暫時無法連線，請稍後再試。');
    const data=await response.json();
    if(closed||started!==loginRev||journalAuth.currentUser!==current||!Number.isSafeInteger(data.until)||typeof data.token!=='string')throw Error('請重新登入。');
    await au.signInWithCustomToken(auth,data.token);
    if(closed||started!==loginRev){await signOutAll();return;}
    scheduleRefresh(sentAt+journalLeaseMs);
  }
  function showLogin(message=''){
    base();say(message||staffLoginMessage);staffLoginMessage='';
    if(mode==='manager'){
      root.append(button('使用主管 Google 帳號登入',()=>action(()=>au.signInWithPopup(auth,new au.GoogleAuthProvider()).then(()=>''))));
      return;
    }
    const f=make('form'),id=field(f,'教室日誌帳號',make('input')),password=field(f,'教室日誌密碼',make('input'));
    id.autocomplete='username';id.required=true;id.maxLength=64;
    password.type='password';password.autocomplete='current-password';password.required=true;
    const submit=make('button','使用教室日誌帳號登入');submit.type='submit';f.append(submit);
    let checking=false;
    f.addEventListener('submit',async e=>{
      e.preventDefault();
      if(checking||closed)return;
      const token=epoch,loginNote=note;
      const userId=id.value.trim().toLowerCase(),pw=password.value;
      password.value='';
      if(!/^[a-z0-9_-]{3,64}$/.test(userId)||!pw){say('請輸入有效的教室日誌帳號和密碼。');return;}
      checking=true;submit.disabled=true;
      try{
        say('正在核對教室日誌帳號…');
        const login=await get(fs.doc(journalDb,'logins',userId)),email=login.data()?.authEmail;
        if(!alive(token))return;
        if(typeof email!=='string'||!email.endsWith('@bhcs.local')||email==='admin@bhcs.local')throw Error('帳號或密碼不正確。');
        say('正在驗證教室日誌密碼…');
        await au.signInWithEmailAndPassword(journalAuth,email,pw);
        if(!alive(token))return;
        say('正在取得請假系統登入權限…');
        // The password sign-in just issued a fresh token. Renewal still forces a refresh.
        await exchange(false);
      }catch(err){
        if(!alive(token))return;
        const message=err?.code?.startsWith('auth/')?'帳號或密碼不正確，或登入暫時受限。':uiError(err);
        if(auth.currentUser||journalAuth.currentUser){
          staffLoginMessage=message;
          await signOutAll().catch(()=>{});
        }
        // If auth did not change, the existing form still owns its status.
        if(alive(token)&&note===loginNote)say(message);
      }finally{checking=false;if(alive(token)&&note===loginNote)submit.disabled=false;}
    });
    root.append(f);
  }
  async function showProof(id,box,token){
    const d=await get(proof(id));if(!alive(token)||!box.isConnected)return;
    if(!d.exists()){box.textContent='尚未附照片。';return;}
    const b=d.data().jpeg.toUint8Array();
    if(b.length<4||b.length>limit||b[0]!==255||b[1]!==216||b[2]!==255)throw Error('此附件不是可預覽的 JPEG。');
    const url=URL.createObjectURL(new Blob([b],{type:'image/jpeg'}));urls.add(url);
    const photo=make('img');photo.src=url;photo.alt='請假證明照片';
    const hide=button('關閉照片',()=>{URL.revokeObjectURL(url);urls.delete(url);box.replaceChildren();},true);
    box.replaceChildren(photo,hide);
  }
  async function syncPayroll(id,user,token,batchBasis){
    if(!integrate||!alive(token))throw Error('請從薪資後台的主管入口操作。');
    settlement?.invalidate();
    const d=await get(ref(id));if(!d.exists()||d.data().scope!=='production'||d.data().status!=='approved')throw Error('假單已變更，請刷新清單。');
    if(!alive(token))return;
    const request=d.data();
    let appliedRequest=request;
    if(batchBasis!==undefined){
      const pre=settlement.inspect(request,id);
      if(pre.error||pre.basis!==batchBasis)throw Error(pre.error||'假單或打卡已有變動，請重新核對。');
    }
    let result=await integrate(request,id);
    if(result.confirmation){
      if(batchBasis!==undefined)throw Error('首次姓名配對需逐筆確認。');
      if(!alive(token))return;
      const {name,role,token:match}=result.confirmation;
      if(!confirm('首次核對請假帳號\n教室日誌姓名：'+request.employeeLabel+'\n薪資員工：'+name+(role?'（'+role+'）':'')+'\n\n確認是同一人，才會綁定並帶入本張假單。'))return '假單已核准，尚未綁定或帶入考勤。';
      const latest=await get(ref(id));
      if(!alive(token))return;
      if(!latest.exists()||latest.data().scope!=='production'||latest.data().status!=='approved')throw Error('假單已變更，請刷新清單。');
      appliedRequest=latest.data();
      result=await integrate(appliedRequest,id,match);
    }
    if(!result.ok)throw Error('假單已核准，尚未帶入考勤：'+result.error);
    if(!alive(token))return;
    // Local payroll is already durable; a remote failure leaves the receipt available for a safe retry.
    try{
      await fs.runTransaction(db,async tx=>{
        const latest=await tx.get(ref(id));
        if(!latest.exists()||!sameAttendanceRequest(latest.data(),appliedRequest))throw Error('假單已更新。');
        tx.update(ref(id),{status:'applied',settledBy:user.uid,settledAt:sent()});
      });
    }catch(e){
      throw Error('薪資考勤已登記，但假單未能標為已帶入。請重新核對再試，不會重複扣假。'+(e?.message?'（'+e.message+'）':''));
    }
    return '已帶入考勤。';
  }
  function card(row,user,refresh){
    const {id}=row,d=row.data(),box=make('article');box.className='lv-record';
    box.append(make('h4',(mode==='manager'?value(d.employeeLabel)+' ｜ ':'')+d.date+' ｜ '+(types[d.type]||'假單')));
    box.dataset.status=d.status;
    const state=make('span',labels[d.status]||'待核對');state.className='lv-status';
    const detail=make('p');detail.append(value(d.minutes?d.start+'–'+d.end+'（時段 '+d.minutes+' 分鐘，依班表核對）':'整班'), ' ｜ ',state);box.append(detail);
    for(const [key,title] of [['reason','事由'],['deputy','代理人'],['handover','交接說明']]){
      if(typeof d[key]==='string'&&d[key]){const p=make('p',title+'：'+d[key]);p.className='lv-note';box.append(p);}
    }
    const bar=make('div');bar.className='lv-actions';const photo=make('div');box.append(bar,photo);
    const proofOnline=d.scope!=='production'||d.proofOnline===true;
    if(proofOnline)bar.append(button('查看證明',()=>action(async token=>{await showProof(id,photo,token);return '證明查閱完成。';}),true));
    if(d.status==='rejected'&&rejectionLabel(d.rejectReason))box.append(make('p','不核准原因：'+rejectionLabel(d.rejectReason)));
    if(mode==='staff'&&d.status==='needsProof'&&proofOnline)box.append(make('p','請附上相關證明。補上後，主管會再審核這張假單。'));
    if(mode==='staff'&&proofOnline&&['pending','needsProof'].includes(d.status)){
      box.append(make('p','補上證明照片（一張）'));const upload=photoFields(box);
      bar.append(button('補上證明',()=>action(async token=>{
        const bytes=await jpeg(upload.file());if(!alive(token))return;
        await fs.setDoc(proof(id),{jpeg:fs.Bytes.fromUint8Array(bytes),createdAt:sent()});upload.clear();return '照片已上傳。';
      })));
    }
    if(mode==='staff'&&['pending','needsProof'].includes(d.status)){
      bar.append(button('撤回',()=>{if(confirm('要撤回這張假單嗎？'))action(async token=>{
        await fs.updateDoc(ref(id),{status:'withdrawn',withdrawnAt:sent()});if(alive(token))await refresh(token);return '假單已撤回。';
      });},true));
    }
    if(mode==='manager'&&['pending','needsProof'].includes(d.status)){
      const review=async(status,token,reason='')=>{
        if(status==='rejected'&&!rejectionLabel(reason))throw Error('請先選擇不核准原因。');
        settlement?.invalidate();
        const p={status,proofRequired:status==='needsProof'||d.proofRequired,reviewAt:sent(),reviewBy:user.uid,...(status==='rejected'?{rejectReason:reason}:{})};
        await fs.updateDoc(ref(id),p);
        const outcome=status==='approved'?'假單已核准，尚未寫入考勤。等匯入打卡後再核對。':status==='needsProof'?'已標記待補證明。':'已標記未核准。';
        if(alive(token)){try{await refresh(token);}catch{return outcome+' 清單暫未更新，請重新整理。';}}
        return outcome;
      };
      bar.append(button('核准（不帶入考勤）',()=>action(token=>review('approved',token))));
      if(proofOnline)bar.append(button('要求補證明',()=>{if(confirm('要請員工附上相關證明嗎？假單會保留為待補證明，不會結案。'))return action(token=>review('needsProof',token));},true));
      else box.append(make('p','證明請在櫃台核對，不收線上照片。若只是缺證明，請先保留待審，不必不核准。'));
      const rejectBox=make('details');
      rejectBox.append(make('summary','不核准'));
      rejectBox.append(make('p','選擇的原因會顯示給員工。不核准會結案；若只是缺證明，請先走補件流程。'));
      const select=make('select');
      const empty=make('option','請選擇原因');empty.value='';select.append(empty);
      for(const [code,label] of Object.entries(rejectionReasons)){
        const opt=make('option',label);opt.value=code;select.append(opt);
      }
      field(rejectBox,'不核准原因',select);
      rejectBox.append(button('確認不核准',()=>{
        const reason=select.value,label=rejectionLabel(reason);
        if(!label){say('請先選擇不核准原因。');select.focus();return;}
        if(confirm('確定不核准這張假單？員工可在請假入口看到原因。\n原因：'+label))return action(token=>review('rejected',token,reason));
      },true));
      box.append(rejectBox);
      if(d.proofRequired)box.append(make('p','此單已要求證明，須先上傳。'));
    }
    if(mode==='manager'&&d.status==='approved'&&integrate){
      bar.append(button('逐筆帶入考勤',()=>action(async token=>{try{return await syncPayroll(id,user,token);}finally{if(alive(token))await refresh(token);}})),
        button('已人工處理',()=>{if(confirm('請先確認這筆假單已在考勤完成核對或有更正紀錄。確定標成已人工處理？'))action(async token=>{
          settlement?.invalidate();
          await fs.updateDoc(ref(id),{status:'manual',settledBy:user.uid,settledAt:sent()});if(alive(token))await refresh(token);return '已標記人工處理；本操作不另寫入薪資。';
        });},true));
    }
    return box;
  }
  async function checkDates(user,dates){
    const response=await fetch('https://asia-east1-bhcs-leave.cloudfunctions.net/checkLeaveDates',{
      method:'POST',headers:{Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'},
      body:JSON.stringify({dates}),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)
    });
    if(!response.ok)throw Error('未能核對同日請假狀態，請稍後重試，或至櫃台登記冊確認。');
    const result=(await response.json()).dates;
    if(!Array.isArray(result)||result.some(d=>!dates.includes(d)))throw Error('未能核對同日請假狀態。');
    return result;
  }
  function submitForm(user){
    const section=make('section');section.id='leave-apply';section.className='lv-section';root.append(section);
    const f=make('form');section.append(make('h3','新增請假'),f);
    if(member.formalPayroll!==true)section.append(make('p','此帳號僅供試用。請勿填真實資料或證明，不會帶入正式薪資。'));
    const step=(title)=>{const block=make('fieldset');block.className='lv-step';block.append(make('legend',title));f.append(block);return block;};
    const datesStep=step('1. 選日期');
    const layout=make('div');layout.className='lv-two';datesStep.append(layout);
    const from=field(layout,'開始日期',make('input')),to=field(layout,'結束日期（單日可留空）',make('input'));
    from.type=to.type='date';from.required=true;
    const details=step('2. 選假別與時段');
    const type=field(details,'假別',make('select'));
    for(const [k,v] of Object.entries(types)){if(newTypes.includes(k)&&member.formalPayroll!==true)continue;const o=make('option',v);o.value=k;type.append(o);}
    const typeHint=make('p');typeHint.setAttribute('aria-live','polite');details.append(typeHint);
    const mode=field(details,'請假時段',make('select'));for(const [k,v] of [['full','整班'],['part','部分時段']]){const o=make('option',v);o.value=k;mode.append(o);}
    const part=make('div');part.hidden=true;details.append(part);
    const start=field(part,'開始時間（每天相同）',make('input')),end=field(part,'結束時間（每天相同）',make('input'));
    start.type=end.type='time';
    const period=make('p');period.setAttribute('aria-live','polite');part.append(period);
    function showMinutes(){
      period.textContent='';
      if(start.value&&end.value)try{period.textContent='時段長度 '+elapsedMinutes(start.value,end.value)+' 分鐘。不固定扣休息時間，實際請假分鐘由主管按當日班表核對。';}catch(e){period.textContent=e.message;}
    }
    start.oninput=end.oninput=showMinutes;
    mode.onchange=()=>{part.hidden=mode.value!=='part';for(const el of [start,end])el.required=!part.hidden;showMinutes();};
    const days=make('fieldset'),dayFields=make('div');days.hidden=true;dayFields.className='lv-date-options';
    days.append(make('legend','選擇實際有排班、要請假的日期'),dayFields);datesStep.append(days);
    const warns=make('p');warns.setAttribute('role','status');f.append(warns);
    let checks=[],datesKey='',ackKey='';
    function showDates(){
      ackKey='';warns.textContent='';let selected=[];
      try{selected=datesBetween(from.value,to.value||from.value);}catch{}
      const next=selected.join(',');
      if(next===datesKey)return;
      datesKey=next;checks=[];dayFields.replaceChildren();days.hidden=selected.length<=1;
      for(const date of selected){
        const input=make('input');input.type='checkbox';input.value=date;input.checked=selected.length===1;
        input.onchange=()=>{ackKey='';warns.textContent='';};
        field(dayFields,date,input);checks.push(input);
      }
    }
    const summary=make('p','先選開始日期。');summary.className='lv-summary';summary.setAttribute('aria-live','polite');datesStep.append(summary);
    const updateSummary=()=>{
      const n=checks.filter(x=>x.checked).length;
      summary.textContent=n?'已選 '+n+' 天要請假。':checks.length?'請勾選要請假的日期。':'請選擇有效的起訖日期。';
    };
    const dateChanged=()=>{if(from.value)to.min=from.value;else to.removeAttribute('min');showDates();updateSummary();};
    dayFields.addEventListener('change',updateSummary);
    from.onchange=to.onchange=dateChanged;
    f.append(make('p','選多天可一次送出，主管逐日核對。各天時段不同時，請分次送出。'));
    if(cfg.checkDateOccupancy!==true)f.append(make('p','同日請假名額請先至櫃台登記冊確認。'));
    const online=member.formalPayroll!==true||member.formalProofOnline===true;
    // 事由、代理人與交接：試用帳號仍走舊的寫入路徑，不收這三項。
    const noteStep=step('3. 事由與交接');noteStep.hidden=member.formalPayroll!==true;
    const reasonRow=make('div');noteStep.append(reasonRow);
    const reason=field(reasonRow,'事由',make('textarea')),deputy=field(noteStep,'職務代理人（選填）',make('input')),handover=field(noteStep,'交接說明（選填）',make('textarea'));
    reason.maxLength=200;reason.rows=2;deputy.maxLength=40;handover.maxLength=400;handover.rows=3;
    deputy.placeholder='已經說好的代理人姓名';handover.placeholder='例：哪一班、進度到哪裡、要帶的教材。請不要寫學生的健康或家庭狀況。';
    const typeChanged=()=>{
      typeHint.textContent=typeHints[type.value]||'';
      reason.required=!noteStep.hidden&&['personal','parentalCare'].includes(type.value);
      reasonRow.hidden=type.value==='menstrual';
      if(type.value==='parentalCare'){mode.value='full';mode.onchange();}
      mode.disabled=type.value==='parentalCare';
    };
    type.onchange=typeChanged;typeChanged();
    const notes=()=>noteStep.hidden?{}:{...(type.value==='menstrual'?{}:{reason:value(reason.value).trim()}),deputy:value(deputy.value).trim(),handover:value(handover.value).trim()};
    const attach=make('details');attach.className='lv-attach';attach.hidden=!online;attach.append(make('summary',(noteStep.hidden?'3':'4')+'. 附證明（如果需要）'));f.append(attach);
    attach.append(make('p','可現在拍照或稍後補件。同一張照片會附在這次勾選的每一天；若證明不同，請分次送出。'));
    const file=online?photoFields(attach):{file:()=>null,clear:()=>{}};
    if(!online)f.append(make('p','如需請假證明，請至櫃台核對；此入口暫不收照片。'));
    attach.append(make('p',member.formalPayroll===true?'只提供核對假別所需的證明，請先遮住無關的身分證號、病歷內容及他人資料。':'請用空白紙試拍，不要上傳真實證明。'));
    const submitArea=make('div');submitArea.className='lv-submit-area';
    const feedback=make('div');feedback.className='lv-submit-feedback';
    const announcement=make('div');announcement.setAttribute('role','status');announcement.setAttribute('aria-atomic','true');
    const history=make('a','查看我的申請進度');history.href='#leave-records';history.hidden=true;
    feedback.append(announcement,history);
    const send=make('button','送出假單');send.type='submit';submitArea.append(feedback,send);f.append(submitArea);
    let attemptDates=[];
    const show=(state,title,detail,dates=[])=>{
      feedback.setAttribute('data-state',state);
      announcement.replaceChildren(make('strong',title),make('p',detail));
      history.hidden=!['success','uncertain','duplicate'].includes(state);
      history.onclick=()=>{
        const months=[...new Set(dates.map(day=>day.slice(0,7)))];
        if(months.length===1&&listMonth&&listMonth.value!==months[0]){
          listMonth.value=months[0];
          listMonth.dispatchEvent(new Event('change'));
        }
      };
      send.textContent=state==='pending'?'送出中…':'送出假單';
    };
    f.addEventListener('invalid',event=>{
      const input=event.target;
      const fieldName=input.labels?.[0]?.textContent;
      show('error','假單尚未送出',input===start||input===end?'請填寫有效的開始時間和結束時間。':
        fieldName?'請檢查「'+fieldName+'」再送出。':'請檢查表單中標示的欄位。');
    },true);
    const submission={
      get fields(){return [...f.querySelectorAll('input, select, textarea')];},
      show,error(e){
        const code=e?.code;
        const state=code==='leave/unknown-result'?'uncertain':code==='leave/duplicate'?'duplicate':'error';
        const title=state==='uncertain'?'尚未確認是否送出':state==='duplicate'?'已有同日假單':'假單尚未送出';
        show(state,title,code?.startsWith('auth/')?'請重新登入員工請假入口後，再確認申請進度。':
          code?.startsWith('leave/')?e.message:uiError(e),attemptDates);
      }
    };
    let docIds=[], submittedJson='';
    f.addEventListener('submit',event=>{event.preventDefault();if(busy)return;attemptDates=[];void action(async token=>{
      const all=datesBetween(from.value,to.value||from.value);
      const chosen=all.length===1?all:checks.filter(x=>x.checked).map(x=>x.value);
      if(!chosen.length||chosen.some(x=>!all.includes(x)))throw Error('請勾選至少一個實際有排班的日期。');
      attemptDates=chosen;
      if(reason.required&&!value(reason.value).trim())throw Error('請寫明請假事由。');
      const partial=mode.value==='part',m=partial?elapsedMinutes(start.value,end.value):0;
      const entries=chosen.map(date=>({...(member.formalPayroll===true?{scope:'production',proofOnline:online,...(['empNo','journalName'].includes(member.payrollMatch)?{payrollMatch:member.payrollMatch}:{})}:{}),owner:user.uid,employeeId:member.employeeId,employeeLabel:member.label,date,type:type.value,minutes:m,start:partial?start.value:'',end:partial?end.value:'',status:'pending',proofRequired:false}));
      const payload=JSON.stringify([entries,notes()]);
      const current=async docs=>Promise.all(docs.map(doc=>get(doc).catch(e=>{if(e.code==='permission-denied')return null;throw e;})));
      let existing=await current(docIds);
      if(docIds.length&&submittedJson!==payload){
        if(existing.some(d=>d?.exists()))throw Object.assign(Error('前一次假單可能已送出，請先查看申請進度。'),{code:'leave/unknown-result'});
        docIds=[];existing=[];
      }
      if(existing.some(d=>d?.exists())&&!existing.every(d=>d?.exists()))throw Object.assign(Error('請先查看申請進度，確認哪些日期已送出。'),{code:'leave/unknown-result'});
      if(!existing.length||!existing.every(d=>d?.exists())){
        let occupied;
        try{occupied=cfg.checkDateOccupancy===true&&!noQuota.has(type.value)?await checkDates(user,chosen):[];}catch(e){
          if(!alive(token))return;
          // An outage in a staffing advisory must never block filing leave.
          const missing='無法核對同日請假狀態，請至櫃台登記冊確認。';
          if(ackKey!==payload+'unavailable'){warns.textContent=missing;ackKey=payload+'unavailable';return {state:'notice',title:'假單尚未送出',detail:missing+' 確認後，可再按一次送出假單。'};}
        }
        if(!alive(token))return;
        if(occupied?.length){
          const key=payload+occupied.join(',');
          warns.textContent=occupied.join('、')+'：'+occupiedMessage;
          if(ackKey!==key){ackKey=key;return {state:'notice',title:'假單尚未送出',detail:warns.textContent+' 確認後，可再按一次送出，交由主管協調。'};}
        }else if(occupied){warns.textContent='';}
        const bytes=file.file()?await jpeg(file.file()):null;
        if(!alive(token))return;
        if(member.formalPayroll===true){
          await submitFormalLeave({endpoint:cfg.journalExchangeUrl.replace(/exchangeJournalLogin$/,'submitFormalLeave'),user,
            dates:chosen,type:type.value,start:partial?start.value:'',end:partial?end.value:'',bytes,notes:notes()});
        }else{
          if(!docIds.length){docIds=entries.map(()=>fs.doc(requests));submittedJson=payload;}
          const batch=fs.writeBatch(db);
          for(const [i,doc] of docIds.entries()){
            batch.set(doc,{...entries[i],createdAt:sent()});
            if(bytes)batch.set(proof(doc.id),{jpeg:fs.Bytes.fromUint8Array(bytes),createdAt:sent()});
          }
          try{await batch.commit();}
          catch{throw Object.assign(Error('請先查看申請進度，再決定是否重送。'),{code:'leave/unknown-result'});}
        }
      }
      docIds=[];submittedJson='';
      f.reset();mode.onchange();typeChanged();attach.open=false;dateChanged();summary.textContent='先選開始日期。';
      // History is independent of the confirmed submission, even if refreshing it fails.
      if(alive(token))void refreshList(token).catch(()=>{});
      const otherMonths=[...new Set(chosen.map(date=>date.slice(0,7)))].filter(ym=>ym!==listMonth?.value);
      return {state:'success',title:'假單已送出，等待主管核對',dates:chosen,
        detail:'已送出 '+chosen.length+' 天的假單：'+chosen.join('、')+'。'+(otherMonths.length&&new Set(chosen.map(date=>date.slice(0,7))).size>1?' 可切換「請假月份」，查看其他月份的紀錄。':'')};
    },submission);});
  }
  let refreshList=async()=>{},listMonth=null;
  // Keep authorization server-only. A timed-out read must never unlock the form
  // later; only the current attempt can use its response.
  const memberTimeoutCode='leave/member-check-timeout';
  async function checkStaffMember(uid){
    let timer;
    try{
      return await Promise.race([get(person(uid)),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Object.assign(Error('查核逾時'),{code:memberTimeoutCode})),8000);
      })]);
    }finally{clearTimeout(timer);}
  }
  async function observeSession(user){
    const token=++epoch;rev++;
    if(closed)return;settlement?.invalidate();
    if(!user){member=null;showLogin();return;}
    const started=loginRev;
    const currentStaff=()=>alive(token)&&auth.currentUser===user&&started===loginRev;
    if(mode==='staff')member=null;
    base();say('核對帳號權限…');
    try{
      const p=await (mode==='staff'?checkStaffMember(user.uid):get(person(user.uid)));
      if(mode==='staff'?!currentStaff():!alive(token))return;
      member=p.data();
      if(!p.exists()||member.active!==true||member.role!==mode||mode==='staff'&&(!member.employeeId||!member.label)){
        base();say('這個帳號沒有此入口的權限。');
        root.append(button('登出並切換帳號',()=>signOutAll()));return;
      }
      const controls=make('div');controls.className='lv-actions';root.append(controls);
      const results=make('div');results.id='leave-records';results.className='lv-section';
      if(mode==='staff'){
        const nav=make('nav');nav.className='lv-quick';nav.setAttribute('aria-label','請假頁面捷徑');
        for(const [href,name] of [['#leave-apply','我要請假'],['#leave-records','我的申請進度']]){
          const a=make('a',name);a.href=href;nav.append(a);
        }root.insertBefore(nav,controls);
      }
      const groups=mode==='manager'?{
        open:make('div'),closed:make('div')
      }:null;
      const month=make('input');
      listMonth=month;
      month.type='month';month.setAttribute('data-leave-month','');month.min='2000-01';month.max='2099-12';
      const payrollMonth=settlement?.month();
      month.value=validMonth(payrollMonth)?payrollMonth:leaveTaipeiMonth();
      let selectedMonth=month.value;
      const listControls=mode==='staff'?make('div'):controls;
      if(mode==='staff'){listControls.className='lv-actions';results.id='';listControls.id='leave-records';}
      if(!pendingOnly)field(listControls,'請假月份',month);
      const hint=make('p',pendingOnly?'核准只會更新假單，不會寫入考勤或薪資。匯入打卡後，再到薪資系統的「請假登記」帶入。':mode==='staff'?'查看其他月份（含預先申請的假單），請切換月份。':'只顯示所選月份。要處理上個月的假單，請先切到對應的計薪月份。');
      const scanBox=mode==='manager'&&settlement?.inspect?make('section'):null;
      let scanRev=0;
      async function scanAttendance(t,notice=''){
        if(!scanBox||!alive(t))return;
        const ym=settlement.month(), run=++scanRev;
        scanBox.replaceChildren(make('h4','核對已核准的假單｜'+ym),make('p','正在比對已核准的假單與已匯入的考勤…'));
        try{
          const plan=await readApprovedAttendancePlan(fs,requests,ym,settlement.inspect,settlement.hasApplied);
          if(!alive(t)||run!==scanRev||settlement.month()!==ym)return;
          const header=make('p',plan.ready.length+' 筆可帶入、'+plan.exceptions.length+' 筆要人工核對。');
          header.setAttribute('role','status');
          scanBox.replaceChildren(make('h4','核對已核准的假單｜'+ym),header);
          if(notice)scanBox.append(make('p',notice));
          const details=(title,rows,reason)=>{
            if(!rows.length)return;
            const panel=make('details'),ul=make('ul');panel.append(make('summary',title),ul);
            if(reason)panel.open=true;
            for(const x of rows)ul.append(make('li',value(x.label)+' ｜ '+x.date+' ｜ '+(types[x.type]||'假單')+(reason?'：'+x.reason:'')));
            scanBox.append(panel);
          };
          details('查看可帶入的假單',plan.ready,false);
          details('需要人工核對',plan.exceptions,true);
          if(plan.ready.length)scanBox.append(button('帶入 '+plan.ready.length+' 筆已核對假單',()=>action(async token=>{
            settlement.invalidate();
            if(settlement.month()!==ym)return '計薪月份已切換，請重新比對。';
            const fresh=await readApprovedAttendancePlan(fs,requests,ym,settlement.inspect,settlement.hasApplied);
            if(!alive(token)||settlement.month()!==ym)return;
            if(fresh.stamp!==plan.stamp){await scanAttendance(token);return '假單或考勤已有異動，請看新的核對結果，這次尚未帶入。';}
            let done=0;const failed=[];
            for(const x of fresh.ready){
              if(!alive(token)||settlement.month()!==ym)break;
              try{await syncPayroll(x.id,user,token,x.basis);if(alive(token))done++;}
              catch(e){failed.push(value(x.label)+' '+x.date+'：'+uiError(e));}
            }
            if(!alive(token)||settlement.month()!==ym)return;
            const msg='已帶入 '+done+' 筆。'+(failed.length?failed.length+' 筆未完成；重試不會重複登記。'+failed.join('；'):'其餘假單請照原流程核對。');
            await refreshList(token);
            await scanAttendance(token,msg);
            return msg;
          })));
        }catch(e){
          if(alive(t)&&run===scanRev)scanBox.replaceChildren(make('h4','核對已核准的假單｜'+ym),make('p','無法完成核對，核對畫面不會自行寫入。請重新核對。'));
        }
        if(alive(t)&&run===scanRev)scanBox.append(button('重新核對考勤',()=>action(token=>scanAttendance(token)),true));
      }
      let cursor=null,loadingMore=false;
      const historyNote=mode==='staff'?make('p'):null;
      historyNote?.setAttribute('role','status');
      refreshList=async function(t,more=false){
        if(more&&loadingMore)return;
        const current=++rev;
        loadingMore=more;
        const parts=mode==='staff'?[fs.where('owner','==',user.uid)]:[fs.where('scope','==','production')];
        if(mode==='staff'&&member.formalPayroll===true)parts.push(fs.where('scope','==','production'));
        const ym=month.value;
        if(!validMonth(ym))throw Error('請選擇有效的請假月份。');
        if(!more){
          objectsClear();cursor=null;
          const loading='正在讀取 '+ym+' 的假單…';
          if(historyNote){results.replaceChildren();historyNote.textContent=loading;}
          else results.replaceChildren(make('p',loading));
        }else if(historyNote)historyNote.textContent='正在載入更多假單…';
        parts.push(fs.where('date','>=',ym+'-01'),fs.where('date','<=',ym+'-31'));
        parts.push(fs.orderBy('date','desc'));
        if(more&&cursor)parts.push(fs.startAfter(cursor));
        parts.push(fs.limit(50));
        let response;
        try{response=await fs.getDocsFromServer(fs.query(requests,...parts));}
        catch(e){
          if(alive(t)&&current===rev){
            const warning='暫時無法讀取 '+ym+' 的假單，請按「重新整理假單」再試。';
            if(historyNote)historyNote.textContent=warning;
            else if(!more)results.replaceChildren(make('p',warning));
          }
          throw e;
        }finally{if(current===rev)loadingMore=false;}
        if(!alive(t)||current!==rev)return;
        if(historyNote)historyNote.textContent='';
        if(!more){
          objectsClear();results.replaceChildren();
          if(groups){
            groups.open.replaceChildren();groups.closed.replaceChildren();
            results.append(make('h4','待處理'),groups.open,make('h4','已處理'),groups.closed);
          }
        }
        results.querySelector('.lv-more')?.remove();
        cursor=response.docs.at(-1)||null;
        if(response.empty&&!more&&!groups)results.append(make('p','這個月沒有申請紀錄。'));
        for(const row of response.docs){
          const status=row.data().status;
          const target=!groups?results:['pending','needsProof','approved'].includes(status)?groups.open:groups.closed;
          target.querySelector('.lv-empty')?.remove();
          target.append(card(row,user,async t=>{await refreshList(t);await scanAttendance(t);}));
        }
        if(groups)for(const group of [groups.open,groups.closed])if(!group.children.length){
          const empty=make('p',response.size===50?'已載入的正式假單中沒有此類紀錄。':'目前沒有此類假單。');empty.className='lv-empty';group.append(empty);
        }
        if(response.size===50){const moreBtn=button('顯示更多',()=>mode==='staff'?void refreshList(token,true).catch(()=>{}):action(t=>refreshList(t,true)),true);moreBtn.classList.add('lv-more');results.append(moreBtn);}
      };
      if(pendingOnly&&mode==='manager'){
        refreshList=async t=>{
          const current=++rev;
          objectsClear();results.replaceChildren(make('p','正在讀取待處理的假單…'));
          let found;
          try{found=await readPendingRequests(fs,requests);}
          catch(e){if(alive(t)&&current===rev)results.replaceChildren(make('p','暫時無法讀取假單，請按「重新整理假單」再試。'));throw e;}
          if(!alive(t)||current!==rev)return;
          objectsClear();results.replaceChildren(...found.rows.map(row=>card(row,user,refreshList)));
          if(!found.rows.length)results.append(make('p','目前沒有等你處理的假單。'));
          if(found.full)results.append(make('p','假單超過 200 張，處理完這些再重新整理。'));
        };
      }
      month.onchange=()=>{
        if((mode==='manager'&&busy)||!validMonth(month.value)){month.value=selectedMonth;return;}
        selectedMonth=month.value;
        settlement?.invalidate();
        if(mode==='staff')void refreshList(token).catch(()=>{});
        else action(t=>refreshList(t));
      };
      if(month&&settlement)controls.append(button('核對本月薪資',()=>action(async t=>{
        const ym=settlement.month();
        if(!validMonth(ym))throw Error('請先選擇有效的計薪月份。');
        month.value=selectedMonth=ym;
        return settlement.check(ym,async()=>{
          const counts=await readLeaveCloseCounts(fs,requests,ym,settlement.hasApplied);
          if(!alive(t))throw Error('主管登入已變更，請重新核對。');
          await refreshList(t);
          return counts;
        });
      }),true));
      listControls.append(button('重新整理假單',()=>mode==='staff'?void refreshList(token).catch(()=>{}):action(async t=>{settlement?.invalidate();await refreshList(t);return '已重新整理。';}),true));
      controls.append(button('登出',()=>signOutAll(),true));
      if(mode==='staff')submitForm(user);
      list(mode==='staff'?'我的申請進度':pendingOnly?'等你處理的假單':'正式員工假單',results);
      if(mode==='staff')root.insertBefore(listControls,results);
      root.insertBefore(hint,results);
      if(historyNote)root.insertBefore(historyNote,results);
      if(scanBox){
        scanBox.className='lv-section';root.insertBefore(scanBox,results);
        settlement.onRecheck?.(()=>{if(alive(token))void action(t=>scanAttendance(t));});
        void scanAttendance(token);
      }
      if(mode==='staff'){
        say('登入成功，可以填寫假單。');
        void refreshList(token).catch(()=>{});
        return;
      }
      month.disabled=true;
      try{await refreshList(token);if(alive(token))say('');}
      catch(e){if(alive(token))say(uiError(e));}
      finally{month.disabled=false;}
    }catch(e){
      if(mode==='staff'){
        if(!currentStaff())return;
        base();
        const retryable=[memberTimeoutCode,'unavailable','deadline-exceeded'].includes(e?.code);
        say(retryable?'目前無法完成權限查核。可重試，不必重新輸入帳號和密碼。':uiError(e));
        if(retryable)root.append(button('重試權限查核',()=>{
          if(currentStaff())void observeSession(user);
        }));
        root.append(button('登出',()=>signOutAll(),true));
      }else if(alive(token)){base();say(uiError(e));root.append(button('登出',()=>signOutAll(),true));}
    }
  }
  const unsubscribe=au.onAuthStateChanged(auth,observeSession);
  return ()=>{closed=true;epoch++;unsubscribe();objectsClear();root.replaceChildren();signOutAll().catch(()=>{});};
}
