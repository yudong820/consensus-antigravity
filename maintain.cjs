'use strict';
const fs = require('node:fs'), p = require('node:path'), os = require('node:os');
const {spawnSync,spawn} = require('node:child_process');
const {createHash,randomUUID} = require('node:crypto');
const join = p.join, home = os.homedir(), root = __dirname;
const live = join(home,'.gemini','config','plugins','consensus');
const base = join(home,'.consensus-antigravity','maintenance');
const settings = join(base,'source.json'), statePath = join(base,'status.json');
const cli = join(home,'.gemini','bin',process.platform==='win32'?'agy.exe':'agy');
const agy = fs.existsSync(cli) ? cli : 'agy';
const env = {...process.env,GH_HOST:'github.com',GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',GIT_TERMINAL_PROMPT:'0'};
const sha = bytes => 'sha256:'+createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
function save(file,obj) {
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify(obj,null,2)+'\n',{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,file);
}
function check(ok,why) { if(!ok) throw Error(why); }
function run(bin,args,cwd=root,interactive=false) {
  const r=spawnSync(bin,args,{cwd,env,encoding:'utf8',windowsHide:true,
    maxBuffer:10*1024*1024,timeout:interactive?600000:90000,stdio:interactive?'inherit':'pipe'});
  check(r.status===0, p.basename(bin)+' '+args.slice(0,2).join(' ')+' failed ('+(r.error?.code||r.status)+')');
  return (r.stdout||'').trim();
}
const api = path => JSON.parse(run('gh',['api','--hostname','github.com',path]));
function version(s) {
  check(typeof s==='string' && /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/.test(s),'Invalid stable version');
  return s.split('.').map(Number);
}
function newer(a,b) {
  const x=version(a),y=version(b);
  return (x[0]-y[0]||x[1]-y[1]||x[2]-y[2])>0;
}
const hooks = {'consensus-maintenance':{SessionStart:[
  {type:'command',command:'node ./maintain.cjs start',timeout:5}
]}};
const bridgeEntry='bridge.cjs';
function files(mode) {
  check(mode==='native'||mode==='bridge','Unknown profile');
  const common=['plugin.json','mcp_config.json','README.md','LICENSE','rules/consensus-citations.md',
    'skills/consensus-research/SKILL.md','assets/logo.svg','maintain.cjs','hooks.json'];
  return mode==='native'?common:common.concat([bridgeEntry,'Login.cmd','Status.cmd','Logout.cmd']);
}
function manifest(dir) {return read(join(dir,'plugin.json'));}
function profile(dir) {
  const svc=read(join(dir,'mcp_config.json')).mcpServers.research;
  if(svc.serverUrl==='https://mcp.consensus.app/mcp' && !svc.command)return 'native';
  if(svc.command==='node' && svc.args?.join(' ')==='${PLUGIN_ROOT}/'+bridgeEntry+' serve')return 'bridge';
  return 'legacy';
}
function validatePlugin(dir) {
  run(agy,['plugin','validate','--strict',dir],base);
}
function inspect(dir,mode,v,validate=validatePlugin) {
  const meta=manifest(dir);
  version(meta.version);
  check(meta.name==='consensus' && meta.version===v && profile(dir)===mode,'Wrong package or mode');
  const expected=new Set(files(mode));
  function visit(d,rel='') {
    for(const item of fs.readdirSync(d,{withFileTypes:true})){
      const f=rel+item.name;
      check(!item.isSymbolicLink(),'Link in plugin directory');
      if(item.isDirectory())visit(join(d,item.name),f+'/');
      else check(item.isFile()&&expected.delete(f),'Unexpected file '+f);
    }
  }
  visit(dir);
  check(!expected.size,'Plugin incomplete');
  check(JSON.stringify(read(join(dir,'hooks.json')))===JSON.stringify(hooks),'Unexpected hook');
  const svc=read(join(dir,'mcp_config.json')).mcpServers;
  check(Object.keys(svc).length===1 && Object.keys(svc.research).every(k=>
    (mode==='bridge'?['command','args','timeoutSeconds']:['serverUrl','timeoutSeconds']).includes(k)),'Unexpected MCP options');
  validate(dir);
  // Check the exact scripts that were packaged, including the bridge entry point.
  for(const file of files(mode).filter(f=>f.endsWith('.cjs'))) {
    run(process.execPath,['--check',join(dir,file)],dir);
  }
}
function bundle(dir,mode) {
  return Object.fromEntries(files(mode).map(f=>[f,fs.readFileSync(join(dir,f)).toString('base64')]));
}
function unpack(bytes,digest,mode,dir) {
  check(bytes.length<=8*1024*1024 && sha(bytes)===digest,'Invalid GitHub SHA-256');
  const data=JSON.parse(bytes.toString('utf8')), allowed=files(mode);
  check(Object.keys(data).length===allowed.length && allowed.every(f=>typeof data[f]==='string'),'Invalid files');
  for(const f of allowed) {
    const dest=join(dir,f);
    fs.mkdirSync(p.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,Buffer.from(data[f],'base64'),{flag:'wx'});
  }
}
function verify(source) {
  check(source.name===repo && source.id===1496039470,'Invalid source');
  const info=api('repos/'+source.name);
  check(info.private===true && info.id===source.id && info.full_name===source.name,'Repository mismatch');
}
function installed() {
  const list=JSON.parse(run(agy,['plugin','list','--json'],base));
  const item=list.find(x=>x.name==='consensus');
  check(item && p.resolve(item.path)===p.resolve(live) && item.version===manifest(live).version,'Plugin registration mismatch');
  return item;
}
function activate(dir) {
  run(agy,['plugin','install',dir],base);
  check(installed().version===manifest(dir).version,'Install verification failed');
}
function replace(dir,mode,v) {
  inspect(dir,mode,v);
  const expected=sha(JSON.stringify(bundle(dir,mode)));
  const old=fs.existsSync(live);
  let backup;
  if(old) {
    const prev=installed();
    check(!newer(prev.version,v),'Refuse to downgrade installed version');
    check(prev.enabled,'Plugin disabled, skipping install');
    check(!fs.lstatSync(live).isSymbolicLink(),'Cannot replace linked install');
    backup=join(base,'backup-'+randomUUID());
    fs.cpSync(live,backup,{recursive:true});
    run(agy,['plugin','validate','--strict',backup],base);
  }
  try {
    activate(dir);
    inspect(live,mode,v);
    check(installed().enabled && sha(JSON.stringify(bundle(live,mode)))===expected,'Installed files differ');
    save(join(base,'installed.json'),{version:v,mode,expected,backup});
  } catch(e) {
    if(backup) {
      try {activate(backup);}
      catch {throw Error('Automatic recovery failed. Backup at '+backup);}
    }
    throw e;
  }
}
function doctor() {
  const current=installed(), mode=profile(live);
  check(current.enabled,'Consensus is disabled');
  inspect(live,mode,current.version);
  const receipt=read(join(base,'installed.json'));
  check(receipt.version===current.version && receipt.mode===mode &&
    sha(JSON.stringify(bundle(live,mode)))===receipt.expected,'Modified install. Automatic update stopped.');
  return {agy:run(agy,['--version'],base),version:current.version,mode};
}
function maintenance(action) {
  const last=fs.existsSync(statePath)?read(statePath):{};
  const status={checkedAt:new Date().toISOString(),lastAttempt:last.lastAttempt||0};
  try {
    const current=doctor();
    Object.assign(status,current,{result:'compatible'});
    if(action==='doctor')return;
    const source=read(settings);
    if(source.paused){status.result='paused';return;}
    if(action==='auto' && Date.now()-status.lastAttempt<86400000){
      status.lastUpdateResult=last.lastUpdateResult||last.result;
      return;
    }
    status.lastAttempt=Date.now();
    verify(source);
    const published=api('repos/'+source.name+'/releases?per_page=100');
    if(!published.some(r=>!r.draft && !r.prerelease)){status.result='no stable release';return;}
    const release=api('repos/'+source.name+'/releases/latest');
    check(!release.draft && !release.prerelease && /^v/.test(release.tag_name),'Not a stable release');
    const v=release.tag_name.slice(1);
    if(!newer(v,current.version)){status.result='current';return;}
    const name='consensus-'+current.mode+'.json';
    const asset=release.assets.find(a=>a.name===name);
    check(asset && asset.size>0 && asset.size<=8388608 && /^sha256:[a-f0-9]{64}$/.test(asset.digest),'Missing verified asset');
    const temp=fs.mkdtempSync(join(base,'stage-'));
    try {
      run('gh',['release','download',release.tag_name,'--repo',source.name,'--pattern',name,'--dir',temp],base);
      const dir=join(temp,'plugin');
      unpack(fs.readFileSync(join(temp,name)),asset.digest,current.mode,dir);
      replace(dir,current.mode,v);
      status.version=v; status.result='updated, restart Antigravity';
    } finally {fs.rmSync(temp,{recursive:true,force:true});}
  } catch(err) {status.result=err.message;throw err;}
  finally {save(statePath,status);if(action!=='auto')console.log(status);}
}

const repo='yudong820/consensus-antigravity';

const source={name:repo,id:1496039470};
function stage(mode,dir,validate) {
  const v=manifest(root).version;
  for(const f of files(mode)) {
    const input=mode==='bridge' && f==='mcp_config.json'?join(root,'profiles','bridge',f):join(root,f);
    check(fs.lstatSync(input).isFile(),'Unexpected source '+f);
    fs.mkdirSync(p.dirname(join(dir,f)),{recursive:true});
    fs.copyFileSync(input,join(dir,f),fs.constants.COPYFILE_EXCL);
  }
  inspect(dir,mode,v,validate);
  return v;
}
function setup(mode) {
  const tmp=fs.mkdtempSync(join(base,'setup-'));
  try {
    const v=stage(mode,tmp);
    if(mode==='bridge')run(process.execPath,[join(tmp,bridgeEntry),'login'],base,true);
    replace(tmp,mode,v);
    save(settings,{...source,paused:false});
    console.log('Installed. Restart Antigravity.',doctor());
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
}
function publish() {
  verify(source);
  const git=(...args)=>run('git',args);
  const v=manifest(root).version;
  version(v);
  const commit=git('rev-parse','HEAD');
  check(!git('status','--porcelain'),'Commit all source changes first');
  check(api('repos/'+repo+'/commits/main').sha===commit,'Push your tested commit to main first');
  const releases=api('repos/'+repo+'/releases?per_page=100');
  check(!releases.some(r=>r.tag_name==='v'+v || (!r.draft && !r.prerelease &&
    /^v\d+\.\d+\.\d+$/.test(r.tag_name) && newer(r.tag_name.slice(1),v))),'Version already released or superseded');
  run(process.execPath,['--test','tests/maintenance.test.cjs','tests/bridge.test.cjs'],root,true);
  const tmp=fs.mkdtempSync(join(base,'publish-'));
  try {
    const assets=[];
    for(const mode of ['native','bridge']) {
      const dir=join(tmp,mode);
      stage(mode,dir);
      const asset=join(tmp,'consensus-'+mode+'.json');
      save(asset,bundle(dir,mode));
      assets.push(asset);
    }
    const tag='v'+v;
    check(!git('status','--porcelain') && git('rev-parse','HEAD')===commit,'Source changed during build');
    run('gh',['release','create',tag,...assets,'--repo',repo,'--draft','--target',commit,
      '--title','Consensus for Antigravity '+tag,'--notes','Validated native and OAuth bridge profiles for '+commit]);
    const draft=api('repos/'+repo+'/releases?per_page=100').find(r=>r.tag_name===tag);
    check(draft?.draft && draft.target_commitish===commit,'Check draft target');
    for(const file of assets)check(draft.assets.find(a=>a.name===p.basename(file))?.digest===sha(fs.readFileSync(file)),'Asset digest mismatch');
    run('gh',['release','edit',tag,'--repo',repo,'--draft=false','--latest']);
    console.log('Published https://github.com/'+repo+'/releases/tag/'+tag);
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
}
function main(action,option) {
  if(action==='start'){
    process.stdin.resume();
    process.stdout.write('{}\n');
    if(p.resolve(root)===p.resolve(live) && fs.existsSync(settings)) {
      const worker=spawn(process.execPath,[__filename,'auto'],{cwd:base,windowsHide:true,detached:true,stdio:'ignore'});
      worker.unref();
    }
    return;
  }
  check(Number(process.versions.node.split('.')[0])>=22,'Node.js 22+ required');
  fs.mkdirSync(base,{recursive:true,mode:0o700});
  const lock=join(base,'maintenance.lock');
  if(fs.existsSync(lock)) {
    const owner=Number(fs.readFileSync(lock,'utf8'));
    try {process.kill(owner,0);throw Error('Maintenance already running');}
    catch(e){if(e.code!=='ESRCH')throw e;}
    fs.unlinkSync(lock);
  }
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'});
  try {
    if(action==='setup'||action==='publish'){
      const mode=option || (fs.existsSync(live)&&profile(live)==='bridge'?'bridge':'native');
      files(mode);
      if(action==='setup')setup(mode);else publish();
    } else if(['auto','doctor','update'].includes(action)) maintenance(action);
    else if(['pause','resume','rollback'].includes(action)) {
      const source=read(settings);
      source.paused=action!=='resume';save(settings,source);
      if(action==='rollback') {
        const {backup}=read(join(base,'installed.json'));
        check(backup && p.dirname(backup)===base && /^backup-[a-f0-9-]{36}$/.test(p.basename(backup)),'No backup');
        run(agy,['plugin','validate','--strict',backup],base);
        activate(backup);
        const mode=profile(live);
        if(fs.existsSync(join(live,'maintain.cjs')) && mode!=='legacy') {
          inspect(live,mode,manifest(live).version);
          save(join(base,'installed.json'),{mode,version:manifest(live).version,expected:sha(JSON.stringify(bundle(live,mode)))});
        }
      }
      console.log('Automatic updates '+(source.paused?'paused':'enabled'));
    } else throw Error('Use setup [native|bridge], publish, doctor, update, pause, resume or rollback');
  } finally {fs.unlinkSync(lock);}
}
module.exports={version,newer,files,hooks,unpack,verify,stage,profile,maintenance,setup,doctor,replace,save,bundle,main};
if(require.main===module) {
  try {main(process.argv[2],process.argv[3]);}
  catch(e){console.error(e.message);process.exitCode=1;}
}
