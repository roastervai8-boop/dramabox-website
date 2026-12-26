// Search page: live search over the full catalog, recent searches, category chips, trending.
import { icon, esc, fmtCount, toast } from '../ui.js';
import { api } from '../api.js';
import { store, onStoreChange } from '../store.js';
import { loadCatalog, getCatalogSync, topDramas, tagList } from '../state.js';
import { posterBox, emptyState, errorState } from '../components.js';

export async function mount(el, ctx) {
  let destroyed = false;
  let seq = 0;
  let debounceTimer = null;
  let current = '';
  const alive = () => ctx.alive() && !destroyed;

  el.innerHTML = `<div class="page">
    <div class="search-head">
      <button class="iconbtn plain" data-act="back" aria-label="Back">${icon('back', 22)}</button>
      <div class="search-box">
        ${icon('search', 18)}
        <input id="s-input" type="search" placeholder="Search dramas, genres, plots\u2026" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Search">
        <button class="clear" id="s-clear" aria-label="Clear search" hidden>${icon('close', 16)}</button>
      </div>
    </div>
    <div id="search-body"></div>
  </div>`;

  const input = el.querySelector('#s-input');
  const clearBtn = el.querySelector('#s-clear');
  const body = el.querySelector('#search-body');

  function syncUrl(q) {
    try { history.replaceState(null, '', location.pathname + location.search + '#/search' + (q ? '?q=' + encodeURIComponent(q) : '')); } catch {}
  }

  function setClearBtn() { clearBtn.hidden = !input.value; }

  /* ---------------------------------------------------------- idle state */

  function renderIdle() {
    const recent = store.recentSearches;
    const catalog = getCatalogSync();
    if (!catalog) {
      loadCatalog().then(() => { if (alive() && !current) renderIdle(); }).catch(() => {});
    }

    const recentHtml = recent.length ? `<div class="search-block">
      <h3><span>Recent searches</span><button type="button" data-act="clear-recent">Clear all</button></h3>
      <div class="search-chips">${recent.map((q) => `<button type="button" class="chip" data-q="${esc(q)}">${icon('clock', 13)}<span>${esc(q)}</span><span class="x" data-rm="${esc(q)}" role="button" aria-label="Remove ${esc(q)}">${icon('close', 12)}</span></button>`).join('')}</div>
    </div>` : '';

    const cats = catalog ? tagList(catalog).slice(0, 10) : [];
    const catsHtml = cats.length ? `<div class="search-block">
      <h3><span>Browse categories</span></h3>
      <div class="search-chips">${cats.map((t) => `<a class="chip" href="#/tag/${encodeURIComponent(t.name)}">${esc(t.name)}<span style="opacity:.55">${t.count}</span></a>`).join('')}</div>
    </div>` : '';

    const trending = catalog ? topDramas(catalog, 6) : [];
    const trendHtml = trending.length ? `<div class="search-block">
      <h3><span>Trending now</span></h3>
    </div>
    <div class="res-list">${trending.map((d) => resultRow(d)).join('')}</div>` : '';

    body.innerHTML = `${recentHtml}${catsHtml}${trendHtml}
      ${!catalog ? '<div class="center-state"><div class="spinner"></div></div>' : ''}
      ${catalog ? '<p class="fineprint">Search covers every title, genre and synopsis in the catalog. No search is logged anywhere except this browser\u2019s local recent list.</p>' : ''}`;
    body.dataset.mode = 'idle';
  }

  function resultRow(d) {
    const meta = [`${Number(d.episode_count) || 0} Eps`];
    if (Number(d.play_count) > 0) meta.push(`${fmtCount(d.play_count)} plays`);
    if (d.free_episode_count > 0) meta.push(`first ${Math.min(d.free_episode_count, Number(d.episode_count) || d.free_episode_count)} free`);
    return `<a class="res-row" href="#/drama/${d.id}">
      ${posterBox(d)}
      <div class="res-info">
        <div class="res-title">${esc(d.title)}</div>
        <div class="res-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}${d.is_nsfw ? '<span style="color:var(--accent-2);font-weight:800">18+</span>' : ''}</div>
        <div class="res-tags">${(d.tags || []).slice(0, 3).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
      </div>
      <span class="res-go">${icon('chevronRight', 18)}</span>
    </a>`;
  }

  /* ---------------------------------------------------------- results */

  async function runSearch(q, { fromSubmit = false } = {}) {
    q = String(q || '').trim();
    current = q;
    syncUrl(q);
    setClearBtn();
    if (!q) { renderIdle(); return; }
    const mySeq = ++seq;
    body.dataset.mode = 'results';
    body.dataset.q = q;
    if (fromSubmit) store.addSearch(q);
    body.innerHTML = `<div class="center-state"><div class="spinner"></div><p>Searching \u201c${esc(q)}\u201d\u2026</p></div>`;
    let res;
    try {
      res = await api.search(q);
    } catch (err) {
      if (!alive() || mySeq !== seq) return;
      body.innerHTML = errorState((err && err.message) || 'Search request failed.', 's-retry');
      body.querySelector('#s-retry')?.addEventListener('click', () => runSearch(q));
      return;
    }
    if (!alive() || mySeq !== seq || current !== q) return;
    const items = (res && res.items) || [];
    const total = Number(res && res.total) || items.length;
    if (!items.length) {
      body.innerHTML = emptyState({
        iconName: 'search', title: `No results for \u201c${q}\u201d`,
        text: 'Try a shorter title, one word from a plot, or a genre like Romance, CEO or Revenge.',
      });
      return;
    }
    body.innerHTML = `<div class="search-block">
        <h3><span>${total} result${total === 1 ? '' : 's'} for \u201c${esc(q)}\u201d</span></h3>
      </div>
      <div class="res-list" id="res-list">${items.map((d) => resultRow(d)).join('')}</div>`;
  }

  function scheduleSearch() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      runSearch(input.value);
    }, 260);
  }

  /* ---------------------------------------------------------- events */

  el.querySelector('[data-act="back"]').addEventListener('click', () => ctx.back());
  input.addEventListener('input', () => { setClearBtn(); scheduleSearch(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
      input.blur();
      runSearch(input.value, { fromSubmit: true });
    }
  });
  clearBtn.addEventListener('click', () => {
    input.value = '';
    setClearBtn();
    if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
    current = '';
    syncUrl('');
    renderIdle();
    input.focus();
  });

  body.addEventListener('click', (e) => {
    const x = e.target.closest('[data-rm]');
    if (x) {
      e.stopPropagation();
      store.removeSearch(x.dataset.rm);
      if (!current) renderIdle();
      return;
    }
    if (e.target.closest('[data-act="clear-recent"]')) { store.clearSearches(); if (!current) renderIdle(); return; }
    const chip = e.target.closest('button.chip[data-q]');
    if (chip) {
      const q = chip.dataset.q;
      input.value = q;
      if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
      runSearch(q, { fromSubmit: true });
      return;
    }
    const row = e.target.closest('a.res-row');
    if (row && current) store.addSearch(current);
  });

  // Keep the clear button state fresh when value set programmatically
  input.value = ctx.query && ctx.query.q ? String(ctx.query.q) : '';
  setClearBtn();
  if (input.value.trim()) await runSearch(input.value.trim());
  else renderIdle();

  return () => {
    destroyed = true;
    seq += 1;
    if (debounceTimer) clearTimeout(debounceTimer);
  };
}
