// Inspect synthetic smoke-file metadata without constructing a download URL.
export function syntheticFileHasDownloadToken(metadata){
  return [metadata?.downloadTokens,metadata?.metadata?.firebaseStorageDownloadTokens]
    .some(value=>Array.isArray(value)?value.some(x=>typeof x==='string'&&x.trim()):typeof value==='string'&&value.trim().length>0);
}
export async function checkSmokeDownloadToken(file,user,request=fetch){
  const prefix='payroll-archive-smoke/v1/'+user.uid+'/';
  if(!['example-v1.json','example-v2.json'].some(name=>prefix+name===file.fullPath)||
    file.bucket!=='bhcs-payroll.firebasestorage.app')return null;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),5000);
  try{
    const url='https://firebasestorage.googleapis.com/v0/b/'+encodeURIComponent(file.bucket)+'/o/'+encodeURIComponent(file.fullPath);
    const response=await request(url,{headers:{Authorization:'Firebase '+await user.getIdToken()},cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
    if(!response.ok)return null;
    return syntheticFileHasDownloadToken(await response.json());
  }catch{return null;}finally{clearTimeout(timeout);}
}
