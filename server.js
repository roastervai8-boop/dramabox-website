// language: JavaScript (Node >= 20, built-ins only), file: server.js, target: local Windows/macOS/Linux
// DramaBox web clone — static host + same-origin proxy for the public DramaBoxBox API.
// *dramaboxbox.com sends no Access-Control-Allow-Origin on /v1/* responses, so the browser
//  must never call it directly; every API call in the front-end goes through this proxy.*
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const CATALOG_FILE = path.join(DATA_DIR, 'catalog.json');
const DEVICE_FILE = path.join(DATA_DIR, 'device-id.txt');
const UPSTREAM = 'https://dramaboxbox.com';
const BASE_PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const OPEN_BROWSER = process.argv.includes('--open');

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ------------------------------------------------------------------ device id */

function loadDeviceId() {
  try {
    const v = fs.readFileSync(DEVICE_FILE, 'utf8').trim();
    if (v) return v;
  } catch {}
  const v = 'h5-' + crypto.randomUUID();
  try { fs.writeFileSync(DEVICE_FILE, v); } catch {}
  return v;
}
const DEVICE_ID = loadDeviceId();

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

let catalog = null;
let refreshing = null;

function loadCatalogFromDisk() {
  try {
    const raw = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
    if (raw && Array.isArray(raw.items) && raw.items.length) catalog = raw;
  } catch {}
}

async function doRefreshCatalog() {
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
  const fresh = { fetched_at: Date.now(), total: map.size, items: [...map.values()] };
  catalog = fresh;
  await fsp.writeFile(CATALOG_FILE, JSON.stringify(fresh));
  console.log(`[catalog] ${fresh.total} dramas @ ${new Date().toISOString()}`);
  return fresh;
}

function refreshCatalog() {
  if (refreshing) return refreshing;
  refreshing = doRefreshCatalog().finally(() => { refreshing = null; });
  return refreshing;
}

async function ensureCatalog() {
  if (catalog) return catalog;
  loadCatalogFromDisk();
  if (catalog) return catalog;
  return refreshCatalog();
}

/* ------------------------------------------------------------------ misc helpers */

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('body_too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve(undefined);
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('invalid_json')); }
    });
    req.on('error', reject);
  });
}

function bearer(req) {
  const h = req.headers['authorization'] || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : undefined;
}

function tokenKey(req) {
  const t = bearer(req);
  if (!t) return 'guest';
  return crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
}

/* ------------------------------------------------------------------ caches */

const detailCache = new Map(); // key -> { t, status, data }
const DETAIL_TTL = 12000;
function dropDetailCache(req) {
  const suffix = '|' + tokenKey(req);
  for (const k of [...detailCache.keys()]) if (k.endsWith(suffix)) detailCache.delete(k);
}
const plansCache = { t: 0, data: null };
const packsCache = { t: 0, data: null };
const WEB_CACHE_TTL = 10 * 60 * 1000;

/* ------------------------------------------------------------------ API routes */

