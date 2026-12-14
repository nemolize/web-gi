# San Francisco scene

`San Francisco` is a stylised diorama built on open data, not a map. A
peninsula of real building footprints around Nob Hill rises into one large
hill, with the Transamerica Pyramid and a stretched downtown below it. A red
suspension bridge joins it to a wooded headland across the strait.

Drawn or modelled in code, and not real in place or size:

- the coastline, the headland, the distant ranges, and the hills, which are
  exaggerated far above the real ground;
- the bridge, its approach roads, and the hill street with its painted houses
  and cable cars;
- six matching houses on a lawn, the crooked street and a domed rotunda;
- Coit Tower, the Ferry Building, Alcatraz, and a harbour with piers, a cargo
  wharf, a marina, sea lions, boats, palms and trees.

The buildings come from
[DataSF Building Footprints (`ynuv-fyni`)](https://data.sf.gov/d/ynuv-fyni),
published by the City and County of San Francisco under the
[PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/) (stated in the
dataset's metadata). The terrain comes from the
[USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program), which is
[public domain](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map);
USGS asks for the line "Data available from U.S. Geological Survey, National
Geospatial Program."

The footprints were derived from 2010 data and the city
[does not update them for newer buildings](https://sfdigitalservices.gitbook.io/data-standards-guide/standard-reference-data/basemap/building-footprints),
so later construction is missing. The build uses the dataset's `rowsUpdatedAt`
`1797099687`, downloaded on 2026-12-13 UTC.

## Build differences

This follows the [Shibuya city build steps](plateau-city-scenes.md) for mesh
placement, device and triangle checks, WGMB writer, registration and
publication.

- Read WGS84 GeoJSON in place of the PLATEAU OBJ tiles, projected to
  EPSG:26910 (NAD83 / UTM 10N) metres. Keep a footprint when its bounding-box
  midpoint is within 750 m of the centre on each axis, and it lies on the drawn
  peninsula and clear of the hill street, roads and landmarks; its whole outline
  must also miss the roads, the painted rows and the three sights. The Transamerica
  footprint is always kept. 2,019 of 6,024 downloaded footprints remain.
- Make the ground on a 10 m grid from the coastline in `scripts/sf-geography.ts`:
  inside it, 3DEP heights scaled up plus a summit around Nob Hill, falling to
  the shore and levelled under the domed rotunda; outside it, sea.
- Give each building its real height above the 3DEP ground, stretching those
  over 40 m, and stand it on the drawn ground
  ([ADR 0006](adr/0006-buildings-on-sloped-ground.md)). 902 roofs are raised to
  clear the slope behind them, by at most 78 m.
- Replace the Transamerica Pyramid (`sf16_bldgid` 201006.0000687) with a
  four-sided pyramid 330 m tall on the sides of its footprint.
- Add the bridge, roads, houses, landmarks, harbour and trees (`scripts/sf-*.ts`). They
  come from no dataset.
- Smooth the normals of the ground, the tree canopies, the dome, the distant
  ranges and Alcatraz's rock; flat ones
  would show the 10 m grid on the hills and the facets on rounded shapes.

Selecting the scene sets the sun to a summer evening in San Francisco and fixes
the exposure at 1.4, because automatic brightness washes the sunset sky out.
The value suits that hour only. Leaving the scene gives back the brightness
settings the viewer had before.

The WGMB has 193,218 triangles and is 18,948,368 bytes (18.1 MiB), inside the
350,000 triangle and 35 MiB limits.

## Rebuild

On the project's pinned Node and pnpm versions, install the dependencies and
fetch both inputs. The count check catches a download cut off by the query
limit.

```sh
set -e
pnpm install --frozen-lockfile
where='within_box(shape, 37.8036, -122.4200, 37.7856, -122.3970)'
curl --fail --silent --show-error --get \
  'https://data.sf.gov/resource/ynuv-fyni.geojson' \
  --data-urlencode '$select=sf16_bldgid,median_1st_m,shape' \
  --data-urlencode "\$where=$where" \
  --data-urlencode '$order=sf16_bldgid' --data-urlencode '$limit=50000' \
  --output footprints.geojson
count=$(curl --fail --silent --show-error --get \
  'https://data.sf.gov/resource/ynuv-fyni.json' \
  --data-urlencode '$select=count(*)' --data-urlencode "\$where=$where" |
  jq -r '.[0].count')
test "$(jq '.features | length' footprints.geojson)" = "$count"
curl --fail --silent --show-error --get \
  'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage' \
  --data-urlencode 'bbox=551172,4182286,552982,4184096' \
  --data-urlencode 'bboxSR=26910' --data-urlencode 'imageSR=26910' \
  --data-urlencode 'size=181,181' --data-urlencode 'format=tiff' \
  --data-urlencode 'pixelType=F32' \
  --data-urlencode 'interpolation=RSP_BilinearInterpolation' \
  --data-urlencode 'f=image' --output elevation.tif
node scripts/run-ts.mjs scripts/convert-san-francisco.ts \
  footprints.geojson elevation.tif san-francisco.wgmb
```

The footprint download had SHA-256
`ba35c46886d3d413457bad9b40e5b3de700c1848d6c1b8c1467e9c57db7af5c8` and the
elevation download
`13b19c241ec65a1e01a9aeffca31cff307a302e5483ab5e8e7a807b542d2519f`.
Both services serve current data, so a later download can differ.

## Publish

With authorised access to the Bantex Cloudflare account, follow the
[Shibuya publish steps](shibuya.md#publish) using `san-francisco` as the object
name prefix, then update the `sanFrancisco` manifest in
`src/gi/mesh-models.ts`.
