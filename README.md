# Secret Almanac

A 3D globe that redraws the world's borders as you move through time, from 3300 BC to AD 2010. It runs as a web app and as an Android app from one TypeScript codebase.

- **Map:** [CesiumJS](https://cesium.com/platform/cesiumjs/). Drag to move, pinch or scroll to zoom, two-finger drag to tilt. Hover a region to highlight it and see its name; on touch screens press and hold, then slide. Tap a region to select it.
- **Layers:** Relief (bundled, works offline), Satellite (NASA GIBS Blue Marble), and Photorealistic 3D (Google, needs a key). Borders on/off, fill opacity, modern city names.
- **Timeline:** a framed bar graph hovering over the map, docked top or bottom.
  - Bars count border maps per period (events come in milestone 2), and the totals line is the area under the bars for the visible range. The pale line is the running total.
  - Drag the overview window or its handles, pinch or scroll the graph, or double-tap a column to zoom in. Bars re-bucket from millennia down to single days.
  - Skim with the cursor or a finger to preview borders live, with a bubble showing the date. Click or let go to keep that date.
- **Android:** [Capacitor](https://capacitorjs.com) wraps the same web build in a native app.

### Map engine

The app only talks to the map through `MapRenderer` (`src/map/MapRenderer.ts`). `CesiumRenderer` is the current engine. Switching to Google 3D Maps is on hold; `src/map/google/README.md` maps each method to its Google equivalent and lists the gaps to check first.

### Photorealistic 3D (optional)

Copy `.env.example` to `.env` and set `VITE_GOOGLE_MAPS_KEY`. Without a key, that option is shown but disabled. The live GitHub Pages build has no key.

### Dates

Dates run from 3300 BC with year, month or day precision (`src/dates.ts`). They use the proleptic Gregorian calendar, so day-level dates before 1582 can differ from sources that use the Julian calendar.

## Getting started

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # production web build in dist/
```

Live web version: https://afernandescv91.github.io/ProjectSecretAlamanac/. Each push to `main` or a `globe-*` branch rebuilds it and publishes it to the `gh-pages` branch.

### Android

You need Android Studio (which brings the Android SDK) and JDK 21.

```bash
npm run android:sync   # build the web app and copy it into android/
npm run android:open   # open in Android Studio, then Run ▶
```

Every push to `main` or a `globe-*` branch also builds a debug APK on GitHub Actions. You can download it from the workflow run's **Artifacts** section (`secret-almanac-debug-apk`).

## Border data

The app reads pre-built snapshots from `public/data/borders/` (50 maps, 4000 BC to 2010). To rebuild them:

```bash
git clone --depth 1 https://github.com/aourednik/historical-basemaps.git ../historical-basemaps
npm run data:borders -- ../historical-basemaps/geojson --interval=15000
```

The script:

- keeps snapshots from 4000 BC onward;
- simplifies each one to roughly one point per 15 km;
- drops unnamed "no recorded polity" areas, because the land base already covers them;
- fixes ring winding for the globe renderer.

The dataset has no map for every year. The globe shows the most recent map at or before the selected year, and the timeline says so. For example, it reads "Showing the 4000 BC map" for 3300 BC.

The relief basemap (bundled with Cesium) and the city names (`public/data/cities.json`, 1,251 places) come from Natural Earth, which is public domain. Satellite imagery is NASA GIBS Blue Marble.

### Licensing: read before monetizing

- **historical-basemaps** is **GPL-3.0**. If you distribute an app that bundles this data, the GPL's copyleft terms are likely to apply to that distribution. Get proper advice before selling the app or closing its source.
- All dataset access goes through the `BorderSource` interface in `src/data.ts`. To switch datasets, write a new source; the globe and timeline code stay as they are. Two candidates:
  - **OpenHistoricalMap:** CC0, but coverage varies by region.
  - **CShapes 2.0:** precise borders for 1886–2019, but licensed CC BY-NC-SA, so non-commercial use only.
- The author of historical-basemaps describes it as work in progress, and its borders for ancient periods are approximate.

## Project layout

```
src/
  main.ts                 wiring: map, timeline, layers, region card
  dates.ts                BC-capable dates, timeline bins
  data.ts                 BorderSource interface + static-file implementation
  map/MapRenderer.ts      engine-neutral map interface
  map/cesium/             Cesium implementation
  map/google/README.md    plan for a Google 3D Maps implementation
  ui/timeline.ts          framed timeline bar graph
  ui/layers.ts            layers panel
  style.css
scripts/
  build-borders.mjs  data pipeline
public/data/borders/ generated snapshots + manifest.json
android/             Capacitor Android project
```
