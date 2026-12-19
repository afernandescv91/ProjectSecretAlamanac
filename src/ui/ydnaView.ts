// HTML for Y-haplogroup breakdowns: compact (hover tag) and full (region card, comparison).

import { colorFor, type Dist } from '../ydna';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (x: number) => `${x >= 0.095 ? Math.round(x * 100) : (Math.round(x * 1000) / 10).toFixed(1)}%`;
const MIN_FOR_PERCENT = 10;

export interface Section {
  title: string;
  /** e.g. "dated 1500 BC to 1001 BC" */
  detail: string;
  dist: Dist;
  empty: string;
}

function bar(d: Dist) {
  return `<div class="hg-bar" aria-hidden="true">${d.items
    .map((i) => `<i style="flex:${i.count};background:${colorFor(i.label)}" title="${esc(i.label)}"></i>`)
    .join('')}</div>`;
}

function rows(d: Dist, limit: number) {
  const few = d.n < MIN_FOR_PERCENT;
  const shown = d.items.slice(0, limit);
  const rest = d.items.slice(limit);
  const restCount = rest.reduce((a, b) => a + b.count, 0);
  return `<ul class="hg-list">${shown
    .map((i) => `<li><span class="hg-dot" style="background:${colorFor(i.label)}"></span><b>${esc(i.label)}</b><span>${few ? `${i.count} of ${d.n}` : pct(i.share)}</span></li>`)
    .join('')}${rest.length ? `<li class="hg-rest"><span class="hg-dot"></span><b>${rest.length} other${rest.length > 1 ? 's' : ''}</b><span>${few ? `${restCount} of ${d.n}` : pct(restCount / d.n)}</span></li>` : ''}</ul>`;
}

export function sectionHtml(s: Section, limit = 4): string {
  const { dist: d } = s;
  const head = `<div class="hg-head"><b>${esc(s.title)}</b><span>${esc(s.detail)}</span></div>`;
  if (!d.n) return `<section class="hg">${head}<p class="hg-empty">${esc(s.empty)}</p></section>`;
  const count = `${d.n} ${d.n === 1 ? 'man' : 'men'} from ${d.sites} ${d.sites === 1 ? 'site' : 'sites'}`;
  const note = d.n < MIN_FOR_PERCENT ? `<p class="hg-note">Fewer than 10 men, so showing counts rather than percentages.</p>` : '';
  return `<section class="hg">${head}<p class="hg-n">${count}</p>${bar(d)}${rows(d, limit)}${note}</section>`;
}