async function routeApi(req, res, url) {
  const p = url.pathname;
  const m = req.method;

  if (p === '/api/health' && m === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      upstream: UPSTREAM,
      catalog: catalog ? catalog.items.length : 0,
      catalog_at: catalog ? catalog.fetched_at : 0,
    });
  }

  if (p === '/api/catalog' && m === 'GET') {
    if (url.searchParams.get('refresh') === '1') {
      try { await refreshCatalog(); } catch (e) { if (!catalog) return sendJson(res, 502, { error: 'catalog_unavailable', detail: e.message }); }
    }
    try {
      const c = await ensureCatalog();
      return sendJson(res, 200, c);
    } catch (e) {
      return sendJson(res, 502, { error: 'catalog_unavailable', detail: e.message });
    }
  }

  if (p === '/api/search' && m === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    if (!q) return sendJson(res, 200, { q, total: 0, items: [] });
    let c;
    try { c = await ensureCatalog(); } catch (e) { return sendJson(res, 502, { error: 'catalog_unavailable' }); }
    const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '60', 10) || 60, 1), 200);
    const terms = q.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const d of c.items) {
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
    return sendJson(res, 200, { q, total: scored.length, items: scored.slice(0, limit).map((s) => s.d) });
  }

  const dm = /^\/api\/drama\/(\d+)$/.exec(p);
  if (dm && m === 'GET') {
    const id = Number(dm[1]);
    const key = id + '|' + tokenKey(req);
    const fresh = url.searchParams.get('fresh') === '1';
    const hit = detailCache.get(key);
    if (!fresh && hit && Date.now() - hit.t < DETAIL_TTL) return sendJson(res, hit.status, hit.data);
    const r = await upstream(`/v1/dramas/${id}/play`, { auth: bearer(req) });
    if (r.status === 200) {
      detailCache.set(key, { t: Date.now(), status: r.status, data: r.data });
      if (detailCache.size > 400) detailCache.delete(detailCache.keys().next().value);
    }
    return sendJson(res, r.status, r.data);
  }

  if (p === '/api/playback' && m === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const drama_id = Number(body && body.drama_id);
    const episode_id = Number(body && body.episode_id);
    if (!Number.isFinite(drama_id) || !Number.isFinite(episode_id)) {
      return sendJson(res, 400, { error: 'drama_id and episode_id required' });
    }
    const lang = typeof body.lang === 'string' && body.lang ? body.lang.slice(0, 12) : 'en';
    const r = await upstream('/v1/playback', {
      method: 'POST', body: { drama_id, episode_id, lang }, auth: bearer(req),
    });
    return sendJson(res, r.status, r.data);
  }

  if (p === '/api/unlock' && m === 'POST') {
    const auth = bearer(req);
    if (!auth) return sendJson(res, 401, { error: 'unauthorized', detail: 'Sign in to unlock episodes.' });
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const episode_id = Number(body && body.episode_id);
    if (!Number.isFinite(episode_id)) return sendJson(res, 400, { error: 'episode_id required' });
    const idem = String(req.headers['idempotency-key'] || crypto.randomUUID());
    const r = await upstream('/v1/unlock', {
      method: 'POST', body: { episode_id }, auth, idempotency: idem,
    });
    if (r.status === 200) dropDetailCache(req);
    return sendJson(res, r.status, r.data);
  }

  if (p === '/api/unlock/ad' && m === 'POST') {
    const auth = bearer(req);
    if (!auth) return sendJson(res, 401, { error: 'unauthorized', detail: 'Sign in to unlock episodes.' });
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const episode_id = Number(body && body.episode_id);
    if (!Number.isFinite(episode_id)) return sendJson(res, 400, { error: 'episode_id required' });
    const payload = { episode_id };
    if (Number.isFinite(Number(body.drama_id))) payload.drama_id = Number(body.drama_id);
    const r = await upstream('/v1/unlock/ad', { method: 'POST', body: payload, auth });
    if (r.status === 200) dropDetailCache(req);
    return sendJson(res, r.status, r.data);
  }

  if (p === '/api/auth/code' && m === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const email = String((body && body.email) || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { error: 'invalid_email', detail: 'Enter a valid email address.' });
    }
    const r = await upstream('/v1/auth/email/code', { method: 'POST', body: { email, purpose: 'login' } });
    return sendJson(res, r.status, r.data);
  }

  if (p === '/api/auth/authenticate' && m === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const email = String((body && body.email) || '').trim();
    const code = String((body && body.code) || '').trim();
    if (!email || !code) return sendJson(res, 400, { error: 'email and code required' });
    const r = await upstream('/v1/auth/email/authenticate', { method: 'POST', body: { email, code } });
    return sendJson(res, r.status, r.data);
  }

  if (p === '/api/me' && m === 'GET') {
    const auth = bearer(req);
    if (!auth) return sendJson(res, 401, { error: 'unauthorized' });
    const r = await upstream('/v1/me', { auth });
    return sendJson(res, r.status, r.data);
  }

  if ((p === '/api/plans' || p === '/api/packs') && m === 'GET') {
    const c = p === '/api/plans' ? plansCache : packsCache;
    if (c.data && Date.now() - c.t < WEB_CACHE_TTL) return sendJson(res, 200, c.data);
    const r = await upstream(p === '/api/plans' ? '/v1/plans?surface=web' : '/v1/coins/packs?surface=web');
    if (r.status === 200) { c.t = Date.now(); c.data = r.data; }
    return sendJson(res, r.status, r.data);
  }

  const tm = /^\/api\/track\/(start|progress|complete)$/.exec(p);
  if (tm && m === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const episode_id = Number(body && body.episode_id);
    if (!Number.isFinite(episode_id)) return sendJson(res, 400, { error: 'episode_id required' });
    const r = await upstream(`/v1/playback/${tm[1]}`, {
      method: 'POST',
      body: { episode_id, position_seconds: Math.max(0, Math.floor(Number(body.position_seconds) || 0)) },
      auth: bearer(req),
    });
    return sendJson(res, r.status, r.data);
  }

  return sendJson(res, 404, { error: 'not_found' });
}

