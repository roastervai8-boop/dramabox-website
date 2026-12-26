// Drama detail page: hero, play/resume, My List, synopsis, episode grid with free/locked states.
import { icon, esc, fmtCount, initialOf, toast, copyText } from '../ui.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { openUnlockSheet } from '../unlock.js';
import { errorState } from '../components.js';

export async function mount(el, ctx) {
  const id = Number(ctx.params.id);
  let detail = null;
  let expandedSyn = false;
  let epLimit = 36;

  function skeleton() {
    return `<div class="detail-hero"><div class="detail-bg" style="background:linear-gradient(160deg,#241019,#0b0b0d)"></div><div class="detail-shade"></div>
      <div class="detail-body"><div class="skeleton" style="width:112px;height:166px;border-radius:12px"></div>
      <div class="detail-info" style="gap:10px"><div class="skeleton" style="height:20px;width:85%"></div><div class="skeleton" style="height:14px;width:55%"></div><div class="skeleton" style="height:14px;width:70%"></div></div></div></div>
      <div class="pad" style="margin-top:16px;display:flex;gap:10px"><div class="skeleton" style="height:46px;flex:1;border-radius:999px"></div><div class="skeleton" style="height:46px;width:120px;border-radius:999px"></div></div>
      <div class="pad" style="margin-top:22px"><div class="skeleton" style="height:14px;width:100%"></div><div class="skeleton" style="height:14px;width:80%;margin-top:8px"></div></div>`;
  }

  async function load() {
    el.innerHTML = skeleton();
    try {
      detail = await api.drama(id, true);
    } catch (err) {
      if (!ctx.alive()) return;
      el.innerHTML = errorState(err && err.status === 404 ? 'This drama is not available.' : (err.message || 'Could not load this drama.'), 'retry-btn') +
        `<div style="text-align:center;margin-top:-20px"><button class="btn-secondary" data-act="back">${icon('back', 16)} Go back</button></div>`;
      el.querySelector('#retry-btn')?.addEventListener('click', load);
      el.querySelector('[data-act="back"]')?.addEventListener('click', () => ctx.back());
      return;
    }
    if (!ctx.alive()) return;
    if (!detail || !detail.drama) { el.innerHTML = errorState('Unexpected response from the server.', 'retry-btn'); el.querySelector('#retry-btn')?.addEventListener('click', load); return; }
    paint();
  }

  function playTarget() {
    const items = detail.items || [];
    const h = store.history[String(id)];
    if (h && h.episodeNumber) {
      const it = items.find((x) => x.episode_number === h.episodeNumber);
      if (it && !it.locked) return { ep: it, label: `Resume Ep ${it.episode_number}`, resume: true };
    }
    const it = items.find((x) => !x.locked) || items[0];
    if (!it) return null;
    return { ep: it, label: it.locked ? `Unlock Ep ${it.episode_number}` : `Play Ep ${it.episode_number}`, resume: false };
  }

  function epTile(it) {
    const h = store.history[String(id)];
    const local = store.getProgress(id, it.id);
    const done = !!(it.completed || (local && local.completed));
    const current = !!(h && h.episodeNumber === it.episode_number && !it.locked);
    const cls = ['ep-tile'];
    if (it.locked) cls.push('locked');
    if (current) cls.push('current');
    if (done && !current) cls.push('done');
    if (!it.free && !it.locked) cls.push('unlocked');
    const title = it.locked ? `Episode ${it.episode_number} — locked` : it.free ? `Episode ${it.episode_number} — free` : `Episode ${it.episode_number} — unlocked`;
    return `<button class="${cls.join(' ')}" data-ep="${it.id}" title="${esc(title)}">
      <span>${esc(it.episode_number)}</span>
      ${it.locked ? `<span class="lk">${icon('lock', 11)}</span>` : ''}
      ${done && !current ? `<span class="ck">${icon('check', 11)}</span>` : ''}
    </button>`;
  }

  function paint() {
    const d = detail.drama;
    const items = detail.items || [];
    const freeCount = items.filter((x) => x.free).length || Number(d.free_episode_count) || 0;
    const fav = store.isFav(id);
    const target = playTarget();
    const syn = String(d.synopsis || '').trim();
    const tags = (d.tags || []).filter((t) => t.toLowerCase() !== 'nsfw');
    const slice = items.slice(0, epLimit);

    el.innerHTML = `<div class="page" style="padding-bottom:34px">
      <div class="detail-hero">
        <div class="detail-bg" style="background-image:url('${esc(d.cover_url || '')}')"></div>
        <div class="detail-shade"></div>
        <div class="detail-top">
          <button class="iconbtn" data-act="back" aria-label="Back">${icon('back', 22)}</button>
          <button class="iconbtn" data-act="share" aria-label="Share">${icon('share', 19)}</button>
        </div>
        <div class="detail-body">
          <div class="detail-poster"><span class="ph">${esc(initialOf(d.title))}</span>${d.cover_url ? `<img src="${esc(d.cover_url)}" alt="${esc(d.title)}">` : ''}</div>
          <div class="detail-info">
            <h1 class="detail-title">${esc(d.title)}</h1>
            <div class="detail-tags">
              ${d.is_nsfw ? '<span class="tag accent">18+</span>' : ''}
              ${tags.slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
            </div>
            <div class="detail-stats">
              <span>${icon('list', 14)} ${items.length} Eps</span>
              <span>${icon('fire', 14)} ${fmtCount(d.play_count)} plays</span>
              ${Number(d.like_count) ? `<span>${icon('heart', 14)} ${fmtCount(d.like_count)}</span>` : ''}
            </div>
          </div>
        </div>
      </div>

      <div class="detail-actions">
        <button class="btn-primary" data-act="play" ${target ? '' : 'disabled'}>${icon('play', 18)} ${esc(target ? target.label : 'No episodes')}</button>
        <button class="btn-secondary ${fav ? 'on' : ''}" data-act="fav">${icon(fav ? 'bookmarkF' : 'bookmark', 18)} ${fav ? 'Added' : 'My List'}</button>
      </div>

      ${syn ? `<section class="detail-sec">
        <div class="sec-head"><h2 class="sec-title">Synopsis</h2></div>
        <p class="synopsis ${expandedSyn ? '' : 'clamped'}" id="syn">${esc(syn)}</p>
        ${syn.length > 140 ? `<button class="btn-ghost syn-more" data-act="syn">${expandedSyn ? 'Show less' : 'Show more'}</button>` : ''}
      </section>` : ''}

      <section class="detail-sec">
        <div class="sec-head">
          <h2 class="sec-title">Episodes</h2>
          <div class="ep-summary">
            ${freeCount ? `<span class="free-pill">First ${freeCount} free</span>` : ''}
            <span>${items.length} total</span>
          </div>
        </div>
        <div class="ep-grid" id="ep-grid">${slice.map(epTile).join('')}</div>
        ${items.length > epLimit ? `<div class="ep-more"><button class="btn-secondary" data-act="moreeps">Show all ${items.length} episodes</button></div>` : ''}
      </section>

      <p class="fineprint">Episodes unlock instantly and free on this site — no ad plays when you tap unlock. Free episodes (first ${freeCount || 0}) need no account at all.</p>
    </div>`;

    wire(d, items);
  }

  function wire(d, items) {
    const q = (s) => el.querySelector(s);
    q('[data-act="back"]')?.addEventListener('click', () => ctx.back());
    q('[data-act="share"]')?.addEventListener('click', async () => {
      const ok = await copyText(`${d.title} — DramaBox\n${location.href}`);
      toast(ok ? 'Link copied' : 'Could not copy the link');
    });
    q('[data-act="fav"]')?.addEventListener('click', () => {
      const on = store.toggleFav(id);
      toast(on ? 'Added to My List' : 'Removed from My List');
      const btn = q('[data-act="fav"]');
      if (btn) {
        btn.classList.toggle('on', on);
        btn.innerHTML = `${icon(on ? 'bookmarkF' : 'bookmark', 18)} ${on ? 'Added' : 'My List'}`;
      }
    });
    q('[data-act="syn"]')?.addEventListener('click', () => {
      expandedSyn = !expandedSyn;
      q('#syn')?.classList.toggle('clamped', !expandedSyn);
      const b = q('[data-act="syn"]'); if (b) b.textContent = expandedSyn ? 'Show less' : 'Show more';
    });
    q('[data-act="moreeps"]')?.addEventListener('click', () => { epLimit = items.length; paint(); });

    q('[data-act="play"]')?.addEventListener('click', () => {
      const target = playTarget();
      if (!target) return;
      if (target.ep.locked) {
        openUnlockSheet({
          dramaId: id, episode: target.ep, dramaTitle: d.title,
          onUnlocked: async () => {
            try { detail = await api.drama(id, true); } catch {}
            if (!ctx.alive()) return;
            ctx.navigate(`/watch/${id}/${target.ep.episode_number}`);
          },
        });
      } else {
        ctx.navigate(`/watch/${id}/${target.ep.episode_number}`);
      }
    });

    q('#ep-grid')?.addEventListener('click', (e) => {
      const tile = e.target.closest('[data-ep]');
      if (!tile) return;
      const ep = items.find((x) => String(x.id) === tile.dataset.ep);
      if (!ep) return;
      if (ep.locked) {
        openUnlockSheet({
          dramaId: id, episode: ep, dramaTitle: d.title,
          onUnlocked: async () => {
            try { detail = await api.drama(id, true); } catch {}
            if (!ctx.alive()) return;
            ctx.navigate(`/watch/${id}/${ep.episode_number}`);
          },
        });
      } else {
        ctx.navigate(`/watch/${id}/${ep.episode_number}`);
      }
    });
  }

  await load();
}
