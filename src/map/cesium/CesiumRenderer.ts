import {
  ArcType,
  buildModuleUrl,
  Cartesian2,
  Cartesian3,
  Cesium3DTileset,
  Color,
  ColorGeometryInstanceAttribute,
  createGooglePhotorealistic3DTileset,
  Credit,
  DistanceDisplayCondition,
  GeometryInstance,
  ImageryLayer,
  LabelCollection,
  LabelStyle,
  PerInstanceColorAppearance,
  PointPrimitiveCollection,
  PolygonGeometry,
  PolygonHierarchy,
  PolylineColorAppearance,
  PolylineGeometry,
  Primitive,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  TileMapServiceImageryProvider,
  UrlTemplateImageryProvider,
  VerticalOrigin,
  Viewer,
  WebMercatorTilingScheme,
  type ImageryProvider,
} from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import type { Position } from 'geojson';
import type { Borders, NationProps } from '../../data';
import type {
  BasemapId, BasemapOption, MapRenderer, MapRendererEvents, Place, RegionInfo, ScreenPoint,
} from '../MapRenderer';

const GOOGLE_KEY: string | undefined = import.meta.env.VITE_GOOGLE_MAPS_KEY || undefined;

const GIBS_BLUE_MARBLE =
  'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg';

const OCEAN = Color.fromCssColorString('#1C3354');
const OUTLINE = Color.fromCssColorString('rgba(30, 22, 14, 0.75)');
const LABEL_FILL = Color.fromCssColorString('#F4EEDC');
const LABEL_OUTLINE = Color.fromCssColorString('rgba(12, 16, 34, 0.85)');

// Camera distance (m) beyond which a city of a given size tier is hidden (tier 0 = 10M+ people).
const LABEL_MAX_DIST = [3e7, 1.3e7, 7e6, 4e6, 2.2e6, 1.2e6];

/** Stable map-ink colour per polity; colonies share their ruler's hue. */
function inkFor(p: NationProps): Color {
  const key = p.subjectOf || p.name || '';
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const hue = ((h >>> 0) % 360) / 360;
  const sat = (38 + ((h >>> 9) % 18)) / 100;
  const light = (58 + ((h >>> 17) % 12)) / 100;
  return Color.fromHsl(hue, sat, light, 1);
}

// Borders float slightly above the surface; at exactly 0 m the globe wins the depth
// test in Cesium's pick pass and regions can't be hovered or tapped.
const FILL_HEIGHT = 400;
const LINE_HEIGHT = 450;

function positions(ring: Position[], closed: boolean, height = 0): Cartesian3[] | null {
  const flat: number[] = [];
  let prev: Position | null = null;
  for (const p of ring) {
    if (prev && prev[0] === p[0] && prev[1] === p[1]) continue;
    flat.push(p[0], p[1]);
    prev = p;
  }
  const n = flat.length / 2;
  if (n > 1 && !closed && flat[0] === flat[flat.length - 2] && flat[1] === flat[flat.length - 1]) {
    flat.length -= 2;
  }
  if (flat.length / 2 < (closed ? 2 : 3)) return null;
  if (!height) return Cartesian3.fromDegreesArray(flat);
  const withH: number[] = [];
  for (let i = 0; i < flat.length; i += 2) withH.push(flat[i], flat[i + 1], height);
  return Cartesian3.fromDegreesArrayHeights(withH);
}

interface BorderLayer {
  fills: Primitive;
  lines: Primitive;
  data: Borders;
  /** Fill instance ids per feature index. */
  ids: Map<number, string[]>;
  base: Color[];
}

export class CesiumRenderer implements MapRenderer {
  private viewer!: Viewer;
  private handlers: { [K in keyof MapRendererEvents]: MapRendererEvents[K][] } = { hover: [], select: [] };
  private layer: BorderLayer | null = null;
  private opacity = 0.85;
  private bordersVisible = true;
  private hovered: number | null = null;
  private selected: number | null = null;
  private basemap: BasemapId = 'minimal';
  private tileset: Cesium3DTileset | null = null;
  private labels: LabelCollection | null = null;
  private dots: PointPrimitiveCollection | null = null;
  private pickQueued: Cartesian2 | null = null;
  private inspecting = false;
  private buildToken = 0;

