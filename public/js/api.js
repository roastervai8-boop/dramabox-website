// Same-origin API client. Every call hits the local proxy (server.js); the browser never
// talks to dramaboxbox.com directly (its /v1/* responses carry no CORS headers).
import { store } from './store.js';

export function getToken() { return store.token; }
export function setToken(t) { store.token = t || ''; }

function authHeaders(extra = {}) {
  const h = { ...extra };
  const t = getToken();
  if (t) h.Authorization = `Bearer ${t}`;
  return h;
}

async function parse(res) {
  const text = await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 300) }; } }
  if (!res.ok) {
    const detail = data && (data.detail || data.message || data.error);
    const msg = typeof detail === 'string' ? detail : (detail && detail.msg) || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

const jsonHeaders = () => authHeaders({ 'Content-Type': 'application/json' });

export const api = {
  catalog(refresh = false) {
    return fetch('/api/catalog' + (refresh ? '?refresh=1' : '')).then(parse);
  },
  search(q) {
    return fetch('/api/search?q=' + encodeURIComponent(q)).then(parse);
  },
  drama(id, fresh = false) {
    return fetch(`/api/drama/${Number(id)}${fresh ? '?fresh=1' : ''}`, { headers: authHeaders() }).then(parse);
  },
  playback(drama_id, episode_id, lang = 'en') {
    return fetch('/api/playback', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ drama_id, episode_id, lang }) }).then(parse);
  },
  unlockCoin(episode_id) {
    return fetch('/api/unlock', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }),
      body: JSON.stringify({ episode_id }),
    }).then(parse);
  },
  unlockAd(episode_id, drama_id) {
    return fetch('/api/unlock/ad', {
      method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ episode_id, drama_id }),
    }).then(parse);
  },
  me() {
    return fetch('/api/me', { headers: authHeaders() }).then(parse);
  },
  sendCode(email) {
    return fetch('/api/auth/code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) }).then(parse);
  },
  authenticate(email, code) {
    return fetch('/api/auth/authenticate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, code }) }).then(parse);
  },
  plans() { return fetch('/api/plans').then(parse); },
  packs() { return fetch('/api/packs').then(parse); },
  track(kind, episode_id, position_seconds) {
    if (!getToken()) return Promise.resolve();
    return fetch(`/api/track/${kind}`, {
      method: 'POST', headers: jsonHeaders(),
      body: JSON.stringify({ episode_id, position_seconds: Math.floor(position_seconds || 0) }),
    }).catch(() => {});
  },
};
