import '@fontsource/alegreya/500.css';
import '@fontsource/alegreya/700.css';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import './style.css';

import { StaticBorderSource, snapshotFor, type Borders, type Snapshot } from './data';
import { formatYearOnly, fromT, shortYear, toT } from './dates';
import { CesiumRenderer } from './map/cesium/CesiumRenderer';
import type { MapRenderer, Place, RegionInfo } from './map/MapRenderer';
import { CompareTray } from './ui/compare';
import { loadSettings, mountLayers } from './ui/layers';
import { Timeline } from './ui/timeline';
import { sectionHtml, type Section } from './ui/ydnaView';
import { YDna, type RegionSamples } from './ydna';

const T_MIN = toT({ year: -3300 });
const T_MAX = toT({ year: 2011 }); // end of 2010

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function start() {
  const stage = document.getElementById('map')!;
  const tip = document.getElementById('tip')!;
  const card = document.getElementById('card')!;
  const cardHg = card.querySelector<HTMLElement>('.card-hg')!;
  const pinBtn = card.querySelector<HTMLButtonElement>('.card-pin')!;
  const status = document.getElementById('status')!;
  const source = new StaticBorderSource();
  const fail = (msg: string) => { status.textContent = msg; status.hidden = false; };

  // Swap this line to change map engines (see src/map/google/README.md).
  const map: MapRenderer = new CesiumRenderer();
  try {
    await map.mount(stage);
  } catch (e) {
    return fail(`The 3D map couldn't start on this device (${(e as Error).message}).`);
  }
  if (import.meta.env.DEV) (window as unknown as { __map: MapRenderer }).__map = map;

  let snapshots: Snapshot[];
  try {
    snapshots = await source.snapshots();
  } catch (e) {
    return fail((e as Error).message);
  }

  // ---- Y-DNA (loads in the background; the map works without it) ----
  let ydna: YDna | null = null;
  let regionSamples: RegionSamples[] | null = null;
  let currentData: Borders | null = null;
  const ydnaReady = YDna.load().then((d) => {
    ydna = d;
    if (currentData) regionSamples = d.index(currentData);
  }).catch((e) => console.warn(e));

  // The ancient-DNA period is the span of the border map on screen.
  const period = (snap: Snapshot) => {
    const next = snapshots[snapshots.indexOf(snap) + 1];
    return { from: snap.year, to: next ? next.year : 2011 };
  };

  const sections = (r: RegionInfo, snap: Snapshot): [Section, Section] | null => {
    if (!ydna || !regionSamples?.[r.index]) return null;
    const { from, to } = period(snap);
    const s = regionSamples[r.index];
    const lastYear = to - 1 === 0 ? -1 : to - 1;
    return [
      {
        title: 'Ancient DNA',
        detail: `dated ${shortYear(from)} to ${shortYear(lastYear)}`,
        dist: ydna.ancientDist(s.ancient, from, to),
        empty: 'No ancient DNA from this region in this period.',
      },
      {
        title: 'Present day',
        detail: 'men sampled in this area today',
        dist: ydna.presentDist(s.present),
        empty: 'No present-day samples from this area.',
      },
    ];
  };

  // ---- Hover name tag and selection card ----
  let current: Snapshot | null = null;
  let selected: RegionInfo | null = null;
  let showYdna = true;

  map.on('hover', (r, at) => {
    if (!r || !at || !current) { tip.hidden = true; return; }
    const hg = showYdna ? sections(r, current) : null;
    tip.innerHTML = `<div class="tip-name"><b>${esc(r.name)}</b>${r.ruler ? `<span>under ${esc(r.ruler)}</span>` : ''}</div>${
      hg ? hg.map((s) => sectionHtml(s, 3)).join('') : ''}`;
    tip.classList.toggle('has-hg', !!hg);
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    const x = at.x + 14 + w > stage.clientWidth ? Math.max(4, at.x - 14 - w) : at.x + 14;
    const y = at.y + 14 + h > stage.clientHeight ? Math.max(4, at.y - 14 - h) : at.y + 14;
    tip.style.transform = `translate(${x}px, ${y}px)`;
  });

  const compareEl = document.getElementById('compare')!;
  const compare = new CompareTray(compareEl);
  const entryId = (r: RegionInfo, snap: Snapshot) => `${snap.year}:${r.name}`;
  const updatePin = () => {
    if (!selected || !current) return;
    const pinned = compare.has(entryId(selected, current));
    pinBtn.disabled = pinned || !regionSamples;
    pinBtn.textContent = pinned ? 'In comparison' : 'Add to comparison';
  };
  compareEl.addEventListener('change', updatePin);

  const showCard = (r: RegionInfo | null) => {
    selected = r;
    map.setSelected(r?.index ?? null);
    if (!r || !current) { card.hidden = true; return; }
    card.querySelector('.card-name')!.textContent = r.name;
    card.querySelector('.card-ruler')!.textContent = r.ruler ? `Under ${r.ruler}` : '';
    card.querySelector('.card-map')!.textContent = `As drawn on the ${formatYearOnly(current.year)} map`;
    const hg = showYdna ? sections(r, current) : null;
    cardHg.innerHTML = hg ? hg.map((s) => sectionHtml(s, 8)).join('') : '';
    pinBtn.hidden = !hg;
    updatePin();
    card.hidden = false;
  };
  map.on('select', showCard);
  card.querySelector('.card-close')!.addEventListener('click', () => showCard(null));
  pinBtn.addEventListener('click', () => {
    if (!selected || !current) return;
    const hg = sections(selected, current);
    if (!hg) return;
    compare.add({ id: entryId(selected, current), name: selected.name, when: `${formatYearOnly(current.year)} map`, ancient: hg[0], present: hg[1] });
  });

  // ---- Borders follow the timeline ----
  let timeline: Timeline | null = null;
  let token = 0;
  async function show(t: number) {
    const year = fromT(t).year;
    const snap = snapshotFor(year, snapshots);
    timeline?.setNote(snap.year === year ? 'Borders as mapped for this year' : `Showing the ${formatYearOnly(snap.year)} map`);
    if (current?.year === snap.year) return;
    const mine = ++token;
    const slow = window.setTimeout(() => { status.textContent = `Loading ${formatYearOnly(snap.year)}…`; status.hidden = false; }, 300);
    try {
      const data = await source.load(snap);
      if (mine !== token) return;
      await map.setBorders(data);
      if (mine !== token) return;
      current = snap;
      currentData = data;
      regionSamples = ydna ? ydna.index(data) : null;
      status.hidden = true;
      // Keep the selected region selected if it exists on the new map.
      if (selected) {
        const name = selected.name;
        const i = data.features.findIndex((f) => f.properties.name === name);
        const p = data.features[i]?.properties;
        showCard(p ? { index: i, name: p.name!, ruler: p.subjectOf && p.subjectOf !== p.name ? p.subjectOf : null } : null);
      }
      const k = snapshots.indexOf(snap);
      [snapshots[k + 1], snapshots[k - 1]].forEach((s) => s && source.load(s).catch(() => {}));
    } catch (e) {
      if (mine === token) fail((e as Error).message);
    } finally {
      window.clearTimeout(slow);
    }
  }

  let committed = T_MIN;
  const stops = snapshots.map((s) => Math.max(T_MIN, toT({ year: s.year })));
  timeline = new Timeline({
    root: document.getElementById('timeline')!,
    tMin: T_MIN,
    tMax: T_MAX,
    initial: T_MIN,
    series: { noun: 'border maps', singular: 'border map', points: stops },
    stops,
    onPreview: (t) => void show(t ?? committed),
    onCommit: (t) => { committed = t; void show(t); },
  });
  void show(T_MIN);
  void ydnaReady.then(() => { if (selected) showCard(selected); });

  // ---- Layers ----
  const options = map.basemaps();
  const settings = loadSettings(options);
  showYdna = settings.ydna;
  let cities: Place[] | null = null;
  const applyCities = async (on: boolean) => {
    if (on && !cities) {
      const r = await fetch(`${import.meta.env.BASE_URL}data/cities.json`);
      const j: { places: [string, number, number, number, number][] } = await r.json();
      cities = j.places.map(([name, lat, lng, rank, cap]) => ({ name, lat, lng, rank, capital: !!cap }));
    }
    map.setCityLabels(on ? cities : null);
  };
  map.setBorderOpacity(settings.opacity);
  map.setBordersVisible(settings.borders);
  if (settings.basemap !== 'minimal') map.setBasemap(settings.basemap).catch((e) => fail(e.message));
  if (settings.cities) void applyCities(true);

  mountLayers(document.getElementById('layers')!, options, settings, (s, changed) => {
    if (changed === 'basemap') map.setBasemap(s.basemap).catch((e) => fail(e.message));
    if (changed === 'borders') map.setBordersVisible(s.borders);
    if (changed === 'opacity') map.setBorderOpacity(s.opacity);
    if (changed === 'cities') void applyCities(s.cities);
    if (changed === 'ydna') { showYdna = s.ydna; if (selected) showCard(selected); }
  });
}

start();
