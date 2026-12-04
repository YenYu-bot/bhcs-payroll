const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

(async()=>{
  const {archiveStorage}=await import('../payroll-archive/storage.mjs');
  const ym='2026-11', root='payroll-month-archives/v1/'+ym;
  const sample=value=>({ym,people:[{id:'synthetic',value}],log:[]});
  const encode=value=>new TextEncoder().encode(JSON.stringify(value));
  const key=bytes=>root+'/'+createHash('sha256').update(bytes).digest('hex')+'.json';
  const ref=(_,path)=>({path,name:path.split('/').at(-1)});
  const storageError=(code,message=code)=>Object.assign(new Error(message),{code:'storage/'+code});
  const contents=new Map(), unreadable=new Map(), unavailableMeta=new Map();
  let connection=true, failDuringRead=false, dropNewMetadata=false, writes=0, encoded=0;
  const created='2026-12-03T10:00:00Z';
  const checkOnline=()=>{if(!connection)throw storageError('retry-limit-exceeded');};
  const sdk={
    ref,
    async list(r,{pageToken,maxResults}){
      checkOnline();
      const paths=[...contents.keys()].filter(k=>k.startsWith(r.path+'/'));
      const start=Number(pageToken||0), size=Math.min(maxResults,2);
      return {items:paths.slice(start,start+size).map(path=>ref(null,path)),
        nextPageToken:start+size<paths.length?String(start+size):undefined};
    },
    async getMetadata(r){
      checkOnline();
      if(unavailableMeta.has(r.path))throw unavailableMeta.get(r.path);
      if(!contents.has(r.path))throw storageError('object-not-found');
      return {timeCreated:created};
    },
    async getBytes(r){
      checkOnline();
      if(failDuringRead){connection=false;throw Error('unclassified object error');}
      if(unreadable.has(r.path))throw unreadable.get(r.path);
      return contents.get(r.path);
    },
    async uploadBytes(r,b){
      checkOnline();
      assert(!contents.has(r.path),'never update a prior version');
      writes++;
      contents.set(r.path,b);
      if(dropNewMetadata)unavailableMeta.set(r.path,storageError('retry-limit-exceeded'));
      else return {metadata:{timeCreated:created}};
    },
  };
  const store=archiveStorage(sdk,null);
  const seed=(value,payload=encode(value))=>{
    const path=key(encode(value));contents.set(path,payload);return ref(null,path);
  };
  const decode=async bytes=>{
    const val=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(val.oldPassword)return null;
    if(!Array.isArray(val.people))throw Error('invalid evidence');
    return val;
  };
  const storeVersion=(value,guard=()=>{})=>store.storeVersion(value,decode,async()=>{
    encoded++;return encode({...value,export:'synthetic new version'});
  },guard);

  const matching=seed(sample(1));
  const missing=seed(sample(2));unreadable.set(missing.path,storageError('object-not-found'));
  const corrupt=seed(sample(3),encode(sample(999)));
  const unread=seed(sample(4));unreadable.set(unread.path,storageError('unknown','Unclassified object response'));
  const badPayload=seed({sample:'synthetic malformed envelope'});
  const oldPassword=seed({...sample(5),oldPassword:true});
  const wrongMonth=seed({...sample(12),ym:'2026-10'});
  const missingMetadata=seed(sample(6));unavailableMeta.set(missingMetadata.path,storageError('object-not-found'));

  assert.deepEqual(await store.inspect(ym,matching.name,decode),{name:matching.name,reason:null});
  for(const [file,reason] of [[missing,'missing'],[corrupt,'integrity'],[unread,'read'],
    [badPayload,'decode'],[wrongMonth,'decode'],[oldPassword,'password']]){
    assert.deepEqual(await store.inspect(ym,file.name,decode),{name:file.name,reason});
  }
  await assert.rejects(store.read(ym,corrupt.name),/校驗/);
  let next, entries=[];
  do {
    const p=await store.list(ym,next);entries.push(...p.files);next=p.next;
  } while(next);
  assert.equal(entries.length,8);
  assert.deepEqual(entries.find(x=>x.name===missingMetadata.name),
    {name:missingMetadata.name,created:null,reason:'missing'});

  const warnings=new Map([[missing.name,'missing'],[corrupt.name,'integrity'],[unread.name,'read'],
    [badPayload.name,'decode'],[wrongMonth.name,'decode'],[missingMetadata.name,'missing']]);
  const expectedWarnings=r=>assert.deepEqual(new Map(r.warnings.map(x=>[x.name,x.reason])),warnings);
  const repeat=await storeVersion(sample(1));
  assert.equal(repeat.name,matching.name);
  assert.equal(repeat.existed,true);
  assert.equal(repeat.created,created);
  assert.equal(repeat.count,8);
  expectedWarnings(repeat);
  assert.equal(writes,0);
  assert.equal(encoded,0);

  const correction=await storeVersion(sample(7));
  assert.equal(correction.existed,false);
  assert.equal(correction.created,created);
  assert.equal(correction.count,9);
  assert.equal(writes,1);
  expectedWarnings(correction);
  assert.deepEqual(await decode(await store.read(ym,correction.name)),
    {...sample(7),export:'synthetic new version'});
  assert(contents.has(missing.path)&&contents.has(corrupt.path));

  for(const err of [storageError('unauthorized'),storageError('retry-limit-exceeded'),Error('Failed to fetch'),
    Object.assign(storageError('unknown'),{status:503}),
    Object.assign(storageError('unknown'),{customData:{serverResponse:JSON.stringify({error:{code:502}})}})]){
    unreadable.set(matching.path,err);
    await assert.rejects(storeVersion(sample(8)),e=>e===err);
    await assert.rejects(store.inspect(ym,matching.name,decode),e=>e===err);
  }
  unreadable.delete(matching.path);
  connection=false;
  await assert.rejects(storeVersion(sample(8)),{code:'storage/retry-limit-exceeded'});
  connection=true;failDuringRead=true;
  await assert.rejects(storeVersion(sample(8)),{code:'storage/retry-limit-exceeded'});
  connection=true;failDuringRead=false;
  await assert.rejects(storeVersion(sample(8),()=>{throw Error('session changed');}),/session changed/);
  assert.equal(writes,1);
  assert.equal(encoded,1);
  dropNewMetadata=true;
  const recovered=await storeVersion(sample(8));
  assert.equal(recovered.created,null,'a verified upload must survive an unavailable timestamp');
  assert.equal(recovered.existed,false);
  assert.equal(recovered.count,10);
  assert.equal(writes,2);
  assert.deepEqual(await decode(await store.read(ym,recovered.name)),
    {...sample(8),export:'synthetic new version'});
  console.log('PASS archive history: skip isolated broken versions, inspect password status, deduplicate across pages, block offline and unauthorized uploads');
})().catch(e=>{console.error(e);process.exitCode=1;});
