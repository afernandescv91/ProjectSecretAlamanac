// Framed timeline bar graph.
//
// - Bars: how many items (border maps now; events from milestone 2) fall in each period.
// - Limits: drag the window in the overview strip, pinch/scroll the graph, or
//   double-tap a column to zoom into it. Bars re-bucket from millennia down to days.
// - Skim: move the cursor (or drag a finger) along the graph to preview that moment;
//   borders follow live and a square bubble shows the date. Click/release to keep it.
// - Integral: the total for the visible range is the area under the bars, and the
//   brass line is the running total (cumulative integral) across the range.

import { binsFor, formatT, pickUnit, readoutParts, type BinUnit } from '../dates';

export interface Series {
  /** Plural noun for the totals line, e.g. "border maps". */
  noun: string;
  singular: string;
  /** Timeline positions (t) of each item, any order. */
  points: number[];
}

export interface TimelineOptions {
  root: HTMLElement;
  tMin: number;
  tMax: number;
  initial: number;
  series: Series;
  /** Timeline positions you can step between with ‹ › and play. */
  stops: number[];
  /** Live preview while skimming; null means "back to the kept time". */
  onPreview: (t: number | null) => void;
  onCommit: (t: number) => void;
}

// Overview strip uses a piecewise scale so the dense modern centuries get room.
const SEGMENTS: [number, number, number, number][] = [
  [-3299, -499, 0, 0.28],
  [-499, 1500, 0.28, 0.6],
  [1500, 2011, 0.6, 1],
];
const ovPos = (t: number) => {
  for (const [a, b, p, q] of SEGMENTS) if (t <= b) return p + ((Math.max(t, a) - a) / (b - a)) * (q - p);
  return 1;
};
const ovT = (pos: number) => {
  for (const [a, b, p, q] of SEGMENTS) if (pos <= q) return a + ((pos - p) / (q - p)) * (b - a);
  return SEGMENTS[SEGMENTS.length - 1][1];
};

const MIN_SPAN = 20 / 365.2425;
const SVG_NS = 'http://www.w3.org/2000/svg';

export class Timeline {
  private o: TimelineOptions;
  private lo: number;
  private hi: number;
  private committed: number;
  private preview: number | null = null;
  private unit!: BinUnit;
  private bins: [number, number][] = [];
  private counts: number[] = [];
  private points: number[];
  private width = 600;
  private timer: number | null = null;

  private el = {} as {
    frame: HTMLElement; graph: HTMLElement; svg: SVGSVGElement; bars: SVGGElement; cum: SVGPathElement;
    hoverCol: SVGRectElement; cursor: SVGLineElement; ghost: SVGLineElement; axis: HTMLElement;
    prefix: HTMLElement; num: HTMLElement; era: HTMLElement; note: HTMLElement; sum: HTMLElement;
    play: HTMLButtonElement; ov: HTMLElement; ovWin: HTMLElement; ovLo: HTMLElement; ovHi: HTMLElement;
    ovSpark: HTMLElement; bubble: HTMLElement; bubDate: HTMLElement; bubBin: HTMLElement; dock: HTMLButtonElement;
  };

  constructor(o: TimelineOptions) {
    this.o = o;
    this.lo = o.tMin;
    this.hi = o.tMax;
    this.committed = o.initial;
    this.points = [...o.series.points].sort((a, b) => a - b);
    this.render();
    this.bind();
    new ResizeObserver(() => this.layout()).observe(this.el.graph);
    this.layout();
  }

  // ---------- Public ----------

  setNote(text: string) {
    this.el.note.textContent = text;
  }

  get time() {
    return this.preview ?? this.committed;
  }

  // ---------- DOM ----------

