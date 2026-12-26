// Member tab: account card, benefits, live VIP plans + coin packs (read-only), zero-ads status.
import { icon, esc, fmtPrice, toast } from '../ui.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { ensureAccount, currentAccount } from '../state.js';
import { openLogin } from '../login.js';

const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');

export async function mount(el, ctx) {
  let destroyed = false;
  let plans = null;
  let packs = null;
  let plansErr = '';
  let packsErr = '';
  let loadingPlans = false;
  let loadingPacks = false;
  let me = currentAccount();

  const alive = () => ctx.alive() && !destroyed;

  const BENEFITS = [
    ['shield', 'No ads, ever', 'No video ads, banners, pop-ups, interstitials or redirects \u2014 nothing to skip.'],
    ['gift', 'Free unlocks', 'Every locked episode unlocks in one tap with zero ad plays.'],
    ['sparkles', 'Up to 720P', 'HD vertical stream with English subtitles and resume.'],
    ['bookmark', 'My List & history', 'Favorites, progress and history saved on this device.'],
  ];

  function heroHtml() {
    if (!me) {
      return `<div class="member-hero">
        <div class="mh-top">
          <div class="mh-crown">${icon('crown', 26)}</div>
          <div><div class="mh-title">DramaBox Member</div><div class="mh-sub">Sign in to save coins &amp; unlocks</div></div>
        </div>
        <div class="mh-body">
          <div class="mh-user">Browsing as a guest</div>
          <div class="mh-email">Free episodes play instantly. Locked episodes unlock free after a quick email sign-in.</div>
          <button class="mh-btn" data-act="signin">${icon('mail', 17)} Sign in with email</button>
          <div class="mh-note">New accounts get 80 coins. No VIP is needed to skip ads here \u2014 there are none on this site.</div>
        </div>
      </div>`;
    }
    const m = me.membership || {};
    const name = me.display_name || String(me.email || '').split('@')[0] || 'Member';
    const vip = m.active
      ? `<span class="vip-pill">${icon('crown', 13)} VIP${m.until ? ' \u00b7 until ' + esc(String(m.until).slice(0, 10)) : ''}</span>`
      : `<span class="vip-pill" style="background:rgba(255,255,255,.14);color:#fff">${icon('shield', 13)} Zero ads</span>`;
    return `<div class="member-hero">
      <div class="mh-top">
        <div class="mh-crown">${icon('crown', 26)}</div>
        <div><div class="mh-title">DramaBox Member</div><div class="mh-sub">${m.active ? 'VIP active' : 'Ad-free account \u00b7 free forever on this site'}</div></div>
      </div>
      <div class="mh-body">
        <div class="mh-user">${esc(name)}</div>
        <div class="mh-email">${esc(me.email || '')}${me.public_id ? ` \u00b7 ID ${esc(me.public_id)}` : ''}</div>
        <div class="mh-coins">
          <span class="coin-pill">${icon('coin', 15)} ${esc(fmtNum(me.coins))} coins</span>
          ${vip}
        </div>
        <button class="mh-btn ghost" data-act="refresh-acct">${icon('refresh', 16)} Refresh account</button>
        <div class="mh-note">Unlocked episodes stay on this account. Free unlocks never play an ad \u2014 coins are only a backup if today\u2019s free-unlock limit is reached.</div>
      </div>
    </div>`;
  }

  function plansHtml() {
    if (plans) {
      return plans.map((p) => {
        const items = (p.benefits && Array.isArray(p.benefits.items) ? p.benefits.items : []).slice(0, 4);
        return `<div class="plan-card">
          <div class="pl-head"><div class="pl-name">${esc(p.name_en || p.code)}</div><div class="pl-price">${esc(fmtPrice(p.price_cents, p.currency || 'USD'))}</div></div>
          ${p.tag_en ? `<span class="pl-tag">${esc(p.tag_en)}</span>` : ''}
          ${items.length ? `<ul>${items.map((i) => `<li>${esc(String(i))}</li>`).join('')}</ul>` : ''}
          <div class="tiny" style="margin-top:8px">${esc(p.days || 0)} days${p.daily_en ? ` \u00b7 ${esc(p.daily_en)}` : ''}${p.strike_cents ? ` \u00b7 regular ${esc(fmtPrice(p.strike_cents, p.currency || 'USD'))}` : ''}</div>
        </div>`;
      }).join('');
    }
    if (plansErr) return `<div class="page-err">${esc(plansErr)}<br><button class="btn-secondary" data-act="retry-plans">${icon('refresh', 15)} Retry</button></div>`;
    return `<div class="plan-card"><div class="skeleton" style="height:16px;width:55%"></div><div class="skeleton" style="height:12px;width:85%;margin-top:10px"></div><div class="skeleton" style="height:12px;width:70%;margin-top:8px"></div></div>
      <div class="plan-card"><div class="skeleton" style="height:16px;width:45%"></div><div class="skeleton" style="height:12px;width:75%;margin-top:10px"></div></div>`;
  }

  function packsHtml() {
    if (packs) {
      return packs.map((p) => `<div class="pack-row ${p.best ? 'best' : ''}">
        <div class="pack-ic">${icon('coin', 20)}</div>
        <div class="pack-info">
          <div class="pack-name">${esc(p.name_en || p.code)}</div>
          <div class="pack-sub">${esc(fmtNum(p.total_coins))} coins${p.bonus ? ` (incl. +${esc(fmtNum(p.bonus))} bonus)` : ''}${p.tag_en ? ` \u00b7 ${esc(p.tag_en)}` : ''}</div>
        </div>
        <div class="pack-price"><div class="pp">${esc(fmtPrice(p.price_cents, p.currency || 'USD'))}</div>${p.strike_cents ? `<div class="ps">${esc(fmtPrice(p.strike_cents, p.currency || 'USD'))}</div>` : ''}</div>
      </div>`).join('');
    }
    if (packsErr) return `<div class="page-err">${esc(packsErr)}<br><button class="btn-secondary" data-act="retry-packs">${icon('refresh', 15)} Retry</button></div>`;
    return '<div class="pack-row"><div class="skeleton" style="height:38px;flex:1"></div></div><div class="pack-row"><div class="skeleton" style="height:38px;flex:1"></div></div>';
  }

  function paint() {
    el.innerHTML = `<div class="page">
      <div class="page-head"><h1>Member</h1><div class="spacer"></div>
        <button class="iconbtn" data-act="refresh" aria-label="Refresh">${icon('refresh', 19)}</button>
      </div>
      ${heroHtml()}
      <div class="section">
        <div class="sec-head"><h2 class="sec-title">${icon('sparkles', 18)}Your benefits</h2></div>
        <div class="benefits">
          ${BENEFITS.map(([ic, title, text]) => `<div class="benefit">
            <div class="b-ic">${icon(ic, 18)}</div>
            <h4>${esc(title)}</h4>
            <p>${esc(text)}</p>
            <span class="b-on">${icon('check', 12)} Active</span>
          </div>`).join('')}
        </div>
      </div>
      <div class="section">
        <div class="sec-head"><h2 class="sec-title">${icon('crown', 18)}VIP Plans</h2></div>
        <div id="plans-box">${plansHtml()}</div>
        <p class="member-note">Plans come live from DramaBox. VIP is <b>not needed</b> for ad-free viewing here \u2014 this site has no ads at all \u2014 and checkout only runs inside the official app.</p>
      </div>
      <div class="section">
        <div class="sec-head"><h2 class="sec-title">${icon('coin', 18)}Coin Packs</h2></div>
        <div id="packs-box" class="pack-list">${packsHtml()}</div>
        <p class="member-note">Read-only live prices. Coins are optional \u2014 free unlocks use no coins; coins only cover the occasional daily-limit fallback.</p>
      </div>
      <p class="fineprint">No ads are loaded by this site: no ad SDKs, no ad slots, no rewarded-video step. Episode unlocks are completed server-side without ever showing a video ad.</p>
    </div>`;
  }

  function renderPlans() { const b = el.querySelector('#plans-box'); if (b) b.innerHTML = plansHtml(); }
  function renderPacks() { const b = el.querySelector('#packs-box'); if (b) b.innerHTML = packsHtml(); }

  async function fetchPlans(force = false) {
    if (loadingPlans || (plans && !force)) { renderPlans(); return; }
    loadingPlans = true; plansErr = '';
    if (!plans) renderPlans();
    try {
      const r = await api.plans();
      plans = (r && r.items) || [];
    } catch (e) {
      plansErr = (e && e.message) || 'Could not load plans.';
      if (!force) plans = null;
    }
    loadingPlans = false;
    if (alive()) renderPlans();
  }

  async function fetchPacks(force = false) {
    if (loadingPacks || (packs && !force)) { renderPacks(); return; }
    loadingPacks = true; packsErr = '';
    if (!packs) renderPacks();
    try {
      const r = await api.packs();
      packs = (r && r.items) || [];
    } catch (e) {
      packsErr = (e && e.message) || 'Could not load coin packs.';
      if (!force) packs = null;
    }
    loadingPacks = false;
    if (alive()) renderPacks();
  }

  el.onclick = async (e) => {
    if (!alive()) return;
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'signin') {
      openLogin({ reason: 'Sign in to sync coins and unlocks. New accounts get <b>80 coins</b>.' });
    } else if (a === 'refresh-acct' || a === 'refresh') {
      act.disabled = true;
      const was = Boolean(store.token);
      me = await ensureAccount(true);
      if (!alive()) return;
      paint();
      toast(was && me ? 'Account refreshed' : (store.token ? 'Could not refresh account' : 'Not signed in'));
      if (a === 'refresh') { fetchPlans(true); fetchPacks(true); }
    } else if (a === 'retry-plans') {
      await fetchPlans(true);
    } else if (a === 'retry-packs') {
      await fetchPacks(true);
    }
  };

  const onAuth = () => { if (!alive()) return; me = currentAccount(); paint(); };
  window.addEventListener('dbx:auth', onAuth);

  paint();
  // validate the stored token in the background, then refresh the hero if it changed
  ensureAccount(false).then((acc) => {
    if (!alive()) return;
    if (acc && !me) { me = acc; paint(); }
  }).catch(() => {});
  fetchPlans();
  fetchPacks();

  return () => {
    destroyed = true;
    el.onclick = null;
    window.removeEventListener('dbx:auth', onAuth);
  };
}
