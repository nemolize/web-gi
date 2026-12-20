# Physical medium and scene scale

`src/gi/medium.ts` describes the air the daylight scenes sit in: three components, each with a per-channel scattering and absorption coefficient (per metre, at the reference height), a scale height and a phase function.

| Component     | Phase function              | Scale height     | Source                                                                      |
| ------------- | --------------------------- | ---------------- | --------------------------------------------------------------------------- |
| Air molecules | Rayleigh                    | 8 km             | Hillaire (2020)                                                             |
| Aerosols      | Henyey-Greenstein, g = 0.8  | 1.2 km           | Hillaire (2020)                                                             |
| Fog layer     | Henyey-Greenstein, g = 0.85 | chosen per layer | extinction `3.912 / visibility` (Koschmieder, 2 % contrast), all scattering |

Each density is `exp(-h / H)` for the height `h` above the scene's reference height, and stays at its reference value below it. The bound keeps a valley, a basement or the sea from growing the density exponentially; it is a deliberate bias, not a model of air below sea level. `transmittance` integrates the profile exactly along a ray; its tests compare it with a numerical integral.

The geometry is a flat layer: height is the scene `y`, with no planet radius, so a path is meant to be scene-sized; `transmittance` needs a finite length. Ozone, whose tent-shaped density shapes twilight colour, is not modelled. The sky and the sun render from it (`docs/atmosphere.md`); Reference PT also renders the haze and fog (below), and the other methods follow in #624 (parent #618).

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

## Haze and fog in Reference PT

Reference PT, and only Reference PT, carries the medium along its paths (`src/gi/shaders/reference-medium.wgsl`, ADR 0021). Every daylight scene shows haze there; the other methods and scenes that are not daylight scenes render as before.

A scene declares fog with `Scene.fog`: the extinction per metre at the reference height and the scale height in metres, so the density is `exp(-h / scaleHeight)` above the reference height and tall structures stand out of it. `withFog` refuses a scene that has no `sky.atmosphere`, which is what gives the extinction its metres. The fog is all scattering, with a Henyey-Greenstein phase function of g = 0.85.

What lies on a path:

| Segment                                        | Medium                                                      |
| ---------------------------------------------- | ----------------------------------------------------------- |
| Camera or indirect segment ending on a surface | air, aerosol and fog, in-scattering included                |
| Camera or indirect segment that escapes        | fog only: the sky already holds the atmosphere along it     |
| Shadow and light-connection segments           | transmittance of all three, analytic; the sun's of fog only |
| Inside a solid                                 | none: a path never enters one                               |

Local emitters light the medium, and so does the sun, with the geometry's shadows. The sun's air and aerosol are in its irradiance at the reference height (`atmosphere.md`); fog is the only thing that dims it further. Reflections over water pass through the medium too.

The estimator, its limits, the measured cost and the known biases are in ADR 0021. `e2e-tests/reference-medium.spec.js` checks the render against independent calculations, with the bounds beside each assertion: a closed room of emissive walls keeps its radiance uniform under thick fog, which needs every order of scattering; the contrast of neutral targets at 10 m, 1, 10 and 100 km follows `transmittance`; a glass slab in front of a target leaves out the air inside it; and an occluder in the sun's way removes the sun's single scattering it shadows.

The panel's Fog section (shown in Reference PT) replaces the scene's fog: a visibility, from which the extinction follows (`3.912 / visibility`), a layer height, the scale height of the fog, and a scattering limit (default 8; ADR 0021 for its bias). The limit applies to the panel's fog only; a fog a scene declares uses the shader's 2048. Changing either restarts accumulation, as does changing a scene's declared fog by installing the scene. Until #624, a comparison against Reference PT on a daylight scene includes haze that the other methods do not render.
