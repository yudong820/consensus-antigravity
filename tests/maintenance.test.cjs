'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),p=require('node:path');
const crypto=require('node:crypto');
const m=require('../maintain.cjs');
test('only increasing stable versions',()=>{
  assert.ok(m.newer('2.10.0','2.9.9'));
  assert.ok(!m.newer('2.0.9','2.1.0'));
  for(const bad of ['2.1.0-rc1','2.1','v3.0.0','../3.1.0','2.01.0'])assert.throws(()=>m.version(bad));
  assert.throws(()=>m.verify({name:'other/consensus-antigravity',id:1496039470}));
  assert.throws(()=>m.verify({name:'yudong820/consensus-antigravity',id:1}));
});
test('both profiles can round-trip through restricted release assets',t=>{
  const tmp=fs.mkdtempSync(p.join(os.tmpdir(),'consensus-assets-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  for(const mode of ['native','bridge']){
    const input=p.join(tmp,'src',mode),output=p.join(tmp,'out',mode);
    for(const file of m.files(mode)){
      const src=file==='mcp_config.json'&&mode==='bridge'?'profiles/bridge/'+file:file;
      fs.mkdirSync(p.dirname(p.join(input,file)),{recursive:true});
      fs.copyFileSync(p.resolve(__dirname,'..',src),p.join(input,file));
    }
    const map=m.bundle(input,mode);
    const bytes=Buffer.from(JSON.stringify(map));
    const digest=data=>'sha256:'+crypto.createHash('sha256').update(data).digest('hex');
    assert.throws(()=>m.unpack(bytes,'sha256:invalid',mode,output));
    const extra=Buffer.from(JSON.stringify({...map,'../outside':'eA=='}));
    assert.throws(()=>m.unpack(extra,digest(extra),mode,output));
    m.unpack(bytes,digest(bytes),mode,output);
    assert.equal(m.profile(output),mode);
    assert.deepEqual(m.bundle(output,mode),map);
    assert.deepEqual(JSON.parse(fs.readFileSync(p.join(output,'hooks.json'))),m.hooks);
  }
});

test('staging checks actual Node scripts and resolves the configured bridge path',t=>{
  const tmp=fs.mkdtempSync(p.join(os.tmpdir(),'consensus setup '));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  for(const mode of ['native','bridge']){
    const dir=p.join(tmp,mode);
    let validated=false;
    // Only substitute the external agy CLI. stage still runs node --check.
    const version=m.stage(mode,dir,target=>{
      assert.equal(target,dir);
      validated=true;
    });
    assert.equal(validated,true);
    assert.equal(version,require('../plugin.json').version);
    assert.equal(fs.existsSync(p.join(dir,'bridge.cjs')),mode==='bridge');
    if(mode==='bridge'){
      const config=JSON.parse(fs.readFileSync(p.join(dir,'mcp_config.json'),'utf8'));
      const [entry,action]=config.mcpServers.research.args;
      assert.equal(action,'serve');
      const script=p.resolve(entry.replace('${PLUGIN_ROOT}',dir));
      assert.equal(script,p.join(dir,'bridge.cjs'));
      assert.ok(fs.statSync(script).isFile());
    }
  }
});
