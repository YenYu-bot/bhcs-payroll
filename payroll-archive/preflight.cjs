/* Read-only check for the reviewed payroll deployment. No cloud SDK or credentials. */
const fs=require('node:fs');
const EXPECTED_ORIGIN='https://yenyu-bot.github.io';
const EXPECTED_PROJECT='bhcs-payroll';
const EXPECTED_PROJECT_NUMBER='437577717604';
const SAFE_AGE=2192; // At least six calendar years, including at most two leap days.
function blockers({billing={},bucket={},iam={}}={},expectedBucket){
  const fail=[];
  if(billing.name!=='projects/'+EXPECTED_PROJECT+'/billingInfo'||billing.billingEnabled!==true)
    fail.push('薪資專案的計費尚未核對為啟用');
  if(!expectedBucket||bucket.name!==expectedBucket||String(bucket.projectNumber)!==EXPECTED_PROJECT_NUMBER)
    fail.push('儲存空間名稱或所屬薪資專案不符');
  if(bucket.iamConfiguration?.publicAccessPrevention!=='enforced'||bucket.iamConfiguration?.uniformBucketLevelAccess?.enabled!==true)
    fail.push('必須明確禁止公開存取並使用統一的儲存空間權限');
  if(!Array.isArray(iam.bindings)||iam.bindings.some(b=>!Array.isArray(b?.members)||b.members.some(m=>m==='allUsers'||m==='allAuthenticatedUsers')))
    fail.push('未核對 IAM 政策，或存在公開／全體登入使用者權限');
  if(!Array.isArray(bucket.cors)||!bucket.cors.length||bucket.cors.some(c=>!Array.isArray(c.origin)||c.origin.length!==1||c.origin[0]!==EXPECTED_ORIGIN)
    ||!bucket.cors.some(c=>c.method?.includes('GET')))
    fail.push('瀏覽器下載來源未限於原薪資網站');
  if(bucket.lifecycle!=null&&!Array.isArray(bucket.lifecycle.rule))fail.push('無法核對儲存空間的自動處理規則');
  if((bucket.lifecycle?.rule??[]).some(r=>r.action?.type==='Delete'&&(!Number.isInteger(r.condition?.age)||r.condition.age<SAFE_AGE)))
    fail.push('自動刪除可能早於六年');
  if(bucket.retentionPolicy?.isLocked===true)fail.push('發現不可逆的保留鎖定，需單獨核對');
  return fail;
}
module.exports={blockers};
if(require.main===module){
  try{
    const [expectedBucket,billing,bucket,iam]=process.argv.slice(2);
    if(!expectedBucket||!billing||!bucket||!iam)throw Error('用法：node payroll-archive/preflight.cjs <專用 bucket 名稱> <billing.json> <bucket.json> <iam.json>');
    const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
    const failed=blockers({billing:read(billing),bucket:read(bucket),iam:read(iam)},expectedBucket);
    if(failed.length){for(const issue of failed)console.error('BLOCK: '+issue);process.exitCode=2;}
    else console.log('PASS configuration only: still requires Firebase rules and isolated browser acceptance.');
  }catch(e){console.error('BLOCK: '+e.message);process.exitCode=2;}
}
