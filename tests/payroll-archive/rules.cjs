const fs=require('node:fs');
const assert=require('node:assert/strict');
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const sdk=require('firebase/storage');
const {ref,uploadBytes,list,getBytes,deleteObject,updateMetadata}=sdk;
assert.match(process.env.FIREBASE_STORAGE_EMULATOR_HOST||'', /^(?:127\.0\.0\.1|localhost):[1-9][0-9]*$/, '必須使用本機 Storage Emulator');
(async()=>{
  const p='demo-bhcs-payroll-archive';
  const template=fs.readFileSync('payroll-archive/storage.rules.template','utf8');
  const demoBucket=p+'.appspot.com';
  const rules=template.replace('PAYROLL_ARCHIVE_BUCKET',demoBucket).replace('PAYROLL_OWNER_1','owner@example.test').replace('PAYROLL_OWNER_2','backup@example.test');
  const env=await initializeTestEnvironment({projectId:p,storage:{rules}});
  try{
    const owner=env.authenticatedContext('owner',{email:'owner@example.test',email_verified:true}).storage('gs://'+demoBucket);
    const backup=env.authenticatedContext('backup',{email:'backup@example.test',email_verified:true}).storage('gs://'+demoBucket);
    const worker=env.authenticatedContext('worker',{email:'worker@example.test',email_verified:true}).storage('gs://'+demoBucket);
    const unverified=env.authenticatedContext('no-v',{email:'owner@example.test',email_verified:false}).storage('gs://'+demoBucket);
    const anonymous=env.unauthenticatedContext().storage('gs://'+demoBucket);
    const folder='payroll-month-archives/v1/2026-11', key=folder+'/'+('a'.repeat(64))+'.json';
    const bytes=new Uint8Array([120,13,79]);
    const metadata={contentType:'application/json'};
    await assertSucceeds(uploadBytes(ref(owner,key),bytes,metadata));
    const {syntheticFileHasDownloadToken}=await import('../../archive-test/token-check.mjs');
    // Read only boolean metadata from the emulator's upload response model.
    // Emulated authenticated user uses the Rules Unit Testing context as above.
    const emulatorURL='http://'+process.env.FIREBASE_STORAGE_EMULATOR_HOST+'/v0/b/'+demoBucket+'/o/'+encodeURIComponent(key);
    const mockToken=require('@firebase/util').createMockUserToken({sub:'owner',email:'owner@example.test',email_verified:true},p);
    const metaResponse=await fetch(emulatorURL,{headers:{Authorization:'Firebase '+mockToken}});
    assert.equal(metaResponse.status,200);
    assert.equal(syntheticFileHasDownloadToken(await metaResponse.json()),true,'Emulator generated a download token');
    console.log('PASS Firebase SDK upload generates a download token in this Emulator; value not displayed.');
    await assertSucceeds(list(ref(backup,folder),{maxResults:30}));
    assert.deepEqual(new Uint8Array(await assertSucceeds(getBytes(ref(backup,key),100))),bytes);
    await assertFails(uploadBytes(ref(owner,key),new Uint8Array([34]),metadata));
    await assertFails(updateMetadata(ref(owner,key),{customMetadata:{x:'bar'}}));
    await assertFails(deleteObject(ref(owner,key)));
    await assertFails(uploadBytes(ref(owner,folder+'/invalid.json'),bytes,metadata));
    await assertFails(uploadBytes(ref(owner,folder+'/'+('1'.repeat(64))+'.json'),bytes,{contentType:'text/plain'}));
    const unrelated='leave-proof/'+('e'.repeat(64))+'.json';
    const badMonth='payroll-month-archives/v1/2026-13';
    await assertFails(uploadBytes(ref(owner,unrelated),bytes,metadata));
    await assertFails(uploadBytes(ref(owner,badMonth+'/'+('a'.repeat(64))+'.json'),bytes,metadata));
    await assertFails(list(ref(owner,badMonth),{maxResults:1}));
    await assertFails(list(ref(owner,'payroll-month-archives/v1'),{maxResults:1}));
    await assertFails(uploadBytes(ref(owner,folder+'/'+('c'.repeat(64))+'.json'),new Uint8Array(0),metadata));
    await assertFails(uploadBytes(ref(owner,folder+'/'+('d'.repeat(64))+'.json'),new Uint8Array(24*1024*1024+1),metadata));
    await env.withSecurityRulesDisabled(async admin=>{
      const seeded=admin.storage('gs://'+demoBucket);
      for(const path of [unrelated,folder+'/invalid.json',badMonth+'/'+('a'.repeat(64))+'.json']){
        await uploadBytes(ref(seeded,path),bytes,metadata);
        await assertFails(getBytes(ref(owner,path),100));
      }
    });
    await assertFails(list(ref(owner,'leave-proof'),{maxResults:1}));
    for(const outsider of [worker,unverified,anonymous]){
      await assertFails(list(ref(outsider,folder),{maxResults:1}));
      await assertFails(getBytes(ref(outsider,key),100));
      await assertFails(uploadBytes(ref(outsider,folder+'/'+('b'.repeat(64))+'.json'),bytes,metadata));
    }
    // Use the real archive adapter and the exact encryption/decryption from the browser.
    const {archiveStorage}=await import('../../payroll-archive/storage.mjs');
    const html=fs.readFileSync('index.html','utf8');
    const start=html.indexOf('function b64(u)');
    const end=html.indexOf('function encStored()',start);
    assert.ok(start>=0&&end>start);
    const {deriveKey,encStr,decStr,ub64}=
      new Function(html.slice(start,end)+';return {deriveKey,encStr,decStr,ub64};')();
    const salt=crypto.getRandomValues(new Uint8Array(16));
    const password='SYNTHETIC QA ONLY; never a production password';
    const encKey=await deriveKey(password,salt);
    const good={ym:'2026-12',people:[{id:'qa',name:'合成員工',record:{confirmed:true,snapshot:{gross:101,totalDed:0,net:101}}}],log:[]};
    const store=archiveStorage(sdk,owner), reader=archiveStorage(sdk,backup);
    const encode=async data=>{
      const packet=await encStr(JSON.stringify(data),encKey,salt);
      return new TextEncoder().encode(JSON.stringify({format:'bhcs-payroll-month-archive',version:1,salt:packet.salt,iv:packet.iv,ct:packet.ct}));
    };
    const decode=async (buf,pass=password)=>{
      const packet=JSON.parse(new TextDecoder().decode(buf));
      const key=await deriveKey(pass,ub64(packet.salt));
      return JSON.parse(await decStr(packet,key));
    };
    const guard=()=>{};
    const a=await store.storeVersion(good,decode,()=>encode(good),guard);
    assert.equal(a.existed,false);
    const file=await reader.read(good.ym,a.name);
    assert.deepEqual(await decode(file),good);
    await assert.rejects(()=>decode(file,'intentionally incorrect'),{name:'OperationError'});
    const again=await store.storeVersion({...good,created:'2026-12-21T00:00:00Z'},decode,()=>encode(good),guard);
    assert.equal(again.name,a.name);
    assert.equal(again.existed,true);
    const revised=structuredClone(good);
    revised.people[0].record.snapshot.net=100;
    const b=await store.storeVersion(revised,decode,()=>encode(revised),guard);
    assert.notEqual(b.name,a.name);
    assert.deepEqual((await reader.list(good.ym)).files.map(x=>x.name).sort(),[a.name,b.name].sort());
    assert.deepEqual(await decode(await reader.read(good.ym,a.name)),good);
    assert.deepEqual(await decode(await reader.read(good.ym,b.name)),revised);
    for(const outsider of [worker,unverified,anonymous]){
      const denied=archiveStorage(sdk,outsider);
      await assert.rejects(()=>denied.read(good.ym,a.name),{code:'storage/unauthorized'});
      await assert.rejects(()=>denied.list(good.ym),{code:'storage/unauthorized'});
    }
    console.log('PASS encrypted SDK roundtrip: correct password, wrong password rejection, dedup, append-only revisions, and denied read/list');
    console.log('PASS storage permissions: approved operators only; denial of update, delete, unrelated paths and invalid uploads');
  }finally{await env.cleanup();}
})().catch(e=>{console.error(e);process.exitCode=1;});