  basemaps(): BasemapOption[] {
    return [
      { id: 'minimal', label: 'Relief', available: true },
      { id: 'satellite', label: 'Satellite', available: true },
      {
        id: 'photoreal',
        label: 'Photorealistic 3D',
        available: !!GOOGLE_KEY,
        reason: GOOGLE_KEY ? undefined : 'Needs a Google Maps Platform key (VITE_GOOGLE_MAPS_KEY)',
      },
    ];
  }

  async mount(container: HTMLElement) {
    const viewer = new Viewer(container, {
      baseLayer: ImageryLayer.fromProviderAsync(this.provider('minimal')),
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      animation: false,
      timeline: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      skyBox: false,
      contextOptions: { webgl: { alpha: true } },
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
    });
    this.viewer = viewer;
    const { scene } = viewer;
    scene.backgroundColor = new Color(0, 0, 0, 0);
    scene.globe.baseColor = OCEAN;
    scene.globe.showGroundAtmosphere = true;
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
    scene.screenSpaceCameraController.minimumZoomDistance = 2_000;
    scene.screenSpaceCameraController.maximumZoomDistance = 4e7;
    this.styleBaseLayer();

    viewer.camera.setView({ destination: Cartesian3.fromDegrees(25, 30, 2.2e7) });

    const h = new ScreenSpaceEventHandler(scene.canvas);
    h.setInputAction((m: ScreenSpaceEventHandler.MotionEvent) => this.queuePick(m.endPosition), ScreenSpaceEventType.MOUSE_MOVE);
    h.setInputAction((c: ScreenSpaceEventHandler.PositionedEvent) => {
      const r = this.pickRegion(c.position);
      this.handlers.select.forEach((cb) => cb(r));
    }, ScreenSpaceEventType.LEFT_CLICK);
    container.addEventListener('pointerleave', () => this.emitHover(null, null));
    this.enableTouchInspect(container);
  }

  // ---------- Borders ----------

  async setBorders(data: Borders) {
    const token = ++this.buildToken;
    const fills: GeometryInstance[] = [];
    const lines: GeometryInstance[] = [];
    const ids = new Map<number, string[]>();
    const base: Color[] = [];

    data.features.forEach((f, i) => {
      base[i] = inkFor(f.properties);
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      const mine: string[] = [];
      polys.forEach((rings, j) => {
        const outer = positions(rings[0], false);
        if (!outer) return;
        const holes = rings.slice(1).map((r) => positions(r, false)).filter((p): p is Cartesian3[] => !!p);
        const id = `${i}:${j}`;
        mine.push(id);
        fills.push(new GeometryInstance({
          id,
          geometry: new PolygonGeometry({
            polygonHierarchy: new PolygonHierarchy(outer, holes.map((hp) => new PolygonHierarchy(hp))),
            vertexFormat: PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
            arcType: ArcType.GEODESIC,
            height: FILL_HEIGHT,
          }),
          attributes: { color: ColorGeometryInstanceAttribute.fromColor(this.fillColor(i, base[i])) },
        }));
        rings.forEach((r, k) => {
          const line = positions(r, true, LINE_HEIGHT);
          if (!line) return;
          lines.push(new GeometryInstance({
            id: `${id}:${k}`,
            geometry: new PolylineGeometry({
              positions: line,
              width: 1.2,
              arcType: ArcType.GEODESIC,
              vertexFormat: PolylineColorAppearance.VERTEX_FORMAT,
            }),
            attributes: { color: ColorGeometryInstanceAttribute.fromColor(OUTLINE) },
          }));
        });
      });
      ids.set(i, mine);
    });

    // In photorealistic mode the borders sit on top of the 3D tiles.
    const onTop = this.basemap === 'photoreal';
    const renderState = onTop ? { depthTest: { enabled: false } } : undefined;
    const layer: BorderLayer = {
      data,
      ids,
      base,
      fills: new Primitive({
        geometryInstances: fills,
        appearance: new PerInstanceColorAppearance({ flat: true, translucent: true, closed: false, renderState }),
        releaseGeometryInstances: true,
      }),
      lines: new Primitive({
        geometryInstances: lines,
        appearance: new PolylineColorAppearance({ translucent: true, renderState }),
        releaseGeometryInstances: true,
      }),
    };
    layer.fills.show = layer.lines.show = false;
    this.viewer.scene.primitives.add(layer.fills);
    this.viewer.scene.primitives.add(layer.lines);

    await this.whenReady([layer.fills, layer.lines]);
    if (token !== this.buildToken) {
      this.viewer.scene.primitives.remove(layer.fills);
      this.viewer.scene.primitives.remove(layer.lines);
      return;
    }
    const old = this.layer;
    this.layer = layer;
    this.hovered = null;
    layer.fills.show = layer.lines.show = this.bordersVisible;
    if (old) {
      this.viewer.scene.primitives.remove(old.fills);
      this.viewer.scene.primitives.remove(old.lines);
    }
    this.viewer.scene.requestRender();
  }

