// Floating "Layers" control: map style, borders on/off + opacity, modern city names.

import type { BasemapId, BasemapOption } from '../map/MapRenderer';

export interface LayerSettings {
  basemap: BasemapId;
  borders: boolean;
  opacity: number;
  cities: boolean;
  ydna: boolean;
}

const KEY = 'layer-settings';
const DEFAULTS: LayerSettings = { basemap: 'minimal', borders: true, opacity: 0.8, cities: false, ydna: true };

export function loadSettings(options: BasemapOption[]): LayerSettings {
  let s = { ...DEFAULTS };
  try {
    s = { ...s, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch { /* storage unavailable */ }
  if (!options.find((o) => o.id === s.basemap)?.available) s.basemap = 'minimal';
  return s;
}

export function mountLayers(
  root: HTMLElement,
  options: BasemapOption[],
  initial: LayerSettings,
  onChange: (s: LayerSettings, changed: keyof LayerSettings) => void,
) {
  const s = { ...initial };
  root.innerHTML = `
    <button class="lyr-toggle" aria-expanded="false" aria-controls="lyr-panel" aria-label="Map layers">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/></svg>
    </button>
    <div class="lyr-panel" id="lyr-panel" hidden>
      <fieldset>
        <legend>Map style</legend>
        ${options.map((o) => `
          <label class="lyr-opt${o.available ? '' : ' is-off'}">
            <input type="radio" name="basemap" value="${o.id}" ${o.id === s.basemap ? 'checked' : ''} ${o.available ? '' : 'disabled'} />
            <span>${o.label}${o.reason ? `<small>${o.reason}</small>` : ''}</span>
          </label>`).join('')}
      </fieldset>
      <fieldset>
        <legend>Borders</legend>
        <label class="lyr-switch"><input type="checkbox" name="borders" ${s.borders ? 'checked' : ''} /><span>Show historical borders</span></label>
        <label class="lyr-range"><span>Fill opacity</span><input type="range" name="opacity" min="0" max="100" value="${Math.round(s.opacity * 100)}" /></label>
      </fieldset>
      <fieldset>
        <legend>Labels</legend>
        <label class="lyr-switch"><input type="checkbox" name="cities" ${s.cities ? 'checked' : ''} /><span>Modern city names</span></label>
        <label class="lyr-switch"><input type="checkbox" name="ydna" ${s.ydna ? 'checked' : ''} /><span>Y-DNA haplogroups on hover</span></label>
      </fieldset>
    </div>`;

  const btn = root.querySelector<HTMLButtonElement>('.lyr-toggle')!;
  const panel = root.querySelector<HTMLElement>('.lyr-panel')!;
  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  };
  btn.addEventListener("click", () => setOpen(panel.hidden !== false));
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !root.contains(e.target as Node)) setOpen(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });

  const save = (changed: keyof LayerSettings) => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
    onChange({ ...s }, changed);
  };
  panel.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'basemap') { s.basemap = t.value as BasemapId; save('basemap'); }
    if (t.name === 'borders') { s.borders = t.checked; save('borders'); }
    if (t.name === 'cities') { s.cities = t.checked; save('cities'); }
    if (t.name === 'ydna') { s.ydna = t.checked; save('ydna'); }
  });
  panel.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'opacity') { s.opacity = Number(t.value) / 100; save('opacity'); }
  });
}
