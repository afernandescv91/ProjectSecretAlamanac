# Google 3D Maps renderer (planned, not built)

Decision on hold: we're on CesiumJS for now. This file records how a
`GoogleRenderer` would implement `MapRenderer` so the switch stays cheap.

Requires a Google Maps Platform API key with billing; 3D Maps is a
pay-as-you-go "Pro" product. Load with `google.maps.importLibrary('maps3d')`.

| MapRenderer method   | Google 3D Maps equivalent |
|----------------------|---------------------------|
| `mount`              | `new Map3DElement({ mode, center, range, tilt })`, append to container |
| `setBorders`         | one `Polygon3DElement` per ring set (`outerCoordinates`, `innerCoordinates`, `fillColor`, `strokeColor`); remove previous set |
| `setBordersVisible`  | add/remove the polygon elements |
| `setBorderOpacity`   | rewrite `fillColor` alpha on each polygon |
| `setBasemap`         | `mode`: `SATELLITE` / `HYBRID` (photoreal); no minimalist mode, so `minimal` would need cloud-based map styling |
| `setCityLabels`      | `HYBRID` vs `SATELLITE` mode toggles Google's own labels; our Natural Earth list becomes `Marker3DElement` labels or is dropped |
| `setSelected`        | change that polygon's `fillColor` / `strokeWidth` |
| `flyTo`              | `map.flyCameraTo({ endCamera, durationMillis })` |
| `hover` event        | polygons emit click events; there's no hover pick API we've confirmed, so hover-to-name may need a point-in-polygon test on `gmp-click`/pointer position (to verify) |
| `select` event       | `Polygon3DElement` `gmp-click` |
| event pins (M3)      | `Marker3DInteractiveElement` + `PopoverElement` |
| trade routes (M3)    | `Polyline3DElement` |

Known gaps to check before switching: hover highlighting, per-frame
performance with ~1,400 polygons (the 1492 map), and offline use on Android
(Google tiles can't be bundled).
