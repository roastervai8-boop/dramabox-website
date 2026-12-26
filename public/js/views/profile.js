// Profile tab: account card, stats, preferences, data controls, about.
import { icon, esc, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { ensureAccount, currentAccount, signOut, loadCatalog, getCatalogSync } from '../state.js';
import { openLogin } from '../login.js';

export async function mount(el, ctx) {
  let destroyed = false;
  let me = currentAccount();
  let wasToken = Boolean(store.token);
  const alive = () => ctx.alive() && !destroyed;

  function aboutLine() {
    const c = getCatalogSync();
    const when = c && c.fetched_at ? new Date(c.fetched_at).toLocaleString() : '';
    return `Web clone v1.0 \u00b7 ${c ? c.items.length + ' dramas' : 'catalog loading\u2026'}${when ? ' \u00b7 catalog updated ' + when : ''}`;
  }

  function paint() {
    const favCount = store.favorites.length;
    const histCount = store.historyList().length;
    const prefs = store.prefs;
    const name = me ? (me.display_name || String(me.email || '').split('@')[0] || 'Member') : 'Guest';
    const letter = (name.trim()[0] || 'G').toUpperCase();
    const avatar = me && me.avatar_url
      ? `<img src="${esc(me.avatar_url)}" alt="">`
      : (me ? esc(letter) : icon('user', 34));

    el.innerHTML = `<div class="page">
      <div class="profile-head">
        <div class="avatar">${avatar}</div>
        <div class="profile-name">${esc(name)}</div>
        <div class="profile-sub">${me ? esc(me.email || 'Signed in') : 'Not signed in \u2014 list &amp; history stay on this device'}</div>
        ${me
          ? `<button class="btn-secondary" data-act="signout">${icon('user', 16)} Sign out</button>`
          : `<button class="btn-secondary" data-act="signin">${icon('mail', 16)} Sign in with email</button>`}
      </div>

      <div class="stats-row">
        <div class="stat"><div class="sv">${favCount}</div><div class="sl">Favorites</div></div>
        <div class="stat"><div class="sv">${histCount}</div><div class="sl">Watched</div></div>
        <div class="stat"><div class="sv">${me ? esc(Number(me.coins) || 0) : '\u2014'}</div><div class="sl">Coins</div></div>
        <div class="stat"><div class="sv">${me ? ((me.membership && me.membership.active) ? 'VIP' : 'Free') : 'Guest'}</div><div class="sl">Status</div></div>
      </div>

      <div class="menu">
        ${me ? `<div class="menu-row">
          <div class="m-ic">${icon('mail', 17)}</div>
          <div style="flex:1;min-width:0"><div class="m-label" style="word-break:break-all">${esc(me.email || 'Signed in')}</div><div class="m-sub">Account ID ${esc(me.public_id || '\u2014')}${me.invite_code ? ' \u00b7 invite ' + esc(me.invite_code) : ''}</div></div>
        </div>` : ''}
        <div class="menu-row">
          <div class="m-ic">${icon('play', 17)}</div>
          <div style="flex:1"><div class="m-label">Autoplay next episode</div><div class="m-sub">Starts the next episode when one ends</div></div>
          <label class="switch"><input type="checkbox" data-pref="autoplay" ${prefs.autoplay !== false ? 'checked' : ''} aria-label="Autoplay next episode"><span class="track"></span></label>
        </div>
        <div class="menu-row">
          <div class="m-ic">${icon('cc', 17)}</div>
          <div style="flex:1"><div class="m-label">Show subtitles</div><div class="m-sub">English captions during playback</div></div>
          <label class="switch"><input type="checkbox" data-pref="subtitles" ${prefs.subtitles !== false ? 'checked' : ''} aria-label="Show subtitles"><span class="track"></span></label>
        </div>
        <button class="menu-row" data-act="clear-history">
          <div class="m-ic">${icon('clock', 17)}</div>
          <div style="flex:1;text-align:left"><div class="m-label">Clear watch history</div><div class="m-sub">${histCount ? histCount + ' item' + (histCount === 1 ? '' : 's') + ' saved' : 'Nothing saved yet'}</div></div>
          <span class="chev">${icon('chevronRight', 18)}</span>
        </button>
        <button class="menu-row danger" data-act="reset-local">
          <div class="m-ic">${icon('trash', 17)}</div>
          <div style="flex:1;text-align:left"><div class="m-label">Reset local data</div><div class="m-sub">Favorites, history, progress, searches, preferences</div></div>
          <span class="chev">${icon('chevronRight', 18)}</span>
        </button>
        ${me ? `<button class="menu-row danger" data-act="signout">
          <div class="m-ic">${icon('user', 17)}</div>
          <div style="flex:1;text-align:left"><div class="m-label">Sign out</div><div class="m-sub">Keeps local list &amp; history on this device</div></div>
          <span class="chev">${icon('chevronRight', 18)}</span>
        </button>` : ''}
      </div>

      <div class="about-card">
        <div class="ab-title"><span class="logo-mark" style="width:24px;height:24px;border-radius:7px">${icon('play', 13)}</span> About this site</div>
        <p>A local, ad-free web recreation of the DramaBox app. Catalog, streams, subtitles, plans and accounts are fetched live from the public DramaBoxBox API through this machine\u2019s local proxy. No ad SDKs, no ad slots, no trackers, no analytics.</p>
        <span class="noads">${icon('shield', 13)} Zero ads \u2014 by construction</span>
        <p id="about-line" style="margin-top:10px">${esc(aboutLine())}</p>
      </div>
      <div style="height:8px"></div>
    </div>`;

    wire();
  }

  function wire() {
    el.querySelectorAll('[data-pref]').forEach((input) => {
      input.addEventListener('change', () => {
        store.setPref(input.dataset.pref, input.checked);
        toast(input.checked ? 'On' : 'Off');
      });
    });
    el.querySelectorAll('[data-act="signin"]').forEach((b) => b.addEventListener('click', () => {
      openLogin({ reason: 'Sign in to sync coins and unlocks. New accounts get <b>80 coins</b>.' });
    }));
    el.querySelectorAll('[data-act="signout"]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Sign out?', text: 'Your local My List and history stay on this device. Unlocked episodes remain on your account.', confirmLabel: 'Sign out' });
      if (!ok) return;
      signOut(); me = null; wasToken = false;
      toast('Signed out');
      if (alive()) paint();
    }));
    el.querySelector('[data-act="clear-history"]')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Clear watch history?', text: 'Removes all watch history and saved episode progress on this device. Your favorites and sign-in stay.', confirmLabel: 'Clear history' });
      if (!ok) return;
      store.clearHistory();
      toast('Watch history cleared');
      if (alive()) paint();
    });
    el.querySelector('[data-act="reset-local"]')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Reset local data?', text: 'Clears favorites, watch history, saved progress, recent searches and preferences on this device. Your sign-in is kept.', confirmLabel: 'Reset data' });
      if (!ok) return;
      store.resetLocal();
      toast('Local data reset');
      if (alive()) paint();
    });
  }

  const onAuth = () => { if (!alive()) return; me = currentAccount(); paint(); };
  window.addEventListener('dbx:auth', onAuth);

  paint();

  // refresh profile in background (validates token, updates coin count)
  ensureAccount(false).then(() => {
    if (!alive()) return;
    const acc = currentAccount();
    const tok = Boolean(store.token);
    if (tok !== wasToken || JSON.stringify(acc) !== JSON.stringify(me)) { me = acc; wasToken = tok; paint(); }
  }).catch(() => {});

  loadCatalog().then(() => {
    if (!alive()) return;
    const line = el.querySelector('#about-line');
    if (line) line.textContent = aboutLine();
  }).catch(() => {});

  return () => { destroyed = true; window.removeEventListener('dbx:auth', onAuth); };
}
