import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
test('actual workerd with the repository compatibility date 2026-05-01',{timeout:120000},async()=>{
 const dir=dirname(fileURLToPath(import.meta.url)),tmp=mkdtempSync(join(tmpdir(),'intuition-test-'));let child,logs='';
 try{
  const config=join(tmp,'wrangler.json');writeFileSync(config,JSON.stringify({name:'intuition-test',main:join(dir,'runtime-probe.mjs'),compatibility_date:'2026-05-01'}));
  const server=createServer();await new Promise((res,rej)=>{server.once('error',rej);server.listen(0,'127.0.0.1',res);});const port=server.address().port;await new Promise(res=>server.close(res));
  child=spawn(process.execPath,[process.env.WRANGLER_JS,'dev','--local','--config',config,'--ip','127.0.0.1','--port',String(port),'--persist-to',join(tmp,'state')],{cwd:tmp,detached:true,stdio:['ignore','pipe','pipe'],env:{...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'}});
  for(const s of [child.stdout,child.stderr])s.on('data',v=>logs=(logs+v.toString()).slice(-12000));
  const send=async(mode,body={image:'data:image/jpeg;base64,AA==',model:'gpt-4.1-mini'})=>await(await fetch('http://127.0.0.1:'+port+'/api/intuition',{method:'POST',headers:{'X-OpenAI-API-Key':'fixture-only-key-123456789','Content-Type':'application/json','X-Test-Mode':mode},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)})).json();
  let first,ready=false;for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error(logs);try{first=await send('ok');ready=true;break;}catch{await delay(500);}}
  assert(ready,logs);assert.equal(first.status,200);assert.equal(first.calls,1);
  const redirect=await send('redirect');assert.equal(redirect.status,502);assert.equal(redirect.calls,1);assert.equal(redirect.location,null);
  const error=await send('error');assert.equal(error.status,401);assert(!JSON.stringify(error.body).includes('private fixture'));
  const invalid=await send('ok',null);assert.equal(invalid.status,400);assert.equal(invalid.calls,0);
 }finally{if(child&&child.exitCode===null){try{process.kill(-child.pid,'SIGTERM');}catch{}await Promise.race([new Promise(res=>child.once('exit',res)),delay(2000)]);}rmSync(tmp,{recursive:true,force:true});}
});
