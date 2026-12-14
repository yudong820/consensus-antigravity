'use strict';
// Optional local OAuth client. The native profile uses Antigravity's HTTP client.
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {randomBytes,createHash,randomUUID}=require('node:crypto');
const {spawn,spawnSync}=require('node:child_process');
const {once}=require('node:events');
const {createServer}=require('node:http');
const {createInterface}=require('node:readline');
const {setTimeout:delay}=require('node:timers/promises');
const resource='https://mcp.consensus.app', endpoint=resource+'/mcp', issuer='https://consensus.app';
const folder=path.join(os.homedir(),'.consensus-antigravity');
const file=path.join(folder,'oauth-session.v1');
const system=path.join(process.env.SystemRoot||'C:\\Windows','System32');
const nonce=()=>randomBytes(32).toString('base64url');
const challenge=s=>createHash('sha256').update(s).digest('base64url');
const check=(condition,why)=>{if(!condition)throw new Error(why);};
let cached;
function protect(input,decrypt=false) {
  if(process.platform!=='win32')return input;
  const cmd="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; "+
    "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); "+
    "[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::"+
    (decrypt?'Unprotect':'Protect')+"($b,$null,'CurrentUser')))";
  const r=spawnSync(path.join(system,'WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',cmd],{encoding:'utf8',windowsHide:true,timeout:15000,
    input:decrypt?input:Buffer.from(input).toString('base64')});
  check(r.status===0&&r.stdout,'DPAPI failed');
  return decrypt?Buffer.from(r.stdout,'base64').toString():r.stdout;
}
function load(){
  const raw=fs.readFileSync(file,'utf8');
  if(raw!==cached?.raw)cached={raw,data:JSON.parse(protect(raw,true))};
  return cached.data;
}
function save(client,tokens){
  check(typeof tokens.access_token==='string' && tokens.access_token.length &&
    /^bearer$/i.test(tokens.token_type||'Bearer'),'Missing bearer token');
  const expires=tokens.expires_in==null?undefined:Date.now()+Number(tokens.expires_in)*1000;
  const temp=file+'.'+randomUUID();
  try {
    fs.writeFileSync(temp,protect(JSON.stringify({client,tokens,expires})),{flag:'wx',mode:0o600});
    fs.renameSync(temp,file);
  } finally {fs.rmSync(temp,{force:true});}
}
async function locked(fn){
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const lock=file+'.lock';
  for(let i=0;;i++){
    try{fs.mkdirSync(lock);break;}
    catch(e){
      if(e.code!=='EEXIST'||i>=300)throw e;
      const st=fs.statSync(lock,{throwIfNoEntry:false});
      if(st && Date.now()-st.mtimeMs>120000)try{fs.rmdirSync(lock);}catch{}
      await delay(200);
    }
  }
  try{return await fn();}finally{fs.rmdirSync(lock);}
}
async function request(url,options={}){
  const response=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});
  check(response.ok,'OAuth HTTP '+response.status);
  return response.json();
}
async function discovery(){
  const data=await request(resource+'/.well-known/oauth-authorization-server');
  check(data.issuer===issuer && data.code_challenge_methods_supported?.includes('S256'),'Invalid issuer or PKCE');
  for(const k of ['authorization_endpoint','token_endpoint','registration_endpoint']){
    const url=new URL(data[k]);
    check(url.origin===issuer&&!url.username&&!url.password,'Unexpected OAuth endpoint');
  }
  return data;
}
async function exchange(meta,client,params){
  return request(meta.token_endpoint,{method:'POST',body:new URLSearchParams({
    client_id:client.client_id,resource,...params
  })});
}
async function openBrowser(url){
  const [cmd,...args]=process.platform==='win32'?[path.join(system,'rundll32.exe'),'url.dll,FileProtocolHandler']:
    [process.platform==='darwin'?'open':'xdg-open'];
  const child=spawn(cmd,[...args,url.href],{windowsHide:true,detached:true,stdio:'ignore'});
  await once(child,'spawn');child.unref();
}
async function login(open=openBrowser){
  const meta=await discovery(), verifier=nonce(), state=nonce();
  const server=createServer();
  let timer;
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const host='127.0.0.1:'+server.address().port;
    const origin='http://'+host, redirect_uri=origin+'/oauth/callback';
    const client=await request(meta.registration_endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({client_name:'Consensus for Antigravity',redirect_uris:[redirect_uri],scope:'search',
        token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code']})});
    check(client.client_id && (!client.token_endpoint_auth_method||client.token_endpoint_auth_method==='none'),'Public client registration failed');
    const url=new URL(meta.authorization_endpoint);
    url.search=new URLSearchParams({response_type:'code',client_id:client.client_id,scope:'search',state,
      resource,redirect_uri,code_challenge_method:'S256',code_challenge:challenge(verifier)}).toString();
    const callback=new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('Login timed out')),300000);
      server.on('request',(req,res)=>{
        res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('Content-Type','text/plain; charset=utf-8');
        let u;
        try{u=new URL(req.url,origin);}catch{res.writeHead(400).end();return;}
        const q=u.searchParams;
        if(req.method!=='GET'||req.headers.host!==host||u.origin!==origin||u.pathname!=='/oauth/callback'||
           q.get('state')!==state||(q.has('iss')&&q.get('iss')!==issuer)){
          res.writeHead(400).end('Invalid callback');return;
        }
        if(q.has('error')||!q.get('code')){
          res.writeHead(400).end('Cancelled');reject(Error('Authorization cancelled'));return;
        }
        res.end('Authorization received. Return to Antigravity to verify the connection.');
        resolve(q.get('code'));
      });
    });
    const [code]=await Promise.all([callback,open(url)]);
    const tokens=await exchange(meta,client,{grant_type:'authorization_code',code,code_verifier:verifier,redirect_uri});
    await locked(()=>save({client_id:client.client_id},tokens));
  }finally{clearTimeout(timer);server.close();server.closeAllConnections();}
}
async function access(rejected){
  const stale=s=>s.tokens.access_token===rejected || (s.expires!=null && s.expires<Date.now()+30000);
  const current=load();
  if(!stale(current))return current.tokens.access_token;
  return locked(async()=>{
    const latest=load();
    if(!stale(latest))return latest.tokens.access_token;
    const refresh_token=latest.tokens.refresh_token;
    check(refresh_token,'Sign in again');
    const result=await exchange(await discovery(),latest.client,{grant_type:'refresh_token',refresh_token});
    save(latest.client,{refresh_token,...result});
    return result.access_token;
  });
}

