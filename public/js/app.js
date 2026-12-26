// App shell: hash router, tab bar, boot-time cache warm-up.
import { icon } from './ui.js';
import { store } from './store.js';
import { ensureAccount, loadCatalog } from './state.js';

// CSP-safe replacement for inline onerror="this.remove()": any cover image that fails to
// load is dropped so the placeholder underneath shows (resource errors are captured here).
window.addEventListener('error', (e) => {
  const t = e.target;
  if (t && t.tagName === 'IMG') { try { t.remove(); } catch {} }
}, true);

const VIEW_EL = document.getElementById('view');
const TAB_EL = document.getElementById('tabbar');

const TABS = [
  { id: 'home', label: 'Home', ic: 'home', icF: 'homeF', path: '/home' },
  { id: 'foryou', label: 'For You', ic: 'foryou', icF: 'foryouF', path: '/foryou' },
  { id: 'member', label: 'Member', ic: 'crown', icF: 'crownF', path: '/member' },
  { id: 'mylist', label: 'My List', ic: 'bookmark', icF: 'bookmarkF', path: '/mylist' },
  { id: 'profile', label: 'Profile', ic: 'user', icF: 'userF', path: '/profile' },
];

const ROUTES = [
  { re: /^\/home\/?$/, tab: 'home', view: './views/home.js', params: [] },
  { re: /^\/foryou\/?$/, tab: 'foryou', view: './views/foryou.js', params: [], noScroll: true },
  { re: /^\/member\/?$/, tab: 'member', view: './views/member.js', params: [] },
  { re: /^\/mylist\/?$/, tab: 'mylist', view: './views/mylist.js', params: [] },
  { re: /^\/profile\/?$/, tab: 'profile', view: './views/profile.js', params: [] },
  { re: /^\/search\/?$/, tab: null, view: './views/search.js', params: [] },
  { re: /^\/drama\/(\d+)\/?$/, tab: null, view: './views/drama.js', params: ['id'] },
  { re: /^\/tag\/(.+)$/, tab: null, view: './views/tag.js', params: ['name'] },
  { re: /^\/watch\/(\d+)\/(\d+)\/?$/, tab: null, view: './views/watch.js', params: ['dramaId', 'ep'], noScroll: true },
];

let currentCleanup = null;
let seq = 0;

function buildTabbar() {
  TAB_EL.innerHTML = TABS.map((t) => `<a class="tabbtn" data-tab="${t.id}" href="#${t.path}">
    <span data-ic>${icon(t.ic, 24)}</span><span>${t.label}</span></a>`).join('');
}

function setTab(tabId) {
  for (const a of TAB_EL.querySelectorAll('.tabbtn')) {
    const t = TABS.find((x) => x.id === a.dataset.tab);
    if (!t) continue;
    const on = t.id === tabId;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    const ic = a.querySelector('[data-ic]');
    if (ic) ic.innerHTML = icon(on ? t.icF : t.ic, 24);
  }
}

function parseHash() {
  let raw = location.hash.replace(/^#/, '');
  if (!raw) raw = '/home';
  const qi = raw.indexOf('?');
  const path = qi >= 0 ? raw.slice(0, qi) : raw;
  const query = {};
  if (qi >= 0) { for (const [k, v] of new URLSearchParams(raw.slice(qi + 1))) query[k] = v; }
  return { path: path.startsWith('/') ? path : '/' + path, query };
}

async function render() {
  const mySeq = ++seq;
  if (currentCleanup) { const c = currentCleanup; currentCleanup = null; try { c(); } catch (err) { console.warn('[cleanup]', err); } }

  const { path, query } = parseHash();
  const route = ROUTES.find((r) => r.re.test(path));
  if (!route) {
    try { history.replaceState(null, '', location.pathname + location.search + '#/home'); } catch { location.hash = '#/home'; }
    return render();
  }

  const m = route.re.exec(path);
  const params = {};
  route.params.forEach((name, i) => {
    let v = m[i + 1];
    try { v = decodeURIComponent(v); } catch {}
    params[name] = v;
  });

  if (route.tab) {
    TAB_EL.hidden = false;
    setTab(route.tab);
    VIEW_EL.classList.add('with-tabs');
  } else {
    TAB_EL.hidden = true;
    VIEW_EL.classList.remove('with-tabs');
  }
  VIEW_EL.classList.toggle('no-scroll', !!route.noScroll);
  VIEW_EL.scrollTop = 0;
  VIEW_EL.innerHTML = '';

  const ctx = {
    params,
    query,
    alive: () => mySeq === seq,
    navigate(pathname, { replace = false } = {}) {
      const clean = pathname.startsWith('/') ? pathname : '/' + pathname;
      const target = '#' + clean;
      try { sessionStorage.setItem('dbx.nav', '1'); } catch {}
      if (replace) location.replace(location.pathname + location.search + target);
      else location.hash = target;
    },
    back() {
      let nav = '0';
      try { nav = sessionStorage.getItem('dbx.nav') || '0'; } catch {}
      if (nav === '1' && history.length > 1) history.back();
      else ctx.navigate('/home', { replace: true });
    },
  };

  try {
    const mod = await import(route.view);
    if (mySeq !== seq) return;
    const cleanup = await mod.mount(VIEW_EL, ctx);
    if (mySeq !== seq) {
      if (typeof cleanup === 'function') { try { cleanup(); } catch {} }
      return;
    }
    currentCleanup = typeof cleanup === 'function' ? cleanup : null;
  } catch (err) {
    console.error('[view]', err);
    if (mySeq !== seq) return;
    const msg = String((err && err.message) || err).replace(/[<>&]/g, ' ');
    VIEW_EL.innerHTML = `<div class="center-state"><div class="big-ic">${icon('info', 30)}</div><h3>This page failed to load</h3><p>${msg}</p><a class="btn-secondary" href="#/home" style="margin-top:6px">Go home</a></div>`;
  }
}

window.addEventListener('hashchange', () => { render(); });

buildTabbar();
if (!location.hash) {
  try { history.replaceState(null, '', location.pathname + location.search + '#/home'); } catch { location.hash = '#/home'; }
}
render();

// Warm the catalog cache and validate a stored session in the background.
setTimeout(() => {
  loadCatalog().catch(() => {});
  if (store.token) ensureAccount(true).catch(() => {});
}, 30);
