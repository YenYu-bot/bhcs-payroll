'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const path=require('node:path'), os=require('node:os'), {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'), script='leave-backend/deploy.sh';
const allowed={projects:{default:'bhcs-leave'}};
const bundles={rules:'firestore:rules,firestore:indexes',web:'firestore:rules,firestore:indexes,hosting',functions:'functions:journal-auth'};

test('only the guarded script can declare Firebase deployment commands in the repository',()=>{
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'.firebaserc'),'utf8')),allowed);
  // Handle a binary name, npx/pnpm prefixes, version suffixes, quoted tokens and line continuations.
  const command=/\bfirebase(?:\.cmd|\.exe|-tools(?:@[\w.\-]+)?)?['"]?\s+['"]?deploy\b/g;
  const matches=[];
  function inspect(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      if(['.git','.firebase','node_modules'].includes(entry.name))continue;
      const file=path.join(dir,entry.name);
      if(entry.isDirectory()){inspect(file);continue;}
      if(!entry.isFile())continue;
      const data=fs.readFileSync(file);
      if(data.includes(0))continue;
      const src=data.toString('utf8').replace(/\\(?:\r?\n)\s*/g,' ');
      for(const m of src.matchAll(command)){
        const name=path.relative(root,file).split(path.sep).join('/');
        const args=src.slice(m.index+m[0].length).split(/[\n;|&]/,1)[0].trim();
        assert.equal(name,script,'未經防呆的部署命令：'+name);
        matches.push(args);
      }
    }
  }
  inspect(root);
  assert.deepEqual(matches.sort(),Object.values(bundles)
    .map(v=>'--project bhcs-leave --config firebase.json --only '+v).sort());
});

test('validate target, aliases and scope before invoking offline Firebase stub',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bhcs-leave-target-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  fs.mkdirSync(path.join(tmp,'leave-backend'));
  const entry=path.join(tmp,script), rc=path.join(tmp,'.firebaserc');
  fs.copyFileSync(path.join(root,script),entry);
  fs.copyFileSync(path.join(root,'firebase.json'),path.join(tmp,'firebase.json'));
  fs.writeFileSync(rc,JSON.stringify(allowed));
  // Every invocation sees only this fake firebase executable; it never connects.
  fs.writeFileSync(path.join(tmp,'firebase'),'#!/usr/bin/env bash\necho "INVOKED"\nprintf "%s\\n" "$PWD" "$@"\n',{mode:0o755});
  const run=(...args)=>spawnSync('bash',[entry,...args],{cwd:os.tmpdir(),encoding:'utf8',
    env:{...process.env,PATH:tmp+path.delimiter+process.env.PATH,GCLOUD_PROJECT:'bhcs-system',FIREBASE_PROJECT:'bhcs-payroll'}});
  for(const args of [[],['web'],['web','bhcs-system'],['functions','bhcs-payroll'],['web','default'],['functions','demo-bhcs-leave'],['web','bhcs-leave','--project=other'],['all','bhcs-leave']]){
    const r=run(...args);
    assert.equal(r.status,2,JSON.stringify(args));assert.doesNotMatch(r.stdout,/INVOKED/);assert.match(r.stderr,/部署已中止/);
  }
  for(const [scope,only] of Object.entries(bundles)){
    const r=run(scope,'bhcs-leave');assert.equal(r.status,0,r.stderr);
    assert.deepEqual(r.stdout.trim().split('\n').slice(1),['INVOKED',fs.realpathSync(tmp),'deploy','--project','bhcs-leave','--config','firebase.json','--only',only]);
  }
  for(const bad of [{projects:{default:'bhcs-system'}},{projects:{default:'bhcs-leave','bhcs-leave':'bhcs-system'}}]){
    fs.writeFileSync(rc,JSON.stringify(bad));
    const r=run('web','bhcs-leave');
    assert.equal(r.status,2);assert.doesNotMatch(r.stdout,/INVOKED/);assert.match(r.stderr,/\.firebaserc/);
  }
});