async function* events(stream){
  let pending='',data=[];
  for await(const chunk of stream.pipeThrough(new TextDecoderStream())){
    pending+=chunk;
    let n;
    while((n=pending.indexOf('\n'))!==-1){
      const line=pending.slice(0,n).replace(/\r$/,'');
      pending=pending.slice(n+1);
      if(line.startsWith('data:'))data.push(line.slice(5).replace(/^ /,''));
      if(line===''&&data.length){yield JSON.parse(data.join('\n'));data=[];}
    }
  }
  if(data.length)yield JSON.parse(data.join('\n'));
}
function connection(){
  let session,protocol;
  return async function send(message,emit){
    const body=JSON.stringify(message);
    const post=token=>fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(600000),
      headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',
        Authorization:'Bearer '+token,...(session?{'Mcp-Session-Id':session}:{}),
        ...(protocol?{'MCP-Protocol-Version':protocol}:{})},body});
    const token=await access();
    let response=await post(token);
    if(response.status===401){
      await response.body?.cancel();
      response=await post(await access(token));
    }
    check(response.ok,'MCP HTTP '+response.status);
    if(message.method==='initialize')session=response.headers.get('mcp-session-id');
    const expects=message.method!=null && message.id!=null;
    if(response.status===202||response.status===204){check(!expects,'Missing response');return;}
    let answer;
    const accept=value=>{
      if(expects && value.id===message.id && !value.method){
        answer=value;
        if(message.method==='initialize')protocol=value.result?.protocolVersion;
      }
      emit(value);
    };
    if(response.headers.get('content-type')?.includes('text/event-stream')){
      for await(const event of events(response.body)){accept(event);if(answer)break;}
    }else{
      const raw=await response.text();
      if(raw.trim())for(const item of [JSON.parse(raw)].flat())accept(item);
    }
    if(expects)check(answer,'No matching response');
    return answer;
  };
}
async function status(){
  const send=connection();
  let id=0;
  async function call(method,params){
    const result=await send({jsonrpc:'2.0',id:++id,method,params},()=>{});
    check(result.result && !result.error,'MCP request failed');
    return result.result;
  }
  await call('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'consensus-check',version:'2.1.0'}});
  await send({jsonrpc:'2.0',method:'notifications/initialized'},()=>{});
  const seen=new Set(), names=new Set();
  let cursor;
  do{
    const page=await call('tools/list',cursor?{cursor}:{});
    for(const tool of page.tools)names.add(tool.name);
    cursor=page.nextCursor;
    if(cursor){check(!seen.has(cursor),'Repeating cursor');seen.add(cursor);}
  }while(cursor);
  check(names.has('search'),'Missing search tool');
  console.log('MCP connected ('+names.size+'): '+[...names].join(', '));
}
function serve(){
  const send=connection(), input=createInterface({input:process.stdin,crlfDelay:Infinity});
  const emit=value=>process.stdout.write(JSON.stringify(value)+'\n');
  let ready=Promise.resolve();
  input.on('line',line=>{
    let msg;
    try{msg=JSON.parse(line);}catch{return;}
    if(!msg||msg.jsonrpc!=='2.0')return;
    const task=ready.then(()=>send(msg,emit)).catch(()=>{
      if(msg.method && msg.id!=null)emit({jsonrpc:'2.0',id:msg.id,error:{code:-32001,
        message:'Consensus MCP unavailable. Check your network, run Login.cmd and restart the server.'}});
    });
    if(msg.method==='initialize'||msg.method==='notifications/initialized')ready=task;
  });
}
async function main(op){
  if(op==='serve')return serve();
  if(op==='logout'){
    await locked(()=>{fs.rmSync(file,{force:true});cached=undefined;});
    console.log('Local bridge credentials removed.');return;
  }
  if(op==='login'){console.log('Complete Consensus authorization in your browser within five minutes.');await login();}
  check(op==='login'||op==='status','Unknown command');
  await status();
}
module.exports={challenge,discovery,login,events,connection,main};
if(require.main===module)main(process.argv[2]).catch(e=>{
  const safe=/^(OAuth HTTP \d{3}|MCP HTTP \d{3}|Authorization cancelled|Login timed out|DPAPI failed|Sign in again)$/;
  console.error(safe.test(e.message)?e.message:'Consensus unavailable. Check your network and sign in again.');
  process.exitCode=1;
});
