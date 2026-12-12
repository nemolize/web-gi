# New York scene

`New York` covers a 3.85 km square centred on Grand Central Terminal, from the
southern edge of Central Park across Midtown to the East River and part of
the opposite waterfront. It includes One Vanderbilt, 270 Park Avenue, the
Empire State Building, and the towers along West 57th Street.
The model represents streets as the gaps between extruded building footprints.
The East River, Hudson River, East Channel, and Newtown Creek use the same
reflective water material and ripples as the [London scene](london.md).

The source is NYC Open Data [Building Footprints (BUILDING, `5zhs-2jue`)](https://data.cityofnewyork.us/d/5zhs-2jue),
and [NYC Planimetric Database: Hydrography (`pjs3-c3z5`)](https://data.cityofnewyork.us/d/pjs3-c3z5),
both published by the NYC Office of Technology and Innovation. The build uses
the 2026-12-06 Building Footprints version, downloaded on 2026-12-11 UTC, and
the 2024-04-24 Hydrography version. NYC Open Data
[allows unrestricted reuse](https://www.nyc.gov/opendata/get-started/FAQs).
Under the [city's open data policy](https://cityofnewyork.github.io/opendatatsm/publicpolicies.html),
the City can require the source, version, and changes to be identified. The
app credits the dataset and describes the crop, reprojection, extrusion,
colours, height changes, flat land, and reflective water.

## Build differences

This follows the [Shibuya city build steps](plateau-city-scenes.md), reusing
the rectangle and building-centre rule, mesh placement, device and triangle
checks, WGMB writer, and model registration and publication.

- Read WGS84 GeoJSON from the City in place of the PLATEAU OBJ tiles. Project
  to EPSG:2263 and convert the horizontal US survey feet to metres. The crop
  centre is the projected bounding-box midpoint of Grand Central Terminal
  (DOITT_ID `49507`), east 301,923.50 m and north 65,080.45 m. Keep a footprint
  whole when its bounding-box midpoint is within 1,925 m of the centre on each
  axis.
- Extrude each polygon part of each footprint, including courtyard walls,
  and triangulate the roofs with their holes open. Convert the OTI
  [roof-height field](https://github.com/CityOfNewYork/nyc-geo-metadata/blob/master/Metadata/Metadata_BuildingFootprints.md)
  from feet above ground to metres. Of 10,592 retained footprints, 24 had zero
  height and 0 had null height. Use 6 m for those 24 footprints.
- Place the buildings on one plane at the median of the 10,575 available
  `ground_elevation` values (40 ft, 12.192 m). The plane extends at least
  100 m past each crop edge and reaches any retained footprint beyond that
  margin. The crop spans 3.85 scene units. The asset uses flat building colours
  and shading.
- Project the four named waterway polygons to the same State Plane coordinates.
  Clip their union to the ground extent and subtract it from the ground
  rectangle. Triangulate the land and water separately at the same scene
  elevation, preserving islands as land.

Two tower heights are corrected. Their rectangular source footprints are
extruded to a single roof level, so the asset approximates their massing.

| Building        | DOITT_ID  | Source height |                                                                            Height used |
| --------------- | --------- | ------------: | -------------------------------------------------------------------------------------: |
| One Vanderbilt  | `1284912` |      1,401 ft | [1,301 ft to the roof](https://architect-atlas.com/buildings/one-vanderbilt-new-york/) |
| 270 Park Avenue | `1298882` |        700 ft |     [1,388 ft as completed](https://www.severud.com/office-buildings/270-park-avenue/) |

The crop uses the City's 1,238.79 ft roof reading for the
[Empire State Building](https://www.esbnyc.com/about/facts-figures) and
1,396 ft for [432 Park Avenue](https://www.structuremag.org/article/432-park/).
The City's roof readings for
[Central Park Tower](https://www.skyscrapercenter.com/building/central-park-tower/14269)
and [111 West 57th Street](https://jdsdevelopment.com/portfolio/111-west-57th-street)
agree with their published heights of 1,550 ft and 1,428 ft.

All 10,592 footprints in the crop are retained. Two roof triangles and twelve
land or water triangles collapse to zero area when stored as Float32 and are
omitted. The WGMB has 347,544 triangles, including 2,105 water triangles,
and is 21,730,336 bytes (20.72 MiB). The converter checks the
350,000 triangle and 35 MiB limits and calls `meshSceneFitsDevice` with the
default WebGPU buffer limits.

## Rebuild

On the project's pinned Node and pnpm versions, install the dependencies and
fetch the GeoJSON. The query covers the crop with margin and orders records by
their stable ID. The matching count query returned 16,780 footprints for the
recorded data version, below the 20,000-record query limit.

```sh
set -e
pnpm install --frozen-lockfile
curl --fail --silent --show-error --get \
  'https://data.cityofnewyork.us/resource/5zhs-2jue.geojson' \
  --data-urlencode '$select=the_geom,doitt_id,bin,base_bbl,name,height_roof,ground_elevation,construction_year' \
  --data-urlencode '$where=intersects(the_geom, "POLYGON ((-74.005 40.731, -73.949 40.731, -73.949 40.774, -74.005 40.774, -74.005 40.731))")' \
  --data-urlencode '$order=doitt_id' --data-urlencode '$limit=20000' \
  --output midtown.geojson
curl --fail --silent --show-error --get \
  'https://data.cityofnewyork.us/resource/pjs3-c3z5.geojson' \
  --data-urlencode '$select=the_geom,name,source_id' \
  --data-urlencode "\$where=name in ('EAST CHANNEL','EAST RIVER','HUDSON RIVER','NEWTOWN CREEK')" \
  --data-urlencode '$order=name,source_id' --data-urlencode '$limit=10000' \
  --output hydrography.geojson
node scripts/run-ts.mjs scripts/convert-new-york.ts \
  midtown.geojson hydrography.geojson new-york.wgmb
```

The Building Footprints download had SHA-256
`ea0ed59392bb5cbe898e8d31d08058c15eb7041277480f9b250dd264353738f8`.
The Hydrography download had SHA-256
`f7eaca7a89a48d97d928ce58339d9b6c7246da604093e41054ab05b71136ba39`.
For a byte-for-byte rebuild, use the recorded data snapshots. NYC Open Data can provide
prior dataset versions on request. When updating, check the dataset's
[`rowsUpdatedAt` metadata](https://data.cityofnewyork.us/api/views/5zhs-2jue.json),
matching-record count, and both corrected roof heights before recording the
new version and publishing. The converter stops on unreadable input,
non-polygon geometry, unclosed or zero-area rings, rings with fewer than three
corners, incomplete triangulation, missing waterways, and changes to the
source heights of the two corrections.

## Publish

With authorised access to the Bantex Cloudflare account, follow the
[Shibuya publish steps](shibuya.md#publish) using `new-york` as the object
name prefix. Download the resulting URL with an `Origin` request header
and check its byte count, SHA-256 and `Access-Control-Allow-Origin` response
header before updating the `newYork` manifest in `src/gi/mesh-models.ts`.