/* ------------------------------------------------------------------ static */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.vtt': 'text/vtt; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

async function serveStatic(req, res, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return sendText(res, 400, 'Bad request'); }
  if (decoded === '/') decoded = '/index.html';

  const filePath = path.normalize(path.join(PUBLIC_DIR, decoded));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    return sendText(res, 403, 'Forbidden');
  }

  let stat = null;
  try { stat = await fsp.stat(filePath); } catch {}
  if (!stat || stat.isDirectory()) {
    // SPA fallback for extension-less paths (routing is hash-based, but keep deep links working)
    if (!path.extname(decoded)) {
      const indexPath = path.join(PUBLIC_DIR, 'index.html');
      try { stat = await fsp.stat(indexPath); } catch { return sendText(res, 404, 'Not found'); }
      return streamFile(req, res, indexPath, stat, '.html');
    }
    return sendText(res, 404, 'Not found');
  }
  return streamFile(req, res, filePath, stat, path.extname(filePath).toLowerCase());
}

function streamFile(req, res, filePath, stat, ext) {
  const isVendor = filePath.includes(path.sep + 'vendor' + path.sep);
  const cache = ext === '.html' ? 'no-cache' : isVendor ? 'public, max-age=86400' : 'no-cache';
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': cache,
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => { try { res.destroy(); } catch {} });
  stream.pipe(res);
}

/* ------------------------------------------------------------------ no-ads enforcement (CSP) */

// Structural ad block: the browser itself refuses anything that is not first-party code,
// the API's image host, or the video CDN. No third-party script, iframe, object or
// ad-network request can load, even if something upstream tried to inject it.
// If the upstream video CDN ever changes host, add it here (one string) and restart.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",                 // only this site's JS — no inline, no eval, no 3rd-party scripts
  "script-src-attr 'none'",            // no inline event handlers (onclick=... etc.)
  "worker-src 'self' blob:",           // hls.js demuxer worker (blob)
  "style-src 'self' 'unsafe-inline'",  // stylesheet + template style="..." attributes
  "img-src 'self' data: https://dramaboxbox.com https://*.dramaboxbox.com",
  "media-src 'self' blob: https://*.b-cdn.net",       // HLS video (MSE blob + video CDN)
  "connect-src 'self' https://*.b-cdn.net",           // local API + HLS manifests/segments
  "font-src 'self'",
  "frame-src 'none'",                  // no iframes at all
  "child-src 'none'",
  "object-src 'none'",                 // no plugins/embeds
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

function setSecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=(), usb=()');
}

/* ------------------------------------------------------------------ server */

const server = http.createServer(async (req, res) => {
  try {
    setSecurityHeaders(res);
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await routeApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method not allowed');
    return await serveStatic(req, res, url.pathname);
  } catch (err) {
    console.error('[error]', err);
    if (!res.headersSent) sendJson(res, 500, { error: 'internal', detail: String((err && err.message) || err) });
    else { try { res.end(); } catch {} }
  }
});

function openInBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {}
}

let port = BASE_PORT;
let announced = false;
const maxPort = process.env.PORT ? BASE_PORT : BASE_PORT + 15;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && port < maxPort) {
    port += 1;
    server.listen(port, HOST);
    return;
  }
  console.error('[server] failed to start:', err.message);
  process.exit(1);
});

server.on('listening', () => {
  if (announced) return;
  announced = true;
  const addr = server.address();
  const url = `http://localhost:${addr.port}`;
  console.log('');
  console.log('  DramaBox — ad-free web clone');
  console.log('  -----------------------------------------------');
  console.log(`  Local URL : ${url}`);
  console.log(`  Upstream  : ${UPSTREAM} (proxied, same-origin)`);
  console.log(`  Catalog   : ${catalog ? catalog.items.length + ' dramas cached' : 'loading…'}`);
  console.log('  Stop      : Ctrl+C');
  console.log('');
  if (OPEN_BROWSER) openInBrowser(url);
});

server.listen(port, HOST);

/* ------------------------------------------------------------------ startup jobs */

loadCatalogFromDisk();
refreshCatalog().catch((e) => console.warn('[catalog] initial refresh failed:', e.message));
setInterval(() => {
  refreshCatalog().catch((e) => console.warn('[catalog] periodic refresh failed:', e.message));
}, 30 * 60 * 1000).unref();

