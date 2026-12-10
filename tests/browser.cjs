const {chromium}=require('playwright'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),key='fixture-only-key-123456789',name='ai-no-hitorigoto.openai-key';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
(async()=>{
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';try{if(p.includes('..'))throw Error();res.setHeader('Content-Type',mime[path.extname(p)]||'application/octet-stream');res.end(fs.readFileSync(path.join(root,p)));}catch{res.writeHead(404);res.end();}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const context=await browser.newContext({permissions:['camera'],serviceWorkers:'block',acceptDownloads:true});const page=await context.newPage();let mode='ok',calls=0,leaks=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',async route=>{
   const req=route.request(),url=req.url();
   if(url===origin+'/api/intuition'){
    calls++;assert.equal(req.headers()['x-openai-api-key'],key);assert.equal(req.method(),'POST');assert.equal(req.postDataJSON().model,'gpt-4.1-mini');assert(req.postDataJSON().image.startsWith('data:image/jpeg;base64,'));
    if(mode==='redirect')return route.fulfill({status:302,headers:{Location:'https://example.invalid/'}});
    if(mode==='error')return route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({error:{message:key}})});
    return route.fulfill({contentType:'application/json',body:JSON.stringify({output_text:'{"en":"small thought","ja":"小さな思考"}'})});
   }
   if(url.startsWith('https://example.invalid/')){leaks++;return route.abort();}
   if(url.startsWith(origin+'/'))return route.continue();return route.abort();
  });
  await page.goto(origin+'/');
  await page.evaluate(async ({name,key})=>{localStorage.setItem(name,key);localStorage.setItem('unrelated','keep');const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('ai-no-hitorigoto-store',1);r.onupgradeneeded=()=>r.result.createObjectStore('settings');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});await new Promise((res,rej)=>{const t=db.transaction('settings','readwrite');t.objectStore('settings').put(key,name);t.oncomplete=res;t.onerror=rej;});db.close();},{name,key});
  await page.reload();await page.waitForFunction(()=>!document.querySelector('#startBtn').disabled);
  assert.equal(await page.locator('#apiKeyInput').inputValue(),key);
  assert.equal(await page.evaluate(name=>localStorage.getItem(name),name),null);
  assert.equal(await page.evaluate(name=>sessionStorage.getItem(name),name),key);
  assert.equal(await page.evaluate(()=>localStorage.getItem('unrelated')),'keep');
  assert.equal(await page.evaluate(async name=>{const db=await new Promise(res=>{const r=indexedDB.open('ai-no-hitorigoto-store',1);r.onsuccess=()=>res(r.result);});return new Promise(res=>{const tx=db.transaction('settings');const r=tx.objectStore('settings').get(name);r.onsuccess=()=>res(r.result??null);tx.oncomplete=()=>db.close();});},name),null);
  await page.locator('#startBtn').click();await page.waitForFunction(()=>document.querySelector('#video').videoWidth>0);
  await page.locator('#shutterBtn').click();await page.waitForFunction(()=>!document.querySelector('#saveBtn').disabled);assert.equal(await page.locator('#subtitleJa').textContent(),'小さな思考');
  const downloaded=page.waitForEvent('download');await page.locator('#saveBtn').click();const d=await downloaded;assert((await d.suggestedFilename()).endsWith('.jpg')||(await d.suggestedFilename()).endsWith('.jpeg'));
  mode='redirect';await page.locator('#reloadBtn').click();await page.locator('#errorBox').waitFor({state:'visible'});assert.equal(leaks,0);
  mode='error';await page.locator('#reloadBtn').click();await page.locator('#errorBox').waitFor({state:'visible'});assert(!(await page.locator('#errorBox').textContent()).includes(key));
  assert.equal(calls,3);await page.locator('#backBtn').click();await page.locator('#clearKeyBtn').click();assert.equal(await page.locator('#apiKeyInput').inputValue(),'');assert.equal(await page.evaluate(name=>sessionStorage.getItem(name),name),null);
  assert.deepEqual(errors,[]);console.log('PASS: real browser key migration, synthetic camera, caption, JPEG export, redirect refusal, generic error and key deletion');
  await context.close();
 }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
