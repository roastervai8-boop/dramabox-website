// Shared UI helpers: icon set, escaping, formatters, toast, sheets, confirm dialog.

const ICONS = {
  home: '<path d="M3 10.6 12 3.5l9 7.1V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  homeF: '<path d="M3 10.6 12 3.5l9 7.1V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" fill="currentColor"/>',
  foryou: '<circle cx="12" cy="12" r="9"/><path d="M10 8.6v6.8l5.6-3.4z" fill="currentColor" stroke="none"/>',
  foryouF: '<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="M10 8.6v6.8l5.6-3.4z" fill="#000" stroke="none"/>',
  crown: '<path d="M3 8.2l4.6 3.9L12 5l4.4 7.1L21 8.2 19.2 19H4.8z"/>',
  crownF: '<path d="M3 8.2l4.6 3.9L12 5l4.4 7.1L21 8.2 19.2 19H4.8z" fill="currentColor"/>',
  bookmark: '<path d="M6.5 3h11v18l-5.5-4-5.5 4z"/>',
  bookmarkF: '<path d="M6.5 3h11v18l-5.5-4-5.5 4z" fill="currentColor"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
  userF: '<circle cx="12" cy="8" r="4" fill="currentColor" stroke="none"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5z" fill="currentColor" stroke="none"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-3.9-3.9"/>',
  back: '<path d="M15 4.5 7.5 12 15 19.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  play: '<path d="M7.5 4.8v14.4L20 12z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  prev: '<path d="M18.5 5.5v13L8.5 12z" fill="currentColor" stroke="none"/><rect x="5" y="5.5" width="2.6" height="13" rx="1" fill="currentColor" stroke="none"/>',
  next: '<path d="M5.5 5.5v13l10-6.5z" fill="currentColor" stroke="none"/><rect x="16.4" y="5.5" width="2.6" height="13" rx="1" fill="currentColor" stroke="none"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.3" fill="currentColor" stroke="none"/>',
  cc: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10.4 10.3a2.5 2.5 0 1 0 0 3.4M17 10.3a2.5 2.5 0 1 0 0 3.4"/>',
  volume: '<path d="M4.5 9.5v5H8l4.5 3.8V5.7L8 9.5z" fill="currentColor" stroke="none"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>',
  mute: '<path d="M4.5 9.5v5H8l4.5 3.8V5.7L8 9.5z" fill="currentColor" stroke="none"/><path d="m15.5 9.5 5 5M20.5 9.5l-5 5"/>',
  heart: '<path d="M12 20.2s-7.2-4.4-9.3-8.6C.9 8 2.6 4.6 6 4.6c2 0 3.6 1.1 6 3.9 2.4-2.8 4-3.9 6-3.9 3.4 0 5.1 3.4 3.3 6.9-2.1 4.3-9.3 8.7-9.3 8.7z"/>',
  heartF: '<path d="M12 20.2s-7.2-4.4-9.3-8.6C.9 8 2.6 4.6 6 4.6c2 0 3.6 1.1 6 3.9 2.4-2.8 4-3.9 6-3.9 3.4 0 5.1 3.4 3.3 6.9-2.1 4.3-9.3 8.7-9.3 8.7z" fill="currentColor"/>',
  share: '<circle cx="18" cy="5.5" r="2.4"/><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="18.5" r="2.4"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.6 4.6L19.2 7.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.4 2"/>',
  trash: '<path d="M4 7h16M9.2 7V4h5.6v3M6.6 7l.9 13h9l.9-13M10 11v5.5M14 11v5.5"/>',
  chevronRight: '<path d="M9 5l7 7-7 7"/>',
  fire: '<path d="M12 3c1 3.6 5 5.6 5 10a5 5 0 0 1-10 0c0-2 1-3.6 2.1-4.7.2 1.3.8 2.1 1.5 2.6C11 8.6 12 6 12 3z"/>',
  coin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.6"/><path d="M12 9.4v5.2M9.8 11h4.4M9.8 13h4.4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7.5 8 5.6 8-5.6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none"/>',
  shield: '<path d="M12 3l8 3v6c0 4.6-3.2 7.7-8 9-4.8-1.3-8-4.4-8-9V6z"/><path d="M8.6 12.2l2.4 2.4 4.4-4.6"/>',
  gift: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><rect x="5" y="12" width="14" height="8.5" rx="1.5"/><path d="M12 8v12.5M12 8c-1.5-3.4-5.5-3.6-5.5-1.2C6.5 8 9 8 12 8zm0 0c1.5-3.4 5.5-3.6 5.5-1.2C17.5 8 15 8 12 8z"/>',
  eye: '<path d="M2 12s3.6-6.4 10-6.4S22 12 22 12s-3.6 6.4-10 6.4S2 12 2 12z"/><circle cx="12" cy="12" r="2.7"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7M20.5 4.5V10h-5.5"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  device: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
};

export function icon(name, size = 24) {
  const body = ICONS[name] || ICONS.info;
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function fmtCount(n) {
  n = Number(n) || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(n);
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtPrice(cents, currency = 'USD') {
  const v = (Number(cents) || 0) / 100;
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(v); }
  catch { return '$' + v.toFixed(2); }
}

export function fmtAgo(ts) {
  if (!ts) return '';
  const days = Math.floor((Date.now() - ts) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function initialOf(title) {
  const w = String(title || '?').trim().replace(/^[^A-Za-z0-9\u0980-\u09FF]+/, '');
  return (w[0] || '?').toUpperCase();
}

/** Poster markup: gradient placeholder letter + lazy <img> that removes itself on error. */
export function posterImg(d) {
  const src = (d && (d.cover_url || d.cover)) || '';
  const title = (d && d.title) || '';
  const ph = `<span class="ph">${esc(initialOf(title))}</span>`;
  if (!src) return ph;
  return `${ph}<img src="${esc(src)}" alt="${esc(title)}" loading="lazy" decoding="async">`;
}

export function toast(msg, ms = 2200) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 220); }, ms);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }
}

/** Bottom sheet (or centered modal when center=true). Returns { el, close }. */
export function openSheet({ html, center = false, onMount, onClose, dismissible = true }) {
  const root = document.getElementById('overlay-root');
  const back = document.createElement('div');
  back.className = 'sheet-backdrop' + (center ? ' center' : '');
  back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="sheet-grip"></div>${html}</div>`;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    back.remove();
    if (onClose) onClose();
  };
  back.addEventListener('pointerdown', (e) => { if (dismissible && e.target === back) close(); });
  root.appendChild(back);
  const el = back.querySelector('.sheet');
  if (onMount) onMount(el, close);
  return { el, close };
}

export function confirmDialog({ title, text = '', confirmLabel = 'Confirm' }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      s.close();
      resolve(v);
    };
    const s = openSheet({
      center: true,
      html: `<div class="confirm">
        <h2>${esc(title)}</h2>
        <p>${esc(text)}</p>
        <div class="confirm-actions">
          <button class="btn-secondary" data-act="no">Cancel</button>
          <button class="btn-primary" data-act="yes">${esc(confirmLabel)}</button>
        </div>
      </div>`,
      onMount(el) {
        el.querySelector('[data-act="no"]').onclick = () => finish(false);
        el.querySelector('[data-act="yes"]').onclick = () => finish(true);
      },
      onClose() { if (!done) { done = true; resolve(false); } },
    });
  });
}
