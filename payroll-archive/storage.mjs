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
function size(bytes){if(!bytes.byteLength||bytes.byteLength>LIMIT)throw new Error('封存檔大小不符。');}
const missing=e=>e?.code==='storage/object-not-found';
export function archiveStorage(sdk,bucket){
  const object=(ym,name)=>{
    if(!validFile(name))throw new Error('雲端封存檔名不符。');
    return sdk.ref(bucket,dir(ym)+'/'+name);
  };
  async function read(ym,name){
    const bytes=await sdk.getBytes(object(ym,name),LIMIT);
    size(bytes);
    if((await hash(bytes))+'.json'!==name)throw new Error('雲端檔案校驗失敗，請保留本機原檔。');
    return bytes;
  }
  const api={
    async store(ym,bytes,beforeWrite=()=>{}){
      size(bytes);
      const name=(await hash(bytes))+'.json';
      const target=object(ym,name);
      let existed=false;
      try{await sdk.getMetadata(target);existed=true;}catch(e){if(!missing(e))throw e;}
      if(!existed){
        beforeWrite();
        try{
          await sdk.uploadBytes(target,bytes,{contentType:'application/json',cacheControl:'private,no-store'});
        }catch(err){
          // An upload can have committed before a network failure or a concurrent retry.
          try{await sdk.getMetadata(target);existed=true;}catch{throw err;}
        }
      }
      await read(ym,name);
      return {name,existed};
    },
    async list(ym,pageToken){
      const p=await sdk.list(sdk.ref(bucket,dir(ym)),{maxResults:30,...(pageToken?{pageToken}:{})});
      const files=await Promise.all(p.items.filter(i=>validFile(i.name)).map(async i=>{
        const m=await sdk.getMetadata(i);
        return {name:i.name,created:m.timeCreated};
      }));
      return {files:files.sort((a,b)=>String(b.created).localeCompare(String(a.created))),next:p.nextPageToken};
    },
    async storeVersion(data,decode,encode,guard){
      const {ym}=data, target=evidence(data);
      let next;
      do {
        guard();
        const page=await api.list(ym,next);
        for(const file of page.files){
          guard();
          const previous=await decode(await read(ym,file.name));
          if(previous&&evidence(previous)===target)return {name:file.name,existed:true};
        }
        next=page.next;
      } while(next);
      guard();
      return api.store(ym,await encode(),guard);
    },
    read,
  };
  return api;
}
