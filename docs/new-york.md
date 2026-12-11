# New York scene

`New York` covers a 2 km square of Midtown Manhattan centred on Grand Central
Terminal. It includes One Vanderbilt, 270 Park Avenue, the Empire State
Building, and 432 Park Avenue.
The model represents the streets as the space between the extruded building
footprints on a single ground plane.

The source is NYC Open Data [Building Footprints (BUILDING, `5zhs-2jue`)](https://data.cityofnewyork.us/d/5zhs-2jue),
published by the NYC Office of Technology and Innovation. This build uses the
2026-12-06 data version, downloaded on 2026-12-11 UTC. NYC Open Data
[allows unrestricted reuse](https://www.nyc.gov/opendata/get-started/FAQs).
Under the [city's open data policy](https://cityofnewyork.github.io/opendatatsm/publicpolicies.html),
the City can require the source, version, and changes to be identified. The
app credits the dataset and describes the crop, reprojection, extrusion,
colours, height changes, and flat ground.

## Build differences

This follows the [Shibuya city build steps](plateau-city-scenes.md), reusing
the rectangle and building-centre rule, mesh placement, device and triangle
checks, WGMB writer, and model registration and publication.

- Read WGS84 GeoJSON from the City in place of the PLATEAU OBJ tiles. Project
  to EPSG:2263 and convert the horizontal US survey feet to metres. The crop
  centre is the projected bounding-box midpoint of Grand Central Terminal
  (DOITT_ID `49507`), east 301,923.50 m and north 65,080.45 m. Keep a footprint
  whole when its bounding-box midpoint is within 1,000 m of the centre on each
  axis.
- Extrude each polygon part of each footprint, including courtyard walls,
  and triangulate the roofs with their holes open. Convert the OTI
  [roof-height field](https://github.com/CityOfNewYork/nyc-geo-metadata/blob/master/Metadata/Metadata_BuildingFootprints.md)
  from feet above ground to metres. Of 2,991 retained footprints, 12 had zero
  height and 0 had null height. Use 6 m for those 12 footprints.
- Place the buildings on one plane at the median of the 2,982 available
  `ground_elevation` values (46 ft, 14.0208 m). The plane extends 100 m past
  the crop on each side. The 2 km crop spans 3 scene units. The converted
  asset uses flat colours and shading.

Two tower heights are corrected. Their rectangular source footprints are
extruded to a single roof level, so the asset approximates their massing.

| Building        | DOITT_ID  | Source height |                                                                            Height used |
| --------------- | --------- | ------------: | -------------------------------------------------------------------------------------: |
| One Vanderbilt  | `1284912` |      1,401 ft | [1,301 ft to the roof](https://architect-atlas.com/buildings/one-vanderbilt-new-york/) |
| 270 Park Avenue | `1298882` |        700 ft |     [1,388 ft as completed](https://www.severud.com/office-buildings/270-park-avenue/) |

The expanded crop uses the City's 1,238.79 ft roof reading for the
[Empire State Building](https://www.esbnyc.com/about/facts-figures) and
1,396 ft for [432 Park Avenue](https://www.structuremag.org/article/432-park/).

All 2,991 footprints in the crop are retained with no thinning. The WGMB has
93,134 triangles and is 5,825,240 bytes (5.56 MiB). The converter checks the
350,000 triangle and 35 MiB limits and calls `meshSceneFitsDevice` with the
default WebGPU buffer limits.

## Rebuild

On the project's pinned Node and pnpm versions, install the dependencies and
fetch the GeoJSON. The query covers the crop with margin and orders records by
their stable ID. The matching count query returned 8,143 footprints for the
recorded data version, below the 10,000-record query limit.

```sh
set -e
pnpm install --frozen-lockfile
curl --fail --silent --show-error --get \
  'https://data.cityofnewyork.us/resource/5zhs-2jue.geojson' \
  --data-urlencode '$select=the_geom,doitt_id,bin,base_bbl,name,height_roof,ground_elevation,construction_year' \
  --data-urlencode '$where=intersects(the_geom, "POLYGON ((-73.996 40.738, -73.956 40.738, -73.956 40.767, -73.996 40.767, -73.996 40.738))")' \
  --data-urlencode '$order=doitt_id' --data-urlencode '$limit=10000' \
  --output midtown.geojson
node scripts/run-ts.mjs scripts/convert-new-york.ts midtown.geojson new-york.wgmb
```

The downloaded GeoJSON had SHA-256
`1e67cc4bc19d11c315890c8f72caca96cc031e91161b6e69f3303ba21cccb0f8`. For a
byte-for-byte rebuild, use the recorded data snapshot. NYC Open Data can provide
prior dataset versions on request. When updating, check the dataset's
[`rowsUpdatedAt` metadata](https://data.cityofnewyork.us/api/views/5zhs-2jue.json),
matching-record count, and both corrected roof heights before recording the
new version and publishing. The converter stops on unreadable input,
invalid footprints, and changes to the source heights of the two corrections.

## Publish

With authorised access to the Bantex Cloudflare account, follow the
[Shibuya publish steps](shibuya.md#publish) using `new-york` as the object
name prefix. Download the resulting URL with an `Origin` request header
and check its byte count, SHA-256 and `Access-Control-Allow-Origin` response
header before updating the `newYork` manifest in `src/gi/mesh-models.ts`.
