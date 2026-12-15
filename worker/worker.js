// Cloudflare Worker: serves the app, the /api backend (data in KV) and the /proxy stream relay.
import { createBackend, verifyProxyToken, rewriteM3U8 } from '../public/core.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Range',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
};

function publicHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localhost')) return false;
  if (/^(metadata|metadata\.google\.internal|instance-data)$/.test(h)) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    const p = h.split('.').map(Number);
    if (p[0] === 10 || p[0] === 127 || p[0] === 0 || p[0] >= 224 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)) return false;
  }
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return false;
  return true;
}

// Revalidate scripts even when a release reuses a versioned URL.
function serveAsset(request, response) {
  const type = response.headers.get('content-type') || '';
  const u = new URL(request.url);
  const h = new Headers(response.headers);
  if (type.includes('text/html')) {
    h.set('cache-control', 'no-store');
    h.delete('expires');
    h.delete('last-modified');
  } else if (u.pathname.endsWith('.js')) {
    h.set('cache-control', 'no-cache, must-revalidate');
    h.delete('expires');
  } else if (u.searchParams.get('v')) {
    h.set('cache-control', 'public, max-age=31536000, immutable');
  }
  return new Response(response.body, { status: response.status, headers: h });
}

function kvStore(kv) {
  return {
    get: async (k) => { const v = await kv.get(k); return v ? JSON.parse(v) : null; },
    put: (k, v, ttl) => kv.put(k, JSON.stringify(v), ttl ? { expirationTtl: Math.max(60, Math.floor(ttl)) } : undefined),
    del: (k) => kv.delete(k),
  };
}


