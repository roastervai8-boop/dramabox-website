// For You tab: vertical snap feed of short episodes, full-bleed HLS video, tap for sound.
import { icon, esc, fmtCount, toast, copyText } from '../ui.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { loadCatalog, buildFeed } from '../state.js';
import { attachHls } from '../player.js';
import { unlockFreeFlow } from '../unlock.js';
import { errorState } from '../components.js';

export async function mount(el, ctx) {
  let destroyed = false;
  let feedEl = null;
  let slides = [];
  let slideEls = [];
  let activeIndex = -1;
  let activationToken = 0;
  let scrollTimer = null;
  let feedScrollTop = 0;
  let muted = true;
  const pbCache = new Map();
  const posCache = new Map();

  const alive = () => ctx.alive() && !destroyed;

  function bgHtml(d) {
    return `<div class="fy-bg" style="background-image:url('${esc(d.cover_url || '')}')"></div>`;
  }

  function soundLabel() {
    return muted ? `${icon('mute', 15)} Tap for sound` : `${icon('volume', 15)} Sound on`;
  }

  function applySoundUI(slide) {
    const b = slide.querySelector('[data-act="sound"]');
    if (b) b.innerHTML = soundLabel();
  }

  function infoHtml(d, item) {
    const tags = (d.tags || []).filter((t) => String(t).toLowerCase() !== 'nsfw').slice(0, 2);
    if (!tags.length) tags.push('For You');
    return `<div class="fy-info">
      <div class="fy-tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>
      <div class="fy-title">${esc(d.title)}</div>
      <div class="fy-meta">Ep ${esc(item.epNumber)} \u00b7 ${esc(d.episode_count)} Eps \u00b7 ${esc(fmtCount(d.play_count))} plays</div>
      <div class="fy-syn">${esc(d.synopsis || '')}</div>
      <a class="fy-watch" href="#/drama/${d.id}">${icon('play', 15)} Watch full drama</a>
    </div>`;
  }

  function railHtml(d) {
    const fav = store.isFav(d.id);
    return `<div class="fy-rail">
      <button class="railbtn ${fav ? 'on' : ''}" data-act="fav"><span class="rb-ic">${icon(fav ? 'bookmarkF' : 'bookmark', 20)}</span><span data-el="favlbl">${fav ? 'Added' : 'My List'}</span></button>
      <button class="railbtn" data-act="share"><span class="rb-ic">${icon('share', 20)}</span><span>Share</span></button>
    </div>`;
  }

  function badgeHtml() {
    return `<div class="fy-badge">${icon('foryou', 18)} For You</div>`;
  }

  /* ---------------------------------------------------------- states */

  function buildLoading(slide, item) {
    slide._token = 0;
    slide.innerHTML = `${bgHtml(item.drama)}<div class="fy-progress"><i style="width:0%"></i></div><div class="fy-loader"><div class="spinner"></div></div>`;
  }

  function buildError(slide, item, msg) {
    slide._token = 0;
    slide.innerHTML = `${bgHtml(item.drama)}<div class="fy-err">
      <div class="spinner" style="animation:none;border-top-color:rgba(255,255,255,.3)"></div>
      <h3 style="font-size:17px;font-weight:800">Couldn't load this clip</h3>
      <p>${esc(msg || 'The stream link did not come back.')}</p>
      <div style="display:flex;gap:10px">
        <button class="btn-secondary" data-act="retry">${icon('refresh', 16)} Try again</button>
        <a class="btn-secondary" href="#/drama/${item.dramaId}">Details</a>
      </div>
    </div>`;
    const btn = slide.querySelector('[data-act="retry"]');
    if (btn) btn.addEventListener('click', () => {
      const key = item.dramaId + ':' + item.epNumber;
      pbCache.delete(key);
      const token = activationToken;
      if (activeIndex === Number(slide.dataset.i)) startSlide(slide, item, token);
    });
  }

  function buildPlayer(slide, item, cached, token) {
    const d = item.drama;
    const key = item.dramaId + ':' + item.epNumber;
    slide._token = token;
    slide.innerHTML = `${bgHtml(d)}
      <video class="fy-video" playsinline webkit-playsinline preload="auto"></video>
      <div class="fy-grad"></div>
      ${badgeHtml()}
      <button class="fy-sound" data-act="sound">${soundLabel()}</button>
      <div class="fy-center"><div class="fc-ic">${icon('play', 30)}</div></div>
      ${railHtml(d)}${infoHtml(d, item)}
      <div class="fy-progress"><i style="width:0%"></i></div>
      <div class="fy-loader" hidden><div class="spinner"></div></div>`;

    const video = slide.querySelector('video');
    const fill = slide.querySelector('.fy-progress i');
    const center = slide.querySelector('.fy-center');
    const loader = slide.querySelector('.fy-loader');
    const live = () => slide._token === token && !destroyed && ctx.alive();

    slide._hls = attachHls(video, cached.pb.url, {
      onError: () => { if (live()) { slide._token = 0; buildError(slide, item, 'The stream failed to load.'); } },
    });

    video.muted = muted;
    video.addEventListener('loadedmetadata', () => {
      if (!live()) return;
      const resume = posCache.get(key) || 0;
      if (resume > 2 && (!isFinite(video.duration) || resume < video.duration - 2)) {
        try { video.currentTime = resume; posCache.delete(key); } catch {}
      }
    });
    video.addEventListener('playing', () => { if (!live()) return; if (loader) loader.hidden = true; center.classList.remove('show'); });
    video.addEventListener('waiting', () => { if (!live()) return; if (loader) loader.hidden = false; });
    video.addEventListener('pause', () => { if (live()) center.classList.add('show'); });
    video.addEventListener('play', () => { if (live()) center.classList.remove('show'); });
    video.addEventListener('timeupdate', () => {
      if (!live() || !fill) return;
      const d2 = isFinite(video.duration) && video.duration > 0 ? video.duration : (Number(cached.pb.duration_seconds) || 1);
      fill.style.width = Math.min(100, (video.currentTime / d2) * 100) + '%';
    });
    video.addEventListener('ended', () => {
      if (!live()) return;
      posCache.delete(key);
      const i = Number(slide.dataset.i);
      const next = slideEls[i + 1];
      if (next) next.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else { try { video.currentTime = 0; } catch {} tryPlay(); }
    });

    const tryPlay = () => {
      if (!live()) return;
      video.muted = muted;
      const p = video.play();
      if (p && p.catch) p.catch(() => {
        if (!live()) return;
        if (!video.muted) {
          muted = true; video.muted = true; applySoundUI(slide);
          video.play().catch(() => {});
        }
      });
    };

    slide.querySelector('[data-act="sound"]')?.addEventListener('click', () => {
      muted = !muted;
      video.muted = muted;
      applySoundUI(slide);
      if (!muted) toast('Sound on');
    });
    slide.querySelector('[data-act="fav"]')?.addEventListener('click', (e) => {
      const on = store.toggleFav(d.id);
      const btn = e.currentTarget;
      btn.classList.toggle('on', on);
      const ic = btn.querySelector('.rb-ic'); if (ic) ic.innerHTML = icon(on ? 'bookmarkF' : 'bookmark', 20);
      const lb = btn.querySelector('[data-el="favlbl"]'); if (lb) lb.textContent = on ? 'Added' : 'My List';
      toast(on ? 'Added to My List' : 'Removed from My List');
    });
    slide.querySelector('[data-act="share"]')?.addEventListener('click', async () => {
      const ok = await copyText(`${d.title} \u00b7 DramaBox\n${location.origin}${location.pathname}#/drama/${d.id}`);
      toast(ok ? 'Link copied' : 'Could not copy the link');
    });

    // tap video: toggle play/pause (property assignment replaces handler on re-activation)
    slide.onclick = (e) => {
      if (!live() || e.target.closest('button, a')) return;
      if (video.paused) tryPlay(); else video.pause();
    };

    tryPlay();
  }

  function buildLocked(slide, item, cached, token) {
    const d = item.drama;
    const key = item.dramaId + ':' + item.epNumber;
    slide._token = token;
    slide.onclick = null;
    slide.innerHTML = `${bgHtml(d)}
      <div class="fy-grad"></div>
      ${badgeHtml()}
      <div class="fy-lock">
        <div class="fl-ring">${icon('lock', 28)}</div>
        <h3>Episode ${esc(item.epNumber)} is locked</h3>
        <p>${esc(d.title)}</p>
        <p>Unlock it free with one tap \u2014 no ad plays on this site.</p>
        <button class="btn-primary" data-act="unlock">${icon('play', 16)} Unlock free \u00b7 NO AD</button>
        <button class="btn-ghost" data-act="detail">View details</button>
      </div>`;
    slide.querySelector('[data-act="detail"]')?.addEventListener('click', () => ctx.navigate('/drama/' + item.dramaId));
    const btn = slide.querySelector('[data-act="unlock"]');
    if (btn) btn.addEventListener('click', async () => {
      btn.disabled = true;
      const r = await unlockFreeFlow(item.dramaId, cached.ep, {
        loginReason: `Sign in to unlock Episode ${item.epNumber} of \u201c${d.title}\u201d \u2014 free, no ads.`,
      });
      if (!(slide._token === token && !destroyed && ctx.alive())) return;
      if (!r.ok) { btn.disabled = false; if (!r.canceled) toast(r.error); return; }
      try {
        const fresh = await api.drama(item.dramaId, true);
        if (!(slide._token === token && !destroyed && ctx.alive())) return;
        const ep2 = (fresh.items || []).find((x) => x.id === cached.ep.id) || cached.ep;
        const pb = await api.playback(item.dramaId, ep2.id);
        if (!(slide._token === token && !destroyed && ctx.alive())) return;
        if (pb && pb.allowed === true) {
          const nc = { kind: 'ok', detail: fresh, ep: ep2, pb };
          pbCache.set(key, nc);
          buildPlayer(slide, item, nc, token);
        } else { btn.disabled = false; toast('Unlock did not go through \u2014 tap again'); }
      } catch (err) {
        btn.disabled = false;
        toast(err && err.message ? err.message : 'Could not load the clip after unlocking');
      }
    });
  }

  async function startSlide(slide, item, token) {
    const key = item.dramaId + ':' + item.epNumber;
    let cached = pbCache.get(key);
    if (!cached) {
      buildLoading(slide, item);
      try {
        const detail = await api.drama(item.dramaId, false);
        if (token !== activationToken || destroyed || !ctx.alive()) return;
        const ep = (detail.items || []).find((x) => x.episode_number === item.epNumber);
        if (!ep) throw new Error('Episode not found');
        if (ep.locked) cached = { kind: 'locked', detail, ep };
        else {
          const pb = await api.playback(item.dramaId, ep.id);
          if (token !== activationToken || destroyed || !ctx.alive()) return;
          cached = pb && pb.allowed === true ? { kind: 'ok', detail, ep, pb } : { kind: 'locked', detail, ep };
        }
        pbCache.set(key, cached);
      } catch (err) {
        if (token !== activationToken || destroyed || !ctx.alive()) return;
        buildError(slide, item, err && err.message);
        return;
      }
    }
    if (token !== activationToken || destroyed || !ctx.alive()) return;
    if (cached.kind === 'locked') buildLocked(slide, item, cached, token);
    else buildPlayer(slide, item, cached, token);
  }

  function destroySlide(i) {
    const slide = slideEls[i];
    const item = slides[i];
    if (!slide || !item) return;
    slide._token = 0;
    slide.onclick = null;
    if (slide._hls) { try { slide._hls.destroy(); } catch {} slide._hls = null; }
    const video = slide.querySelector('video');
    if (video) { try { video.pause(); } catch {} try { video.removeAttribute('src'); video.load(); } catch {} }
    slide.innerHTML = bgHtml(item.drama);
  }

  function deactivate(i) {
    const slide = slideEls[i];
    const item = slides[i];
    if (!slide || !item) return;
    const video = slide.querySelector('video');
    if (video && slide._token) {
      const t = Number(video.currentTime) || 0;
      const key = item.dramaId + ':' + item.epNumber;
      const cached = pbCache.get(key);
      if (t > 3 && cached && cached.ep) {
        const d = item.drama;
        const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : (Number(cached.pb.duration_seconds) || 0);
        const completed = dur > 0 && t >= dur - 1.5;
        if (completed) posCache.delete(key); else posCache.set(key, t);
        store.touchHistory(item.dramaId, {
          dramaId: item.dramaId, title: d.title, cover: d.cover_url,
          episodeNumber: item.epNumber, episodeId: cached.ep.id,
          position: Math.floor(t), duration: Math.floor(dur),
        });
        store.setProgress(item.dramaId, cached.ep.id, { position: Math.floor(t), duration: Math.floor(dur), completed });
        if (store.token) api.track('progress', cached.ep.id, t).catch(() => {});
      }
    }
    destroySlide(i);
  }

  function activate(i) {
    if (i < 0 || i >= slides.length || i === activeIndex) return;
    const prev = activeIndex;
    activeIndex = i;
    const token = ++activationToken;
    if (prev >= 0) deactivate(prev);
    const slide = slideEls[i];
    if (slide) startSlide(slide, slides[i], token);
  }

  /* ---------------------------------------------------------- mount body */

  el.innerHTML = `<div class="fy-feed"><div style="display:grid;place-items:center;height:100%"><div class="spinner"></div></div></div>`;
  feedEl = el.querySelector('.fy-feed');

  let onScroll = null;

  function showFeedError(msg) {
    feedEl.innerHTML = errorState(msg, 'fy-retry');
    feedEl.querySelector('#fy-retry')?.addEventListener('click', () => mount(el, ctx));
  }

  let catalog;
  try { catalog = await loadCatalog(); }
  catch (err) { if (alive()) showFeedError('Could not load the For You feed. Is the local server running?'); return cleanup(); }
  if (!alive()) return cleanup();

  slides = buildFeed(catalog);
  if (!slides.length) { showFeedError('No clips are available right now.'); return cleanup(); }

  feedEl.innerHTML = slides.map((s, i) => `<section class="fy-slide" data-i="${i}">${bgHtml(s.drama)}</section>`).join('');
  slideEls = [...feedEl.querySelectorAll('.fy-slide')];

  onScroll = () => {
    if (scrollTimer) return;
    scrollTimer = setTimeout(() => {
      scrollTimer = null;
      const h = Math.max(1, feedEl.clientHeight);
      const i = Math.round(feedEl.scrollTop / h);
      if (i !== activeIndex) activate(i);
      feedScrollTop = feedEl.scrollTop;
    }, 90);
  };
  feedEl.addEventListener('scroll', onScroll, { passive: true });
  activate(0);

  function cleanup() {
    return () => {
      destroyed = true;
      activationToken += 1;
      if (scrollTimer) { clearTimeout(scrollTimer); scrollTimer = null; }
      if (feedEl && onScroll) feedEl.removeEventListener('scroll', onScroll);
      if (activeIndex >= 0) { try { deactivate(activeIndex); } catch {} }
      for (const sl of slideEls) {
        if (sl && sl._hls) { try { sl._hls.destroy(); } catch {} sl._hls = null; }
      }
    };
  }
  void feedScrollTop;
  return cleanup();
}
