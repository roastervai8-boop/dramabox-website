// language: JavaScript (ESM, Netlify Functions v2, Node >= 18), file: netlify/functions/api.mjs
// Same-origin API proxy for the DramaBox web clone — web-standard port of server.js routeApi().
// *dramaboxbox.com sends no Access-Control-Allow-Origin on /v1/*, so the browser never calls it
//  directly; every front-end /api/* request lands here (see netlify.toml redirect).*
import { createHash, randomUUID } from 'node:crypto';
import CATALOG_BUNDLED from './catalog-data.mjs';

const UPSTREAM = 'https://dramaboxbox.com';
const DEVICE_ID = process.env.DEVICE_ID || 'h5-ec60ff55-a624-45e3-8d90-cdf67d88df0b';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "script-src-attr 'none'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://dramaboxbox.com https://*.dramaboxbox.com",
  "media-src 'self' blob: https://*.b-cdn.net",
  "connect-src 'self' https://*.b-cdn.net",
  "font-src 'self'",
  "frame-src 'none'",
  "child-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=(), payment=(), usb=()',
};

function json(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
    },
  });
}

/* ------------------------------------------------------------------ upstream */

async function upstream(pathname, opts = {}) {
  const headers = {
    'X-Device-Id': DEVICE_ID,
    Origin: UPSTREAM,
    Referer: UPSTREAM + '/',
    Accept: 'application/json',
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth) headers.Authorization = 'Bearer ' + opts.auth;
  if (opts.idempotency) headers['Idempotency-Key'] = opts.idempotency;

  let res;
  try {
    res = await fetch(UPSTREAM + pathname, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    return { status: 502, data: { error: 'upstream_unreachable', detail: String((err && err.message) || err) } };
  }
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); }
  catch { data = { error: 'upstream_bad_response', raw: text.slice(0, 300) }; }
  return { status: res.status, data };
}

/* ------------------------------------------------------------------ catalog */

let catalog = CATALOG_BUNDLED;

async function fetchCatalogLive() {
  const all = [];
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const r = await upstream(`/v1/dramas?limit=50&offset=${offset}`);
    if (r.status !== 200 || !r.data || !Array.isArray(r.data.items)) {
      throw new Error('catalog fetch failed: HTTP ' + r.status);
    }
    total = Number(r.data.total) || r.data.items.length;
    all.push(...r.data.items);
    if (!r.data.items.length) break;
    offset += 50;
    if (offset > 10000) break;
  }
  const map = new Map(all.map((d) => [d.id, d]));
  catalog = { fetched_at: Date.now(), total: map.size, items: [...map.values()] };
  return catalog;
}

/* ------------------------------------------------------------------ helpers */

function readBody(req, limit = 64 * 1024) {
  return req.text().then((text) => {
    if (text.length > limit) throw new Error('body_too_large');
    if (!text) return undefined;
    try { return JSON.parse(text); }
    catch { throw new Error('invalid_json'); }
  });
}

function bearer(req) {
  const h = req.headers.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : undefined;
}

function tokenKey(req) {
  const t = bearer(req);
  if (!t) return 'guest';
  return createHash('sha1').update(t).digest('hex').slice(0, 12);
}

/* ------------------------------------------------------------------ caches */

const detailCache = new Map(); // key -> { t, status, data } (per warm instance)
const DETAIL_TTL = 12000;
function dropDetailCache(req) {
  const suffix = '|' + tokenKey(req);
  for (const k of [...detailCache.keys()]) if (k.endsWith(suffix)) detailCache.delete(k);
}
const plansCache = { t: 0, data: null };
const packsCache = { t: 0, data: null };
const WEB_CACHE_TTL = 10 * 60 * 1000;

/* ------------------------------------------------------------------ route */

// Functions v2 native route. netlify.toml also rewrites /api/* here, so either routing layer works.
export const config = { path: ['/api/*'] };

