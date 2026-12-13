import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeProxyToken} from '../public/core.js';

test('worker forwards request backend to playlist and image handlers',async()=>{
  const src=readFileSync(new URL('../worker/worker.js',import.meta.url),'utf8')
    .replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject {}')
    .replaceAll("'../public/","'"+new URL('../public/',import.meta.url).href)
    .replaceAll("'./", "'"+new URL('../worker/',import.meta.url).href);
  const {default:w}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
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
