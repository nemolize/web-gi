# Shibuya scene

`Shibuya` shows about one kilometre of Shibuya around the Scramble Crossing:
the station and the dense, tall and irregular blocks around it, the roads, the
ground and the elevated tracks. Orbit and zoom to explore; the time-of-day
controls move the sun.

Credit: 3D city model of Tokyo 23 wards (Project PLATEAU, 2020 edition), Ministry
of Land, Infrastructure, Transport and Tourism, Japan. The data is used under the
[PLATEAU site policy](https://www.mlit.go.jp/plateau/site-policy/) (section 3,
copyright), which is compatible with
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); keep the credit with
any copy. The converted copy keeps every building as LOD2 roof shapes where
PLATEAU has them and as LOD1 boxes otherwise, and drops all textures: walls,
roofs, roads, ground and bridges get flat colours. It is the same archive and
the same terms as [Tokyo Station](tokyo-station.md).

The model is not in this repository. The renderer fetches one file, checks its
size and SHA-256 against the manifest in `src/gi/mesh-models.ts`, and keeps the
previous scene if anything fails. The file is about 20.5 MiB and 341,423
triangles, within the default WebGPU buffer limits the converter checks. It is
thinned once, from when the converter allowed 350,000 triangles: with LOD2 roof
shapes over the whole square the file would have 351,393 triangles, 1,393 over
that limit, so LOD2 is kept within 480 m of the crossing and the outer 20 m ring is
LOD1 boxes (495 m also fits, with 1,310 triangles to spare; 480 m leaves room
for later converter changes). That cuts the building triangles from 221,366 to
211,402; the rest is 40,707 ground, 76,399 road and 12,915 bridge triangles. 48 bridge
triangles that coincide with a building triangle are left out, so the two do not
flicker against each other.

## Known limits

The terrain is a coarser model than the buildings, so on slopes a building base
can sit below the ground (about 15 m at the worst building) and some bridge
decks dip under it; roads stay within about 1 m of the ground. The 3D city model's
south-west tile (`53393585`) has no floor faces on its LOD2 buildings, which the ground
hides.

## Rebuild the file

The converter is the shared one described in
[PLATEAU city scenes](plateau-city-scenes.md); Shibuya is its config in
`scripts/convert-shibuya.ts`. It reads only the entries it needs from the
archive, either from a downloaded copy or straight from the URL with range
requests (the archive is 2.2 GB; the converter reads only a small part of it):

```sh
node --max-old-space-size=8192 scripts/run-ts.mjs scripts/convert-shibuya.ts \
  https://gsic-opendata.s3.ap-northeast-1.amazonaws.com/national-gov/mlit/city-bureau/3d-city-model/2020/plateau-tokyo23ku/13100_tokyo23-ku_2020_obj_3_op.zip \
  shibuya.wgmb
```

It prints the file's `bytes` and `sha256` for the manifest. An optional last
argument sets the LOD2 half width in metres around the centre; Shibuya's
default is 480 and the whole square is 500. The converter stops if the result exceeds the
triangle or size limit.

What it does: reads the four third-mesh tiles around the crossing (`53393585`,
`53393586`, `53393595`, `53393596`) for `bldg` LOD1 and LOD2, `dem`, `brid`, and
the second-mesh `tran` roads (`533935`); crops to a 1 km square centred on the
Scramble Crossing in EPSG:6677 metres, cutting ground, roads and bridges 100 m
wider so that a building kept by its footprint centre never overhangs empty
space; keeps each building whole or drops it whole by that centre; lifts roads
15 cm above the ground, or above their own height where that is higher, and
splits road edges where the straight chord would dip under the ground or hover
over it, so roads win over the ground; lowers the ground at building footings so
walls are not buried; drops bridge triangles that coincide with a building
triangle; colours up-facing faces as roofs; and
places the result in the sun's frame (east is `+x`, south is `+z`) with the
crossing at the centre of a 2-unit square.

## Publish

1. With authorised access to the Bantex Cloudflare account, put the file in the
   `web-gi-models` R2 bucket under a name with the first eight hex digits of the
   hash (the public URL and CORS policy are shared with [Bistro](bistro.md)):

   ```sh
   hash_prefix=$(shasum -a 256 shibuya.wgmb | cut -c1-8)
   pnpm exec wrangler r2 object put "web-gi-models/shibuya-${hash_prefix}.wgmb" \
     --remote --file shibuya.wgmb --content-type application/octet-stream \
     --cache-control 'public, max-age=31536000, immutable'
   ```

2. Download the public URL and check its bytes, SHA-256 and the
   `Access-Control-Allow-Origin` header against the converter's output.
3. Put the URL, `bytes` and `sha256` in the `shibuya` entry of `manifests` in
   `src/gi/mesh-models.ts`. The scene is listed only while that entry exists.

## File format

See `src/gi/mesh-file.ts` for the layout.
