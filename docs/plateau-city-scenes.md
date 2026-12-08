# PLATEAU city scenes

[Tokyo Station](tokyo-station.md) and [Shibuya](shibuya.md) are built from the
same archive by one converter, `scripts/plateau-scene.ts`. A city is a small
config file next to it (`scripts/convert-tokyo-station.ts`,
`scripts/convert-shibuya.ts`); the converter holds everything else: the 1 km
square, the LOD choice, the flat colours, the triangle and size limits.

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
2. **Find the tiles.** The square is 1 km wide, so it touches up to four
   third-mesh tiles (about 1 km by 1.25 km each, an 8-digit code such as
   `53393586`). The code of a point is the standard JIS X 0410 mesh code:
   latitude times 1.5 gives the first two digits; the remainder times 8 and
   then times 10 give the next two single digits; the longitude minus 100 gives
   the next two, then the remainders times 8 and times 10 give the last two.
   Take every tile the square reaches, and the second-mesh code (the first six
   digits) that holds the `tran` roads. A tile with no entry in the archive stops
   the conversion with `Expected one archive entry ending in ...`.
3. **Write the config.** Copy `scripts/convert-shibuya.ts`: the name, the
   script path, the archive name, the centre, the tiles and the second-mesh
   code. A `landmark` box gives the buildings in it their own colours (Tokyo
   Station uses it for the red-brick station); leave it out otherwise.
4. **Convert.** Run the command in the city's docs page. The converter prints
   the triangle count and the file's `bytes` and `sha256`, and stops above
   350,000 triangles or 35 MiB.
5. **Stay inside the limits.** Over a limit, set `detailHalfWidth` (metres) in
   the config to keep LOD2 roof shapes only near the centre and LOD1 boxes
   beyond; state the half width and the counts before and after in the city's
   docs page. Shibuya does this.
6. **Register and publish.** Add the scene name to `MESH_SCENE_VARIANTS` and
   `SCENE_LABELS` in `src/gi/scene.ts` and a credit to `MESH_SCENE_CREDITS` in
   `src/gi/mesh-models.ts`; publish the file as in the Publish section of the
   city's docs page, then put its URL, `bytes` and `sha256` in `manifests`.
   Add the city to the README table and its page to `docs/`.
7. **Check Tokyo Station is unchanged** after any change to the shared
   converter: rebuild it and compare the SHA-256 with the manifest entry.