  setBordersVisible(visible: boolean) {
    this.bordersVisible = visible;
    if (this.layer) this.layer.fills.show = this.layer.lines.show = visible;
    if (!visible) this.emitHover(null, null);
    this.viewer.scene.requestRender();
  }

  setBorderOpacity(opacity: number) {
    this.opacity = Math.max(0, Math.min(1, opacity));
    if (!this.layer) return;
    for (const i of this.layer.ids.keys()) this.paint(i);
    this.viewer.scene.requestRender();
  }

  setSelected(index: number | null) {
    const prev = this.selected;
    this.selected = index;
    if (prev !== null) this.paint(prev);
    if (index !== null) this.paint(index);
    this.viewer.scene.requestRender();
  }

  private fillColor(i: number, base: Color): Color {
    const emphasis = i === this.selected ? 0.3 : i === this.hovered ? 0.18 : 0;
    const c = emphasis ? Color.lerp(base, Color.WHITE, emphasis, new Color()) : base.clone();
    const a = i === this.selected || i === this.hovered ? Math.max(this.opacity, 0.6) + 0.1 : this.opacity;
    return c.withAlpha(Math.min(1, a));
  }

  private paint(i: number) {
    if (!this.layer) return;
    const color = ColorGeometryInstanceAttribute.toValue(this.fillColor(i, this.layer.base[i]));
    for (const id of this.layer.ids.get(i) ?? []) {
      const attrs = this.layer.fills.getGeometryInstanceAttributes(id) as { color?: Uint8Array } | undefined;
      if (attrs) attrs.color = color;
    }
  }

  private whenReady(prims: Primitive[]): Promise<void> {
    return new Promise((resolve, reject) => {
      const tick = () => {
        try {
          if (prims.every((p) => p.ready)) return resolve();
        } catch (e) {
          return reject(e);
        }
        this.viewer.scene.requestRender();
        requestAnimationFrame(tick);
      };
      tick();
    });
  }

  // ---------- Picking / hover ----------

  private pickRegion(pos: Cartesian2): RegionInfo | null {
    if (!this.layer || !this.bordersVisible) return null;
    const picked = this.viewer.scene.pick(pos);
    if (!picked || (picked.primitive !== this.layer.fills && picked.primitive !== this.layer.lines)) return null;
    const index = parseInt(String(picked.id), 10);
    const p = this.layer.data.features[index]?.properties;
    if (!p) return null;
    return {
      index,
      name: p.name ?? 'Unnamed region',
      ruler: p.subjectOf && p.subjectOf !== p.name ? p.subjectOf : null,
    };
  }

  private queuePick(pos: Cartesian2) {
    const first = !this.pickQueued;
    this.pickQueued = Cartesian2.clone(pos);
    if (!first) return;
    requestAnimationFrame(() => {
      const at = this.pickQueued!;
      this.pickQueued = null;
      this.emitHover(this.pickRegion(at), { x: at.x, y: at.y });
    });
  }

  private emitHover(region: RegionInfo | null, at: ScreenPoint | null) {
    const next = region?.index ?? null;
    if (next !== this.hovered) {
      const prev = this.hovered;
      this.hovered = next;
      if (prev !== null) this.paint(prev);
      if (next !== null) this.paint(next);
      this.viewer.scene.requestRender();
    }
    this.handlers.hover.forEach((cb) => cb(region, at));
  }