export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const directory = env.PROMOTIONS.getByName('owner');
    const backend = createBackend({ directory, customerDirectory:env.PROMOTIONS.getByName("customer-offers"), researchNow:()=>research(directory,backend.getSettings,env.DB,false,env.AI), translateOffer:(ai,b)=>translate(ai,b,fetch,env.AI),
      production: !['localhost','127.0.0.1','[::1]'].includes(url.hostname), ledger: env.CAMPAIGNS.getByName('owner'), store: kvStore(env.DB), fetchFn: (u, i) => fetch(u, i), cacheMs: 30000, mode: 'server' });

    // Same-domain app downloads: keep the browser on intproto-tv.store and stream release files as attachments.
    const downloads = {
      '/downloads/android': { path: '/apk/INTPROTO-TV.apk', local: true, filename: 'INTPROTO-TV.apk' },
      '/downloads/windows': { url: 'https://github.com/MillionaireModeD/my-iptv/releases/download/desktop/INTPROTO-TV-Windows-Setup.exe', filename: 'INTPROTO-TV-Windows-Setup.exe' },
      '/downloads/mac-arm64': { url: 'https://github.com/MillionaireModeD/my-iptv/releases/download/desktop/INTPROTO-TV-Mac-arm64.dmg', filename: 'INTPROTO-TV-Mac-arm64.dmg' },
      '/downloads/mac-intel': { url: 'https://github.com/MillionaireModeD/my-iptv/releases/download/desktop/INTPROTO-TV-Mac-x64.dmg', filename: 'INTPROTO-TV-Mac-x64.dmg' },
    };
    const download = downloads[url.pathname];
    if (download && ['GET', 'HEAD'].includes(request.method)) {
      const upstream = download.local
        ? await env.ASSETS.fetch(new Request(url.origin + download.path, { method: request.method }))
        : await fetch(download.url, { method: request.method, redirect: 'follow' });
      if (!upstream.ok) return new Response('Download is temporarily unavailable. Please try again later.', { status: upstream.status === 404 ? 404 : 502, headers: { 'cache-control': 'no-store' } });
      const headers = new Headers(upstream.headers);
      headers.set('content-disposition', 'attachment; filename="' + download.filename + '"');
      headers.set('content-type', 'application/octet-stream');
      headers.set('cache-control', 'private, no-store');
      headers.delete('location');
      return new Response(request.method === 'HEAD' ? null : upstream.body, { status: 200, headers });
    }

    if (url.pathname.startsWith('/api/')) {
      let body = {};
      if (url.pathname === '/api/stripe/webhook') {
        // Stripe signs the exact bytes it sent, so the body is passed on untouched together with the signature header.
        body = { raw: await request.text(), sig: request.headers.get('stripe-signature') || '' };
      } else if (!['GET', 'HEAD'].includes(request.method)) { try { body = await request.json(); } catch { body = {}; } }
      if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
      if (['/api/login', '/api/forgot'].includes(url.pathname)) { // never trust these from the caller
        body.ip = request.headers.get('cf-connecting-ip') || ''; body.ua = request.headers.get('user-agent') || '';
        if (url.pathname === '/api/forgot') body.appUrl = url.origin;
      }
      if (url.pathname === '/api/diag') { body.ip = request.headers.get('cf-connecting-ip') || ''; body.ua = request.headers.get('user-agent') || ''; }
      if (url.pathname === '/api/offers' || url.pathname === '/api/trial' || url.pathname.startsWith('/api/support/')) body.ip = request.headers.get('cf-connecting-ip') || '';
      if (url.pathname === '/api/trial' && body && typeof body === 'object' && !body.appUrl) body.appUrl = url.origin;
      if (url.pathname === '/api/telegram/webhook') body.__tgSecret = request.headers.get('x-telegram-bot-api-secret-token') || '';
      const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      try {
        const r = await backend.handle({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, token });
        return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
      } catch {
        console.error('API handler failed', request.method, url.pathname.replace(/[^/]+$/,'[endpoint]'));
        return new Response(JSON.stringify({error:'Server temporarily unable to complete this request. Please retry.'}), {status:500,headers:{'content-type':'application/json','cache-control':'no-store',...CORS}});
      }
    }

    if (url.pathname === '/proxy') return proxy(request, url, backend);
    if (url.pathname === '/img') return image(request, url, backend);
    // Short links for TVs (type in the "Downloader" app): /tv or /apk → Android app
    if (/^\/intprototv\/+$/i.test(url.pathname)) return Response.redirect(url.origin + '/intprototv', 301); // admin sign-in, without the trailing slash
    if (url.pathname === '/tv' || url.pathname === '/apk') return Response.redirect(url.origin + '/apk/INTPROTO-TV.apk', 302);
    // Public landing pages served by the single-page app (clean URLs, no .html)
    if (url.pathname === '/offers' || url.pathname === '/app' || url.pathname === '/freetrial' || url.pathname === '/resellers' || url.pathname === '/profile' || /^\/support\/?$/i.test(url.pathname) || /^\/rsl\/?$/i.test(url.pathname) || /^\/intprototv$/i.test(url.pathname)) {
      const r = await env.ASSETS.fetch(new Request(url.origin + '/index.html', { method: 'GET', headers: request.headers }));
      if(url.pathname==='/offers' && r.ok){
        const title='IPTV subscription offers and free trials | INTPROTO-TV';
        const description='Request IPTV pricing, device guidance or a free trial. Choose email or WhatsApp to receive subscription offers.';
        const page=(await r.text()).replace('<title>INTPROTO-TV</title>',`<title>${title}</title>
          <link rel="canonical" href="https://intproto-tv.store/offers">
          <meta property="og:title" content="${title}">
          <meta property="og:description" content="${description}">
          <meta property="og:image" content="https://intproto-tv.store/logo.png">
          <meta property="og:url" content="https://intproto-tv.store/offers">`).replace(/<meta name="description"[^>]*>/,`<meta name="description" content="${description}">`);
        return serveAsset(request,new Response(page,{headers:{'content-type':'text/html; charset=utf-8'}}));
      }
      return serveAsset(request, r);
    }

    return serveAsset(request, await env.ASSETS.fetch(request));
  },
  // Runs once a day (see wrangler.toml): low-credit alerts + expiry reminder emails.
  async scheduled(event, env, ctx) {
    const backend = createBackend({ ledger: env.CAMPAIGNS.getByName('owner'), store: kvStore(env.DB), fetchFn: (u, i) => fetch(u, i), cacheMs: 30000, mode: 'server' });
    // '0 2 * * *' = the daily job; the 15-minute one = shift reminders for the team
    // On first deployment, use the next existing tick if today's 09:00 run was missed.
    if(event.cron==='0 2 * * *'||event.cron==='*/5 * * * *')ctx.waitUntil(scheduledResearch(event,env,backend));
    ctx.waitUntil(event.cron === '0 2 * * *' ? backend.daily() : event.cron === '*/5 * * * *' ? backend.ownerAlerts() : backend.tick());
  },
};

