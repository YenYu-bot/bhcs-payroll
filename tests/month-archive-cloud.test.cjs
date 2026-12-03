const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
  const {archiveStorage,LIMIT}=await import('../payroll-archive/storage.mjs');
  const store=new Map();
  let interrupted=false, cutAfter=false, writes=0;
  const absent=()=>Object.assign(new Error('missing'),{code:'storage/object-not-found'});
  const sdk={
    ref:(_,path)=>({path,name:path.split('/').at(-1)}),
    getMetadata:async r=>{if(!store.has(r.path))throw absent();return {timeCreated:'2026-12-03T10:00:00Z'};},
    uploadBytes:async(r,b,m)=>{
      assert.equal(m.cacheControl,'private,no-store');
      if(interrupted)throw Error('network disconnected before write');
      assert(!store.has(r.path));writes++;store.set(r.path,b.slice());
      if(cutAfter)throw Error('connection lost after write');
    },
    getBytes:async(r,limit)=>{assert.equal(limit,LIMIT);if(!store.has(r.path))throw absent();return store.get(r.path).buffer;},
    list:async(r,o)=>{assert.equal(o.maxResults,30);return {items:[...store.keys()].filter(k=>k.startsWith(r.path+'/')).map(k=>sdk.ref(null,k))};},
  };
  const archive=archiveStorage(sdk,null), bytes=n=>new Uint8Array([n,72,29]);
  interrupted=true;
  await assert.rejects(archive.store('2026-11',bytes(1)),/before write/);assert.equal(writes,0);
  interrupted=false;cutAfter=true;
  const first=await archive.store('2026-11',bytes(1));assert.equal(first.existed,true);
  assert.equal((await archive.store('2026-11',bytes(1))).name,first.name);assert.equal(writes,1);
  cutAfter=false;
  const correction=await archive.store('2026-11',bytes(2));assert.notEqual(correction.name,first.name);
  await archive.store('2026-10',bytes(3));
  assert.equal((await archive.list('2026-11')).files.length,2);
  assert.deepEqual(new Uint8Array(await archive.read('2026-11',first.name)),bytes(1));
  await assert.rejects(archive.read('2026-12',first.name),/missing/);
  await assert.rejects(archive.store('2026-11',bytes(4),()=>{throw Error('session changed');}),/session changed/);
  await assert.rejects(archive.store('2026-13',bytes(4)),/月份/);
  await assert.rejects(archive.store('2026-11',new Uint8Array(LIMIT+1)),/大小/);
  for(const key of store.keys())if(key.endsWith(first.name))store.set(key,bytes(9));
  await assert.rejects(archive.read('2026-11',first.name),/校驗/);
  const html=fs.readFileSync('index.html','utf8');
  assert.match(html,/id="cloudSyncNow" onclick="syncNowWithMonthArchive\(\)"/);
  assert.match(html,/arc.storeVersion\(data,decode,encode,guard\)/);
  const data={ym:'2027-01',people:[{id:'a',value:3}],log:[]};
  const json=new TextEncoder(), parse=async a=>JSON.parse(new TextDecoder().decode(a));
  const encoded=x=>async()=>json.encode(JSON.stringify({...x,created:Math.random()}));
  const add=async x=>archive.storeVersion(x,parse,encoded(x),()=>{});
  const v1=await add(data);
  assert.equal((await add({...data,created:'later'})).name,v1.name);
  const v2=await add({...data,people:[{id:'a',value:4}]});
  assert.notEqual(v2.name,v1.name);
  assert.equal((await archive.list('2027-01')).files.length,2);
  assert.doesNotMatch(fs.readFileSync('payroll-archive/storage.mjs','utf8'),/getDownloadURL/);
  const config=await import('../payroll-archive/config.mjs');
  assert.equal(typeof config.enabled,'boolean');
  if(config.enabled)assert.equal(config.bucket,'bhcs-payroll.firebasestorage.app');
  else assert.ok(['','bhcs-payroll.firebasestorage.app'].includes(config.bucket));
  console.log('PASS monthly cloud archive: retries, unmodified month selection, version preservation, independent digest and pre-write guards');
})().catch(e=>{console.error(e);process.exitCode=1;});
