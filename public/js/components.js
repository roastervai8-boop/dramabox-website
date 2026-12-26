// Reusable DOM-string components shared by views.
import { icon, esc, posterImg, fmtCount, initialOf } from './ui.js';

export function dramaCard(d, { rank = 0, sub = '' } = {}) {
  const badges = [];
  if (d.is_nsfw) badges.push('<span class="badge nsfw tr">18+</span>');
  if (rank) badges.push(`<span class="badge rank">${rank}</span>`);
  return `<a class="card" href="#/drama/${d.id}" aria-label="${esc(d.title)}">
    <div class="card-poster">${posterImg(d)}${badges.join('')}</div>
    <div class="card-title">${esc(d.title)}</div>
    ${sub ? `<div class="card-sub">${esc(sub)}</div>` : ''}
  </a>`;
}

export function dramaRow(list, opts = {}) {
  const items = list.map((d, i) => dramaCard(d, { rank: opts.ranked ? i + 1 : 0, sub: opts.sub ? opts.sub(d) : '' }));
  return `<div class="row">${items.join('')}</div>`;
}

export function secHead(title, { iconName = '', moreHref = '', moreLabel = 'More' } = {}) {
  return `<div class="sec-head">
    <h2 class="sec-title">${iconName ? icon(iconName, 18) : ''}${esc(title)}</h2>
    ${moreHref ? `<a class="sec-more" href="${moreHref}">${esc(moreLabel)} ${icon('chevronRight', 13)}</a>` : ''}
  </div>`;
}

export function section(title, inner, opts = {}) {
  return `<section class="section">${secHead(title, opts)}${inner}</section>`;
}

export function emptyState({ iconName = 'info', title, text = '', actionLabel = '', actionHref = '', actionId = '' }) {
  return `<div class="center-state">
    <div class="big-ic">${icon(iconName, 30)}</div>
    <h3>${esc(title)}</h3>
    ${text ? `<p>${esc(text)}</p>` : ''}
    ${actionLabel ? (actionHref
      ? `<a class="btn-primary" href="${actionHref}" style="margin-top:6px">${esc(actionLabel)}</a>`
      : `<button class="btn-primary" ${actionId ? `id="${actionId}"` : ''} style="margin-top:6px">${esc(actionLabel)}</button>`) : ''}
  </div>`;
}

export function errorState(msg, retryId = 'retry-btn') {
  return `<div class="center-state">
    <div class="big-ic">${icon('info', 30)}</div>
    <h3>Something went wrong</h3>
    <p>${esc(msg || 'The request did not complete.')}</p>
    <button class="btn-secondary" id="${retryId}" style="margin-top:4px">${icon('refresh', 16)} Try again</button>
  </div>`;
}

export function pageHead(title, { back = true, right = '' } = {}) {
  return `<div class="page-head">
    ${back ? `<button class="iconbtn plain" data-act="back" aria-label="Back">${icon('back', 22)}</button>` : ''}
    <h1>${esc(title)}</h1>
    <div class="spacer"></div>${right}
  </div>`;
}

export function skeletonRow(n = 5) {
  const one = `<div class="card"><div class="skeleton" style="width:100%;aspect-ratio:2/3"></div><div class="skeleton" style="height:12px;margin-top:8px;width:85%"></div></div>`;
  return `<div class="row">${one.repeat(n)}</div>`;
}

export function skeletonGrid(n = 9) {
  const one = `<div class="card"><div class="skeleton" style="width:100%;aspect-ratio:2/3"></div><div class="skeleton" style="height:12px;margin-top:8px;width:85%"></div></div>`;
  return `<div class="grid">${one.repeat(n)}</div>`;
}

export function posterBox(d, cls = '') {
  return `<div class="res-poster ${cls}"><span class="ph">${esc(initialOf(d && d.title))}</span>${d && d.cover_url ? `<img src="${esc(d.cover_url)}" alt="" loading="lazy">` : ''}</div>`;
}

export function playsLabel(n) {
  const c = fmtCount(n);
  return c === '0' ? '' : `${c} plays`;
}
