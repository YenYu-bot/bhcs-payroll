'use strict';

const {validDays,staffLease}=require('./occupancy.cjs');
const closedStatuses=new Set(['applied','manual','rejected','withdrawn']);
const types=new Set(['annual','sick','personal','family','carePersonal','paidLeave','menstrual','protectedSick','prenatal','paternity','maternity','parentalCare']);
const textLimits={reason:200,deputy:40,handover:400};
// 選填說明：舊版頁面不會送這些欄位；控制字元去掉，只留換行。
function notesOf(body){
 const out={};
 for(const [key,max] of Object.entries(textLimits)){
  const raw=body?.[key];
  if(raw==null||raw==='')continue;
  if(typeof raw!=='string'||raw.length>max)throw new RequestRejected('invalid');
  const text=raw.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,' ').trim();
  if(text)out[key]=text;
 }
 return out;
}
const time=s=>typeof s==='string'&&/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s)?60*Number(s.slice(0,2))+Number(s.slice(3)):NaN;
const maxJpeg=650000;
class RequestRejected extends Error {
 constructor(status){super(status);this.status=status;}
}
function parseSubmission(body){
 const {dates,type,start,end,photo}=body??{};
 if(!validDays(dates)||!types.has(type))throw new RequestRejected('invalid');
 const minutes=start===''&&end===''?0:time(end)-time(start);
 if(!Number.isInteger(minutes)||minutes<0||minutes>480||(minutes===0&&(start!==''||end!=='')))throw new RequestRejected('invalid');
 let jpeg=null;
 if(photo!=null){
  if(typeof photo!=='string'||photo.length>4*Math.ceil(maxJpeg/3)||!/^([A-Za-z0-9+/]+)={0,2}$/.test(photo))throw new RequestRejected('invalid');
  jpeg=Buffer.from(photo,'base64');
  if(jpeg.toString('base64')!==photo||jpeg.length<4||jpeg.length>maxJpeg||jpeg[0]!==255||jpeg[1]!==216||jpeg[2]!==255)throw new RequestRejected('invalid');
 }
 const notes=notesOf(body);
 // 生理假不收事由，避免留下不必要的健康資料。
 if(type==='menstrual')delete notes.reason;
 return {dates:[...dates].sort(),type,start,end,minutes,jpeg,...(Object.keys(notes).length?{notes}:{})};
}

async function createFormalRequests(db,decoded,body,serverTimestamp,now=Date.now){
 const uid=decoded?.uid;
 if(typeof uid!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(uid))throw new RequestRejected('denied');
 const submission=parseSubmission(body);
 const requests=db.collection('leaveRequests'),proof=db.collection('leaveProof');
 const ownerGuards=db.collection('leaveFormalGuards').doc(uid).collection('dates');
 return db.runTransaction(async tx=>{
  const member=(await tx.get(db.collection('leaveMembers').doc(uid))).data();
  const employeeId=member?.employeeId,label=member?.label,match=member?.payrollMatch??'';
  if(!staffLease(uid,decoded,member,now())||member.formalPayroll!==true||
      typeof employeeId!=='string'||!employeeId||/^(pilot|qa|demo|test)(-|$)/i.test(employeeId)||
      typeof label!=='string'||!label||!['','empNo','journalName'].includes(match)||
      (match==='journalName'&&(employeeId!==uid||!/^leave_[A-Za-z0-9_-]{16,80}$/.test(uid)))||
      (submission.jpeg&&member.formalProofOnline!==true))throw new RequestRejected('denied');
  const guards=submission.dates.map(date=>ownerGuards.doc(date));
  // A deterministic guard read and write serializes overlapping submissions, including empty historical queries.
  await tx.getAll(...guards);
  // Query historical as well as new records; do not migrate or modify any old request.
  const perDate=await Promise.all(submission.dates.map(date=>tx.get(requests.where('owner','==',uid).where('date','==',date).select('scope','status'))));
  if(perDate.some(rows=>rows.docs.some(doc=>{const row=doc.data();return row.scope==='production'&&!closedStatuses.has(row.status);})))throw new RequestRejected('duplicate');
  // Keep the entire multi-day application, including proof, atomic.
  for(const [i,date] of submission.dates.entries()){
   const ref=requests.doc();
   tx.create(ref,{
    owner:uid,employeeId,employeeLabel:label,date,type:submission.type,minutes:submission.minutes,start:submission.start,end:submission.end,...(submission.notes??{}),
    status:'pending',proofRequired:false,scope:'production',proofOnline:member.formalProofOnline===true,...(match?{payrollMatch:match}:{}),createdAt:serverTimestamp()
   });
   if(submission.jpeg)tx.create(proof.doc(ref.id),{jpeg:submission.jpeg,createdAt:serverTimestamp()});
   tx.set(guards[i],{requestId:ref.id});
  }
  return submission.dates.length;
 });
}

function makeFormalRequestHandler({db,verifyToken,serverTimestamp,allowedOrigin,enabled,now}){
 return async(req,res)=>{
  res.set('Cache-Control','no-store');res.set('Vary','Origin');
  if(!enabled()){res.status(503).end();return;}
  if(req.get('origin')!==allowedOrigin){res.status(403).end();return;}
  res.set('Access-Control-Allow-Origin',allowedOrigin);res.set('Access-Control-Allow-Methods','POST, OPTIONS');res.set('Access-Control-Allow-Headers','Authorization, Content-Type');
  if(req.method==='OPTIONS'){res.status(204).end();return;}
  if(req.method!=='POST'){res.status(405).end();return;}
  const token=(req.get('authorization')??'').match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>4096){res.status(401).end();return;}
  let decoded;
  try{decoded=await verifyToken(token);}catch{res.status(401).end();return;}
  try{
   const count=await createFormalRequests(db,decoded,req.body,serverTimestamp,now);
   res.status(201).json({count});
  }catch(err){
   const code=err instanceof RequestRejected?{duplicate:409,invalid:400,denied:403}[err.status]:503;
   // No day, owner, request, token or provider error details in response/logs.
   res.status(code).end();
  }
 };
}
module.exports={createFormalRequests,makeFormalRequestHandler,parseSubmission};
