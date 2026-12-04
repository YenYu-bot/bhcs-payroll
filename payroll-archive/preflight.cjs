/* Read-only check for the reviewed payroll deployment. No cloud SDK or credentials. */
const fs=require('node:fs');
const path=require('node:path');
const EXPECTED_BUCKET='bhcs-payroll.firebasestorage.app';
const EXPECTED_ORIGIN='https://yenyu-bot.github.io';
const EXPECTED_PROJECT='bhcs-payroll';
const EXPECTED_PROJECT_NUMBER='437577717604';
const SAFE_AGE=2192; // At least six calendar years, including at most two leap days.
// Deliberately compare only the reviewed rules shape, rather than trying to
// prove arbitrary Rules syntax safe. A semantically equivalent reformat may
// fail this strict check and requires a separate review. Never report emails.
function reviewRules(rules){
  if(typeof rules!=='string')return false;
  const re=/(request\.auth\.token\.email in \[)'([^'\s]+)', '([^'\s]+)'(\])/;
  const m=rules.match(re);
  if(!m||m[2]===m[3]||[m[2],m[3]].some(x=>!/^[^@'\s]+@[^@'\s]+$/.test(x)))return false;
  const normalize=s=>s.split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('//')).join('\n');
  const expected=fs.readFileSync(path.join(__dirname,'storage.rules.template'),'utf8').replace('PAYROLL_ARCHIVE_BUCKET',EXPECTED_BUCKET);
  return normalize(rules.replace(re,"$1'PAYROLL_OWNER_1', 'PAYROLL_OWNER_2'$4"))===normalize(expected);
}
function blockers({billing={},bucket={},iam={},rules}={},expectedBucket=EXPECTED_BUCKET){
  const fail=[];
  if(billing.name!=='projects/'+EXPECTED_PROJECT+'/billingInfo'||billing.billingEnabled!==true)
    fail.push('薪資專案的計費尚未核對為啟用');
  if(expectedBucket!==EXPECTED_BUCKET||bucket.name!==expectedBucket||String(bucket.projectNumber)!==EXPECTED_PROJECT_NUMBER)
    fail.push('儲存空間名稱或所屬薪資專案不符');
  if(bucket.iamConfiguration?.publicAccessPrevention!=='enforced'||bucket.iamConfiguration?.uniformBucketLevelAccess?.enabled!==true)
    fail.push('必須明確禁止公開存取並使用統一的儲存空間權限');
  if(!Array.isArray(iam.bindings)||iam.bindings.some(b=>!Array.isArray(b?.members)||b.members.some(m=>m==='allUsers'||m==='allAuthenticatedUsers')))
    fail.push('未核對 IAM 政策，或存在公開／全體登入使用者權限');
  if(!Array.isArray(bucket.cors)||!bucket.cors.length||bucket.cors.some(c=>!Array.isArray(c.origin)||c.origin.length!==1||c.origin[0]!==EXPECTED_ORIGIN)
    ||!bucket.cors.some(c=>Array.isArray(c.method)&&c.method.includes('GET')))
    fail.push('瀏覽器下載來源未限於原薪資網站');
  if(bucket.lifecycle!=null&&!Array.isArray(bucket.lifecycle.rule))fail.push('無法核對儲存空間的自動處理規則');
  if(Array.isArray(bucket.lifecycle?.rule)&&bucket.lifecycle.rule.some(r=>r?.action?.type==='Delete'&&(!Number.isInteger(r.condition?.age)||r.condition.age<SAFE_AGE)))
    fail.push('自動刪除可能早於六年');
  if(bucket.retentionPolicy?.isLocked===true)fail.push('發現不可逆的保留鎖定，需單獨核對');
  if(!reviewRules(rules))fail.push('正式 Storage rules 未核對為限定封存路徑及主管白名單；不可忽略額外 allow 規則');
  return fail;
}
module.exports={blockers,reviewRules,EXPECTED_BUCKET};
if(require.main===module)(async()=>{
  const [billing,bucket,iam,rules,...extra]=process.argv.slice(2);
  if(!billing||!bucket||!iam||!rules||extra.length)throw Error('用法：node payroll-archive/preflight.cjs <billing.json> <bucket.json> <iam.json> <active-storage.rules>');
  const config=await import('./config.mjs');
  const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
  const bucketMeta=read(bucket);
  const failed=blockers({billing:read(billing),bucket:bucketMeta,iam:read(iam),rules:fs.readFileSync(rules,'utf8')},config.bucket);
  if(failed.length){for(const issue of failed)console.error('BLOCK: '+issue);process.exitCode=2;return;}
  console.log('PASS 設定與提供的規則快照；現行發布狀態、實際權杖與復原仍需另驗。');
  const retention=Number(bucketMeta.retentionPolicy?.retentionPeriod??0);
  const softDelete=Number(bucketMeta.softDeletePolicy?.retentionDurationSeconds??0);
  console.log('保留期（秒）：'+(Number.isFinite(retention)?retention:'無法解析')+
    '；虛刪除（秒）：'+(Number.isFinite(softDelete)?softDelete:'無法解析')+
    '；物件版本：'+(bucketMeta.versioning?.enabled===true?'啟用':'未啟用或未確認'));
  if(!(retention>=SAFE_AGE*86400))console.log('WARN 未確認六年服務端保留期，請另存加密副本。');
})().catch(()=>{console.error('BLOCK: 無法讀取輸入或格式不符；確認用法：node payroll-archive/preflight.cjs <billing.json> <bucket.json> <iam.json> <active-storage.rules>');process.exitCode=2;});