async function proxy(request, url, backend) {
  const s = await backend.getSettings();
  const t = url.searchParams.get('t');
  const target = url.searchParams.get('u');
  if (!target || !(await verifyProxyToken(s.security.proxySecret, t))) return new Response('Forbidden', { status: 403, headers: CORS });
  let tu;
  try { tu = new URL(target); } catch { return new Response('Bad URL', { status: 400, headers: CORS }); }
  if (!/^https?:$/.test(tu.protocol)) return new Response('Bad URL', { status: 400, headers: CORS });
  if (!publicHost(tu.hostname)) return new Response('Bad URL', { status: 400, headers: CORS });

  const headers = new Headers({ 'User-Agent': s.player.userAgent || 'IPTVSmartersPro' });
  const range = request.headers.get('range');
  if (range) headers.set('range', range);

  let res, next = tu;
  for (let hop = 0; hop < 4; hop++) {
    try { res = await fetch(next.toString(), { headers, redirect: 'manual' }); }
    catch (e) { return new Response('Upstream error', { status: 502, headers: CORS }); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      let dest; try { dest = new URL(res.headers.get('location'), next); } catch { return new Response('Bad redirect', { status: 400, headers: CORS }); }
      if (!/^https?:$/.test(dest.protocol) || !publicHost(dest.hostname)) return new Response('Bad redirect', { status: 400, headers: CORS });
      next = dest; continue;
    }
    break;
  }
  // If the hop budget is exhausted while the upstream still wants to redirect, fail cleanly instead of streaming a redirect body.
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) return new Response('Too many redirects', { status: 502, headers: CORS });

  const ct = res.headers.get('content-type') || '';
  const finalPath = new URL(res.url || tu.toString()).pathname;
  if (res.ok && (/mpegurl/i.test(ct) || /\.m3u8?$/i.test(finalPath))) {
    const text = await res.text();
    const wrap = (abs) => `/proxy?u=${encodeURIComponent(abs)}&t=${encodeURIComponent(t)}`;
    return new Response(rewriteM3U8(text, res.url || tu.toString(), wrap), {
      headers: { 'content-type': 'application/vnd.apple.mpegurl', 'cache-control': 'no-store', ...CORS },
    });
  }
  const out = new Headers(CORS);
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(res.body, { status: res.status, headers: out });
}

// Channel logos & posters: many are on http:// (blocked in secure pages). Load them here and cache for a week.
async function image(request, url, backend) {
  const target = url.searchParams.get('u') || '';
  let initial;
  try { initial = new URL(target); } catch { return new Response('bad url', { status: 400 }); }
  if (!/^https?:$/.test(initial.protocol) || initial.username || initial.password || !publicHost(initial.hostname)) {
    return new Response('bad url', { status: 400 });
  }
  const s = await backend.getSettings();
  if (!(await verifyProxyToken(s.security.proxySecret, url.searchParams.get('t')))) return new Response('Forbidden', { status: 403 });
  const cache = caches.default;
  const key = new Request('https://img-cache.local/' + encodeURIComponent(initial.href));
  let res = await cache.match(key);
  if (res) return res;
  let next = initial, up;
  for (let hop = 0; hop <= 4; hop++) {
    try {
      up = await fetch(next.href, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        redirect: 'manual',
        cf: { cacheTtl: 604800, cacheEverything: true },
      });
    } catch { return new Response('', { status: 502 }); }
    const location = up.headers.get('location');
    if (up.status >= 300 && up.status < 400 && location) {
      if (hop === 4) return new Response('too many redirects', { status: 502 });
      let dest;
      try { dest = new URL(location, next); } catch { return new Response('bad redirect', { status: 400 }); }
      if (!/^https?:$/.test(dest.protocol) || dest.username || dest.password || !publicHost(dest.hostname)) {
        return new Response('bad redirect', { status: 400 });
      }
      next = dest;
      continue;
    }
    break;
  }
  const ct = up.headers.get('content-type') || '';
  if (!up.ok || !/^image\//.test(ct)) return new Response('', { status: 404, headers: { 'x-upstream-status': String(up.status) } });
  res = new Response(up.body, { headers: { 'content-type': ct, 'cache-control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*' } });
  await cache.put(key, res.clone());
  return res;
}

import { DurableObject } from 'cloudflare:workers';