  private render() {
    const r = this.o.root;
    r.classList.add('tl');
    let dock = 'top';
    try { dock = localStorage.getItem('tl-dock') === 'bottom' ? 'bottom' : 'top'; } catch { /* storage unavailable */ }
    r.dataset.dock = dock;
    r.innerHTML = `
      <div class="tl-frame">
        <div class="tl-head">
          <div class="tl-controls">
            <button class="tl-btn" data-act="prev" aria-label="Previous map"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7"/></svg></button>
            <button class="tl-btn tl-play" data-act="play" aria-label="Play through the range">
              <svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
              <svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h3v14H8zM13 5h3v14h-3z"/></svg>
            </button>
            <button class="tl-btn" data-act="next" aria-label="Next map"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>
          </div>
          <output class="tl-year" aria-live="polite"><span class="tl-prefix"></span><span class="tl-num"></span><span class="tl-era"></span></output>
          <div class="tl-meta">
            <p class="tl-sum"></p>
            <p class="tl-note"></p>
          </div>
          <button class="tl-btn tl-dock" data-act="dock" aria-label="Move timeline to the bottom"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg></button>
        </div>
        <div class="tl-graph" tabindex="0" role="slider" aria-label="Timeline. Arrow keys move one column, Shift+arrows jump between maps, plus and minus zoom.">
          <svg class="tl-svg" preserveAspectRatio="none">
            <rect class="tl-hovercol" y="0" height="100%" width="0"></rect>
            <g class="tl-bars"></g>
            <path class="tl-cum"></path>
            <line class="tl-ghost" y1="0" y2="100%"></line>
            <line class="tl-cursor" y1="0" y2="100%"></line>
          </svg>
          <div class="tl-axis" aria-hidden="true"></div>
        </div>
        <div class="tl-ov" aria-label="Time range">
          <div class="tl-ov-spark" aria-hidden="true"></div>
          <div class="tl-ov-win">
            <button class="tl-ov-h lo" aria-label="Range start"></button>
            <button class="tl-ov-h hi" aria-label="Range end"></button>
          </div>
          <span class="tl-ov-lab lo"></span><span class="tl-ov-lab hi"></span>
        </div>
      </div>
      <div class="tl-bubble" hidden><b class="tl-bub-date"></b><span class="tl-bub-bin"></span></div>`;

    const q = <T extends Element>(s: string) => r.querySelector(s) as T;
    Object.assign(this.el, {
      frame: q('.tl-frame'), graph: q('.tl-graph'), svg: q('.tl-svg'), bars: q('.tl-bars'), cum: q('.tl-cum'),
      hoverCol: q('.tl-hovercol'), cursor: q('.tl-cursor'), ghost: q('.tl-ghost'), axis: q('.tl-axis'),
      prefix: q('.tl-prefix'), num: q('.tl-num'), era: q('.tl-era'), note: q('.tl-note'), sum: q('.tl-sum'),
      play: q('.tl-play'), ov: q('.tl-ov'), ovWin: q('.tl-ov-win'), ovLo: q('.tl-ov-lab.lo'), ovHi: q('.tl-ov-lab.hi'),
      ovSpark: q('.tl-ov-spark'), bubble: q('.tl-bubble'), bubDate: q('.tl-bub-date'), bubBin: q('.tl-bub-bin'),
      dock: q('.tl-dock'),
    });
    this.updateDockButton();
    // Fixed positioning breaks inside the transformed timeline, so the bubble lives on <body>.
    document.body.append(this.el.bubble);

    // Overview sparkline: one tick per item on the piecewise scale.
    for (const t of this.points) {
      const i = document.createElement('i');
      i.style.left = `${ovPos(t) * 100}%`;
      this.el.ovSpark.append(i);
    }
  }

  private updateDockButton() {
    const bottom = this.o.root.dataset.dock === 'bottom';
    this.el.dock.setAttribute('aria-label', bottom ? 'Move timeline to the top' : 'Move timeline to the bottom');
    this.el.dock.classList.toggle('is-bottom', bottom);
  }

  // ---------- Layout / drawing ----------

  private x(t: number) {
    return ((t - this.lo) / (this.hi - this.lo)) * this.width;
  }
  private tAt(x: number) {
    return this.lo + (Math.max(0, Math.min(this.width, x)) / this.width) * (this.hi - this.lo);
  }

  private count(a: number, b: number) {
    // points in [a, b)
    const lower = (v: number) => {
      let l = 0, h = this.points.length;
      while (l < h) { const m = (l + h) >> 1; if (this.points[m] < v) l = m + 1; else h = m; }
      return l;
    };
    return lower(b) - lower(a);
  }

  private layout() {
    this.width = Math.max(100, this.el.graph.clientWidth);
    this.unit = pickUnit(this.hi - this.lo, Math.floor(this.width / 7));
    this.bins = binsFor(this.lo, this.hi, this.unit);
    this.counts = this.bins.map(([a, b]) => this.count(Math.max(a, this.lo), Math.min(b, this.hi)));
    this.draw();
  }

