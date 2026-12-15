# Berlin scene

`Berlin` covers a 2 km square from Museum Island to Alexanderplatz, centred on
391700 E, 5820100 N (EPSG:25833): the TV Tower, Berlin Cathedral, the Spree and
the blocks around them. Streets are the gaps between buildings. The river and
canal use the same reflective water material and ripples as the
[London scene](london.md).

The sources are published by Geoportal Berlin:

- [3D building models, level of detail 2](https://gdi.berlin.de/data/a_lod2/atom/)
  (CityGML, 1 km tiles, feed dated 2026-03-26);
- the water areas of the
  [Gewässerkarte](https://gdi.berlin.de/services/wfs/gewaesserkarte?service=WFS&request=GetCapabilities)
  (`gewaesserkarte:e_gew_gewaesser_fl`);
- the street and park trees of the
  [Baumbestand](https://gdi.berlin.de/services/wfs/baumbestand?service=WFS&request=GetCapabilities)
  (`baumbestand:strassenbaeume`, `baumbestand:anlagenbaeume`).

All are under
[Data licence Germany – Zero 2.0](https://www.govdata.de/dl-de/zero-2-0), which
allows any use, derived models included, and asks for no credit. The app names
the source and the changes anyway. The licence of each was read from its
catalogue record on 2026-12-14, as was that of the terrain model (DGM1), which
is under the same terms and not used.

The model is not in this repository. The renderer fetches one file and checks its
size and SHA-256 against the manifest in `src/gi/mesh-models.ts`.

## Build differences

This follows the [Shibuya city build steps](plateau-city-scenes.md), reusing
the rectangle and building-centre rule, mesh placement, device and triangle
checks, WGMB writer, and model registration and publication. The input is
CityGML:

- The roof and wall polygons of each building and its parts are triangulated.
  Ground surfaces and the faces that join the parts of one building are dropped.
  A tile that cannot be read, another coordinate system or an unknown surface
  type stops the conversion.
- The ground is one flat plane. Each building is moved down or up so that its
  lowest corner stands on it; in the source, the bases span about 5 m between the
  5th and 95th percentile.
- The water polygons are cut out of the plane.
- Walls meeting at 40° or less share smooth normals, as in
  [Chicago](chicago.md).
- The TV Tower and the cathedral's dome are modelled by hand
  ([ADR 0007](adr/0007-berlin-landmarks-by-hand.md)).
- Roof faces pitched 10° to 78° carry a tile pattern drawn by
  `scripts/roof-tiles.ts`, each tile 1.25 m across
  ([ADR 0008](adr/0008-berlin-roof-tiles-oversized.md)). The sources have no
  textures.
- The look is stylised ([ADR 0009](adr/0009-berlin-stylised-look.md)): each
  building takes one of six wall colours, three window shapes and its roof
  colour, none of them real, and each recorded tree gets a crown. The scene
  opens on a summer evening with a fixed exposure; leaving it gives back the
  viewer's brightness settings.
- The scene is placed at one unit per kilometre.

The model keeps 3,391 buildings and 4,075 trees. It has 287,982 triangles,
including 1,516 water triangles, and is 36,248,968 bytes (34.6 MiB), inside the
350,000 triangle and 35 MiB limits with no thinning.

## Known limits

- Road and rail bridges are not modelled unless the building data holds them, so
  water shows where one should cross.
- Level of detail 2 gives standard roof shapes. Towers, domes and spires other
  than the two above are missing or blunt, the cathedral's corner towers among
  them.
- A tree recorded without a height or a crown width is left out, as are all
  trees the register does not hold.

## Rebuild

Fetch the water polygons, then convert, all under the ignored `models/`
directory. The converter downloads nine building tiles into the cache directory
and reuses them on the next run.

```sh
set -e
pnpm install --frozen-lockfile
mkdir -p models/berlin
curl --fail --silent --show-error --get \
  https://gdi.berlin.de/services/wfs/gewaesserkarte \
  --data-urlencode 'service=WFS' --data-urlencode 'version=2.0.0' \
  --data-urlencode 'request=GetFeature' \
  --data-urlencode 'typeNames=gewaesserkarte:e_gew_gewaesser_fl' \
  --data-urlencode 'outputFormat=application/json' \
  --data-urlencode 'srsName=EPSG:4326' \
  --data-urlencode 'bbox=390600,5819000,392800,5821200,urn:ogc:def:crs:EPSG::25833' \
  --output models/berlin/water.geojson
for trees in strassenbaeume anlagenbaeume; do
  curl --fail --silent --show-error --get \
    https://gdi.berlin.de/services/wfs/baumbestand \
    --data-urlencode 'service=WFS' --data-urlencode 'version=2.0.0' \
    --data-urlencode 'request=GetFeature' \
    --data-urlencode "typeNames=baumbestand:$trees" \
    --data-urlencode 'outputFormat=application/json' \
    --data-urlencode 'srsName=EPSG:25833' \
    --data-urlencode 'bbox=390700,5819100,392700,5821100,urn:ogc:def:crs:EPSG::25833' \
    --output "models/berlin/$trees.json"
done
node scripts/run-ts.mjs scripts/convert-berlin.ts \
  models/berlin/cache models/berlin/water.geojson models/berlin/berlin.wgmb \
  models/berlin/strassenbaeume.json models/berlin/anlagenbaeume.json
```

The sources are updated in place, so a later build can differ from the published
file. Behind an HTTP proxy, set `NODE_USE_ENV_PROXY=1` for the converter.

## Publish

With authorised access to the Bantex Cloudflare account, follow the
[Shibuya publish steps](shibuya.md#publish) using `berlin` as the object name
prefix. Download the resulting URL with an `Origin` request header and check its
byte count, SHA-256 and `Access-Control-Allow-Origin` response header before
updating the `berlin` manifest in `src/gi/mesh-models.ts`.
