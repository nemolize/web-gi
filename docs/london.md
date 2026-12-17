# London scene

`London` shows one square kilometre of the Thames around London Bridge and
The Shard. It uses [TQ3280 Level 3][source], surveyed in 2016, by
3D London | AccuCities. The four tiles include separate terrain, roads,
buildings, bridges, water, rails, and vegetation. The converted model uses the
source colours for buildings and terrain and a muted tint for the Thames.

The source and the adapted WGMB model are licensed under [CC BY-SA 4.0][licence].
The adaptation translates and rescales the model, simplifies buildings and
trees, smooths the shading on tree canopies and trunks, applies an opaque water
material to the Thames, and packages the result with its acceleration structure.
The source terrain, roads, bridges and water keep their original triangles.
The source models the Thames as a closed volume about 5 m deep. Only its upward
faces are water; the downward faces become a river bed in the source terrain
colour and the side faces channel walls in the source bridge colour, both
reversed to face into the channel, so a camera between the surface and the bed
sees no ripples or sun reflection on them.
The Shard's vertices are locked during building simplification to preserve its shape.

At visible water surfaces, one reflection ray samples the sky or nearby
geometry. The strength rises toward grazing angles, and travelling ripples vary
the reflection direction. Reflected geometry uses approximate sun and sky
lighting. TAA and ReSTIR BDPT use the pixel-centre surface to shorten the
history on moving water without biasing shoreline coverage. BDPT filters
moving reflections only at the finest spatial scale to preserve ripple detail.

Reference PT uses every ripple unfiltered; the other renderers filter them by
the pixel footprint
([ADR 0003](adr/0003-water-ripple-prefiltering.md)). Comparisons fix the ripples
at time zero. While ripples are animated, an untimed comparison renders a new sequence
at that fixed phase. Its length follows the current accumulation count, with
a minimum of one frame and a maximum of the configured history length. A direct
diagnostic capture reads the current frame.

Set the Sun controls to 51.5° N and 0.1° W for approximate local solar angles
on the selected date and time.

## Rebuild

Follow the [Shibuya workflow](shibuya.md) for scene registration, WGMB
packaging, and publication. London starts with a pre-cut tile and existing
materials, so it needs no crop, terrain assembly, or material classification.

1. Download the Level 3 OBJ archive from the [AccuCities sample downloads][downloads].
   Check the ZIP SHA-256, then extract the Level 3 model and materials from
   the `No_Logo` directory.

   ```sh
   curl -fL 'https://www.accucities.com/wp-content/uploads/samples/AccuCities-OBJ-sample-3D%20Model-of-London-TQ3280.zip' -o TQ3280.zip
   shasum -a 256 TQ3280.zip
   unzip TQ3280.zip 'OBJ/Level_3/No_Logo/*'
   ```

   The expected ZIP SHA-256 is
   `300fd524cf6b6171e64576b17b1b7bbd8c364eb5a81b7f5426a7b71741edf210`.

2. Convert the local-coordinate OBJ. The converter reads the source in
   centimetres, places east at `+x` and south at `+z`, and uses two scene
   units per kilometre. It bounds the meshoptimizer error estimate at
   0.75 m for buildings outside The Shard's protected area and at 0.50 m
   for trees. It smooths normals across shared edges up to 90° on tree bark
   and foliage, including right-angle joints in the simplified trunks. The
   result goes from 833,364 to 335,629 triangles, with 33,065,936 bytes
   (31.5 MiB). The converter checks the default WebGPU
   buffer limits as for Shibuya.

   ```sh
   model=OBJ/Level_3/No_Logo/TQ3280_HD_SAMPLE_ZERO
   node scripts/run-ts.mjs scripts/convert-london.ts "${model}.obj" "${model}.mtl" london.wgmb
   ```

3. Follow [Shibuya's publish steps](shibuya.md#publish) using `london` as the
   object name prefix. Check bytes, SHA-256, and CORS on the public download.
   Record the verified URL, bytes, and SHA-256 in `src/gi/mesh-models.ts`.
   Distribute the adapted asset and its credits under the licence above.

[downloads]: https://accucities.com/samples-links/
[licence]: https://creativecommons.org/licenses/by-sa/4.0/
[source]: https://accucities.com/product/tq3280-free-3d-london-samples/
