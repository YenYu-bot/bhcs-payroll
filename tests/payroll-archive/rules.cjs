const fs=require('node:fs');
const assert=require('node:assert/strict');
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {ref,uploadBytes,list,getBytes,deleteObject,updateMetadata}=require('firebase/storage');
(async()=>{
  const p='demo-bhcs-payroll-archive';
  const template=fs.readFileSync('payroll-archive/storage.rules.template','utf8');
  const rules=template.replace('PAYROLL_OWNER_1','owner@example.test').replace('PAYROLL_OWNER_2','backup@example.test');
  const env=await initializeTestEnvironment({projectId:p,storage:{rules}});
  try{
    const owner=env.authenticatedContext('owner',{email:'owner@example.test',email_verified:true}).storage();
    const backup=env.authenticatedContext('backup',{email:'backup@example.test',email_verified:true}).storage();
    const worker=env.authenticatedContext('worker',{email:'worker@example.test',email_verified:true}).storage();
    const unverified=env.authenticatedContext('no-v',{email:'owner@example.test',email_verified:false}).storage();
    const anonymous=env.unauthenticatedContext().storage();
    const folder='payroll-month-archives/v1/2026-11', key=folder+'/'+('a'.repeat(64))+'.json';
    const bytes=new Uint8Array([120,13,79]);
    const metadata={contentType:'application/json'};
    await assertSucceeds(uploadBytes(ref(owner,key),bytes,metadata));
    await assertSucceeds(list(ref(backup,folder),{maxResults:30}));
    assert.deepEqual(new Uint8Array(await assertSucceeds(getBytes(ref(backup,key),100))),bytes);
    await assertFails(uploadBytes(ref(owner,key),new Uint8Array([34]),metadata));
    await assertFails(updateMetadata(ref(owner,key),{customMetadata:{x:'bar'}}));
    await assertFails(deleteObject(ref(owner,key)));
    await assertFails(uploadBytes(ref(owner,folder+'/invalid.json'),bytes,metadata));
    await assertFails(uploadBytes(ref(owner,folder+'/'+('1'.repeat(64))+'.json'),bytes,{contentType:'text/plain'}));
    await assertFails(uploadBytes(ref(owner,'leave-proof/'+('e'.repeat(64))+'.json'),bytes,metadata));
    for(const outsider of [worker,unverified,anonymous]){
      await assertFails(list(ref(outsider,folder),{maxResults:1}));
      await assertFails(getBytes(ref(outsider,key),100));
      await assertFails(uploadBytes(ref(outsider,folder+'/'+('b'.repeat(64))+'.json'),bytes,metadata));
    }
    console.log('PASS storage permissions: approved operators only; denial of update, delete, unrelated paths and invalid uploads');
  }finally{await env.cleanup();}
})().catch(e=>{console.error(e);process.exitCode=1;});