export default async function handler(req) {
  const url = new URL(req.url);
  let p = url.pathname;
  // Direct invocation can arrive as /.netlify/functions/api/<rest>; normalize to /api/<rest>.
  const fnPrefix = '/.netlify/functions/api';
  if (p === fnPrefix) p = '/api';
  else if (p.startsWith(fnPrefix + '/')) p = '/api/' + p.slice(fnPrefix.length + 1);
  if (p !== '/api' && !p.startsWith('/api/')) p = '/api' + (p.startsWith('/') ? p : '/' + p);
  const m = req.method;

  try {
    if (p === '/api/health' && m === 'GET') {
      return json(200, {
        ok: true,
        upstream: UPSTREAM,
        catalog: catalog ? catalog.items.length : 0,
        catalog_at: catalog ? catalog.fetched_at : 0,
      });
    }

    if (p === '/api/catalog' && m === 'GET') {
      if (url.searchParams.get('refresh') === '1') {
        try { await fetchCatalogLive(); } catch {}
      }
      return json(200, catalog);
    }

    if (p === '/api/search' && m === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      if (!q) return json(200, { q, total: 0, items: [] });
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '60', 10) || 60, 1), 200);
      const terms = q.split(/\s+/).filter(Boolean);
      const scored = [];
      for (const d of catalog.items) {
        const title = String(d.title || '').toLowerCase();
        const syn = String(d.synopsis || '').toLowerCase();
        const tags = (d.tags || []).map((x) => String(x).toLowerCase());
        const hay = title + ' ' + syn + ' ' + tags.join(' ');
        if (!terms.every((t) => hay.includes(t))) continue;
        let score = Math.log10(1 + (d.play_count || 0));
        if (title === q) score += 100;
        else if (title.startsWith(q)) score += 50;
        else if (title.includes(q)) score += 30;
        for (const t of terms) {
          if (title.includes(t)) score += 10;
          if (tags.includes(t)) score += 15;
          if (syn.includes(t)) score += 2;
        }
        scored.push({ d, score });
      }
      scored.sort((a, b) => b.score - a.score);
      return json(200, { q, total: scored.length, items: scored.slice(0, limit).map((s) => s.d) });
    }

    const dm = /^\/api\/drama\/(\d+)$/.exec(p);
    if (dm && m === 'GET') {
      const id = Number(dm[1]);
      const key = id + '|' + tokenKey(req);
      const fresh = url.searchParams.get('fresh') === '1';
      const hit = detailCache.get(key);
      if (!fresh && hit && Date.now() - hit.t < DETAIL_TTL) return json(hit.status, hit.data);
      const r = await upstream(`/v1/dramas/${id}/play`, { auth: bearer(req) });
      if (r.status === 200) {
        detailCache.set(key, { t: Date.now(), status: r.status, data: r.data });
        if (detailCache.size > 400) detailCache.delete(detailCache.keys().next().value);
      }
      return json(r.status, r.data);
    }

    if (p === '/api/playback' && m === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { return json(400, { error: e.message }); }
      const drama_id = Number(body && body.drama_id);
      const episode_id = Number(body && body.episode_id);
      if (!Number.isFinite(drama_id) || !Number.isFinite(episode_id)) {
        return json(400, { error: 'drama_id and episode_id required' });
      }
      const lang = typeof body.lang === 'string' && body.lang ? body.lang.slice(0, 12) : 'en';
      const r = await upstream('/v1/playback', {
        method: 'POST', body: { drama_id, episode_id, lang }, auth: bearer(req),
      });
      return json(r.status, r.data);
    }

    if (p === '/api/unlock' && m === 'POST') {
      const auth = bearer(req);
      if (!auth) return json(401, { error: 'unauthorized', detail: 'Sign in to unlock episodes.' });
      let body;
      try { body = await readBody(req); } catch (e) { return json(400, { error: e.message }); }
      const episode_id = Number(body && body.episode_id);
      if (!Number.isFinite(episode_id)) return json(400, { error: 'episode_id required' });
      const idem = String(req.headers.get('idempotency-key') || randomUUID());
      const r = await upstream('/v1/unlock', {
        method: 'POST', body: { episode_id }, auth, idempotency: idem,
      });
      if (r.status === 200) dropDetailCache(req);
      return json(r.status, r.data);
    }

    if (p === '/api/unlock/ad' && m === 'POST') {
      const auth = bearer(req);
      if (!auth) return json(401, { error: 'unauthorized', detail: 'Sign in to unlock episodes.' });
      let body;
      try { body = await readBody(req); } catch (e) { return json(400, { error: e.message }); }
      const episode_id = Number(body && body.episode_id);
      if (!Number.isFinite(episode_id)) return json(400, { error: 'episode_id required' });
      const payload = { episode_id };
      if (Number.isFinite(Number(body.drama_id))) payload.drama_id = Number(body.drama_id);
      const r = await upstream('/v1/unlock/ad', { method: 'POST', body: payload, auth });
      if (r.status === 200) dropDetailCache(req);
      return json(r.status, r.data);
    }

    if (p === '/api/auth/code' && m === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { return json(400, { error: e.message }); }
      const email = String((body && body.email) || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return json(400, { error: 'invalid_email', detail: 'Enter a valid email address.' });
      }
      const r = await upstream('/v1/auth/email/code', { method: 'POST', body: { email, purpose: 'login' } });
      return json(r.status, r.data);
    }

    if (p === '/api/auth/authenticate' && m === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { return json(400, { error: e.message }); }
      const email = String((body && body.email) || '').trim();
      const code = String((body && body.code) || '').trim();
      if (!email || !code) return json(400, { error: 'email and code required' });
      const r = await upstream('/v1/auth/email/authenticate', { method: 'POST', body: { email, code } });
      return json(r.status, r.data);
    }

    if (p === '/api/me' && m === 'GET') {
      const auth = bearer(req);
      if (!auth) return json(401, { error: 'unauthorized' });
      const r = await upstream('/v1/me', { auth });
      return json(r.status, r.data);
    }

    if ((p === '/api/plans' || p === '/api/packs') && m === 'GET') {
      const c = p === '/api/plans' ? plansCache : packsCache;
      if (c.data && Date.now() - c.t < WEB_CACHE_TTL) return json(200, c.data);
      const r = await upstream(p === '/api/plans' ? '/v1/plans?surface=web' : '/v1/coins/packs?surface=web');
      if (r.status === 200) { c.t = Date.now(); c.data = r.data; }
      return json(r.status, r.data);
    }

    const tm = /^\/api\/track\/(start|progress|complete)$/.exec(p);
    if (tm && m === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { return json(400, { error: e.message }); }
      const episode_id = Number(body && body.episode_id);
      if (!Number.isFinite(episode_id)) return json(400, { error: 'episode_id required' });
      const r = await upstream(`/v1/playback/${tm[1]}`, {
        method: 'POST',
        body: { episode_id, position_seconds: Math.max(0, Math.floor(Number(body.position_seconds) || 0)) },
        auth: bearer(req),
      });
      return json(r.status, r.data);
    }

    return json(404, { error: 'not_found' });
  } catch (e) {
    return json(500, { error: 'internal_error', detail: String((e && e.message) || e) });
  }
}
