// Shared app state: catalog cache, account sync, tag/selection helpers, auth event bus.
import { api } from './api.js';
import { store } from './store.js';

const state = { catalog: null, catalogAt: 0, account: store.account || null };
let catalogPromise = null;

export function getCatalogSync() { return state.catalog; }

/** Catalog of all dramas (297 as of writing). Cached in memory after first load. */
export function loadCatalog(force = false) {
  if (state.catalog && !force) return Promise.resolve(state.catalog);
  if (catalogPromise && !force) return catalogPromise;
  catalogPromise = api.catalog(force).then((c) => {
    state.catalog = c;
    state.catalogAt = c.fetched_at || Date.now();
    return c;
  }).finally(() => { catalogPromise = null; });
  return catalogPromise;
}

export function emitAuth() { window.dispatchEvent(new CustomEvent('dbx:auth')); }

export function currentAccount() { return state.account; }

export function signOut() {
  store.token = '';
  store.account = null;
  state.account = null;
  emitAuth();
}

/** Pull /api/me when a token exists. Clears the token if upstream rejects it. */
export async function ensureAccount(force = false) {
  if (!store.token) { state.account = null; return null; }
  if (!force && state.account) return state.account;
  try {
    const me = await api.me();
    state.account = me;
    store.account = me;
    return me;
  } catch (err) {
    if (err.status === 401 || err.status === 404) { signOut(); return null; }
    if (state.account) return state.account;
    return null;
  }
}

/** Call after api.authenticate succeeded: store token, pull profile, broadcast. */
export async function afterAuth(auth) {
  store.token = auth.token;
  let me = null;
  try { me = await api.me(); } catch {}
  state.account = me;
  store.account = me;
  emitAuth();
  return me;
}

/* ---------------------------------------------------------------- catalog helpers */

export function byPlays(a, b) { return (Number(b.play_count) || 0) - (Number(a.play_count) || 0); }
export function byUpdated(a, b) { return String(b.updated_at || '').localeCompare(String(a.updated_at || '')); }

export function tagList(catalog) {
  const map = new Map();
  for (const d of catalog.items) {
    for (const t of d.tags || []) {
      const k = String(t).toLowerCase();
      const e = map.get(k) || { name: String(t), count: 0 };
      e.count += 1;
      map.set(k, e);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function canonicalTag(catalog, name) {
  const k = String(name || '').toLowerCase();
  const hit = tagList(catalog).find((t) => t.name.toLowerCase() === k);
  return hit ? hit.name : null;
}

export function dramasByTag(catalog, tag) {
  const k = String(tag || '').toLowerCase();
  return catalog.items.filter((d) => (d.tags || []).some((t) => String(t).toLowerCase() === k)).sort(byPlays);
}

export function topDramas(catalog, n = 10, { tag = null, sfwOnly = false, needFree = false, exclude = null } = {}) {
  const tk = tag ? String(tag).toLowerCase() : null;
  let list = catalog.items.filter((d) => {
    if (!(Number(d.episode_count) > 0)) return false;
    if (sfwOnly && d.is_nsfw) return false;
    if (needFree && !(Number(d.free_episode_count) > 0)) return false;
    if (tk && !(d.tags || []).some((t) => String(t).toLowerCase() === tk)) return false;
    if (exclude && exclude.has(d.id)) return false;
    return true;
  });
  list.sort(byPlays);
  return list.slice(0, n);
}

/** Deterministic small hash so the "More like this" style rows feel varied but stable. */
export function hashId(n) {
  let x = (Number(n) || 0) * 2654435761 % 4294967296;
  x ^= x >>> 15; x = (x * 2246822519) % 4294967296; x ^= x >>> 13;
  return x >>> 0;
}

export function getDramaFromCatalog(id) {
  const c = state.catalog;
  if (!c) return null;
  return c.items.find((d) => d.id === Number(id)) || null;
}

/** Feed playlist for the For You tab: top dramas, episodes 1..min(2, count). */
export function buildFeed(catalog) {
  const top = topDramas(catalog, 10, { needFree: true });
  const seen = new Set(top.map((d) => d.id));
  const rest = catalog.items
    .filter((d) => Number(d.episode_count) > 0 && Number(d.free_episode_count) > 0 && !seen.has(d.id))
    .sort((a, b) => hashId(a.id) - hashId(b.id))
    .slice(0, 26);
  const list = [...top, ...rest];
  const slides = [];
  for (const d of list) {
    const eps = Math.min(2, Number(d.episode_count) || 0);
    for (let n = 1; n <= eps; n++) slides.push({ dramaId: d.id, epNumber: n, drama: d });
  }
  return slides;
}
