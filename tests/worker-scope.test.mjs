import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeProxyToken} from '../public/core.js';

async function workerModule(){
  const src=readFileSync(new URL('../worker/worker.js',import.meta.url),'utf8')
    .replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject {constructor(ctx){this.ctx=ctx}}')
    .replaceAll("'../public/","'"+new URL('../public/',import.meta.url).href)
    .replaceAll("'./", "'"+new URL('../worker/',import.meta.url).href);
  return import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
}
test('worker forwards request backend to playlist and image handlers',async()=>{
  const {default:w}=await workerModule();
  const env={DB:{get:async k=>k==='settings'?JSON.stringify({security:{proxySecret:'test-only'}}):null,put:async()=>{}},CAMPAIGNS:{getByName(){}},PROMOTIONS:{getByName(){}}};
  const get=(path,t='')=>w.fetch(new Request('https://example.org/'+path+'?u=https://example.com/a.m3u8&t='+encodeURIComponent(t)),env);
  for(const path of ['proxy','img']) assert.equal((await get(path)).status,403);
  const prev=globalThis.fetch;
  try{
    globalThis.fetch=async()=>new Response('#EXTM3U\nsegment.ts');
    const r=await get('proxy',await makeProxyToken('test-only','line'));
    assert.equal(r.status,200);
    assert.match(await r.text(),/\/proxy\?u=.*segment.ts/);
  }finally{globalThis.fetch=prev}
});

test('scheduled public discovery is once per day, limited and suppression survives restoration',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const db=new DatabaseSync(':memory:');
 const {PromotionDirectory,scheduledResearch}=await workerModule();
 const dir=new PromotionDirectory({storage:{
  sql:{exec:(query,...args)=>db.prepare(query).all(...args)},transactionSync:f=>f()
 }},{});
 const saved=new Map(),env={DB:{get:key=>saved.get(key),put:(key,value)=>saved.set(key,value)},PROMOTIONS:{getByName:()=>dir}};
 const backend={getSettings:async()=>({ai:{apiKey:'sk-00000000000000000000000'}})};
 const event={cron:'0 2 * * *',scheduledTime:Date.parse('2026-12-13T02:00Z')};
 const candidates=Array.from({length:24},(_,i)=>({name:'Example Company',country:'Canada',phone:'+120255501'+String(i).padStart(2,'0'),source:'https://example.org/'+i}));
 const previous=globalThis.fetch;
 let requests=0;
 try{
  globalThis.fetch=async (url,init)=>{
   if(url.includes('api.openai.com')){
    requests++;assert.equal(JSON.parse(init.body).tools[0].type,'web_search');
    return Response.json({output:[{action:{sources:candidates.map(c=>({url:c.source}))},content:[{text:JSON.stringify(candidates)}]}]});
   }
   assert.equal(init.headers,undefined);
   return new Response('Example Company licensed IPTV wholesale reseller Canada '+candidates.find(x=>x.source===url).phone,{headers:{'content-type':'text/html'}});
  };
  await scheduledResearch({...event,cron:'*/5 * * * *',scheduledTime:event.scheduledTime-300000},env,backend);
  assert.equal(requests,0);
  await Promise.all([scheduledResearch(event,env,backend),scheduledResearch(event,env,backend)]);
  assert.equal(requests,1);
  assert.equal(JSON.parse(saved.get('pr:last-directory-run')).staged,20);
  const auth={actor:'Owner',owner:true,rights:[]};
  assert.equal(dir.snapshot().leads.length,0);
  assert.equal(dir.snapshot().reviews.length,20);
  for(const x of dir.snapshot().reviews){
    const r=await dir.execute(auth,{action:'verify',id:x.id,proof:'confirmed wholesale test contract',revision:dir.snapshot().revision});
    assert.ok(!r.error);
  }
  const snapshot=dir.snapshot();
  assert.equal(snapshot.leads.length,20);
  assert.ok(snapshot.leads.every(x=>x.status==='Pending'&&x.consent==='Unknown'));
  const cmd={revision:snapshot.revision,id:snapshot.leads[0].id,action:'optout'};
  assert.ok(!(await dir.execute(auth,cmd)).error);
  assert.match((await dir.execute(auth,cmd)).error,/Refresh/);
  dir.restore(snapshot);
  assert.equal(dir.snapshot().leads.filter(x=>x.status==='Removed').length,1);
  assert.equal(dir.snapshot().leads.length,20);
 }finally{globalThis.fetch=previous;db.close()}
});

test('admin entry and reseller modules revalidate after updates',async()=>{
 const {default:w}=await workerModule();
 const env={DB:{},CAMPAIGNS:{getByName(){}},PROMOTIONS:{getByName(){}},
   ASSETS:{fetch:async req=>new Response('',{headers:{'content-type':new URL(req.url).pathname.endsWith('.html')?'text/html':'application/javascript','cache-control':'immutable'}})}};
 for(const path of ['intprototv?tab=promotion-resellers','app.js?v=152','promotion-directory.js?v=152','promotion-resellers.js?v=152','sw.js']){
   const r=await w.fetch(new Request('https://example.org/'+path),env);
   assert.equal(r.headers.get('cache-control'),path.startsWith('intprototv')?'no-store':'no-cache, must-revalidate');
 }
});
