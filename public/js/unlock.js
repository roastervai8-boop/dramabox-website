// Episode unlock flows. Locked episodes unlock server-side through /v1/unlock/ad with NO ad shown,
// falling back to coin unlock (/v1/unlock) only when the operator picks that button.
import { openSheet, icon, esc, toast } from './ui.js';
import { api } from './api.js';
import { store } from './store.js';
import { openLogin } from './login.js';
import { ensureAccount } from './state.js';

export function friendlyUnlockErr(err) {
  const status = err && err.status;
  const msg = String((err && err.message) || '');
  if (status === 401) return 'Session expired — sign in again to unlock.';
  if (status === 429) return 'Free-unlock limit reached for today. Use coins or try again tomorrow.';
  if (status === 402) return 'Not enough coins for this episode.';
  if (status === 404) return 'This episode is not available right now.';
  return msg && msg.length < 140 ? msg : 'Could not unlock right now. Check your connection and try again.';
}

/** Sign in if needed, then unlock for free (no ad). Returns { ok, canceled?, error? }. */
export async function unlockFreeFlow(dramaId, episode, { loginReason = '' } = {}) {
  if (!store.token) {
    const ok = await openLogin({
      reason: loginReason || `Sign in to unlock Episode ${episode.episode_number || ''} free — no ads, instant access.`.replace(/\s+/g, ' '),
    });
    if (!ok) return { ok: false, canceled: true };
  }
  try {
    const res = await api.unlockAd(episode.id, dramaId);
    store.addUnlocked(episode.id);
    const already = res && res.status === 'already_unlocked';
    toast(already ? 'Episode already unlocked' : 'Episode unlocked — no ad needed');
    ensureAccount(true).catch(() => {});
    return { ok: true, already: !!already };
  } catch (err) {
    return { ok: false, error: friendlyUnlockErr(err), raw: err };
  }
}

/** Coin unlock (5-6 coins typically). Returns { ok, error? }. */
export async function unlockCoinFlow(dramaId, episode) {
  if (!store.token) return { ok: false, error: 'Sign in first to use coins.' };
  try {
    await api.unlockCoin(episode.id);
    store.addUnlocked(episode.id);
    toast('Episode unlocked with coins');
    ensureAccount(true).catch(() => {});
    return { ok: true };
  } catch (err) {
    const d = err && err.data && err.data.detail;
    const error = d && typeof d === 'object' && d.need != null
      ? `Not enough coins — you need ${d.need}, you have ${d.have}.`
      : friendlyUnlockErr(err);
    return { ok: false, error };
  }
}

/**
 * Bottom sheet for a locked episode (used on the detail page).
 * If the operator is a guest it goes straight into sign-in, then auto-unlocks free.
 */
export async function openUnlockSheet({ dramaId, episode, dramaTitle = '', onUnlocked }) {
  const epNo = episode.episode_number;
  const price = (episode.unlock && episode.unlock.coin_price) || 5;

  if (!store.token) {
    const r = await unlockFreeFlow(dramaId, episode, {
      loginReason: `Sign in to unlock Episode ${epNo} of \u201c${dramaTitle}\u201d — free, no ads.`,
    });
    if (r.ok && onUnlocked) onUnlocked();
    else if (!r.ok && !r.canceled) toast(r.error);
    return;
  }

  let unlocked = false;
  const coins = () => (store.account && Number.isFinite(Number(store.account.coins))) ? Number(store.account.coins) : null;

  openSheet({
    html: `<div class="unlock">
      <div class="unlock-badge">${icon('lock', 30)}</div>
      <h2>Unlock this episode</h2>
      <div class="unlock-ep">${esc(dramaTitle)} \u00b7 Episode ${esc(epNo)}</div>
      <p class="unlock-desc">Free unlock with one tap. No ad plays, no wait, no redirect — the episode stays unlocked on your account.</p>
      <div class="form-err" data-el="err" hidden></div>
      <button class="btn-primary wide" data-act="free">${icon('play', 18)} Unlock free <span class="unlock-free-tag">NO AD</span></button>
      <button class="btn-secondary wide" data-act="coin">Use ${esc(price)} coins${coins() != null ? ` \u00b7 balance ${esc(coins())}` : ''}</button>
    </div>`,
    onMount(el, close) {
      const errEl = el.querySelector('[data-el="err"]');
      const freeBtn = el.querySelector('[data-act="free"]');
      const coinBtn = el.querySelector('[data-act="coin"]');
      const showErr = (m) => { errEl.textContent = m || ''; errEl.hidden = !m; };
      const busy = (btn, on, label) => {
        if (on) { btn.dataset.html = btn.innerHTML; btn.textContent = label; btn.disabled = true; }
        else { btn.innerHTML = btn.dataset.html || btn.innerHTML; btn.disabled = false; }
      };

      async function done(message) {
        unlocked = true;
        close();
        toast(message);
        ensureAccount(true).catch(() => {});
        if (onUnlocked) onUnlocked();
      }

      freeBtn.addEventListener('click', async () => {
        showErr('');
        busy(freeBtn, true, 'Unlocking\u2026');
        try {
          const res = await api.unlockAd(episode.id, dramaId);
          store.addUnlocked(episode.id);
          await done(res && res.status === 'already_unlocked' ? 'Episode already unlocked' : 'Episode unlocked — no ad needed');
        } catch (err) {
          showErr(friendlyUnlockErr(err));
          busy(freeBtn, false);
        }
      });

      coinBtn.addEventListener('click', async () => {
        showErr('');
        busy(coinBtn, true, 'Spending coins\u2026');
        try {
          await api.unlockCoin(episode.id);
          store.addUnlocked(episode.id);
          await done('Episode unlocked with coins');
        } catch (err) {
          const d = err && err.data && err.data.detail;
          const msg = d && typeof d === 'object' && d.need != null
            ? `Not enough coins — you need ${d.need}, you have ${d.have}.`
            : friendlyUnlockErr(err);
          showErr(msg);
          busy(coinBtn, false);
          if (err && err.status === 401) { close(); toast('Session expired — sign in again'); }
        }
      });
    },
    onClose() {
      // dismissed without unlocking: nothing else to do
      void unlocked;
    },
  });
}
