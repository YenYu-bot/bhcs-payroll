'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),script='leave-backend/deploy.sh';
const bundles={rules:'firestore:rules,firestore:indexes',hosting:'hosting',functions:'functions:journal-auth'};

test('no unguarded repository documentation or scripts publish arbitrary projects',()=>{
  const pattern=/\bfirebase(?:\.cmd|\.exe|-tools(?:@[\w.-]+)?)?['"]?\s+['"]?deploy\b/g;
  const matches=[];
  function scan(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      if(['.git','.firebase','node_modules'].includes(entry.name))continue;
      const file=path.join(dir,entry.name);
      if(entry.isDirectory()){scan(file);continue;}
      if(!entry.isFile())continue;
      const data=fs.readFileSync(file);
      if(data.includes(0))continue;
      const src=data.toString('utf8').replace(/\\(?:\r?\n)\s*/g,' ');
      for(const m of src.matchAll(pattern)){
        const name=path.relative(root,file).split(path.sep).join('/');
        assert.equal(name,script,'未經防呆的部署命令：'+name);
        matches.push(src.slice(m.index+m[0].length).split(/[\n;|&]/,1)[0].trim());
      }
    }
  }
  scan(root);
  assert.deepEqual(matches,['--project bhcs-leave --config firebase.json --only "$only"']);
});

test('all invocations use fake CLI; scopes restrictive, no alias override, no target/config changes',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bhcs-leave-target-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  fs.mkdirSync(path.join(tmp,'leave-backend'));
  const entry=path.join(tmp,script),rc=path.join(tmp,'.firebaserc'),config=path.join(tmp,'firebase.json');
  fs.copyFileSync(path.join(root,script),entry);
  fs.copyFileSync(path.join(root,'firebase.json'),config);
  const original=fs.readFileSync(config,'utf8');
  fs.writeFileSync(path.join(tmp,'firebase'),'#!/usr/bin/env bash\necho "INVOKED"\nprintf "%s\\n" "$PWD" "$@"\n',{mode:0o755});
  const run=(...args)=>spawnSync('bash',[entry,...args],{cwd:os.tmpdir(),encoding:'utf8',
    env:{...process.env,PATH:tmp+path.delimiter+process.env.PATH,GCLOUD_PROJECT:'bhcs-system',FIREBASE_PROJECT:'bhcs-payroll'}});
  const denied=(r,label)=>{assert.equal(r.status,2,label);assert.doesNotMatch(r.stdout,/INVOKED/);assert.match(r.stderr,/部署已中止/);};
  for(const args of [[],['hosting'],['hosting','bhcs-system'],['functions','bhcs-payroll'],['hosting','default'],['functions','demo-bhcs-leave'],['hosting','bhcs-leave','--project=other'],['web','bhcs-leave'],['all','bhcs-leave']])denied(run(...args),JSON.stringify(args));
  for(const rcPresent of [false,true]){
    if(rcPresent)fs.writeFileSync(rc,JSON.stringify({projects:{default:'bhcs-leave'}}));
    for(const [scope,only] of Object.entries(bundles)){
      const r=run(scope,'bhcs-leave');assert.equal(r.status,0,r.stderr);
      assert.deepEqual(r.stdout.trim().split('\n').slice(1),['INVOKED',fs.realpathSync(tmp),'deploy','--project','bhcs-leave','--config','firebase.json','--only',only]);
    }
  }
  for(const bad of [{projects:{default:'bhcs-system'}},{projects:{default:'bhcs-leave','bhcs-leave':'bhcs-system'}},{projects:{default:'bhcs-leave'},targets:{}}]){
    fs.writeFileSync(rc,JSON.stringify(bad));denied(run('hosting','bhcs-leave'),'alias');
  }
  fs.writeFileSync(rc,'not json');denied(run('rules','bhcs-leave'),'invalid alias');
  fs.unlinkSync(rc);fs.symlinkSync('missing',rc);denied(run('hosting','bhcs-leave'),'dangling alias symlink');fs.unlinkSync(rc);
  for(const change of [c=>{c.hosting.target='somewhere';},c=>{c.hosting.site='somewhere';},c=>{c.hosting.public='.';},c=>{c.firestore.rules='other.rules';},c=>{c.firestore.database='alternate';},c=>{c.functions.push({source:'other',codebase:'other'});}]){
    const c=JSON.parse(original);change(c);fs.writeFileSync(config,JSON.stringify(c));
    denied(run('hosting','bhcs-leave'),'unsafe config');
  }
  fs.writeFileSync(config,original);
  assert.equal(fs.existsSync(rc),false,'wrapper does not create a default project alias');
  assert.equal(fs.readFileSync(config,'utf8'),original);
});
