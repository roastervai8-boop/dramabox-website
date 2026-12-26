// My List tab: local favorites grid + watch history list with resume + clear actions.
import { icon, esc, fmtAgo, toast, confirmDialog, initialOf } from '../ui.js';
import { store, onStoreChange } from '../store.js';
import { loadCatalog } from '../state.js';
import { emptyState, errorState } from '../components.js';

export async function mount(el, ctx) {
  let destroyed = false;
  let tab = ctx.query && ctx.query.tab === 'history' ? 'history' : 'fav';
  let catalog = null;
  let catErr = '';
  const alive = () => ctx.alive() && !destroyed;

  const unsub = onStoreChange(() => { if (alive()) renderBody(); });

  function paint() {
    el.innerHTML = `<div class="page">
      <div class="page-head"><h1>My List</h1><div class="spacer"></div><span class="tag-count" id="ml-count"></span></div>
      <div class="seg">
        <button type="button" data-tab="fav" class="${tab === 'fav' ? 'active' : ''}">Favorites</button>
        <button type="button" data-tab="history" class="${tab === 'history' ? 'active' : ''}">History</button>
      </div>
      <div id="ml-body"></div>
    </div>`;
    el.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
      if (tab === b.dataset.tab) return;
      tab = b.dataset.tab;
      el.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('active', x === b));
      try { history.replaceState(null, '', '#/mylist' + (tab === 'history' ? '?tab=history' : '')); } catch {}
      renderBody();
    }));
    renderBody();
  }

  function renderFav(body, countEl) {
    const ids = store.favorites;
    if (catErr) { body.innerHTML = errorState(catErr, 'ml-retry'); body.querySelector('#ml-retry')?.addEventListener('click', retryCatalog); return; }
    if (!catalog) { body.innerHTML = `<div class="center-state"><div class="spinner"></div></div>`; return; }
    const byId = new Map(catalog.items.map((d) => [d.id, d]));
    const list = ids.map((id) => byId.get(Number(id))).filter(Boolean);
    if (countEl) countEl.textContent = list.length ? `${list.length} saved` : '';
    if (!list.length) {
      body.innerHTML = emptyState({
        iconName: 'bookmark', title: 'Your list is empty',
        text: 'Tap My List on any drama to save it here. Favorites are stored on this device.',
        actionLabel: 'Browse dramas', actionHref: '#/home',
      });
      return;
    }
    body.innerHTML = `<div class="sec-head" style="padding-bottom:8px">
        <span class="ep-summary"><span>${list.length} ${list.length === 1 ? 'title' : 'titles'} saved</span></span>
        <button class="btn-ghost" data-act="clear-fav">Clear all</button>
      </div>
      <div class="grid fav-grid" id="fav-grid">
        ${list.map((d) => `<div class="card">
          <div class="card-poster">
            <a class="poster-inner" href="#/drama/${d.id}" aria-label="${esc(d.title)}">
              <span class="ph">${esc(initialOf(d.title))}</span>
              ${d.cover_url ? `<img src="${esc(d.cover_url)}" alt="" loading="lazy">` : ''}
            </a>
            <button class="fav-remove" data-remove="${d.id}" aria-label="Remove ${esc(d.title)} from My List">${icon('close', 14)}</button>
          </div>
          <a class="card-title" href="#/drama/${d.id}">${esc(d.title)}</a>
          <div class="card-sub">${esc(d.episode_count)} Eps${d.is_nsfw ? ' \u00b7 18+' : ''}</div>
        </div>`).join('')}
      </div>`;

    body.querySelector('#fav-grid').addEventListener('click', (e) => {
      const rm = e.target.closest('[data-remove]');
      if (!rm) return;
      e.preventDefault();
      store.toggleFav(Number(rm.dataset.remove));
      toast('Removed from My List');
    });
    body.querySelector('[data-act="clear-fav"]')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Clear My List?', text: 'Removes every saved title from your favorites on this device. Watch history stays.', confirmLabel: 'Clear list' });
      if (!ok) return;
      for (const id of [...store.favorites]) store.toggleFav(id);
      toast('My List cleared');
    });
  }

  function renderHistory(body, countEl) {
    const list = store.historyList().filter((h) => h && h.dramaId && h.episodeNumber);
    if (countEl) countEl.textContent = list.length ? `${list.length} in history` : '';
    if (!list.length) {
      body.innerHTML = emptyState({
        iconName: 'clock', title: 'No watch history yet',
        text: 'Episodes you play show up here so you can pick up right where you stopped.',
        actionLabel: 'Find something to watch', actionHref: '#/home',
      });
      return;
    }
    body.innerHTML = `<div class="sec-head" style="padding-bottom:6px">
        <span class="ep-summary"><span>${list.length} ${list.length === 1 ? 'drama' : 'dramas'} watched</span></span>
        <button class="btn-ghost" data-act="clear-hist">Clear all</button>
      </div>
      <div class="hist-list" id="hist-list">
        ${list.map((h) => {
          const pct = h.duration > 0 ? Math.min(100, Math.max(0, Math.round((h.position / h.duration) * 100))) : 0;
          return `<div class="hist-row" data-row="${h.dramaId}">
            <a class="hist-link" href="#/watch/${h.dramaId}/${h.episodeNumber}">
              <div class="hist-thumb"><img src="${esc(h.cover || '')}" alt="" loading="lazy"></div>
              <div class="hist-info">
                <div class="hist-title">${esc(h.title || 'Drama')}</div>
                <div class="hist-sub">Ep ${esc(h.episodeNumber)}${pct ? ` \u00b7 ${pct}% watched` : ''} \u00b7 ${esc(fmtAgo(h.updatedAt))}</div>
                <div class="c-bar"><i style="width:${pct}%"></i></div>
              </div>
            </a>
            <button class="hist-del" data-del="${h.dramaId}" aria-label="Remove from history">${icon('trash', 18)}</button>
          </div>`;
        }).join('')}
      </div>`;
    body.querySelector('#hist-list').addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]');
      if (!del) return;
      e.preventDefault();
      store.removeHistory(Number(del.dataset.del));
      toast('Removed from history');
    });
    body.querySelector('[data-act="clear-hist"]')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Clear watch history?', text: 'Removes all watch history and saved episode progress on this device. Your favorites stay.', confirmLabel: 'Clear history' });
      if (!ok) return;
      store.clearHistory();
      toast('Watch history cleared');
    });
  }

  function renderBody() {
    const body = el.querySelector('#ml-body');
    if (!body) return;
    const countEl = el.querySelector('#ml-count');
    if (tab === 'fav') renderFav(body, countEl);
    else renderHistory(body, countEl);
  }

  async function retryCatalog() {
    catErr = '';
    renderBody();
    try { catalog = await loadCatalog(true); }
    catch (e) { catErr = (e && e.message) || 'Could not load the catalog.'; }
    if (alive()) renderBody();
  }

  // first paint
  paint();
  try { catalog = await loadCatalog(); }
  catch (e) { catErr = (e && e.message) || 'Could not load the catalog.'; }
  if (alive()) renderBody();

  return () => { destroyed = true; unsub(); };
}
