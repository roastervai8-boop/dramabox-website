// Home tab: hero carousel, tag chips, continue watching, trending, per-tag rows, new releases.
import { icon, esc, fmtCount } from '../ui.js';
import { loadCatalog, topDramas, tagList, dramasByTag, byUpdated } from '../state.js';
import { store } from '../store.js';
import { dramaRow, section, errorState, pageHead } from '../components.js';

function posterInner(d) {
  return `<div class="card-poster"><span class="ph">${esc(String(d.title || '?').trim()[0] || '?').toUpperCase()}</span><img src="${esc(d.cover_url || '')}" alt="${esc(d.title)}" loading="lazy"></div>`;
}

function heroHtml(picks) {
  const slides = picks.map((d, i) => {
    const tags = (d.tags || []).filter((t) => t.toLowerCase() !== 'nsfw').slice(0, 2);
    return `<div class="hero-slide${i === 0 ? ' active' : ''}" data-id="${d.id}" data-i="${i}">
      <div class="hero-bg" style="background-image:url('${esc(d.cover_url)}')"></div>
      <div class="hero-shade"></div>
      <div class="hero-body">
        <div class="hero-poster">${posterInner(d)}</div>
        <div class="hero-info">
          <div class="hero-tags">${tags.map((t, k) => `<span class="tag${k === 0 ? ' hot' : ''}">${esc(t)}</span>`).join('')}</div>
          <div class="hero-title">${esc(d.title)}</div>
          <div class="hero-meta">
            <span>${icon('list', 13)} ${Number(d.episode_count) || 0} Eps</span>
            <span>${icon('fire', 13)} ${fmtCount(d.play_count)} plays</span>
          </div>
          <a class="hero-play" href="#/watch/${d.id}/1">${icon('play', 15)} Watch Ep 1</a>
        </div>
      </div>
    </div>`;
  }).join('');
  const dots = picks.map((_, i) => `<span class="hero-dot${i === 0 ? ' active' : ''}" data-dot="${i}"></span>`).join('');
  return `${slides}<div class="hero-dots">${dots}</div>`;
}

function homeSections(catalog) {
  const out = [];

  // Continue watching (local history)
  const hist = store.historyList().filter((h) => h && h.dramaId && h.episodeNumber);
  if (hist.length) {
    const cards = hist.slice(0, 10).map((h) => {
      const d = catalog.items.find((x) => x.id === h.dramaId) || {};
      const cover = d.cover_url || h.cover || '';
      const pct = h.duration > 0 ? Math.min(100, Math.max(2, Math.round((h.position / h.duration) * 100))) : 0;
      return `<a class="card" href="#/watch/${h.dramaId}/${h.episodeNumber}">
        <div class="continue-card">
          <div class="thumb"><img src="${esc(cover)}" alt="" loading="lazy"></div>
          <div class="c-info">
            <div class="c-title">${esc(h.title || d.title || 'Drama')}</div>
            <div class="c-sub">Ep ${esc(h.episodeNumber)}${pct ? ` · ${pct}%` : ''}</div>
            <div class="c-bar"><i style="width:${pct}%"></i></div>
          </div>
        </div>
      </a>`;
    }).join('');
    out.push(section('Continue Watching', `<div class="row continue-row">${cards}</div>`, { iconName: 'clock' }));
  }

  // Trending
  const trending = topDramas(catalog, 10);
  out.push(section('Trending Now', dramaRow(trending, { ranked: true }), {
    iconName: 'fire', moreHref: '#/tag/All', moreLabel: 'See all',
  }));

  // Top tag rows
  const tags = tagList(catalog).filter((t) => t.name.toLowerCase() !== 'nsfw').slice(0, 5);
  for (const t of tags) {
    const list = dramasByTag(catalog, t.name).slice(0, 10);
    if (list.length < 3) continue;
    out.push(section(t.name, dramaRow(list), { moreHref: `#/tag/${encodeURIComponent(t.name)}`, moreLabel: 'More' }));
  }

  // New releases
  const fresh = catalog.items.filter((d) => Number(d.episode_count) > 0).sort(byUpdated).slice(0, 12);
  out.push(section('New Releases', dramaRow(fresh), { moreHref: '#/tag/All', moreLabel: 'More' }));

  // All link
  out.push(`<div class="all-grid-foot"><a class="btn-secondary" href="#/tag/All">${icon('list', 17)} Browse all ${catalog.items.length} dramas</a></div>`);
  out.push('<p class="fineprint">Zero ads, zero trackers, zero interstitials. Catalog, streams, subtitles and accounts are served live from the public DramaBoxBox API through this machine\u2019s local proxy.</p>');
  return out.join('');
}