  private draw() {
    const { svg, bars, cum, axis } = this.el;
    const H = 100; // svg units; height scales via CSS
    svg.setAttribute('viewBox', `0 0 ${this.width} ${H}`);
    const max = Math.max(1, ...this.counts);
    bars.replaceChildren();
    let path = '';
    let running = 0;
    const total = this.counts.reduce((a, b) => a + b, 0);
    this.bins.forEach(([a, b], i) => {
      const x0 = Math.max(0, this.x(a));
      const x1 = Math.min(this.width, this.x(b));
      const w = x1 - x0;
      const gap = w > 4 ? 1 : 0;
      const c = this.counts[i];
      const h = c ? 8 + (c / max) * (H - 14) : 2;
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(x0 + gap / 2));
      rect.setAttribute('width', String(Math.max(0.5, w - gap)));
      rect.setAttribute('y', String(H - h));
      rect.setAttribute('height', String(h));
      rect.setAttribute('class', c ? 'bar' : 'bar is-empty');
      bars.append(rect);
      // Running total, drawn as a step curve normalised to the graph height.
      const yBefore = H - (total ? (running / total) * (H - 6) : 0) - 2;
      running += c;
      const yAfter = H - (total ? (running / total) * (H - 6) : 0) - 2;
      path += `${i === 0 ? 'M' : 'L'}${x0},${yBefore} L${x1},${yAfter} `;
    });
    cum.setAttribute('d', path);

    // Axis labels from a coarser unit.
    axis.replaceChildren();
    const tickUnit = pickUnit(this.hi - this.lo, Math.max(2, Math.floor(this.width / 110)));
    for (const [a] of binsFor(this.lo, this.hi, tickUnit)) {
      if (a < this.lo || this.x(a) > this.width - 40) continue;
      const s = document.createElement('span');
      s.style.left = `${(this.x(a) / this.width) * 100}%`;
      s.textContent = formatT(a, tickUnit.precision);
      axis.append(s);
    }

    // Range total = the integral of the bars over the visible limits.
    const noun = total === 1 ? this.o.series.singular : this.o.series.noun;
    this.el.sum.innerHTML = `<b>${total}</b> ${noun} from ${formatT(this.lo, this.unit.precision)} to ${formatT(this.hi - 1e-6, this.unit.precision)}`;

    // Overview window.
    const p0 = ovPos(this.lo), p1 = ovPos(this.hi);
    this.el.ovWin.style.left = `${p0 * 100}%`;
    this.el.ovWin.style.width = `${(p1 - p0) * 100}%`;
    this.el.ovLo.textContent = formatT(this.lo, 'year');
    this.el.ovHi.textContent = formatT(this.hi - 1e-6, 'year');
    this.el.ovLo.style.left = `${p0 * 100}%`;
    this.el.ovHi.style.left = `${p1 * 100}%`;
    // Keep the range labels inside the frame at the ends of the strip.
    this.el.ovLo.classList.toggle('at-edge', p0 < 0.12);
    this.el.ovHi.classList.toggle('at-edge', p1 > 0.88);

