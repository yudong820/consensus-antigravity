'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto');

test('OAuth, 401 refresh, session headers, pagination, event streams and logout',{timeout:60000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'consensus-bridge-'));
  const oldHome=os.homedir, realFetch=global.fetch;
  os.homedir=()=>dir;
  const bridge=require('../bridge.cjs');
  os.homedir=oldHome;
  t.after(()=>{global.fetch=realFetch;fs.rmSync(dir,{recursive:true,force:true});});
  const issuer='https://consensus.app',resource='https://mcp.consensus.app';
  let redirect,challenge,refreshed=0;
  global.fetch=async(url,init)=>{
    if(String(url).startsWith('http://127.0.0.1:'))return realFetch(url,init);
    assert.equal(init.redirect,'error');
    if(url===resource+'/.well-known/oauth-authorization-server')return Response.json({
      issuer,code_challenge_methods_supported:['S256'],authorization_endpoint:issuer+'/authorize',
      token_endpoint:issuer+'/token',registration_endpoint:issuer+'/register'
    });
    if(url===issuer+'/register'){
      const client=JSON.parse(init.body);
      assert.equal(client.token_endpoint_auth_method,'none');
      [redirect]=client.redirect_uris;
      return Response.json({client_id:'test'});
    }
    if(url===issuer+'/token'){
      assert.equal(init.body.get('client_id'),'test');
      if(init.body.get('grant_type')==='authorization_code'){
        assert.equal(init.body.get('code'),'ok');
        assert.equal(init.body.get('redirect_uri'),redirect);
        assert.equal(createHash('sha256').update(init.body.get('code_verifier')).digest('base64url'),challenge);
        return Response.json({access_token:'dummy-old',refresh_token:'dummy-refresh'});
      }
      assert.equal(init.body.get('refresh_token'),'dummy-refresh');
      refreshed++;
      return Response.json({access_token:'dummy-new'});
    }
    assert.equal(url,resource+'/mcp');
    if(init.headers.Authorization==='Bearer dummy-old')return new Response(null,{status:401});
    assert.equal(init.headers.Authorization,'Bearer dummy-new');
    const {id,method,params}=JSON.parse(init.body);
    if(method==='initialize')return Response.json({jsonrpc:'2.0',id,result:{protocolVersion:'2025-06-18'}},
      {headers:{'Mcp-Session-Id':'session'}});
    assert.equal(init.headers['Mcp-Session-Id'],'session');
    assert.equal(init.headers['MCP-Protocol-Version'],'2025-06-18');
    if(method==='notifications/initialized')return new Response(null,{status:202});
    if(method==='tools/list'&&!params.cursor)return Response.json({id,jsonrpc:'2.0',result:{tools:[],nextCursor:'more'}});
    if(method==='tools/list')assert.equal(params.cursor,'more');
    const result=method==='tools/list'?{tools:[{name:'search'}]}:params;
    return new Response('data: '+JSON.stringify({jsonrpc:'2.0',id,result})+'\r\n\r\n',
      {headers:{'Content-Type':'text/event-stream'}});
  };
  async function open(url,deny){
    const q=url.searchParams;
    assert.equal(url.origin,issuer);
    assert.equal(q.get('code_challenge_method'),'S256');
    challenge=q.get('code_challenge');
    assert.equal((await realFetch(redirect+'?state=wrong&code=x')).status,400);
    await realFetch(redirect+'?state='+q.get('state')+(deny?'&error=denied':'&code=ok'));
  }
  await assert.rejects(bridge.login(u=>open(u,true)),/cancelled/);
  await bridge.login(u=>open(u,false));
  await bridge.main('status');
  assert.equal(refreshed,1);
  const send=bridge.connection();
  await send({id:0,method:'initialize'},()=>{});
  const params={name:'future_tool',arguments:{text:'电喷雾 [1.2]'}};
  const reply=await send({id:1,method:'tools/call',params},()=>{});
  assert.deepEqual(reply.result,params);
  await bridge.main('logout');
  await assert.rejects(bridge.main('status'),{code:'ENOENT'});
});