export async function mount(el, ctx) {
  let heroTimer = null;

  function shell(bodyHtml) {
    return `<div class="home-top">
        <a class="logo" href="#/home" aria-label="DramaBox home">
          <span class="logo-mark">${icon('play', 16)}</span>
          <span>Drama<span class="logo-box">Box</span></span>
        </a>
        <div class="tools">
          <button class="iconbtn" data-act="member" aria-label="Coins and membership">${icon('coin', 20)}</button>
          <a class="iconbtn" href="#/search" aria-label="Search">${icon('search', 20)}</a>
        </div>
      </div>
      ${bodyHtml}`;
  }

  async function init() {
    el.innerHTML = shell(`<div class="pad"><div class="skeleton" style="height:214px;border-radius:16px"></div></div>
      <div class="section"><div class="pad"><div class="skeleton" style="height:16px;width:40%"></div></div></div>
      <div class="section">${'<div class="row">' + '<div class="card"><div class="skeleton" style="aspect-ratio:2/3"></div></div>'.repeat(4) + '</div>'}</div>`);
    let catalog;
    try {
      catalog = await loadCatalog();
    } catch (err) {
      if (!ctx.alive()) return;
      el.innerHTML = shell(errorState('Could not load the drama catalog from the local server.', 'retry-btn'));
      const r = el.querySelector('#retry-btn');
      if (r) r.addEventListener('click', init);
      return;
    }
    if (!ctx.alive()) return;
    paint(catalog);
  }

  function paint(catalog) {
    let picks = topDramas(catalog, 6, { sfwOnly: true, needFree: true }).filter((d) => d.cover_url);
    if (picks.length < 3) picks = topDramas(catalog, 6, { needFree: true }).filter((d) => d.cover_url);
    if (!picks.length) picks = catalog.items.filter((d) => d.cover_url).slice(0, 5);

    const chips = tagList(catalog).map((t) => `<a class="chip" href="#/tag/${encodeURIComponent(t.name)}">${esc(t.name)}<span style="opacity:.55;margin-left:4px">${t.count}</span></a>`).join('');

    el.innerHTML = shell(`
      ${picks.length ? `<div class="hero" id="hero">${heroHtml(picks)}</div>` : ''}
      <div class="chips" style="margin-top:14px">${chips}</div>
      <div id="home-sections">${homeSections(catalog)}</div>`);

    // interactions
    const heroEl = el.querySelector('#hero');
    el.querySelector('[data-act="member"]')?.addEventListener('click', () => ctx.navigate('/member'));
    if (!heroEl || picks.length < 2) return;
    const slides = [...heroEl.querySelectorAll('.hero-slide')];
    const dots = [...heroEl.querySelectorAll('.hero-dot')];
    let cur = 0;
    const go = (i) => {
      cur = (i + slides.length) % slides.length;
      slides.forEach((s, k) => s.classList.toggle('active', k === cur));
      dots.forEach((s, k) => s.classList.toggle('active', k === cur));
    };
    const start = () => { stop(); heroTimer = setInterval(() => go(cur + 1), 5000); };
    const stop = () => { if (heroTimer) { clearInterval(heroTimer); heroTimer = null; } };
    heroEl.addEventListener('click', (e) => {
      const dot = e.target.closest('[data-dot]');
      if (dot) { go(Number(dot.dataset.dot)); start(); return; }
      if (e.target.closest('.hero-play')) return;
      const slide = e.target.closest('.hero-slide');
      if (slide) ctx.navigate('/drama/' + slide.dataset.id);
    });
    heroEl.addEventListener('pointerenter', stop);
    heroEl.addEventListener('pointerleave', start);
    start();
  }

  await init();

  return () => { if (heroTimer) clearInterval(heroTimer); };
}
