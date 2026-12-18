# Shinjuku scene

`Shinjuku` covers a two-kilometre square around Shinjuku Station. It reaches
from the Tokyo Metropolitan Government Building in the west to the east side
of the station, including Kabukicho to the north and the NTT Docomo Yoyogi
Building to the south. The crop is centred at 35.6910° N, 139.7010° E
(east −11,975 m and north −34,273 m in EPSG:6677).
Buildings are kept whole when their footprint centre is inside the crop. The
terrain, roads, and bridges extend another 100 m on each side.

The source is the [3D city model of Tokyo 23 wards (Project PLATEAU, 2020 OBJ edition)](https://www.geospatial.jp/ckan/dataset/plateau-tokyo23ku/resource/9c8d65f1-a424-4189-92c0-d9e3f7c3d2db),
Ministry of Land, Infrastructure, Transport and Tourism, Japan. The model
uses the same OBJ archive as [Shibuya](shibuya.md) under the
[PLATEAU site policy](https://www.mlit.go.jp/plateau/site-policy/) (compatible
with [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Keep the
credit with copies. The conversion crops and rescales the geometry, adjusts
roads and terrain at building footings, opens the West Exit rotary, and
replaces textures with flat colours. Kabukicho shows the streets and buildings
from the 2020 dataset, before the Tokyu Kabukicho Tower opened.

The expanded model has 745,336 triangles and is 73,837,912 bytes (70.4 MiB).
It passes the converter's check of the default WebGPU buffer sizes. The
converter uses LOD2 wherever this archive provides it and LOD1 elsewhere. The
triangle counts are 499,561 for buildings, 83,281 for terrain, 148,154 for
roads, and 14,340 for bridges.

## Rebuild

Follow the [shared PLATEAU build steps](plateau-city-scenes.md) with the
`scripts/convert-shinjuku.ts` config:

```sh
node --max-old-space-size=8192 scripts/run-ts.mjs scripts/convert-shinjuku.ts \
  https://gsic-opendata.s3.ap-northeast-1.amazonaws.com/national-gov/mlit/city-bureau/3d-city-model/2020/plateau-tokyo23ku/13100_tokyo23-ku_2020_obj_3_op.zip \
  shinjuku.wgmb
```

The converter reads LOD1 buildings and terrain from twelve tiles in road mesh
`533945` (rows 1–4, columns 5–7). The config lists the seven tiles with LOD2
building OBJs and the five with bridge OBJs. A missing configured OBJ stops
the conversion.

The 2020 terrain model records the depression at the West Exit rotary and the
bridge layer contains its spiral vehicle ramps. The road layer has a surface
across the opening at street height. Shinjuku clips that surface along an
outline traced from the terrain rim, leaving the original depression and ramps
visible. The spiral ramps shown in the model predate their closure in 2025.
[Tokyo's map of the rotary before and after the closure](https://www.tokyo-tc.or.jp/news/uploads/dcc6635e2a5457c7893e4f646df757c15587cdaa.pdf)

The four West Exit ventilation shafts use smooth normals on their cylindrical
walls. The converter joins adjacent wall faces at angles up to 45° to cover
the measured turns of about 43° in the broadest segments. The rims and
surrounding structures retain flat normals.
[ADR 0002](adr/0002-angle-based-mesh-normals.md) records the rule and its scope.

## Publish

With authorised access to the Bantex Cloudflare account, follow the
[Shibuya publish steps](shibuya.md#publish) using the name `shinjuku` and the
hash printed by the converter. The application uses the public URL, byte count,
and SHA-256 from the `shinjuku` manifest entry in `src/gi/mesh-models.ts`.
