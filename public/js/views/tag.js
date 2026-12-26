// Tag / full catalog grid page. `#/tag/All` lists every drama, `#/tag/<name>` filters by tag.
import { icon, esc } from '../ui.js';
import { loadCatalog, tagList, canonicalTag, dramasByTag, byPlays } from '../state.js';
import { dramaCard, errorState, emptyState } from '../components.js';

const PAGE = 30;

export async function mount(el, ctx) {
  const raw = String(ctx.params.name || '').trim();
  const isAll = raw.toLowerCase() === 'all' || raw === '';
  const title = isAll ? 'All Dramas' : raw;
  let shown = PAGE;

  function head(count) {
    return `<div class="tag-head">
      <div class="page-head">
        <button class="iconbtn plain" data-act="back" aria-label="Back">${icon('back', 22)}</button>
        <h1>${esc(title)}</h1>
        <span class="tag-count">${count != null ? esc(count) + ' titles' : ''}</span>
      </div>
    </div>`;
  }

  el.innerHTML = head(null) + '<div class="grid" style="margin-top:6px">' + '<div class="card"><div class="skeleton" style="aspect-ratio:2/3"></div></div>'.repeat(6) + '</div>';

  function wire() {
    el.querySelector('[data-act="back"]')?.addEventListener('click', () => ctx.back());
  }
  wire();

  let catalog;
  try { catalog = await loadCatalog(); }
  catch (err) {
    if (!ctx.alive()) return;
    el.innerHTML = head(null) + errorState('Could not load the catalog.', 'retry-btn');
    el.querySelector('[data-act="back"]')?.addEventListener('click', () => ctx.back());
    el.querySelector('#retry-btn')?.addEventListener('click', () => mount(el, ctx));
    return;
  }
  if (!ctx.alive()) return;

  let list;
  let label = title;
  if (isAll) {
    list = [...catalog.items].filter((d) => Number(d.episode_count) > 0).sort(byPlays);
  } else {
    const canon = canonicalTag(catalog, raw);
    if (!canon) {
      el.innerHTML = head(0) + emptyState({ iconName: 'search', title: 'Unknown tag', text: `No category named \u201c${raw}\u201d exists in the catalog.`, actionLabel: 'Browse all dramas', actionHref: '#/tag/All' });
      wire();
      return;
    }
    label = canon;
    list = dramasByTag(catalog, canon);
  }

  function paint() {
    const slice = list.slice(0, shown);
    el.innerHTML = `<div class="tag-head">
        <div class="page-head">
          <button class="iconbtn plain" data-act="back" aria-label="Back">${icon('back', 22)}</button>
          <h1>${esc(label)}</h1>
          <span class="tag-count">${list.length} ${list.length === 1 ? 'title' : 'titles'}</span>
        </div>
      </div>
      ${list.length
        ? `<div class="grid" style="margin-top:6px">${slice.map((d) => dramaCard(d, { sub: `${d.episode_count} Eps` })).join('')}</div>
           ${list.length > shown ? `<div class="all-grid-foot"><button class="btn-secondary" data-act="more">Show more (${list.length - shown} left)</button></div>` : '<div style="height:10px"></div>'}`
        : emptyState({ iconName: 'list', title: 'Nothing here yet', text: 'No dramas carry this tag right now.' })}`;
    wire();
    el.querySelector('[data-act="more"]')?.addEventListener('click', () => { shown += PAGE; paint(); });
  }

  paint();
}
