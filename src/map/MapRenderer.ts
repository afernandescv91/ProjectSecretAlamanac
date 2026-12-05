// The app talks to the map only through this interface, so the engine can be
// swapped. Today: CesiumRenderer. Planned alternative: Google 3D Maps
// (Map3DElement); see src/map/google/README.md for how each method maps.

import type { Borders } from '../data';

export type BasemapId = 'minimal' | 'satellite' | 'photoreal';

export interface BasemapOption {
  id: BasemapId;
  label: string;
  available: boolean;
  /** Shown when unavailable, e.g. which key is missing. */
  reason?: string;
}

export interface RegionInfo {
  /** Index of the feature in the current Borders collection. */
  index: number;
  name: string;
  ruler: string | null;
}

export interface Place {
  name: string;
  lat: number;
  lng: number;
  /** Size tier, 0 = largest (10M+ people). */
  rank: number;
  capital: boolean;
}

export interface ScreenPoint { x: number; y: number }

export interface MapRendererEvents {
  /** Pointer/finger is over a region (null when over nothing). */
  hover: (region: RegionInfo | null, at: ScreenPoint | null) => void;
  /** Region tapped/clicked (null when empty space was tapped). */
  select: (region: RegionInfo | null) => void;
}

export interface MapRenderer {
  basemaps(): BasemapOption[];
  mount(container: HTMLElement): Promise<void>;

  setBorders(data: Borders): Promise<void>;
  setBordersVisible(visible: boolean): void;
  /** 0–1, applies to fills; outlines stay readable. */
  setBorderOpacity(opacity: number): void;

  setBasemap(id: BasemapId): Promise<void>;
  setCityLabels(places: Place[] | null): void;

  setSelected(index: number | null): void;
  flyTo(lat: number, lng: number, altitudeMeters?: number): void;

  on<K extends keyof MapRendererEvents>(event: K, cb: MapRendererEvents[K]): void;
  destroy(): void;
}
