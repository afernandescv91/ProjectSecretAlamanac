// Comparison tray: pin a region at a moment in time, then pin others (the same
// area in another era, or a different region) to compare their Y-haplogroups side by side.

import { sectionHtml, type Section } from './ydnaView';

export interface CompareEntry {
  id: string;
  name: string;
  /** e.g. "1492 map" */
  when: string;
  ancient: Section;
  present: Section;
}

const KEY = 'compare-entries';
const MAX = 6;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class CompareTray {
  private entries: CompareEntry[] = [];

  constructor(private root: HTMLElement) {
    try { this.entries = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { this.entries = []; }
    root.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!t) return;
      if (t.dataset.act === 'clear') this.entries = [];
      if (t.dataset.act === 'remove') this.entries = this.entries.filter((x) => x.id !== t.dataset.id);
      this.save();
    });
    this.render();
  }

  has(id: string) {
    return this.entries.some((e) => e.id === id);
  }

  add(entry: CompareEntry) {
    if (this.has(entry.id)) return;
    this.entries.push(entry);
    if (this.entries.length > MAX) this.entries.shift();
    this.save();
  }

  private save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.entries)); } catch { /* ignore */ }
    this.render();
    this.root.dispatchEvent(new CustomEvent('change'));
  }

  private render() {
    const r = this.root;
    r.hidden = this.entries.length === 0;
    if (r.hidden) { r.innerHTML = ''; return; }
    r.innerHTML = `
      <div class="cmp-head">
        <h2>Comparing ${this.entries.length} ${this.entries.length === 1 ? 'region' : 'regions'}</h2>
        <button class="cmp-clear" data-act="clear">Clear all</button>
      </div>
      <div class="cmp-row">${this.entries.map((e) => `
        <article class="cmp-card">
          <button class="cmp-x" data-act="remove" data-id="${esc(e.id)}" aria-label="Remove ${esc(e.name)}, ${esc(e.when)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
          <h3>${esc(e.name)}</h3>
          <p class="cmp-when">${esc(e.when)}</p>
          ${sectionHtml(e.ancient, 5)}
          ${sectionHtml(e.present, 5)}
        </article>`).join('')}
      </div>`;
  }
}