// One serialized ledger for the owner. A provider timeout leaves a held claim
// for reconciliation, never an automatic resend of a possibly delivered email.
export class CampaignLedger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS sends (id TEXT PRIMARY KEY, kind TEXT, model INTEGER, sent INTEGER, day TEXT)");
  }
  sync(day, pending) {
    this.sql.exec('CREATE TABLE IF NOT EXISTS done (day TEXT PRIMARY KEY, stamp INTEGER)');
    if (pending) this.sql.exec('DELETE FROM done WHERE day=?',day);
    else this.sql.exec('INSERT OR REPLACE INTO done SELECT day,MAX(sent) FROM sends WHERE day=? AND sent IS NOT NULL GROUP BY day',day);
    return Object.fromEntries([...this.sql.exec('SELECT day,stamp FROM done')].map(r=>[r.day,r.stamp]));
  }
  status(day) {
    const sent = {}, held = {};
    for (const row of this.sql.exec("SELECT id,sent FROM sends WHERE sent IS NULL OR sent>=?",Date.now()-86400000)) {
      if (row.sent) sent[row.id] = row.sent;
      else held[row.id] = true;
    }
    return {sent, held};
  }
  claim(id, kind, day) {
    if ([...this.sql.exec("SELECT id FROM sends WHERE id=?", id)].length) return 0;
    const model = kind === 'renew' ? this.sql.exec("SELECT COUNT(*)%4+1 AS n FROM sends WHERE kind='renew'").one().n : 1;
    this.sql.exec("INSERT INTO sends VALUES (?,?,?,NULL,?)", id, kind, model, day);
    return model;
  }
  finish(id, accepted) {
    if (accepted) this.sql.exec("UPDATE sends SET sent=? WHERE id=?", Date.now(), id);
    else this.sql.exec("DELETE FROM sends WHERE id=? AND sent IS NULL", id);
  }
}

import {initialPromotions,bangkok} from '../public/promotion-resellers.js';
import {filterProspects,customerOffers,captureInterest,operate,installPanelOffers,stageReviews,addContacts,finishEmail,unsubscribeCredit} from './promotions.js';
import {discover,translate,supportsSearch,directoryDiscovery} from './research.js';

