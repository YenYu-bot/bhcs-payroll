export const LIMIT=24*1024*1024;
const ROOT='payroll-month-archives/v1';
export const validMonth=ym=>typeof ym==='string'&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(ym);
const validFile=name=>typeof name==='string'&&/^[a-f0-9]{64}\.json$/.test(name);
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
// Compare verified decrypted evidence, not randomized ciphertext or the export timestamp.
const stable=value=>JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)
  ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const evidence=({ym,people,log})=>stable({ym,people:[...people].sort((a,b)=>a.id.localeCompare(b.id)),log});
function dir(ym){
  if(!validMonth(ym))throw new Error('請選擇封存月份。');
  return ROOT+'/'+ym;
}
const integrityError=message=>Object.assign(new Error(message),{code:'archive/integrity'});
function size(bytes){if(!bytes.byteLength||bytes.byteLength>LIMIT)throw integrityError('封存檔大小不符。');}
const missing=e=>e?.code==='storage/object-not-found';
const objectIntegrity=e=>['archive/integrity','storage/download-size-exceeded',
  'storage/invalid-checksum','storage/server-file-wrong-size'].includes(e?.code);
const serverFailure=e=>{
  if(Number(e?.status)>=500)return true;
  let payload=e?.customData?.serverResponse;
  if(typeof payload==='string'){
    try{payload=JSON.parse(payload);}catch{return false;}
  }
  return Number(payload?.error?.code??payload?.statusCode??payload?.status)>=500;
};
const connectionFailure=e=>globalThis.navigator?.onLine===false||
  ['NetworkError','TimeoutError','AbortError'].includes(e?.name)||
  /network|failed to fetch|load failed|offline|timed? out|connection/i.test(e?.message||'')||
  serverFailure(e);

export function archiveStorage(sdk,bucket){
  const object=(ym,name)=>{
    if(!validFile(name))throw new Error('雲端封存檔名不符。');
    return sdk.ref(bucket,dir(ym)+'/'+name);
  };
  async function read(ym,name){
    const bytes=await sdk.getBytes(object(ym,name),LIMIT);
    size(bytes);
    if((await hash(bytes))+'.json'!==name)throw integrityError('雲端檔案校驗失敗，請保留本機原檔。');
    return bytes;
  }
  async function oldFileReadReason(ym,err){
    if(connectionFailure(err))throw err;
    if(missing(err))return 'missing';
    if(objectIntegrity(err))return 'integrity';
    // Auth, retry exhaustion, and transport failures apply to the whole request,
    // not to one version. For an ambiguous object failure, require a fresh
    // successful month-list request before considering it isolated.
    if(err?.code&&err.code!=='storage/unknown')throw err;
    await sdk.list(sdk.ref(bucket,dir(ym)),{maxResults:1});
    return 'read';
  }
  async function inspectFile(ym,name,decode){
    let bytes;
    try{bytes=await read(ym,name);}
    catch(err){return {name,reason:await oldFileReadReason(ym,err)};}
    if(!decode)return {name,reason:null};
    try{
      const previous=await decode(bytes);
      if(previous===null)return {name,reason:'password'};
      if(previous?.ym!==ym)return {name,reason:'decode'};
      return {name,reason:null,evidence:evidence(previous)};
    }catch{return {name,reason:'decode'};}
  }
  const api={
    async store(ym,bytes,beforeWrite=()=>{}){
      size(bytes);
      const name=(await hash(bytes))+'.json';
      const target=object(ym,name);
      let existed=false,created=null;
      try{
        const metadata=await sdk.getMetadata(target);
        existed=true;created=metadata?.timeCreated??null;
      }catch(e){if(!missing(e))throw e;}
      if(!existed){
        beforeWrite();
        try{
          const uploaded=await sdk.uploadBytes(target,bytes,{contentType:'application/json',cacheControl:'private,no-store'});
          created=uploaded?.metadata?.timeCreated??null;
        }catch(err){
          // An upload can have committed before a network failure or a concurrent retry.
          try{
            const metadata=await sdk.getMetadata(target);
            existed=true;created=metadata?.timeCreated??null;
          }catch{throw err;}
        }
      }
      await read(ym,name);
      // Verified bytes, not auxiliary timestamp metadata, establish success.
      if(!created){
        try{created=(await sdk.getMetadata(target))?.timeCreated??null;}catch{}
      }
      return {name,existed,created};
    },
    async list(ym,pageToken){
      const p=await sdk.list(sdk.ref(bucket,dir(ym)),{maxResults:30,...(pageToken?{pageToken}:{})});
      const files=await Promise.all(p.items.filter(i=>validFile(i.name)).map(async i=>{
        try{
          const m=await sdk.getMetadata(i);
          return {name:i.name,created:m.timeCreated};
        }catch(err){
          return {name:i.name,created:null,reason:await oldFileReadReason(ym,err)};
        }
      }));
      return {files:files.sort((a,b)=>String(b.created??'').localeCompare(String(a.created??''))),next:p.nextPageToken};
    },
    async storeVersion(data,decode,encode,guard){
      const {ym}=data, target=evidence(data);
      const warnings=[],seen=new Set();
      let next,match;
      do {
        guard();
        const page=await api.list(ym,next);
        for(const file of page.files){
          guard();
          if(seen.has(file.name))continue;
          seen.add(file.name);
          const old=file.reason?file:await inspectFile(ym,file.name,decode);
          if(old.reason&&old.reason!=='password')warnings.push({name:file.name,reason:old.reason});
          if(!old.reason&&old.evidence===target&&!match)match=file;
        }
        next=page.next;
      } while(next);
      guard();
      if(match)return {name:match.name,existed:true,created:match.created??null,warnings,count:seen.size};
      const result=await api.store(ym,await encode(),guard);
      return {...result,warnings,count:seen.size+(seen.has(result.name)?0:1)};
    },
    async inspect(ym,name,decode){
      const {reason}=await inspectFile(ym,name,decode);
      return {name,reason};
    },
    read,
  };
  return api;
}
