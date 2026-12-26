// Watch page: full-screen 9:16 HLS player with resume, subtitles, episodes sheet, auto-next.
import { icon, esc, fmtTime, toast, openSheet, copyText } from '../ui.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { ensureAccount } from '../state.js';
import { attachHls, makeCueFinder, playWithSoundFallback } from '../player.js';
import { openLogin } from '../login.js';
import { openUnlockSheet, unlockFreeFlow, friendlyUnlockErr } from '../unlock.js';

const SPEEDS = [1, 1.25, 1.5, 2];

export async function mount(el, ctx) {
  const dramaId = Number(ctx.params.dramaId);
  const startEp = Math.max(1, Number(ctx.params.ep) || 1);

  let destroyed = false;
  let playerLive = false;
  let detail = null;
  let ep = null;
  let playback = null;
  let hls = null;
  let cuesFind = () => null;
  let showSubs = store.prefs.subtitles !== false;
  let lastCue = '';
  let lastCueAt = -1;
  let speed = 1;
  let controlsTimer = null;
  let countdownTimer = null;
  let started = false;
  let endedShown = false;
  let dragging = false;
  let dragRatio = 0;
  let lastTrackAt = 0;
  let lastSaveAt = 0;
  let lastTapAt = 0;
  let tapTimer = null;

  const alive = () => ctx.alive() && !destroyed;
  const qs = (s) => el.querySelector(s);
  const items = () => (detail && detail.items) || [];
  const epIndex = () => items().findIndex((x) => x.id === ep.id);

  function dur() {
    const v = qs('#w-video');
    if (v && Number.isFinite(v.duration) && v.duration > 0) return v.duration;
    return Number(playback && playback.duration_seconds) || Number(ep && ep.duration_seconds) || 0;
  }

  function clearTimers() {
    if (controlsTimer) { clearTimeout(controlsTimer); controlsTimer = null; }
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    if (tapTimer) { clearTimeout(tapTimer); tapTimer = null; }
  }

  function cleanupPlayer() {
    playerLive = false;
    clearTimers();
    if (hls) { try { hls.destroy(); } catch {} hls = null; }
    const v = qs('#w-video');
    if (v) {
      try { v.pause(); } catch {}
      try { v.removeAttribute('src'); v.load(); } catch {}
    }
  }

  /* ---------------------------------------------------------- progress / save */

  function paintProgress(ratioOverride) {
    const v = qs('#w-video');
    const fill = qs('#w-fill');
    if (!fill) return;
    const d = dur();
    const r = ratioOverride != null ? ratioOverride : (v && d ? Math.min(1, v.currentTime / d) : 0);
    const pct = Math.max(0, Math.min(100, r * 100));
    fill.style.width = pct + '%';
    const thumb = qs('#w-thumb'); if (thumb) thumb.style.left = pct + '%';
    const cur = qs('#w-cur'); if (cur) cur.textContent = fmtTime(v ? v.currentTime : 0);
    const durEl = qs('#w-dur'); if (durEl) durEl.textContent = fmtTime(d);
    const buf = qs('#w-buf');
    if (buf && v) {
      try {
        let end = 0;
        for (let i = 0; i < v.buffered.length; i++) {
          if (v.buffered.start(i) <= v.currentTime + 0.5 && v.buffered.end(i) > end) end = v.buffered.end(i);
        }
        buf.style.width = (d && d > 0 ? Math.min(100, (end / d) * 100) : 0) + '%';
      } catch {}
    }
  }

  function saveLocal(force = false) {
    const v = qs('#w-video');
    if (!v || !ep || !detail || !playerLive) return;
    const now = Date.now();
    if (!force && now - lastSaveAt < 1000) return;
    lastSaveAt = now;
    const t = Number(v.currentTime) || 0;
    const d = dur();
    if (t <= 0.5 && !endedShown) return;
    store.setProgress(dramaId, ep.id, { position: Math.floor(t), duration: Math.floor(d), completed: endedShown });
    const dd = detail.drama;
    store.touchHistory(dramaId, {
      dramaId, title: dd.title, cover: dd.cover_url,
      episodeNumber: ep.episode_number, episodeId: ep.id,
      position: Math.floor(t), duration: Math.floor(d),
    });
  }

  function track(kind) {
    const v = qs('#w-video');
    if (!store.token || !ep) return;
    lastTrackAt = Date.now();
    api.track(kind, ep.id, v ? v.currentTime : 0).catch(() => {});
  }

  /* ---------------------------------------------------------- controls */

  function showControls() {
    const w = qs('#watch');
    if (w) w.classList.remove('controls-hidden');
    scheduleHide();
  }

  function scheduleHide() {
    if (controlsTimer) { clearTimeout(controlsTimer); controlsTimer = null; }
    const v = qs('#w-video');
    if (!v || v.paused || endedShown) return;
    controlsTimer = setTimeout(() => {
      const w = qs('#watch');
      const vv = qs('#w-video');
      if (w && vv && !vv.paused && !endedShown) w.classList.add('controls-hidden');
    }, 3200);
  }

  function setPlayingUI(playing) {
    const toggle = qs('#w-toggle');
    const center = qs('#w-center');
    if (toggle) toggle.innerHTML = icon(playing ? 'pause' : 'play', 26);
    if (center) {
      center.classList.toggle('hidden', playing || endedShown);
      const cb = center.querySelector('button');
      if (cb) cb.innerHTML = icon(playing ? 'pause' : 'play', 30);
    }
  }

  function togglePlay() {
    const v = qs('#w-video');
    if (!v || endedShown) return;
    if (v.paused) { v.play().catch(() => {}); } else { v.pause(); }
  }

  function seekBy(sec) {
    const v = qs('#w-video');
    if (!v) return;
    const d = dur();
    v.currentTime = Math.max(0, Math.min(Math.max(0, d - 0.15), (v.currentTime || 0) + sec));
    lastCueAt = -1;
    showControls();
  }

  function flashHint(text) {
    const w = qs('#watch');
    if (!w) return;
    const old = w.querySelector('.w-hint');
    if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'w-hint';
    d.textContent = text;
    w.appendChild(d);
    setTimeout(() => { try { d.remove(); } catch {} }, 700);
  }

  function applySubs() {
    const ccBtn = qs('[data-act="cc"]');
    if (ccBtn) {
      ccBtn.classList.toggle('on', showSubs);
      ccBtn.classList.toggle('off', !showSubs);
    }
    const s = qs('#w-subs');
    if (s && !showSubs) s.textContent = '';
    lastCue = '';
    lastCueAt = -1;
  }

  function applyMuteUI() {
    const v = qs('#w-video');
    const btn = qs('[data-act="mute"]');
    if (btn && v) btn.innerHTML = icon(v.muted || v.volume === 0 ? 'mute' : 'volume', 20);
  }

  function applyFavUI() {
    const on = store.isFav(dramaId);
    const r = qs('[data-act="fav"]');
    if (!r) return;
    r.classList.toggle('on', on);
    const ic = r.querySelector('.rb-ic'); if (ic) ic.innerHTML = icon(on ? 'bookmarkF' : 'bookmark', 20);
    const lb = r.querySelector('[data-el="favlbl"]'); if (lb) lb.textContent = on ? 'Added' : 'My List';
  }

  function updateSubs(t) {
    const s = qs('#w-subs');
    if (!s) return;
    if (!showSubs) return;
    if (Math.abs(t - lastCueAt) < 0.04) return;
    lastCueAt = t;
    const cue = cuesFind(t);
    const txt = cue ? cue.text : '';
    if (txt !== lastCue) { s.textContent = txt; lastCue = txt; }
  }

  /* ---------------------------------------------------------- boot / lock */

  function destroyOverlay() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    const o = qs('#w-overlay');
    if (o) o.innerHTML = '';
  }

  function renderSimpleError(title, msg) {
    const cover = (detail && detail.drama && detail.drama.cover_url) || '';
    el.innerHTML = `<div class="watch"><div class="watch-bg" style="background-image:url('${esc(cover)}')"></div>
      <div class="w-error"><h3>${esc(title)}</h3><p>${esc(msg || '')}</p>
      <div style="display:flex;gap:10px"><button class="btn-primary" data-act="retry">${icon('refresh', 17)} Try again</button><button class="btn-secondary" data-act="back">Go back</button></div></div></div>`;
    qs('[data-act="retry"]')?.addEventListener('click', () => boot());
    qs('[data-act="back"]')?.addEventListener('click', () => ctx.back());
  }

  function showPlayerError(title, msg) {
    const o = qs('#w-overlay');
    const l = qs('#w-loading'); if (l) l.hidden = true;
    if (!o) { renderSimpleError(title, msg); return; }
    o.innerHTML = `<div class="w-error"><h3>${esc(title)}</h3><p>${esc(msg || '')}</p>
      <div style="display:flex;gap:10px"><button class="btn-primary" data-act="retry">${icon('refresh', 17)} Try again</button><button class="btn-secondary" data-act="detail">Details</button></div></div>`;
    o.querySelector('[data-act="retry"]')?.addEventListener('click', () => { cleanupPlayer(); destroyOverlay(); boot(); });
    o.querySelector('[data-act="detail"]')?.addEventListener('click', () => ctx.navigate(`/drama/${dramaId}`));
  }

  async function boot() {
    cleanupPlayer();
    destroyOverlay();
    started = false; endedShown = false;
    el.innerHTML = `<div class="watch"><div class="watch-bg"></div><div class="w-loading"><div class="spinner"></div><div class="lbl">Loading episode\u2026</div></div></div>`;
    try { detail = await api.drama(dramaId, true); }
    catch (err) { if (alive()) renderSimpleError('Could not load this drama', err && err.message); return; }
    if (!alive()) return;
    const list = items();
    ep = list.find((x) => x.episode_number === startEp) || list[0] || null;
    if (!ep) { renderSimpleError('No episodes found', 'This drama has no playable episodes.'); return; }
    if (ep.locked) { renderLock(); return; }
    await startEpisode();
  }

  async function startEpisode() {
    renderShell();
    try { playback = await api.playback(dramaId, ep.id); }
    catch (err) { if (alive()) showPlayerError('Could not start playback', err && err.message ? err.message : 'Network error.'); return; }
    if (!alive()) return;
    if (!playback || playback.allowed !== true) {
      try { detail = await api.drama(dramaId, true); const it = items().find((x) => x.id === ep.id); if (it) ep = it; } catch {}
      if (!alive()) return;
      if (ep.locked) renderLock();
      else showPlayerError('Playback is not allowed', (playback && playback.reason) || 'This episode is locked.');
      return;
    }
    beginPlayback();
  }

  function renderLock() {
    playerLive = false;
    if (hls) { try { hls.destroy(); } catch {} hls = null; }
    const d = detail.drama;
    const list = items();
    const idx = list.findIndex((x) => x.id === ep.id);
    const next = list[idx + 1] || null;
    const price = (ep.unlock && ep.unlock.coin_price) || d.coin_price_per_episode || 5;
    const freeCount = Number(d.free_episode_count) || 0;
    const coins = store.account && Number.isFinite(Number(store.account.coins)) ? Number(store.account.coins) : null;

    el.innerHTML = `<div class="watch"><div class="lock-screen">
      <div class="lock-bg" style="background-image:url('${esc(d.cover_url || '')}')"></div>
      <div class="lock-shade"></div>
      <div class="lock-top">
        <button class="iconbtn plain" data-act="back" aria-label="Back">${icon('back', 22)}</button>
        <div class="lt-title">${esc(d.title)} \u00b7 Ep ${esc(ep.episode_number)}</div>
        <button class="iconbtn plain" data-act="detail" aria-label="Details">${icon('info', 21)}</button>
      </div>
      <div class="lock-wrap">
        <div class="lock-ring">${icon('lock', 34)}</div>
        <h2>Episode ${esc(ep.episode_number)} is locked</h2>
        <div class="lock-ep">${esc(d.title)}</div>
        <p class="lock-desc">Unlock this episode instantly \u2014 free, no ad plays, no waiting. It stays unlocked on your account.</p>
        <div class="lock-actions">
          <button class="btn-primary wide" data-act="unlock">${icon('play', 18)} Unlock free <span class="unlock-free-tag">NO AD</span></button>
          <button class="btn-secondary wide" data-act="coin">Use ${esc(price)} coins${coins != null ? ` \u00b7 balance ${esc(coins)}` : ''}</button>
          ${next && !next.locked ? `<button class="btn-ghost" data-act="skip">Skip to Episode ${esc(next.episode_number)}</button>` : ''}
        </div>
        <div class="form-err" data-el="err" hidden style="margin-top:12px"></div>
        <p class="lock-note">${freeCount ? `Episodes 1\u2013${esc(Math.min(freeCount, list.length))} are free for everyone. ` : ''}Unlocking takes one tap after a quick email sign-in \u2014 no card, no subscription, no ads on this site.</p>
      </div>
    </div></div>`;

    const errEl = qs('[data-el="err"]');
    const showErr = (m) => { if (errEl) { errEl.textContent = m || ''; errEl.hidden = !m; } };

    qs('[data-act="back"]')?.addEventListener('click', () => ctx.back());
    qs('[data-act="detail"]')?.addEventListener('click', () => ctx.navigate(`/drama/${dramaId}`));
    qs('[data-act="skip"]')?.addEventListener('click', () => {
      if (next) ctx.navigate(`/watch/${dramaId}/${next.episode_number}`, { replace: true });
    });

    async function reloadAndPlay() {
      try { detail = await api.drama(dramaId, true); } catch {}
      if (!alive()) return;
      const it = items().find((x) => x.id === ep.id);
      if (it) ep = it;
      if (!ep.locked) await startEpisode();
      else renderLock();
    }

    qs('[data-act="unlock"]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      showErr('');
      if (!store.token) {
        const r = await unlockFreeFlow(dramaId, ep, {
          loginReason: `Sign in to unlock Episode ${ep.episode_number} of \u201c${d.title}\u201d \u2014 free, no ads.`,
        });
        if (!alive()) return;
        if (r.ok) { toast('Episode unlocked \u2014 no ad needed'); await reloadAndPlay(); }
        else if (!r.canceled) showErr(r.error);
        return;
      }
      btn.disabled = true;
      try {
        await api.unlockAd(ep.id, dramaId);
        store.addUnlocked(ep.id);
        toast('Episode unlocked \u2014 no ad needed');
        ensureAccount(true).catch(() => {});
        await reloadAndPlay();
      } catch (err) {
        if (!alive()) return;
        showErr(friendlyUnlockErr(err));
        btn.disabled = false;
      }
    });

    qs('[data-act="coin"]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      showErr('');
      if (!store.token) {
        const ok = await openLogin({ reason: 'Sign in to use coins for this episode.' });
        if (!ok || !alive()) return;
        renderLock();
        return;
      }
      btn.disabled = true;
      try {
        await api.unlockCoin(ep.id);
        store.addUnlocked(ep.id);
        toast('Episode unlocked with coins');
        ensureAccount(true).catch(() => {});
        await reloadAndPlay();
      } catch (err) {
        if (!alive()) return;
        const dd = err && err.data && err.data.detail;
        showErr(dd && typeof dd === 'object' && dd.need != null
          ? `Not enough coins \u2014 you need ${dd.need}, you have ${dd.have}.`
          : friendlyUnlockErr(err));
        btn.disabled = false;
      }
    });
  }

  /* ---------------------------------------------------------- player shell */

  function renderShell() {
    const d = detail.drama;
    const list = items();
    const idx = list.findIndex((x) => x.id === ep.id);
    const fav = store.isFav(dramaId);
    const epName = ep.title && !/^episode\s*\d+$/i.test(String(ep.title).trim()) ? ` \u00b7 ${ep.title}` : '';

    el.innerHTML = `<div class="watch" id="watch">
      <div class="watch-bg" style="background-image:url('${esc(d.cover_url || '')}')"></div>
      <video id="w-video" playsinline webkit-playsinline preload="auto"></video>
      <div class="w-subs" id="w-subs"></div>

      <div class="watch-top">
        <button class="iconbtn" data-act="back" aria-label="Back">${icon('back', 22)}</button>
        <div class="wt-title">
          <div class="wt-name">${esc(d.title)}</div>
          <div class="wt-ep">Ep ${esc(ep.episode_number)}${epName ? esc(epName) : ''}</div>
        </div>
        <button class="iconbtn" data-act="cc" aria-label="Toggle subtitles">${icon('cc', 20)}</button>
        <button class="iconbtn" data-act="mute" aria-label="Mute">${icon('volume', 20)}</button>
      </div>

      <div class="watch-center hidden" id="w-center"><button aria-label="Play or pause">${icon('play', 30)}</button></div>

      <div class="watch-rail">
        <button class="railbtn ${fav ? 'on' : ''}" data-act="fav"><span class="rb-ic">${icon(fav ? 'bookmarkF' : 'bookmark', 20)}</span><span data-el="favlbl">${fav ? 'Added' : 'My List'}</span></button>
        <button class="railbtn" data-act="share"><span class="rb-ic">${icon('share', 20)}</span><span>Share</span></button>
      </div>

      <div class="watch-bottom">
        <div class="w-progress" id="w-progress" aria-label="Seek"><div class="track" id="w-track">
          <div class="buf" id="w-buf"></div><div class="fill" id="w-fill"></div><div class="thumb" id="w-thumb"></div>
        </div></div>
        <div class="w-times">
          <div><span id="w-cur">0:00</span> / <span id="w-dur">0:00</span></div>
          <div class="right"><button class="w-pill" data-act="speed" id="w-speed">${speed}x</button></div>
        </div>
        <div class="w-actions">
          <div class="w-transport">
            <button class="wbtn" data-act="prev" id="w-prev" aria-label="Previous episode" ${idx <= 0 ? 'disabled' : ''}>${icon('prev', 24)}</button>
            <button class="wbtn big" data-act="toggle" id="w-toggle" aria-label="Play or pause">${icon('play', 26)}</button>
            <button class="wbtn" data-act="next" id="w-next" aria-label="Next episode" ${idx < 0 || idx >= list.length - 1 ? 'disabled' : ''}>${icon('next', 24)}</button>
          </div>
          <button class="eps-btn" data-act="episodes">${icon('list', 16)} Episodes</button>
        </div>
      </div>

      <div class="w-loading" id="w-loading"><div class="spinner"></div><div class="lbl">Loading stream\u2026</div></div>
      <div id="w-overlay"></div>
    </div>`;
    wireShell();
    applySubs();
    applyMuteUI();
    setPlayingUI(false);
  }

  function wireShell() {
    const w = qs('#watch');
    const v = qs('#w-video');
    if (!w || !v) return;

    qs('[data-act="back"]').addEventListener('click', () => ctx.back());
    qs('[data-act="toggle"]').addEventListener('click', togglePlay);
    qs('#w-center button').addEventListener('click', togglePlay);
    qs('[data-act="cc"]').addEventListener('click', () => {
      showSubs = !showSubs;
      store.setPref('subtitles', showSubs);
      applySubs();
      if (showSubs) updateSubs(v.currentTime || 0);
      toast(showSubs ? 'Subtitles on' : 'Subtitles off');
      showControls();
    });
    qs('[data-act="mute"]').addEventListener('click', () => { v.muted = !v.muted; applyMuteUI(); showControls(); });
    qs('[data-act="speed"]').addEventListener('click', () => {
      speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
      v.playbackRate = speed;
      const p = qs('#w-speed'); if (p) p.textContent = speed + 'x';
      showControls();
    });
    qs('[data-act="prev"]').addEventListener('click', () => goEp(-1));
    qs('[data-act="next"]').addEventListener('click', () => goEp(1));
    qs('[data-act="episodes"]').addEventListener('click', openEpisodesSheet);
    qs('[data-act="fav"]').addEventListener('click', () => {
      const on = store.toggleFav(dramaId);
      applyFavUI();
      toast(on ? 'Added to My List' : 'Removed from My List');
      showControls();
    });
    qs('[data-act="share"]').addEventListener('click', async () => {
      const ok = await copyText(`${detail.drama.title} \u2014 Episode ${ep.episode_number} \u00b7 DramaBox\n${location.href}`);
      toast(ok ? 'Link copied' : 'Could not copy the link');
      showControls();
    });

    const prog = qs('#w-progress');
    const trackEl = qs('#w-track');
    const ratioAt = (e) => { const r = trackEl.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))); };
    prog.addEventListener('pointerdown', (e) => {
      if (!dur()) return;
      dragging = true; dragRatio = ratioAt(e); prog.classList.add('dragging');
      try { prog.setPointerCapture(e.pointerId); } catch {}
      paintProgress(dragRatio); showControls();
    });
    prog.addEventListener('pointermove', (e) => { if (!dragging) return; dragRatio = ratioAt(e); paintProgress(dragRatio); });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false; prog.classList.remove('dragging');
      const d = dur();
      if (d > 0 && v.readyState >= 1) { v.currentTime = dragRatio * d; lastCueAt = -1; }
    };
    prog.addEventListener('pointerup', endDrag);
    prog.addEventListener('pointercancel', endDrag);

    // tap video: single tap toggles controls, double tap seeks ±10s
    w.addEventListener('click', (e) => {
      if (e.target.closest('button, .w-progress, .watch-top, .watch-bottom, .watch-rail, .w-end, .w-error')) return;
      const rect = w.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const now = performance.now();
      if (now - lastTapAt < 280) {
        if (tapTimer) { clearTimeout(tapTimer); tapTimer = null; }
        lastTapAt = 0;
        const dir = x < rect.width / 2 ? -1 : 1;
        seekBy(dir * 10);
        flashHint(dir < 0 ? '\u00ab 10s' : '10s \u00bb');
        return;
      }
      lastTapAt = now;
      tapTimer = setTimeout(() => {
        tapTimer = null;
        if (w.classList.contains('controls-hidden')) showControls();
        else {
          if (controlsTimer) { clearTimeout(controlsTimer); controlsTimer = null; }
          w.classList.add('controls-hidden');
        }
      }, 240);
    });
    w.addEventListener('pointermove', () => { if (!dragging && playerLive) showControls(); });
  }

  /* ---------------------------------------------------------- playback */

  function beginPlayback() {
    const v = qs('#w-video');
    if (!v) return;
    playerLive = true;
    lastTrackAt = 0;
    const lang = playback.subtitle_lang || 'en';
    const byLang = playback.subtitles_by_lang || {};
    cuesFind = makeCueFinder(byLang[lang] || byLang.en || playback.cues || []);
    applySubs();
    const loading = qs('#w-loading');

    hls = attachHls(v, playback.url, {
      onError: () => { if (alive() && playerLive) showPlayerError('Stream failed to load', 'The video CDN refused the stream or the link expired.'); },
    });

    const local = store.getProgress(dramaId, ep.id);
    let resumePos = 0;
    if (local && Number(local.position) > 3 && !local.completed) resumePos = Number(local.position);
    else if (Number(ep.progress_seconds) > 3) resumePos = Number(ep.progress_seconds);
    else if (detail.resume && detail.resume.episode_id === ep.id && Number(detail.resume.position_seconds) > 3) resumePos = Number(detail.resume.position_seconds);
    let resumed = false;
    const tryResume = () => {
      if (resumed) return;
      resumed = true;
      const d = dur();
      if (resumePos > 3 && (!d || resumePos < d - 5)) {
        try { v.currentTime = resumePos; toast(`Resumed from ${fmtTime(resumePos)}`); } catch {}
      }
    };
    v.addEventListener('loadedmetadata', tryResume);
    v.addEventListener('durationchange', () => paintProgress());
    v.addEventListener('waiting', () => { if (playerLive && loading) loading.hidden = false; });
    v.addEventListener('playing', () => { if (loading) loading.hidden = true; setPlayingUI(true); });
    v.addEventListener('canplay', () => {
      if (loading) loading.hidden = true;
      if (started || !playerLive) return;
      started = true;
      playWithSoundFallback(v).then((r) => {
        if (!playerLive) return;
        applyMuteUI();
        if (r.blocked) { toast('Tap play to start'); setPlayingUI(false); }
        else if (r.muted) toast('Tap the speaker to unmute');
      });
    });
    v.addEventListener('play', () => { setPlayingUI(true); scheduleHide(); if (!lastTrackAt) track('start'); });
    v.addEventListener('pause', () => { if (endedShown) return; setPlayingUI(false); showControls(); saveLocal(true); });
    v.addEventListener('ended', onEnded);
    v.addEventListener('error', () => { if (alive() && playerLive) showPlayerError('Playback error', 'The video element reported an error.'); });
    v.addEventListener('timeupdate', () => {
      if (!playerLive) return;
      paintProgress();
      updateSubs(v.currentTime);
      saveLocal(false);
      if (Date.now() - lastTrackAt > 10000) track('progress');
    });
    paintProgress();
  }

  function goEp(delta) {
    const list = items();
    const idx = list.findIndex((x) => x.id === ep.id);
    const target = list[idx + delta];
    if (!target) return;
    if (target.locked) {
      openUnlockSheet({
        dramaId, episode: target, dramaTitle: detail.drama.title,
        onUnlocked: () => ctx.navigate(`/watch/${dramaId}/${target.episode_number}`, { replace: true }),
      });
    } else {
      ctx.navigate(`/watch/${dramaId}/${target.episode_number}`, { replace: true });
    }
  }

  function openEpisodesSheet() {
    const list = items();
    const d = detail.drama;
    const freeCount = list.filter((x) => x.free).length || Number(d.free_episode_count) || 0;
    const tiles = list.map((it) => {
      const local = store.getProgress(dramaId, it.id);
      const done = !!(it.completed || (local && local.completed));
      const cls = ['ep-tile'];
      if (it.locked) cls.push('locked');
      if (it.id === ep.id) cls.push('current');
      if (it.free) cls.push('free');
      if (done && it.id !== ep.id) cls.push('done');
      return `<button class="${cls.join(' ')}" data-ep="${it.id}" title="${it.locked ? 'Locked' : it.free ? 'Free' : 'Unlocked'}">
        <span>${esc(it.episode_number)}</span>
        ${it.locked ? `<span class="lk">${icon('lock', 11)}</span>` : ''}
        ${done && it.id !== ep.id ? `<span class="ck">${icon('check', 11)}</span>` : ''}
      </button>`;
    }).join('');
    openSheet({
      html: `<div class="sheet-head"><h2>Episodes</h2><span class="sheet-sub">${list.length} total \u00b7 first ${freeCount} free</span></div>
        <div class="ep-legend"><span><i class="l"></i>Locked</span><span><i class="f"></i>Free</span><span><i class="c"></i>Now playing</span></div>
        <div class="ep-sheet-grid">${tiles}</div>`,
      onMount(sheetEl, close) {
        sheetEl.querySelector('.ep-sheet-grid').addEventListener('click', (e) => {
          const b = e.target.closest('[data-ep]');
          if (!b) return;
          const target = list.find((x) => String(x.id) === b.dataset.ep);
          if (!target) return;
          close();
          if (target.id === ep.id) return;
          if (target.locked) {
            openUnlockSheet({
              dramaId, episode: target, dramaTitle: d.title,
              onUnlocked: () => ctx.navigate(`/watch/${dramaId}/${target.episode_number}`, { replace: true }),
            });
          } else {
            ctx.navigate(`/watch/${dramaId}/${target.episode_number}`, { replace: true });
          }
        });
      },
    });
  }

  function onEnded() {
    if (!playerLive) return;
    endedShown = true;
    if (controlsTimer) { clearTimeout(controlsTimer); controlsTimer = null; }
    const d = dur();
    store.setProgress(dramaId, ep.id, { position: Math.floor(d), duration: Math.floor(d), completed: true });
    store.touchHistory(dramaId, {
      dramaId, title: detail.drama.title, cover: detail.drama.cover_url,
      episodeNumber: ep.episode_number, episodeId: ep.id,
      position: Math.floor(d), duration: Math.floor(d),
    });
    track('complete');
    setPlayingUI(false);
    showEndOverlay();
  }

  function replay() {
    destroyOverlay();
    endedShown = false;
    const v = qs('#w-video');
    if (!v) return;
    try { v.currentTime = 0; } catch {}
    lastCueAt = -1;
    v.play().catch(() => {});
    setPlayingUI(true);
    showControls();
  }

  function showEndOverlay() {
    const o = qs('#w-overlay');
    if (!o) return;
    const d = detail.drama;
    const list = items();
    const idx = list.findIndex((x) => x.id === ep.id);
    const next = list[idx + 1] || null;
    const autoplayOn = store.prefs.autoplay !== false;
    const w = qs('#watch');
    if (w) w.classList.remove('controls-hidden');

    if (next) {
      const locked = !!next.locked;
      const cleanTitle = String(next.title || '').replace(/^episode\s*\d+\s*[:\-\u00b7]?\s*/i, '').trim();
      o.innerHTML = `<div class="w-end">
        <div class="end-kicker">Up next</div>
        <h3>Episode ${esc(next.episode_number)}${cleanTitle ? ` \u00b7 ${esc(cleanTitle)}` : ''}</h3>
        <p>${esc(d.title)}</p>
        <div class="end-actions">
          <button class="btn-primary wide" data-act="end-next">${icon('play', 18)} ${locked ? `Unlock Ep ${esc(next.episode_number)} free` : `Play Episode ${esc(next.episode_number)}`}</button>
          <button class="btn-secondary wide" data-act="end-replay">${icon('refresh', 17)} Replay</button>
          <button class="btn-ghost" data-act="end-detail">Back to details</button>
        </div>
        ${locked
          ? '<div class="countdown">Next episode is locked \u2014 unlock it free, no ads.</div>'
          : autoplayOn ? '<div class="countdown" data-el="cd">Playing next in 5\u2026</div>' : ''}
      </div>`;
      const goNext = () => {
        if (locked) {
          openUnlockSheet({ dramaId, episode: next, dramaTitle: d.title, onUnlocked: () => ctx.navigate(`/watch/${dramaId}/${next.episode_number}`, { replace: true }) });
        } else {
          ctx.navigate(`/watch/${dramaId}/${next.episode_number}`, { replace: true });
        }
      };
      o.querySelector('[data-act="end-next"]')?.addEventListener('click', () => { if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; } goNext(); });
      o.querySelector('[data-act="end-replay"]')?.addEventListener('click', replay);
      o.querySelector('[data-act="end-detail"]')?.addEventListener('click', () => ctx.navigate(`/drama/${dramaId}`));
      if (!locked && autoplayOn) {
        let left = 5;
        const cd = o.querySelector('[data-el="cd"]');
        countdownTimer = setInterval(() => {
          left -= 1;
          if (left <= 0) {
            clearInterval(countdownTimer); countdownTimer = null;
            if (playerLive && endedShown) goNext();
            return;
          }
          if (cd) cd.textContent = `Playing next in ${left}\u2026`;
        }, 1000);
      }
    } else {
      o.innerHTML = `<div class="w-end">
        <div class="end-kicker">Completed</div>
        <h3>${esc(d.title)}</h3>
        <p>You finished all ${list.length} episodes.</p>
        <div class="end-actions">
          <button class="btn-primary wide" data-act="end-detail">${icon('back', 18)} Back to details</button>
          <button class="btn-secondary wide" data-act="end-replay">${icon('refresh', 17)} Replay episode</button>
        </div>
      </div>`;
      o.querySelector('[data-act="end-detail"]')?.addEventListener('click', () => ctx.navigate(`/drama/${dramaId}`));
      o.querySelector('[data-act="end-replay"]')?.addEventListener('click', replay);
    }
  }

  /* ---------------------------------------------------------- keyboard */

  function toggleFullscreen() {
    const w = qs('#watch');
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); }
    else if (w && w.requestFullscreen) w.requestFullscreen().catch(() => {});
  }

  function onKey(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (document.querySelector('.sheet-backdrop')) return;
    const v = qs('#w-video');
    if (!v || !document.body.contains(v)) return;
    if (e.key === ' ' || e.key === 'k' || e.key === 'K') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); seekBy(-5); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); seekBy(5); }
    else if (e.key === 'm' || e.key === 'M') { v.muted = !v.muted; applyMuteUI(); }
    else if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); }
  }

  function onVisibility() {
    if (!document.hidden) return;
    saveLocal(true);
    const v = qs('#w-video');
    if (store.token && playerLive && ep && v) api.track('progress', ep.id, v.currentTime || 0).catch(() => {});
  }

  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVisibility);

  await boot();

  return () => {
    destroyed = true;
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVisibility);
    saveLocal(true);
    cleanupPlayer();
    destroyOverlay();
  };
}
