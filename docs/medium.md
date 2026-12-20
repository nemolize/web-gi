# Physical medium and scene scale

`src/gi/medium.ts` describes the air the daylight scenes sit in: three components, each with a per-channel scattering and absorption coefficient (per metre, at the reference height), a scale height and a phase function.

| Component     | Phase function              | Scale height     | Source                                                                      |
| ------------- | --------------------------- | ---------------- | --------------------------------------------------------------------------- |
| Air molecules | Rayleigh                    | 8 km             | Hillaire (2020)                                                             |
| Aerosols      | Henyey-Greenstein, g = 0.8  | 1.2 km           | Hillaire (2020)                                                             |
| Fog layer     | Henyey-Greenstein, g = 0.85 | chosen per layer | extinction `3.912 / visibility` (Koschmieder, 2 % contrast), all scattering |

Each density is `exp(-h / H)` for the height `h` above the scene's reference height, and stays at its reference value below it. The bound keeps a valley, a basement or the sea from growing the density exponentially; it is a deliberate bias, not a model of air below sea level. `transmittance` integrates the profile exactly along a ray; its tests compare it with a numerical integral.

The geometry is a flat layer: height is the scene `y`, with no planet radius, so a path is meant to be scene-sized; `transmittance` needs a finite length. Ozone, whose tent-shaped density shapes twilight colour, is not modelled. The sky and the sun render from it (`docs/atmosphere.md`); every method but ReSTIR BDPT also renders the haze and fog (below).

## Scene scale

`Scene.sky.atmosphere` carries `metresPerUnit` (the length of one scene unit) and `referenceHeight` (the scene `y` the densities are specified at) for every daylight scene, that is every scene with `sky.atmosphere`, indoor scenes lit by that sky included.

Where a converter fixes the size, the value comes from it. Otherwise it is a representative value, chosen from the size of familiar things in the scene; it is not measured.

| Scene                                         | Metres per unit | Reference height | Basis                                                                                                      |
| --------------------------------------------- | --------------: | ---------------: | ---------------------------------------------------------------------------------------------------------- |
| Tokyo Station, Shibuya, Shinjuku, London      |             500 |              0.2 | converter: two units per kilometre                                                                         |
| New York, San Francisco, Chicago, Berlin      |            1000 |              0.2 | converter: `unitsPerMetre` 0.001                                                                           |
| Sponza                                        |              11 |             0.34 | converter: 1100 source centimetres per unit; floor at source `y = 0`                                       |
| Bistro                                        |              50 |                0 | representative: its tallest geometry, 0.55 units, is then about 28 m, a five-storey building               |
| The White Room                                |             3.4 |             0.18 | representative: floor at `y = 0.18` and ceiling at `y = 0.965` of the published mesh, taken as 2.7 m apart |
| Rooftop city, generated terrain, sunset dunes |              50 |      0, 0, -0.19 | representative: 0.3 to 0.8-unit blocks (15 to 40 m); dunes 0.6 units (30 m), reference at their troughs    |
| Festival shrine                               |              10 |                0 | representative: a lantern 0.5 units tall is 0.05 units; a torii 6 m is 0.6 units, a pagoda 21 m is 2.1     |
| Outdoor, sphere field, Menger sponge          |              10 |    0, 0.24, 0.22 | representative: props 0.1 to 0.3 units tall; reference at the ground                                       |
| Window room                                   |               5 |                0 | representative: a room one unit wide                                                                       |

The Bistro and White Room dimensions were read off the published `.wgmb` files, so they follow the converted size, not the source models' own units.

## Haze and fog

Every method but ReSTIR BDPT carries the medium: Reference PT (`src/gi/shaders/reference-medium.wgsl`, ADR 0021) and, through the shared path in `src/gi/shaders/medium-path.wgsl`, ReSTIR GI, ReSTIR + PT fallback and Denoised PT (ADR 0022). Every daylight scene shows haze in them. ReSTIR BDPT draws neither haze nor fog, and scenes that are not daylight scenes render as before.

A scene declares fog with `Scene.fog`: the extinction per metre at the reference height and the scale height in metres, so the density is `exp(-h / scaleHeight)` above the reference height and tall structures stand out of it. `withFog` refuses a scene that has no `sky.atmosphere`, which is what gives the extinction its metres. The fog is all scattering, with a Henyey-Greenstein phase function of g = 0.85.

What lies on a path:

| Segment                                        | Medium                                                      |
| ---------------------------------------------- | ----------------------------------------------------------- |
| Camera or indirect segment ending on a surface | air, aerosol and fog, in-scattering included                |
| Camera or indirect segment that escapes        | fog only: the sky already holds the atmosphere along it     |
| Shadow and light-connection segments           | transmittance of all three, analytic; the sun's of fog only |
| Inside a solid                                 | none: a path never enters one                               |

Local emitters light the medium, and so does the sun, with the geometry's shadows. The sun's air and aerosol are in its irradiance at the reference height (`atmosphere.md`); fog is the only thing that dims it further. Reflections over water pass through the medium too.

### In ReSTIR and Denoised PT

The estimator is Reference PT's, split where the methods already split their light (ADR 0022):

- The camera segment keeps the surface's light apart from the medium: the pixel is `transmittance * (illumination * albedo + emission) + inscatter`. The transmittance is analytic; the in-scatter is one delta-tracked sample per pixel and frame, from the scatter event on, and accumulates in its own history in the TAA pass.
- ReSTIR's direct and GI samples carry the analytic transmittance of their segment (inside the target function too); the sun and the sky seen past the first bounce carry the fog's. A path from a sample point on is `mediumPathRadiance`, the same function Reference PT runs.
- What the reservoirs leave out is the light that reached the surface after a scatter event on its first segment. `shade.wgsl` adds it with one cosine-sampled direction, as it does for the first-bounce sky.
- Denoised PT has no reservoirs: its path from the visible surface is `mediumPathRadiance` and nothing else is added.

The panel's Fog section (shown for every daylight scene, in every method) replaces the scene's fog: a visibility, from which the extinction follows (`3.912 / visibility`), a layer height, the scale height of the fog, and a scattering limit (default 8; ADR 0021 for its bias). It starts off, with a visibility of 1000 m and a layer height of 100 m, and goes back to that whenever the scene changes. Fog on while ReSTIR BDPT is the method switches the method to ReSTIR + PT fallback, since BDPT cannot draw it, and the panel says so. The limit applies to the panel's fog only; a fog a scene declares uses the shader's 2048. Changing any of them restarts accumulation, as does changing a scene's declared fog by installing the scene.

The estimator, its limits, the measured cost and the known biases are in ADRs 0021 and 0022. `e2e-tests/reference-medium.spec.js` checks Reference PT's render against independent calculations, with the bounds beside each assertion: a closed room of emissive walls keeps its radiance uniform under thick fog, which needs every order of scattering; the contrast of neutral targets at 10 m, 1, 10 and 100 km follows `transmittance`; a glass slab in front of a target leaves out the air inside it; and an occluder in the sun's way removes the sun's single scattering it shadows. `e2e-tests/restir-medium.spec.js` compares each other method with Reference PT.

A comparison against Reference PT is only meaningful when both ran with the same sun and medium, so the reference's key holds the sun's azimuth and elevation and the fog's settings next to the scene, size, camera and bounce count.
