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

// HTML must never be pinned at the Cloudflare edge; versioned assets (?v=N) live forever.
function serveAsset(request, response) {
  const type = response.headers.get('content-type') || '';
  const u = new URL(request.url);
  const h = new Headers(response.headers);
  if (type.includes('text/html')) {
    h.set('cache-control', 'no-store');
    h.delete('expires');
    h.delete('last-modified');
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
    const backend = createBackend({ ledger: env.CAMPAIGNS.getByName('owner'), store: kvStore(env.DB), fetchFn: (u, i) => fetch(u, i), cacheMs: 30000, mode: 'server' });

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
      if (url.pathname === '/api/trial' || url.pathname.startsWith('/api/support/')) body.ip = request.headers.get('cf-connecting-ip') || '';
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
    if (url.pathname === '/app' || url.pathname === '/freetrial' || url.pathname === '/resellers' || url.pathname === '/profile' || /^\/support\/?$/i.test(url.pathname) || /^\/rsl\/?$/i.test(url.pathname) || /^\/intprototv$/i.test(url.pathname)) {
      const r = await env.ASSETS.fetch(new Request(url.origin + '/index.html', { method: 'GET', headers: request.headers }));
      return serveAsset(request, r);
    }

    return serveAsset(request, await env.ASSETS.fetch(request));
  },
  // Runs once a day (see wrangler.toml): low-credit alerts + expiry reminder emails.
  async scheduled(event, env, ctx) {
    const backend = createBackend({ ledger: env.CAMPAIGNS.getByName('owner'), store: kvStore(env.DB), fetchFn: (u, i) => fetch(u, i), cacheMs: 30000, mode: 'server' });
    // '0 2 * * *' = the daily job; the 15-minute one = shift reminders for the team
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
    for (const row of this.sql.exec("SELECT id,sent FROM sends")) (row.sent ? sent : held)[row.id] = true;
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