  /**
   * Touch screens have no hover: press and hold for a moment, then slide your
   * finger to inspect regions. The globe stays still until you let go.
   */
  private enableTouchInspect(el: HTMLElement) {
    let timer = 0;
    let start: { x: number; y: number } | null = null;
    const ctrl = () => this.viewer.scene.screenSpaceCameraController;
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return new Cartesian2(e.clientX - r.left, e.clientY - r.top);
    };
    const end = () => {
      window.clearTimeout(timer);
      start = null;
      if (this.inspecting) {
        this.inspecting = false;
        ctrl().enableInputs = true;
        this.emitHover(null, null);
      }
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || !e.isPrimary) return;
      start = { x: e.clientX, y: e.clientY };
      timer = window.setTimeout(() => {
        this.inspecting = true;
        ctrl().enableInputs = false;
        navigator.vibrate?.(12);
        this.queuePick(local(e));
      }, 420);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch') return;
      if (this.inspecting) this.queuePick(local(e));
      else if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) window.clearTimeout(timer);
    });
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  // ---------- Basemaps ----------

  private provider(id: 'minimal' | 'satellite'): Promise<ImageryProvider> {
    if (id === 'minimal') {
      return TileMapServiceImageryProvider.fromUrl(buildModuleUrl('Assets/Textures/NaturalEarthII'));
    }
    return Promise.resolve(new UrlTemplateImageryProvider({
      url: GIBS_BLUE_MARBLE,
      tilingScheme: new WebMercatorTilingScheme(),
      maximumLevel: 8,
      credit: new Credit('Imagery: NASA GIBS Blue Marble'),
    }));
  }

  private styleBaseLayer() {
    const base = this.viewer.imageryLayers.get(0);
    if (!base) return;
    if (this.basemap === 'minimal') {
      base.saturation = 0.55;
      base.brightness = 0.95;
      base.contrast = 1.05;
    }
  }

  async setBasemap(id: BasemapId) {
    if (id === this.basemap) return;
    const { scene } = this.viewer;
    if (id === 'photoreal') {
      if (!GOOGLE_KEY) throw new Error('Photorealistic 3D needs a Google Maps Platform key.');
      this.tileset ??= await createGooglePhotorealistic3DTileset({ key: GOOGLE_KEY });
      if (!scene.primitives.contains(this.tileset)) scene.primitives.add(this.tileset);
      this.tileset.show = true;
      scene.globe.show = false;
    } else {
      if (this.tileset) this.tileset.show = false;
      scene.globe.show = true;
      const layers = this.viewer.imageryLayers;
      layers.removeAll();
      layers.add(ImageryLayer.fromProviderAsync(this.provider(id)));
    }
    const wasOnTop = this.basemap === 'photoreal';
    this.basemap = id;
    this.styleBaseLayer();
    // Rebuild borders when switching in or out of photoreal (depth handling differs).
    if (this.layer && wasOnTop !== (id === 'photoreal')) await this.setBorders(this.layer.data);
    scene.requestRender();
  }

  // ---------- City labels ----------

  setCityLabels(places: Place[] | null) {
    const { scene } = this.viewer;
    if (this.labels) scene.primitives.remove(this.labels);
    if (this.dots) scene.primitives.remove(this.dots);
    this.labels = this.dots = null;
    if (places) {
      const labels = new LabelCollection();
      const dots = new PointPrimitiveCollection();
      for (const p of places) {
        const position = Cartesian3.fromDegrees(p.lng, p.lat, 1500);
        const ddc = new DistanceDisplayCondition(0, LABEL_MAX_DIST[Math.min(p.rank, LABEL_MAX_DIST.length - 1)]);
        dots.add({ position, pixelSize: p.capital ? 5 : 3.5, color: LABEL_FILL, outlineColor: LABEL_OUTLINE, outlineWidth: 1, distanceDisplayCondition: ddc });
        labels.add({
          position,
          text: p.name,
          font: `${p.capital ? 700 : 500} ${p.rank <= 1 ? 15 : 13}px "Alegreya Sans", sans-serif`,
          fillColor: LABEL_FILL,
          outlineColor: LABEL_OUTLINE,
          outlineWidth: 3,
          style: LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: VerticalOrigin.BOTTOM,
          pixelOffset: new Cartesian2(0, -6),
          distanceDisplayCondition: ddc,
        });
      }
      this.labels = scene.primitives.add(labels);
      this.dots = scene.primitives.add(dots);
    }
    scene.requestRender();
  }

  flyTo(lat: number, lng: number, altitudeMeters = 4e6) {
    this.viewer.camera.flyTo({ destination: Cartesian3.fromDegrees(lng, lat, altitudeMeters), duration: 1.2 });
  }

  on<K extends keyof MapRendererEvents>(event: K, cb: MapRendererEvents[K]) {
    this.handlers[event].push(cb);
  }

  destroy() {
    this.viewer?.destroy();
  }
}
