import {checkSmokeDownloadToken} from './token-check.mjs';
const BASE='https://www.gstatic.com/firebasejs/10.12.2/';
const [A,U,S]=await Promise.all([import(BASE+'firebase-app.js'),import(BASE+'firebase-auth.js'),import(BASE+'firebase-storage.js')]).catch(()=>[null,null,null]);
const FB_CONFIG={apiKey:"AIzaSyDI1dj115cAAhNMYrRDzf8U4potKBmXjXg",authDomain:"bhcs-payroll.firebaseapp.com",projectId:"bhcs-payroll",
  storageBucket:"bhcs-payroll.firebasestorage.app",messagingSenderId:"437577717604",appId:"1:437577717604:web:a9dd0eb779797dab460c71"};

const ui=Object.fromEntries(['login','run','exit','status','checks'].map(id=>[id,document.getElementById(id)]));
const show=t=>ui.status.textContent=t;
const check=t=>{const e=document.createElement('li');e.textContent=t;ui.checks.append(e);};
const password='Synthetic fixture only: not a payroll password';
const te=new TextEncoder(), td=new TextDecoder('utf-8',{fatal:true});
const b64=a=>btoa(String.fromCharCode(...a));
const unb64=a=>Uint8Array.from(atob(a),c=>c.charCodeAt(0));
const derive=async salt=>crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},await crypto.subtle.importKey('raw',te.encode(password),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
const fixture=v=>JSON.stringify({type:'BHCS_SYNTHETIC_ARCHIVE_CHECK',revision:v,amount:v===1?101:100});
async function pack(v){
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},await derive(salt),te.encode(fixture(v)));
  return te.encode(JSON.stringify({salt:b64(salt),iv:b64(iv),ct:b64(new Uint8Array(ct))}));
}
async function verify(bytes,v){
  const {salt,iv,ct}=JSON.parse(td.decode(bytes));
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv)},await derive(unb64(salt)),unb64(ct));
  if(td.decode(raw)!==fixture(v))throw Error('fixture-mismatch');
}
const reasons={'auth/popup-blocked':'登入視窗被擋。請用手機的 Chrome 或電腦瀏覽器開啟本頁。','auth/popup-closed-by-user':'尚未完成登入，可以再試一次。','auth/unauthorized-domain':'這個網址尚未獲 Firebase 授權登入。','storage/unauthorized':'這個 Google 帳號沒有測試權限，請確認是否使用薪資主管帳號。'};
const init=async()=>{
  if(!A||!U||!S){show('Firebase 載入失敗，請重新整理後再試。');return;}
  const app=A.initializeApp(FB_CONFIG,'bhcs-archive-smoke-isolated');
  const auth=U.getAuth(app);
  await U.setPersistence(auth,U.inMemoryPersistence);
  const store=S.getStorage(app,'gs://'+FB_CONFIG.storageBucket);
  const visible=()=>{ui.login.hidden=!!auth.currentUser;ui.run.hidden=!auth.currentUser;ui.exit.hidden=!auth.currentUser;};
  const busy=b=>{ui.login.disabled=b;ui.run.disabled=b;ui.exit.disabled=b;};
  const fail=e=>show(reasons[e?.code]||('測試未完成'+(e?.code?'（'+e.code+'）':'')+'。正式帳冊沒有變更。'));
  show('請先用主管 Google 帳號登入。');busy(false);visible();
  ui.login.onclick=async()=>{
    busy(true);ui.checks.replaceChildren();
    try{
      const provider=new U.GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
      const {user}=await U.signInWithPopup(auth,provider);
      if(!user.emailVerified){await U.signOut(auth);show('Google 帳號的電子郵件尚未驗證。');return;}
      show('已登入。按「開始測試」，系統會自行產生假資料。');
    }catch(e){fail(e);}finally{visible();busy(false);}
  };
  ui.exit.onclick=async()=>{busy(true);try{await U.signOut(auth);show('已登出。');}catch(e){fail(e);}finally{visible();busy(false);}};
  ui.run.onclick=async()=>{
    busy(true);ui.checks.replaceChildren();show('正在上傳並查驗兩版加密假檔…');
    try{
      const uid=auth.currentUser?.uid;
      if(!uid||!auth.currentUser.emailVerified)throw Error('not-signed-in');
      const read=r=>S.getBytes(r,4096);
      for(const v of [1,2]){
        const r=S.ref(store,'payroll-archive-smoke/v1/'+uid+'/example-v'+v+'.json');
        let bytes;
        try{bytes=await read(r);}
        catch(e){
          if(e.code!=='storage/object-not-found')throw e;
          try{await S.uploadBytes(r,await pack(v),{contentType:'application/json',cacheControl:'private,no-store'});}
          catch(uploadError){try{bytes=await read(r);}catch{throw uploadError;}}
          bytes??=await read(r);
        }
        await verify(bytes,v);check('第 '+v+' 版：讀回並解密成功。');
        const tokenPresent=await checkSmokeDownloadToken(r,auth.currentUser);
        check('第 '+v+' 版下載權杖：'+(tokenPresent===null?'未能查核，可由管理員在 Console 確認。':
          tokenPresent?'有，未顯示權杖或網址。':'這次未檢出。'));
      }
      const previous=S.ref(store,'payroll-archive-smoke/v1/'+uid+'/example-v1.json');
      await verify(await read(previous),1);check('第 1 版仍可讀回，沒有被第 2 版覆蓋。');
      await U.signOut(auth);
      try{
        await read(previous);
        show('測試未通過：登出後仍能讀取假檔。');
        return;
      }catch(e){
        if(!['storage/unauthorized','storage/unauthenticated'].includes(e.code))throw e;
      }
      check('已登出，未登入時無法讀取假檔。');
      show('測試通過。可截圖回報；正式帳冊沒有變更。');
    }catch(e){fail(e);}finally{visible();busy(false);}
  };
};
init().catch(()=>show('測試入口未能初始化，請重新整理後再試。'));
