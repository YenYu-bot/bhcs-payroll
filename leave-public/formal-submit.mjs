function submitError(code,message){return Object.assign(Error(message),{code:'leave/'+code});}
const unknown=()=>submitError('unknown-result','未能確認送出結果，請先查看申請進度，再決定是否重送。');

export async function submitFormalLeave({endpoint,user,dates,type,start,end,bytes,notes={},http=fetch}){
 const token=await user.getIdToken();
 let photo;
 if(bytes){
  const chunks=[];
  for(let i=0;i<bytes.length;i+=8192)chunks.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
  photo=btoa(chunks.join(''));
 }
 let response;
 try{response=await http(endpoint,{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({dates,type,start,end,...Object.fromEntries(Object.entries(notes).filter(([,v])=>v)),...(photo?{photo}:{})}),
  credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)
 });}catch{throw unknown();}
 if(response.status===409)throw submitError('duplicate','這一天已有申請，請查看進度。');
 if(response.status===401||response.status===403)throw submitError('access','登入權限已變更，請重新登入後確認申請進度。');
 if(response.status===400)throw submitError('invalid','請確認請假日期、時段與證明照片後再送出。');
 if(response.status!==201)throw unknown();
 let result;
 try{result=await response.json();}catch{throw unknown();}
 if(result?.count!==dates.length)throw unknown();
}
