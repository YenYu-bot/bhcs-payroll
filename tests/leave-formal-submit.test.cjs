'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const {parseSubmission,makeFormalRequestHandler}=require('../leave-functions/formal-request.cjs');
const dates=['2026-11-30','2026-12-01'];
const sample={dates,type:'annual',start:'',end:''};
test('formal submission validates dates and time server-side and does not trust client fields',()=>{
 assert.deepEqual(parseSubmission({...sample,owner:'not-used',scope:'ignored',status:'wrong'}),{...sample,minutes:0,jpeg:null});
 assert.equal(parseSubmission({...sample,start:'13:00',end:'14:15'}).minutes,75);
 for(const data of [
  {...sample,dates:[]},{...sample,dates:[dates[0],dates[0]]},{...sample,dates:['2026-02-30']},
  {...sample,dates:[dates[0],'2026-12-14']},{...sample,type:'invalid'}, {...sample,start:'14:00'},
  {...sample,start:'14:00',end:'14:00'}, {...sample,start:'00:00',end:'08:01'},
  {...sample,start:'22:00',end:'04:00'}, {...sample,photo:'aGVsbG8='}, {...sample,photo:'x'.repeat(900000)}
 ])assert.throws(()=>parseSubmission(data),/invalid/);
});
test('staff client submits only dates/type/times/photo and reports ambiguous responses and duplicates',async()=>{
 const {submitFormalLeave}=await import('../leave-public/formal-submit.mjs');
 const submit=http=>submitFormalLeave({...sample,endpoint:'https://demo.invalid',user:{getIdToken:async()=>'fixture.token.test'},bytes:Uint8Array.from([255,216,255,217]),http});
 await submit(async(url,opts)=>{
  assert.equal(url,'https://demo.invalid');assert.equal(opts.method,'POST');assert.equal(opts.headers.Authorization,'Bearer fixture.token.test');
  assert.deepEqual(JSON.parse(opts.body),{...sample,photo:'/9j/2Q=='});
  return {status:201,json:async()=>({count:2})};
 });
 await assert.rejects(submit(async()=>({status:409})),/這一天已有申請，請查看進度/);
 await assert.rejects(submit(async()=>({status:403})),/重新登入/);
 await assert.rejects(submit(async()=>({status:400})),/請確認請假日期/);
 for(const response of [{status:201,json:async()=>({count:1})},{status:201,json:async()=>null},
  {status:201,json:async()=>{throw new SyntaxError('invalid response');}},{status:503}]){
  await assert.rejects(submit(async()=>response),{code:'leave/unknown-result'});
 }
 await assert.rejects(submit(async()=>{throw Error('network');}),/未能確認/);
});
test('formal endpoint checks allowed origin, method and authentication before any write',async()=>{
 const make=({enabled=true,verifyToken=async()=>{throw Error('no verifier');}}={})=>
  makeFormalRequestHandler({db:{},enabled:()=>enabled,verifyToken,allowedOrigin:'https://demo.invalid'});
 const doRequest=async(handler,headers,method='POST')=>{
  let out={};await handler({method,get:key=>headers[key],body:sample},{
   set:(name,value)=>{out[name]=value;},status:code=>{out.code=code;return {end(){}};}
  });return out;
 };
 const origin='https://demo.invalid',auth='Bearer fixture.token.test';
 assert.equal((await doRequest(make({enabled:false}),{origin,authorization:auth})).code,503);
 assert.equal((await doRequest(make(),{origin:'https://else.invalid',authorization:auth})).code,403);
 const preflight=await doRequest(make(),{origin},'OPTIONS');
 assert.equal(preflight.code,204);assert.equal(preflight['Access-Control-Allow-Origin'],origin);
 assert.equal((await doRequest(make(),{origin},'GET')).code,405);
 assert.equal((await doRequest(make(),{origin})).code,401);
 assert.equal((await doRequest(make(),{origin,authorization:auth})).code,401);
});
