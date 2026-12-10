# Shinjuku scene

`Shinjuku` covers about one kilometre square around the west side of Shinjuku
Station. It includes the Tokyo Metropolitan Government Building and the
high-rise district, with low-rise blocks to the north. The crop is centred at
35.6910° N, 139.6955° E (east −12,475 m and north −34,273 m in EPSG:6677).
Buildings are kept whole when their footprint centre is inside the crop. The
terrain, roads, and bridges extend another 100 m on each side.

The source is the [3D city model of Tokyo 23 wards (Project PLATEAU, 2020 OBJ edition)](https://www.geospatial.jp/ckan/dataset/plateau-tokyo23ku/resource/9c8d65f1-a424-4189-92c0-d9e3f7c3d2db),
Ministry of Land, Infrastructure, Transport and Tourism, Japan. The model
uses the same OBJ archive as [Shibuya](shibuya.md) under the
[PLATEAU site policy](https://www.mlit.go.jp/plateau/site-policy/) (compatible
with [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Keep the
credit with copies. The conversion crops and rescales the geometry, adjusts
roads and terrain at building footings, opens the West Exit rotary, and
replaces textures with flat colours.

The model has 229,743 triangles and is 22,751,084 bytes (21.7 MiB). It passes
the converter's limits of 350,000 triangles, 35 MiB, and the default WebGPU
buffer sizes. The converter uses LOD2 wherever the source provides it and LOD1
elsewhere, without shrinking the LOD2 area. The triangle counts are 148,313
for buildings, 22,232 for terrain, 48,947 for roads, and 10,251 for bridges.

## Rebuild

Follow the [shared PLATEAU build steps](plateau-city-scenes.md) with the
`scripts/convert-shinjuku.ts` config:

```sh
node --max-old-space-size=8192 scripts/run-ts.mjs scripts/convert-shinjuku.ts \
  https://gsic-opendata.s3.ap-northeast-1.amazonaws.com/national-gov/mlit/city-bureau/3d-city-model/2020/plateau-tokyo23ku/13100_tokyo23-ku_2020_obj_3_op.zip \
  shinjuku.wgmb
```

The converter reads building and terrain tiles `53394525`, `53394526`,
`53394535`, and `53394536`, and road mesh `533945`. The archive has no bridge
OBJ for tile `53394536`, so the config reads bridge geometry from the other
three tiles. A missing configured OBJ stops the conversion.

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
