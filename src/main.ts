import '@fontsource/alegreya/500.css';
import '@fontsource/alegreya/700.css';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import './style.css';

import { StaticBorderSource, snapshotFor, type Snapshot } from './data';
import { formatYearOnly, fromT, toT } from './dates';
import { CesiumRenderer } from './map/cesium/CesiumRenderer';
import type { MapRenderer, Place, RegionInfo } from './map/MapRenderer';
import { loadSettings, mountLayers } from './ui/layers';
import { Timeline } from './ui/timeline';

const T_MIN = toT({ year: -3300 });
const T_MAX = toT({ year: 2011 }); // end of 2010

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function start() {
  const stage = document.getElementById('map')!;
  const tip = document.getElementById('tip')!;
  const card = document.getElementById('card')!;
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

  // ---- Hover name tag and selection card ----
  let current: Snapshot | null = null;
  let selectedName: string | null = null;

  map.on('hover', (r, at) => {
    if (!r || !at) { tip.hidden = true; return; }
    tip.innerHTML = `<b>${esc(r.name)}</b>${r.ruler ? `<span>under ${esc(r.ruler)}</span>` : ''}`;
    tip.hidden = false;
    const w = tip.offsetWidth;
    const x = at.x + 14 + w > stage.clientWidth ? at.x - 14 - w : at.x + 14;
    tip.style.transform = `translate(${x}px, ${at.y + 14}px)`;
  });

  const showCard = (r: RegionInfo | null) => {
    selectedName = r?.name ?? null;
    map.setSelected(r?.index ?? null);
    if (!r) { card.hidden = true; return; }
    card.querySelector('.card-name')!.textContent = r.name;
    card.querySelector('.card-ruler')!.textContent = r.ruler ? `Under ${r.ruler}` : '';
    card.querySelector('.card-map')!.textContent = `As drawn on the ${formatYearOnly(current!.year)} map`;
    card.hidden = false;
  };
  map.on('select', showCard);
  card.querySelector('.card-close')!.addEventListener('click', () => showCard(null));

  // ---- Borders follow the timeline ----
  let timeline: Timeline | null = null;
  let token = 0;
  async function show(t: number) {
    const year = fromT(t).year;
    const snap = snapshotFor(year, snapshots);
    timeline?.setNote(snap.year === year ? 'Borders as mapped for this year' : `Showing the ${formatYearOnly(snap.year)} map`);
    if (current?.year === snap.year) return;
    current = snap;
    const mine = ++token;
    const slow = window.setTimeout(() => { status.textContent = `Loading ${formatYearOnly(snap.year)}…`; status.hidden = false; }, 300);
    try {
      const data = await source.load(snap);
      if (mine !== token) return;
      await map.setBorders(data);
      if (mine !== token) return;
      status.hidden = true;
      // Keep the selected region selected if it exists on the new map.
      if (selectedName) {
        const i = data.features.findIndex((f) => f.properties.name === selectedName);
        const p = data.features[i]?.properties;
        showCard(p ? { index: i, name: p.name!, ruler: p.subjectOf && p.subjectOf !== p.name ? p.subjectOf : null } : null);
      }
      const k = snapshots.indexOf(snap);
      [snapshots[k + 1], snapshots[k - 1]].forEach((s) => s && source.load(s).catch(() => {}));
    } catch (e) {
      if (mine === token) { current = null; fail((e as Error).message); }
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

  // ---- Layers ----
  const options = map.basemaps();
  const settings = loadSettings(options);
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
  });
}

start();
