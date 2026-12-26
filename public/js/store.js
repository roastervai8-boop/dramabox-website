// localStorage-backed app state: favorites, watch history, per-episode progress, prefs, auth cache.
const NS = 'dbx.';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(NS + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(NS + key, JSON.stringify(value)); } catch {}
}
const listeners = new Set();
function emit() { for (const fn of listeners) { try { fn(); } catch {} } }
export function onStoreChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export const store = {
  get token() { return localStorage.getItem(NS + 'token') || ''; },
  set token(v) { if (v) localStorage.setItem(NS + 'token', v); else localStorage.removeItem(NS + 'token'); },
  get account() { return read('account', null); },
  set account(v) { if (v) write('account', v); else localStorage.removeItem(NS + 'account'); },

  get favorites() { return read('favorites', []); },
  isFav(id) { return this.favorites.includes(Number(id)); },
  toggleFav(id) {
    id = Number(id);
    const list = this.favorites;
    const i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else list.unshift(id);
    write('favorites', list);
    emit();
    return i < 0;
  },

  // { [dramaId]: { dramaId, title, cover, episodeNumber, episodeId, position, duration, updatedAt } }
  get history() { return read('history', {}); },
  touchHistory(dramaId, rec) {
    const h = this.history;
    const key = String(dramaId);
    h[key] = { ...(h[key] || {}), ...rec, updatedAt: Date.now() };
    write('history', h);
    emit();
  },
  removeHistory(dramaId) { const h = this.history; delete h[String(dramaId)]; write('history', h); emit(); },
  clearHistory() { write('history', {}); write('progress', {}); emit(); },
  historyList() { return Object.values(this.history).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); },

  // { [dramaId]: { [episodeId]: { position, duration, completed, updatedAt } } }
  get progress() { return read('progress', {}); },
  getProgress(dramaId, episodeId) {
    const d = this.progress[String(dramaId)];
    return d ? d[String(episodeId)] || null : null;
  },
  setProgress(dramaId, episodeId, data) {
    const all = this.progress;
    const key = String(dramaId);
    all[key] = all[key] || {};
    all[key][String(episodeId)] = { ...(all[key][String(episodeId)] || {}), ...data, updatedAt: Date.now() };
    write('progress', all);
  },

  get prefs() { return { autoplay: true, subtitles: true, ...read('prefs', {}) }; },
  setPref(key, value) { const p = this.prefs; p[key] = value; write('prefs', p); emit(); },

  get recentSearches() { return read('searches', []); },
  addSearch(q) {
    q = String(q || '').trim();
    if (!q) return;
    const list = this.recentSearches.filter((x) => x.toLowerCase() !== q.toLowerCase());
    list.unshift(q);
    write('searches', list.slice(0, 12));
    emit();
  },
  removeSearch(q) {
    write('searches', this.recentSearches.filter((x) => x.toLowerCase() !== String(q || '').toLowerCase()));
    emit();
  },
  clearSearches() { write('searches', []); emit(); },

  get unlockedLocal() { return read('unlocked', []); },
  addUnlocked(episodeId) {
    const list = this.unlockedLocal;
    const n = Number(episodeId);
    if (!list.includes(n)) { list.push(n); write('unlocked', list); emit(); }
  },

  resetLocal() {
    for (const k of ['favorites', 'history', 'progress', 'searches', 'unlocked', 'prefs']) localStorage.removeItem(NS + k);
    emit();
  },
};