// All reads and writes for one directory are synchronous SQL transactions.
// Split serialized data into bounded chunks to stay below SQLite's row limit.
export class PromotionDirectory extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.sql=ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS directory (part INTEGER PRIMARY KEY, data TEXT NOT NULL)');
  }
  read(){
    const chunks=[...this.sql.exec('SELECT data FROM directory ORDER BY part')];
    return chunks.length?JSON.parse(chunks.map(x=>x.data).join('')):initialPromotions();
  }
  save(d){
    const text=JSON.stringify(d);
    this.ctx.storage.transactionSync(()=>{
      this.sql.exec('DELETE FROM directory');
      for(let i=0;i<text.length;){
        let end=Math.min(text.length,i+250000);
        if(/[\uD800-\uDBFF]/.test(text[end-1]))end--;
        this.sql.exec('INSERT INTO directory VALUES (?,?)',i,text.slice(i,end));
        i=end;
      }
    });
  }
  capture(input, rateKey){
    if(rateKey){
      const time=Date.now();
      this.sql.exec('CREATE TABLE IF NOT EXISTS signup_limits (key TEXT PRIMARY KEY, since INTEGER, count INTEGER)');
      this.sql.exec('DELETE FROM signup_limits WHERE since < ?',time-3600000);
      this.sql.exec('INSERT INTO signup_limits VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET count=count+1',rateKey,time);
      if([...this.sql.exec('SELECT count FROM signup_limits WHERE key=?',rateKey)][0].count>5)return 'limited';
    }
    const d=this.read();
    customerOffers(d);
    if(captureInterest(d,input)) this.save(d);
  }
  async execute(user,body,catalog){
    if(catalog?.customer){
      if(!user.owner || ['schedule','verify','dismiss'].includes(body.action))return {error:'Permission denied'};
      const d=this.read(),before=d.revision;
      customerOffers(d);
      let result;
      try{result=operate(d,user,body)}catch(e){return {error:e.message}}
      if(body.action==='read' && catalog.candidates) result.prospects=filterProspects(d,catalog.candidates);
      if(before!==d.revision)this.save(d);
      return result;
    }
    if(user.owner && body.action==='read' && !this.read().reviewSeed) {
      const rows=await this.env.DB.get('pr:review-v1','json').catch(()=>null);
      const state=this.read();
      if(Array.isArray(rows) && !state.reviewSeed){
        stageReviews(state,rows);
        state.reviewSeed=true;
        state.revision++;
        this.save(state);
      }
    }
    const d=this.read(),before=d.revision;
    if(user.owner && body.action==="read" && catalog) installPanelOffers(d,catalog.packages,catalog.currency);
    let result;
    try{result=operate(d,user,body)}catch(e){return {error:e.message}}
    if(before!==d.revision)this.save(d);
    return result;
  }
  mailResult(key,receipt,accepted){
    const d=this.read();finishEmail(d,key,receipt,accepted);this.save(d);
  }
  unsubscribe(token){
    const d=this.read();if(unsubscribeCredit(d,token))this.save(d);
  }
  snapshot(){return this.read()}
  restore(data){
    const live=this.read();
    if(!['templates','history','leads','runs'].every(k=>Array.isArray(data[k])))throw Error('Invalid reseller backup');
    // Suppression survives restoring older snapshots. Require fresh opt-in and approval.
    const removed=[...live.leads,...data.leads].filter(c=>c.status==='Removed');
    const blocked=new Set(removed.flatMap(c=>c.aliases||[]));
    const next=initialPromotions();
    next.emailReceipts={...data.emailReceipts,...live.emailReceipts};
    const optedOut=new Set(live.leads.filter(c=>c.emailOut).map(c=>c.email));
    next.leads=[...new Map(removed.map(c=>[c.id,c])).values()];
    for(const c of data.leads){
      if(c.status==='Removed'||[c.email,c.phone,c.whatsapp,...(c.aliases||[])].some(n=>blocked.has(n)))continue;
      addContacts(next,[c],'restore');
      Object.assign(next.leads.at(-1),{...c,open:null,consent:'Unknown',emailAt:null,emailOut:c.emailOut||optedOut.has(c.email)});
    }
    const ids=new Set(next.leads.filter(c=>c.status!=='Removed').map(c=>c.id));
    next.history=data.history.filter(h=>ids.has(h.lead));
    next.templates=data.templates.map(t=>({...t,approved:false,enabled:false}));
    next.reviews=live.reviews||data.reviews||[];
    next.reviewSeed=live.reviewSeed;
    next.panelOffersV1=data.panelOffersV1;
    next.customerOffers=live.customerOffers||data.customerOffers;
    next.revision=live.revision+1;next.runs=live.runs;next.research=live.research;
    this.save(next);
  }
  begin(day,scheduled=false){
    const d=this.read();
    if(!d.research||d.runs.some(r=>r.day===day&&((r.version===4&&(scheduled||r.status==='Completed'))||(r.status==='Running'&&Date.now()-r.at<300000))))return false;
    d.runs.unshift({day,version:4,at:Date.now(),status:'Running',added:0});
    d.runs=d.runs.slice(0,90);this.save(d);return true;
  }
  complete(day,rows,error,details){
    const d=this.read(),run=d.runs.find(r=>r.day===day);
    if(!run||run.status!=='Running')return;
    if(!d.research)error='Paused';
    const prior=d.runs.filter(x=>x!==run && x.day===day).reduce((n,x)=>n+(x.staged||x.added||0),0);
    if(!error&&d.research)run.staged=stageReviews(d,rows,Math.max(0,40-prior));
    Object.assign(run,details);run.status=error||'Completed';run.verified=rows.length;d.revision++;this.save(d);
    return run;
  }
}

export async function scheduledResearch(event,env,backend){
  const at=event.scheduledTime||Date.now();
  const hour=(new Date(at).getUTCHours()+7)%24;
  if(event.cron!=='0 2 * * *'){
    const last=await env.DB.get('pr:last-directory-run','json');
    if(hour<9 || (last?.day===bangkok(at) && last.version===4))return;
  }
  await research(env.PROMOTIONS.getByName('owner'),backend.getSettings,env.DB,true,env.AI);
}

async function research(directory,settings,kv,scheduled=false,binding){
  const day=bangkok();
  if(!await directory.begin(day,scheduled))return {skipped:true};
  let rows=[],error='',details={};
  try{
    const ai=(await settings()).ai;
    if(supportsSearch(ai)){
      try{rows=await discover(ai,day);details.source='OpenAI web search'}
      catch{details.fallback=true}
    }
    if(!details.source){
      const {rows:verified,...status}=await directoryDiscovery(binding,day);
      rows=verified;Object.assign(details,status);
    }
  }catch(e){error=/^PeeringDB/.test(e.message)?e.message:'Research unavailable or invalid response'}
  const run=await directory.complete(day,rows,error,details);
  if(run)await kv.put('pr:last-directory-run',JSON.stringify({...run,scheduled}));
  console.log('Promotion Resellers',run?.status,run?.staged);
  return {run};
}
