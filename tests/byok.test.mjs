import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {onRequestPost} from '../functions/api/intuition.js';
const host='https://example.test',key='fixture-only-key-123456789',body={image:'data:image/jpeg;base64,AA==',model:'gpt-4.1-mini'};
const req=(payload,headers={})=>new Request(host+'/api/intuition',{method:'POST',headers:{'X-OpenAI-API-Key':key,'Content-Type':'application/json',...headers},body:typeof payload==='string'?payload:JSON.stringify(payload)});
test('reject malformed, oversized and cross-origin photo requests before upstream',async()=>{
 const old=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('network disabled');};
 try{
  for(const [payload,headers,status] of [['null',{},400],['[]',{},400],[body,{'Content-Type':'text/plain'},415],[body,{Origin:'https://other.test'},403],[body,{'Content-Length':'7600001'},413],[{...body,image:'data:image/svg+xml;base64,AA=='},{},400],[{...body,model:'other'},{},400],[body,{'X-OpenAI-API-Key':'invalid'},400]]){
   assert.equal((await onRequestPost({request:req(payload,headers)})).status,status);
  }
  const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(7600000));c.enqueue(new Uint8Array(1));c.close();}});
  assert.equal((await onRequestPost({request:new Request(host+'/api/intuition',{method:'POST',headers:{'X-OpenAI-API-Key':key,'Content-Type':'application/json'},body:stream,duplex:'half'})})).status,413);
  assert.equal(calls,0);
 }finally{globalThis.fetch=old;}
});
test('fixed OpenAI destination, store false, manual redirect rejection, generic errors',async()=>{
 const old=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=async(url,init)=>{calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(init.redirect,'manual');assert.equal(init.headers.Authorization,'Bearer '+key);assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');assert.equal(JSON.parse(init.body).store,false);assert.equal(JSON.parse(init.body).model,'gpt-6-luna');assert.deepEqual(JSON.parse(init.body).reasoning,{effort:'none'});return new Response('private fixture',{status:302,headers:{Location:'https://evil.invalid/'}});};
  const redirect=await onRequestPost({request:req(body)});assert.equal(redirect.status,502);assert.equal(redirect.headers.get('Location'),null);assert(!(await redirect.text()).includes('private fixture'));assert.equal(calls,1);
  globalThis.fetch=async()=>Response.json({error:{message:key}},{status:401});const err=await onRequestPost({request:req(body)});assert.equal(err.status,401);assert(!(await err.text()).includes(key));
  const result={output_text:'{"en":"small thought","ja":"小さな思考"}'};
  globalThis.fetch=async()=>Response.json(result);const ok=await onRequestPost({request:req(body)});assert.deepEqual(await ok.json(),result);assert.equal(ok.headers.get('Cache-Control'),'no-store');
 }finally{globalThis.fetch=old;}
});
test('legacy key migration keeps the user key until session storage is verified',async()=>{
 const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');const fragment=source.slice(source.indexOf('  function readSessionKey()'),source.indexOf('  function openSettingsDb()'));
 const storage=o=>{const m=new Map(Object.entries(o));return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
 const name='ai-no-hitorigoto.openai-key';
 for(const blocked of [false,true]){
  const localStorage=storage({[name]:key,other:'keep'}),sessionStorage=storage({});let old=key;
  if(blocked)sessionStorage.setItem=()=>{throw Error('blocked');};
  const els={apiKeyInput:{},saveKeyCheck:{}},ctx=vm.createContext({localStorage,sessionStorage,STORAGE_KEY:name,els,apiKey:'',idbGet:async()=>old,idbDelete:async()=>{old='';return true;},showSetupMessage:()=>{}});
  vm.runInContext(fragment,ctx);await ctx.loadStoredApiKey();
  assert.equal(ctx.apiKey,key);assert.equal(localStorage.getItem('other'),'keep');
  assert.equal(localStorage.getItem(name),blocked?key:null);assert.equal(old,blocked?key:'');
  if(!blocked){assert.equal(sessionStorage.getItem(name),key);assert(await ctx.removeStoredApiKey());assert.equal(sessionStorage.getItem(name),null);}
 }
});
test('only app shell cache is deleted and authenticated requests bypass service worker',async()=>{
 const handlers={},deleted=[],scope='https://example.test/';
 const ctx=vm.createContext({URL,Request,Response,self:{registration:{scope},addEventListener:(n,f)=>handlers[n]=f,clients:{claim:async()=>{}}},caches:{keys:async()=>['ai-no-hitorigoto-v1','unrelated'],delete:async k=>deleted.push(k)},fetch:async()=>{throw Error('network disabled');}});
 vm.runInContext(readFileSync(new URL('../sw.js',import.meta.url),'utf8'),ctx);
 let p;handlers.activate({waitUntil:x=>p=x});await p;assert.deepEqual(deleted,['ai-no-hitorigoto-v1']);
 for(const request of [new Request(scope+'app.js?v=2',{headers:{'X-OpenAI-API-Key':key}}),new Request(scope+'app.js?v=2',{headers:{Authorization:'Bearer '+key}}),new Request(scope+'api/intuition'),new Request('https://other.test/'),new Request(scope+'private.json')]){
  let responded=false;handlers.fetch({request,respondWith:()=>responded=true});assert(!responded);
 }
});
