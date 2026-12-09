# Tokyo Station scene

`Tokyo Station` shows about one kilometre of central Tokyo around the Marunouchi
station building: the red-brick station, the surrounding
towers, roads, ground and the viaducts. It opens on the default camera looking
north from the south end of the square, with the station among the towers. Orbit and zoom
to explore; the time-of-day controls move the sun.

Credit: 3D city model of Tokyo 23 wards (Project PLATEAU, 2020 edition), Ministry
of Land, Infrastructure, Transport and Tourism, Japan. The data is used under the
[PLATEAU site policy](https://www.mlit.go.jp/plateau/site-policy/) (section 3,
copyright), which is compatible with
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); keep the credit with
any copy. The converted copy keeps the station and every building as LOD2 roof
shapes where PLATEAU has them and as LOD1 boxes otherwise, and drops all textures:
walls, roofs, roads, ground and bridges get flat colours (the station building and its two
largest platform-side structures are brick red; other buildings near it are not).

The model is not in this repository. The renderer fetches one file, checks its
size and SHA-256 against the manifest in `src/gi/mesh-models.ts`, and keeps the
previous scene if anything fails. The file is about 9.0 MiB and about 149,000
triangles, far under the limits the converter enforces (350,000 triangles,
35 MiB, and the default WebGPU buffer limits).

## Rebuild the file

The converter is the shared one described in
[PLATEAU city scenes](plateau-city-scenes.md); Tokyo Station is its config in
`scripts/convert-tokyo-station.ts`. It reads only the entries it needs from the
PLATEAU OBJ archive, either from a downloaded copy or straight from the URL with range requests (the
archive is 2.2 GB; the converter reads about 130 MB of it):

```sh
node --max-old-space-size=8192 scripts/run-ts.mjs scripts/convert-tokyo-station.ts \
  https://gsic-opendata.s3.ap-northeast-1.amazonaws.com/national-gov/mlit/city-bureau/3d-city-model/2020/plateau-tokyo23ku/13100_tokyo23-ku_2020_obj_3_op.zip \
  tokyo-station.wgmb
```

It prints the file's `bytes` and `sha256` for the manifest. An optional last
argument limits the LOD2 area to a half width in metres around the station; the
default covers the whole square. The converter stops if the result exceeds the
triangle or size limit.

What it does: reads the four third-mesh tiles around the station (`53394610`,
`53394611`, `53394620`, `53394621`) for `bldg` LOD1 and LOD2, `dem`, `brid`, and
the second-mesh `tran` roads (`533946`); crops to a 1 km square around the
station in EPSG:6677 metres, cutting ground, roads and bridges 100 m wider so
that a building kept by its footprint centre never overhangs empty space; keeps
each building whole or drops it whole by that centre; lifts roads
15 cm above the ground, or above their own height where that is higher, and
splits road edges where the straight chord would dip under the ground or hover
over it, so roads win over the ground; lowers the ground at building
footings so walls are not buried; colours up-facing faces as roofs; and
places the result in the sun's frame (east is `+x`, south is `+z`) with the
station at the centre of a 2-unit square.

## Publish

1. With authorised access to the Bantex Cloudflare account, put the file in the
   `web-gi-models` R2 bucket under a name with the first eight hex digits of the
   hash (the public URL and CORS policy are shared with [Bistro](bistro.md)):

   ```sh
   hash_prefix=$(shasum -a 256 tokyo-station.wgmb | cut -c1-8)
   pnpm exec wrangler r2 object put "web-gi-models/tokyo-station-${hash_prefix}.wgmb" \
     --remote --file tokyo-station.wgmb --content-type application/octet-stream \
     --cache-control 'public, max-age=31536000, immutable'
   ```

2. Download the public URL and check its bytes, SHA-256 and the
   `Access-Control-Allow-Origin` header against the converter's output.
3. Put the URL, `bytes` and `sha256` in the `tokyoStation` entry of `manifests`
   in `src/gi/mesh-models.ts`. The scene is listed only while that entry exists.

## File format

See `src/gi/mesh-file.ts` for the layout.
