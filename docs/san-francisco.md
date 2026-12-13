# San Francisco scene

`San Francisco` covers a 1.5 km square around Nob Hill and Chinatown, centred
at 37.7946 N, 122.4085 W, down to the Financial District with the Transamerica
Pyramid. It is the city scene with hills: the terrain under the crop runs from
about 2 m to 114 m above sea level.

Around that city the scene is a stylised postcard, not a map. Water lies to the
north and east, and the landmarks below are modelled in code, out of scale, and
mostly moved next to the city:

- the Golden Gate Bridge, shortened, with thickened towers and cables, and a
  smaller grey Bay Bridge;
- the Ferry Building, piers and palm trees along the Embarcadero;
- Alcatraz with its lighthouse;
- Coit Tower on Telegraph Hill and three cable cars on California Street, near
  their real places but enlarged.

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

This follows the [Shibuya city build steps](plateau-city-scenes.md) for the
keep-by-footprint-centre rule, mesh placement, device and triangle checks, WGMB
writer, registration and publication.

- Read WGS84 GeoJSON in place of the PLATEAU OBJ tiles, projected to
  EPSG:26910 (NAD83 / UTM 10N) metres. Keep a footprint whole when its
  bounding-box midpoint is within 750 m of the centre on each axis: 3,786 of
  the 6,024 downloaded.
- Build the ground from a 10 m grid of 3DEP heights reaching 900 m from the
  centre on each axis. Heights below sea level are set to 0; they occur only in
  the margin, where the service returns the floor of the bay.
- Extrude each footprint from the lowest ground under it to `median_1st_m`, the
  median lidar roof elevation. 56 roofs are raised to 2 m above the highest
  ground under them, by at most 5.4 m
  ([ADR 0005](adr/0005-buildings-on-sloped-ground.md)).
- Replace the Transamerica Pyramid (`sf16_bldgid` 201006.0000687), whose single
  median height would make it a low box, with a four-sided pyramid 260 m tall
  on the sides of its footprint. See its
  [published height](https://www.skyscrapercenter.com/building/transamerica-pyramid/772).
- Smooth the ground's normals across edges up to 30°; flat ones would show the
  10 m grid on the hillsides.
- Roofs are flat and there are no streets or trees beyond the palms; streets are
  the gaps between footprints.
- Add the shores, water and landmarks (`scripts/sf-waterfront.ts`). They come
  from no dataset.

The WGMB has 279,943 triangles, including 64,800 for the ground grid, and is
27,511,140 bytes (26.2 MiB), inside the 350,000 triangle and 35 MiB limits with
no thinning.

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
