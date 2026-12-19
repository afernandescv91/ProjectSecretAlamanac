// Y-chromosome haplogroups for map regions, from the Allen Ancient DNA Resource.
// Ancient: men buried inside the region and dated within a period.
// Present-day: men sampled inside the same area today (reference panels).

import type { Borders } from '../data';
import type { MultiPolygon, Polygon, Position } from 'geojson';

interface Raw {
  labels: string[];
  sites: string[];
  ancient: [number, number, number, number, number][]; // lat, lng, year, label, site
  present: [number, number, number, number][]; // lat, lng, label, site
  citation: string[];
}

export interface Dist {
  n: number;
  sites: number;
  items: { label: string; count: number; share: number }[];
}

export class YDna {
  private constructor(private d: Raw) {}

  static async load(): Promise<YDna> {
    const r = await fetch(`${import.meta.env.BASE_URL}data/ydna.json`);
    if (!r.ok) throw new Error(`Y-DNA data missing (${r.status}).`);
    return new YDna(await r.json());
  }

  get citation() {
    return this.d.citation;
  }

  /** For each feature, the indices of ancient and present-day samples inside it. */
  index(borders: Borders): RegionSamples[] {
    const boxes = borders.features.map((f) => bbox(f.geometry));
    const out: RegionSamples[] = borders.features.map(() => ({ ancient: [], present: [] }));
    const place = (lat: number, lng: number, i: number, key: 'ancient' | 'present') => {
      for (let f = 0; f < boxes.length; f++) {
        const b = boxes[f];
        if (lng < b[0] || lng > b[2] || lat < b[1] || lat > b[3]) continue;
        if (contains(borders.features[f].geometry, lng, lat)) {
          out[f][key].push(i);
          return; // a point belongs to one region
        }
      }
    };
    this.d.ancient.forEach((s, i) => place(s[0], s[1], i, 'ancient'));
    this.d.present.forEach((s, i) => place(s[0], s[1], i, 'present'));
    return out;
  }

  /** Ancient samples dated in [from, to). */
  ancientDist(idx: number[], from: number, to: number): Dist {
    const picked = idx.filter((i) => {
      const y = this.d.ancient[i][2];
      return y >= from && y < to;
    });
    return this.dist(picked.map((i) => [this.d.ancient[i][3], this.d.ancient[i][4]]));
  }

  presentDist(idx: number[]): Dist {
    return this.dist(idx.map((i) => [this.d.present[i][2], this.d.present[i][3]]));
  }

  private dist(rows: [number, number][]): Dist {
    const counts = new Map<number, number>();
    const sites = new Set<number>();
    for (const [l, s] of rows) {
      counts.set(l, (counts.get(l) ?? 0) + 1);
      sites.add(s);
    }
    const n = rows.length;
    const items = [...counts.entries()]
      .map(([l, count]) => ({ label: this.d.labels[l], count, share: n ? count / n : 0 }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    return { n, sites: sites.size, items };
  }
}

export interface RegionSamples {
  ancient: number[];
  present: number[];
}

// ---------- Geometry (planar lon/lat; adequate for point-in-region lookup) ----------

function bbox(g: Polygon | MultiPolygon): [number, number, number, number] {
  let minX = 180, minY = 90, maxX = -180, maxY = -90;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  for (const p of polys) for (const [x, y] of p[0]) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function inRing(ring: Position[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function contains(g: Polygon | MultiPolygon, x: number, y: number): boolean {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some((p) => inRing(p[0], x, y) && !p.slice(1).some((h) => inRing(h, x, y)));
}

// ---------- Colours: one hue family per top-level letter ----------

const HUES: Record<string, number> = {
  R: 8, I: 210, J: 42, G: 140, E: 280, N: 185, Q: 330, C: 95, O: 25, H: 255, L: 60, T: 165,
};

export function colorFor(label: string): string {
  const hue = HUES[label[0]];
  if (hue === undefined) return 'hsl(40, 8%, 62%)'; // broad or unresolved calls (F, CT, K…)
  // Sub-branches of one letter get different lightness: R1b darker than R1a.
  const shade = label.length <= 1 ? 0 : (label.charCodeAt(label.length - 1) % 3) * 9 - 6;
  return `hsl(${hue}, 58%, ${58 + shade}%)`;
}