    this.drawCursor();
  }

  private drawCursor() {
    const { cursor, ghost } = this.el;
    const cx = this.x(this.committed);
    cursor.setAttribute('x1', String(cx));
    cursor.setAttribute('x2', String(cx));
    cursor.style.display = cx < 0 || cx > this.width ? 'none' : '';
    if (this.preview !== null) {
      const gx = this.x(this.preview);
      ghost.setAttribute('x1', String(gx));
      ghost.setAttribute('x2', String(gx));
      ghost.style.display = '';
    } else ghost.style.display = 'none';

    const prec = this.unit?.precision ?? 'year';
    const { prefix, num, era } = readoutParts(this.time, prec);
    this.el.prefix.textContent = prefix;
    this.el.num.textContent = num;
    this.el.era.textContent = era;
    this.el.graph.setAttribute('aria-valuetext', formatT(this.time, prec));
  }

  // ---------- Limits ----------

  setLimits(lo: number, hi: number) {
    let span = Math.max(MIN_SPAN, Math.min(this.o.tMax - this.o.tMin, hi - lo));
    lo = Math.max(this.o.tMin, Math.min(lo, this.o.tMax - span));
    hi = lo + span;
    if (hi > this.o.tMax) { hi = this.o.tMax; lo = hi - span; }
    this.lo = lo;
    this.hi = hi;
    this.layout();
  }

  private zoomAround(t: number, factor: number) {
    const lo = t - (t - this.lo) * factor;
    const hi = t + (this.hi - t) * factor;
    this.setLimits(lo, hi);
  }

  private binIndexAt(t: number) {
    return this.bins.findIndex(([a, b]) => t >= a && t < b);
  }

  private drill(t: number) {
    const i = this.binIndexAt(t);
    if (i < 0) return;
    const [a, b] = this.bins[i];
    // Leave a little context either side so the next level isn't a single bar.
    const pad = (b - a) * 0.5;
    this.setLimits(a - pad, b + pad);
  }

  // ---------- Time ----------

  private commit(t: number) {
    this.committed = Math.max(this.o.tMin, Math.min(this.o.tMax, t));
    this.preview = null;
    this.drawCursor();
    this.hideBubble();
    this.o.onCommit(this.committed);
  }

  private skim(t: number, clientX: number) {
    this.preview = t;
    this.drawCursor();
    this.o.onPreview(t);
    const i = this.binIndexAt(t);
    if (i >= 0) {
      const [a, b] = this.bins[i];
      const x0 = Math.max(0, this.x(a));
      this.el.hoverCol.setAttribute('x', String(x0));
      this.el.hoverCol.setAttribute('width', String(Math.min(this.width, this.x(b)) - x0));
      const c = this.counts[i];
      this.el.bubBin.textContent = `${this.unit.label(a)}: ${c} ${c === 1 ? this.o.series.singular : this.o.series.noun}`;
    }
    this.el.bubDate.textContent = formatT(t, this.unit.precision);
    this.showBubble(clientX);
  }

  private endSkim() {
    if (this.preview === null) return;
    this.preview = null;
    this.el.hoverCol.setAttribute('width', '0');
    this.drawCursor();
    this.hideBubble();
    this.o.onPreview(null);
  }

  /** Bubble sits above the frame when there's room, otherwise below it. */
  private showBubble(clientX: number) {
    const b = this.el.bubble;
    b.hidden = false;
    const frame = this.el.frame.getBoundingClientRect();
    const bw = b.offsetWidth, bh = b.offsetHeight;
    const above = frame.top > bh + 18;
    const margin = 8;
    const left = Math.max(margin, Math.min(window.innerWidth - bw - margin, clientX - bw / 2));
    const top = above ? frame.top - bh - 12 : frame.bottom + 12;
    b.style.left = `${left}px`;
    b.style.top = `${top}px`;
    b.dataset.side = above ? 'above' : 'below';
    b.style.setProperty('--tail', `${Math.max(10, Math.min(bw - 10, clientX - left))}px`);
  }

  private hideBubble() {
    this.el.bubble.hidden = true;
  }

  step(dir: 1 | -1): boolean {
    const now = this.committed;
    const stops = this.o.stops;
    const target = dir > 0 ? stops.find((s) => s > now + 1e-6) : [...stops].reverse().find((s) => s < now - 1e-6);
    if (target === undefined) return false;
    if (target < this.lo || target > this.hi) {
      const span = this.hi - this.lo;
      this.setLimits(target - span / 2, target + span / 2);
    }
    this.commit(target);
    return true;
  }

  play() {
    this.stop();
    const inRange = this.o.stops.filter((s) => s >= this.lo && s <= this.hi);
    if (!inRange.length) return;
    if (this.committed >= inRange[inRange.length - 1] - 1e-6) this.commit(inRange[0]);
    this.el.play.classList.add('is-playing');
    this.el.play.setAttribute('aria-label', 'Pause');
    this.timer = window.setInterval(() => {
      const next = this.o.stops.find((s) => s > this.committed + 1e-6);
      if (next === undefined || next > this.hi) return this.stop();
      this.commit(next);
    }, 1600);
  }

  stop() {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
    this.el.play.classList.remove('is-playing');
    this.el.play.setAttribute('aria-label', 'Play through the range');
  }

  // ---------- Input ----------

  private bind() {
    const { graph, ov, ovWin } = this.el;
    const localX = (e: PointerEvent | WheelEvent | MouseEvent) => e.clientX - graph.getBoundingClientRect().left;

    this.o.root.querySelector('[data-act="prev"]')!.addEventListener('click', () => { this.stop(); this.step(-1); });
    this.o.root.querySelector('[data-act="next"]')!.addEventListener('click', () => { this.stop(); this.step(1); });
    this.el.play.addEventListener('click', () => (this.timer ? this.stop() : this.play()));
    this.el.dock.addEventListener('click', () => {
      const r = this.o.root;
      r.dataset.dock = r.dataset.dock === 'bottom' ? 'top' : 'bottom';
      try { localStorage.setItem('tl-dock', r.dataset.dock); } catch { /* ignore */ }
      this.updateDockButton();
    });

    // Graph: skim, commit, pinch, double-tap to drill.
    const touches = new Map<number, number>(); // pointerId -> clientX
    let pinch: { d: number; lo: number; hi: number; mid: number } | null = null;
    let lastTap = 0;
    let down = false;

    graph.addEventListener('pointermove', (e) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, e.clientX);
      if (pinch && touches.size === 2) {
        const [a, b] = [...touches.values()];
        const d = Math.max(20, Math.abs(a - b));
        const f = pinch.d / d;
        const midT = pinch.mid;
        this.setLimits(midT - (midT - pinch.lo) * f, midT + (pinch.hi - midT) * f);
        return;
      }
      if (e.pointerType === 'mouse' || down) this.skim(this.tAt(localX(e)), e.clientX);
    });
    graph.addEventListener('pointerdown', (e) => {
      this.stop();
      graph.setPointerCapture(e.pointerId);
      if (e.pointerType === 'touch') touches.set(e.pointerId, e.clientX);
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        const r = graph.getBoundingClientRect();
        pinch = { d: Math.max(20, Math.abs(a - b)), lo: this.lo, hi: this.hi, mid: this.tAt((a + b) / 2 - r.left) };
        down = false;
        this.endSkim();
        return;
      }
      down = true;
      this.skim(this.tAt(localX(e)), e.clientX);
    });
    const release = (e: PointerEvent) => {
      const wasPinch = !!pinch;
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
      if (!down || wasPinch) return;
      down = false;
      const t = this.tAt(localX(e));
      const now = performance.now();
      if (now - lastTap < 320) {
        this.drill(t);
        lastTap = 0;
      } else lastTap = now;
      this.commit(t);
      if (e.pointerType === 'mouse') this.skim(t, e.clientX); // keep bubble while hovering
    };
    graph.addEventListener('pointerup', release);
    graph.addEventListener('pointercancel', (e) => { touches.delete(e.pointerId); pinch = null; down = false; this.endSkim(); });
    graph.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !down) this.endSkim(); });
    graph.addEventListener('wheel', (e) => {
      e.preventDefault();
      const t = this.tAt(localX(e));
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const shift = (e.deltaX / this.width) * (this.hi - this.lo);
        this.setLimits(this.lo + shift, this.hi + shift);
      } else this.zoomAround(t, Math.exp(Math.max(-200, Math.min(200, e.deltaY)) * 0.0015));
    }, { passive: false });

    graph.addEventListener('keydown', (e) => {
      const i = this.binIndexAt(this.committed);
      const move = (d: number) => {
        const j = Math.max(0, Math.min(this.bins.length - 1, (i < 0 ? 0 : i) + d));
        this.commit(Math.max(this.lo, this.bins[j][0]));
      };
      if (e.key === 'ArrowRight') e.shiftKey ? this.step(1) : move(1);
      else if (e.key === 'ArrowLeft') e.shiftKey ? this.step(-1) : move(-1);
      else if (e.key === '+' || e.key === '=') this.zoomAround(this.committed, 0.5);
      else if (e.key === '-') this.zoomAround(this.committed, 2);
      else if (e.key === 'Enter') this.drill(this.committed);
      else if (e.key === 'Home') this.commit(this.lo);
      else if (e.key === 'End') this.commit(this.hi);
      else return;
      e.preventDefault();
    });

    // Overview: drag handles to set limits, drag the window to pan, tap to centre.
    const ovPosAt = (e: PointerEvent) => {
      const r = ov.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    };
    let drag: { kind: 'lo' | 'hi' | 'pan'; p0: number; lo: number; hi: number } | null = null;
    ov.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement;
      ov.setPointerCapture(e.pointerId);
      const p = ovPosAt(e);
      if (target.classList.contains('lo')) drag = { kind: 'lo', p0: p, lo: this.lo, hi: this.hi };
      else if (target.classList.contains('hi')) drag = { kind: 'hi', p0: p, lo: this.lo, hi: this.hi };
      else if (target === ovWin) drag = { kind: 'pan', p0: p, lo: this.lo, hi: this.hi };
      else {
        const span = this.hi - this.lo;
        const c = ovT(p);
        this.setLimits(c - span / 2, c + span / 2);
        drag = { kind: 'pan', p0: p, lo: this.lo, hi: this.hi };
      }
    });
    ov.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = ovPosAt(e);
      if (drag.kind === 'lo') this.setLimits(Math.min(ovT(p), this.hi - MIN_SPAN), this.hi);
      else if (drag.kind === 'hi') this.setLimits(this.lo, Math.max(ovT(p), this.lo + MIN_SPAN));
      else {
        const d = p - drag.p0;
        const nlo = ovT(Math.max(0, ovPos(drag.lo) + d));
        const span = drag.hi - drag.lo;
        this.setLimits(nlo, nlo + span);
      }
    });
    const endDrag = () => (drag = null);
    ov.addEventListener('pointerup', endDrag);
    ov.addEventListener('pointercancel', endDrag);
    ov.addEventListener('dblclick', () => this.setLimits(this.o.tMin, this.o.tMax));
  }
}
