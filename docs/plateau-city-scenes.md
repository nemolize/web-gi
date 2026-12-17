# PLATEAU city scenes

[Tokyo Station](tokyo-station.md), [Shibuya](shibuya.md), and
[Shinjuku](shinjuku.md) are built from the same archive by one converter,
`scripts/plateau-scene.ts`. Each city has its own config beside the converter.
The converter handles the 1 km square, the LOD choice, the flat colours, and
the triangle and size limits.

## Add another city

Each city gets its own issue and its own scene. The steps below work for any
city in the 3D city model of Tokyo 23 wards archive; another PLATEAU archive
needs its own check that the entry names and the EPSG code in them (`6677`
here) match what the converter reads.

1. **Pick the centre.** Take a landmark and convert its latitude and longitude
   to EPSG:6677 (JGD2011 plane rectangular zone IX, east and north in metres),
   or read a nearby building's coordinates from the tile's OBJ file. Check the
   result before going on: convert once, then look at the file from above; the
   landmark belongs in the middle.
2. **Find the tiles.** The converter reads a square 1.2 km wide (the 1 km
   scene plus a 100 m margin on every side), and a third-mesh tile (an 8-digit
   code such as `53393586`) is about 0.9 km by 1.1 km here, so the square can
   reach up to nine tiles. The code of a point is the standard JIS X 0410 mesh code, its
   digits interleaved. Let `a` = latitude x 1.5 and `b` = longitude - 100. The
   code is the whole part of `a` and of `b` (two digits each); then the whole
   part of `a2` and of `b2` (one digit each), where `a2` and `b2` are the
   fractional parts of `a` and `b` times 8; then the whole part of the
   fractional part of `a2` times 10 and of `b2` times 10 (one digit each). The Scramble
   Crossing (35.6595 N, 139.7005 E) gives `53` `39` `3` `5` `9` `6`, so
   `53393596`. Take the code of the south-west and of the north-east corner of
   the 1.2 km square: the tiles are every code in the grid between them (a
   square spanning three rows or columns also needs the middle one), and both
   corners must share one second-mesh code (the first six digits), which holds
   the `tran` roads. A tile with no entry in the archive stops the
   conversion with `Expected one archive entry ending in ...`; a tile left out of
   the list is not noticed, and the model comes out with a hole there.
3. **Write the config.** Copy `scripts/convert-shibuya.ts`: the name, the
   script path, the archive name, the centre, the tiles and the second-mesh
   code. If the archive has bridge OBJs for only some of the tiles, list those
   tiles explicitly in `bridgeTiles`, as Shinjuku does. A `landmark` box gives
   the buildings in it their own colours. Tokyo Station uses one for the
   red-brick station.
4. **Convert.** Run the command in the city's docs page. The converter prints
   the triangle count and the file's `bytes` and `sha256`, and stops when the
   model needs more GPU buffer than the default 128 MiB (ADR 0010).
5. **Stay inside the limit.** Over the buffer limit, set `detailHalfWidth` (metres) in
   the config to keep LOD2 roof shapes only near the centre and LOD1 boxes
   beyond; state the half width and the counts before and after in the city's
   docs page. No city does this now: Shibuya, which did, has LOD2 over its whole
   square since the 350,000-triangle limit went (#630).
6. **Register and publish.** Add the scene name to `MESH_SCENE_VARIANTS` and
   `SCENE_LABELS` in `src/gi/scene.ts` and a credit to `MESH_SCENE_CREDITS` in
   `src/gi/mesh-models.ts`; publish the file as in the Publish section of the
   city's docs page, then put its URL, `bytes` and `sha256` in `manifests`.
   Add the city to the README table and its page to `docs/`.
7. **Check Tokyo Station is unchanged** after any change to the shared
   converter: rebuild it and compare the SHA-256 with the manifest entry.
