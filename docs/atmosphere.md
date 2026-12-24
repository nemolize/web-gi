# Physical atmosphere: the sky and the sun

Every daylight scene (`Scene.sky.atmosphere` set, indoor scenes lit by that sky included) takes its sky, its direct sunlight and the sun disc the camera sees from one model, `src/gi/atmosphere.ts`, and one incident solar irradiance. It replaced the Preetham sky in every render method (ReSTIR GI, ReSTIR + PT fallback, ReSTIR BDPT, Denoised PT, Reference PT). Other scenes keep the horizon-to-zenith gradient.

## The model

The air is the medium of `docs/medium.md` (Rayleigh air molecules and Mie aerosols, after Hillaire 2020), integrated over a spherical shell: the ground at 6360 km from the planet's centre, the top of the atmosphere at 6460 km. `medium.ts` keeps its flat layer for scene-sized paths; the sky needs the planet's curvature for the horizon and the Earth's shadow, so it integrates the same densities over the sphere. Ozone is not modelled, which leaves the twilight sky with no blue Chappuis-band tint.

The observer stands on the ground at the scene's reference height, whatever the camera's own height: the sky is a function of direction alone. A ray below the horizon reads the sky at the horizon.

| Part                     | How                                                                                                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Optical depth to the sun | Integrated along the ray to the top of the atmosphere and tabulated by the horizon-resolving coordinates of Bruneton and Neyret (2008); the table's depth agrees with a direct integral to under 1 % wherever the sun can be seen.                     |
| Single scattering        | Marched along the view ray with the air and aerosol phase functions; a point the planet shadows gets no sunlight, which is what makes twilight.                                                                                                        |
| Multiple scattering      | Hillaire (2020), section 5.5: the light scattered more than once as an isotropic source, tabulated by height and by the sun's angle at that point. The ground's bounce uses a fixed albedo of 0.3 (the Earth's mean), not the scene's.                 |
| Sun disc                 | Surfaces get the irradiance scaled by the share of the 0.53 degree disc above the horizon (a circular segment), so the light fades out across the horizon. The camera sees only that part, at the full radiance (`sunIrradiance.w` carries the share). |

## One irradiance, extinguished once

`SOLAR_IRRADIANCE` is the irradiance on a surface facing the sun outside the atmosphere: 7 in every channel, equal-energy white, in render units. The unit is defined by that number: a Lambertian surface of albedo `a` facing an unattenuated sun has radiance `a * 7 / pi`, and the disc has radiance `E / SUN_SOLID_ANGLE` (derived in `celestial.ts`) for the irradiance `E` at the ground (clamped at `SUN_DISC_MAX` where the disc is drawn, not in the flare). Exposure is metered, so the value only sets the daylight against emitters; it was chosen empirically, with no fixed source, so that the noon outdoor scenes stay as bright as they were (the sun overhead gives about 6.6, 6.2, 5.3 at the ground, where the old scenes had 7, 6.3, 5). The window room's sun, 14 before, is now the same 7 as every daylight scene.

`Sun.irradiance` of a daylight scene is this incident value. The atmosphere attenuates it in exactly one place, `irradianceAtGround`, which writes the `sunIrradiance` lane that surfaces, water and the disc all read. The sky table scatters the same sun with its transmittance to each scattering point, light that never reaches the ground, so no path counts the same extinction twice.

## What reaches the shader

`skyTable` (`sky-table.ts`) evaluates the sky on a grid of view elevation (rows) by angle from the sun's azimuth (columns), both spaced by a square root so the horizon and the sun's glow get the texels. The CPU recomputes it when the sun's elevation (or the scene's irradiance) changes and writes it to `Uniforms.skyTable`, which every pass already binds; the shader interpolates it bilinearly and `skyRadianceFromTable` mirrors that read. Against the integral it was tabulated from, the table is within 1 % of the radiance (3 % in the faintest twilight). `SKY_LUT_*` in `sky-table.ts` and in `common.wgsl` must agree; a unit test checks.

## Across the sun's elevation range, -20 to 90 degrees

`atmosphere.test.ts` checks the model, `sky-sun.test.ts` the uniforms, and `e2e-tests/sky-atmosphere.spec.js` every render method at 60, 3, -6 and -20 degrees:

- the direct sun reddens as it sinks, fades continuously through the horizon and is gone once the disc is below it;
- the sky is blue overhead at noon, redder around a low sun, and its zenith dims monotonically through sunset, civil twilight (about 1e-4 of noon) and astronomical twilight (about 1e-6), staying finite and above zero at -20 degrees;
- multiple scattering lifts the overhead blue at noon by about two thirds, which is Hillaire's approximation with an isotropic phase and a bright 0.3-albedo ground, not a Monte Carlo reference.

## The moon

Once the sun's centre is below the horizon the moon lights the scene beside it, with its own lanes (`moonDirection`, `moonIrradiance`, `moonSkyTable`): every pass adds the two bodies' direct light and sky. While the sun is up the moon's light is left out as unseen ([ADR 0022](adr/0022-moonlight-beside-sunlight.md)); its disc is drawn regardless, below. Each body's disc size comes from its radius and mean distance (`celestial.ts`): 0.533 degrees across for the sun, 0.518 for the moon.

- Position: `lunarAngles` (`moon.ts`) puts the moon on the ecliptic, east of the sun by 360 degrees times `moonAgeDays` over 29.53, and converts it with the sun's own hour-angle and horizon code.
- Brightness: the incident irradiance is the sun's times `10^-5.6` (the magnitude gap between the sun, -26.74, and the full moon, -12.74) times Allen's phase law, `10^(-0.4 (0.026 a + 4e-9 a^4))` for phase angle `a` in degrees, about a tenth at a quarter. The atmosphere then extinguishes it and scatters it into a sky table of its own exactly as sunlight.
- Disc: drawn whenever the moon is above the horizon, by day too (`moonDisc`, `moon-disc.ts`; `moonDiscRadiance`, `scene-moon.wgsl`). It is a sphere lit from the sun's direction with the Lommel-Seeliger law `mu0 / (mu0 + mu)`, so the phase shape and the tilt of the terminator follow from the geometry, and it is scaled so that the whole disc carries Allen's irradiance. The disc's radiance adds to the sky's, so a day moon is pale against the blue and a new moon is not seen.
- Earthshine: sunlight off the Earth, a Lambert sphere in the phase opposite to the moon's, about 1.2e-4 of sunlight at new moon (`earthshineRatio`). The Earth lies towards the viewer, so it adds the same radiance over the whole disc; it is seen on the unlit side against a dark sky and is lost in a day or twilight sky.
- The panel's "Moon age" sets the phase (default 14.77 days, a full moon). Scenes without an atmosphere model are untouched.

Moonlight is about 10^-5.6 of sunlight, so automatic exposure has to reach that far: the metering and gain limits are in `tone.ts` and `meter.wgsl`. What keeps a moonlit night darker than day is the tone curve's dimming ([ADR 0024](adr/0024-visibility-matching-histogram-tone-mapping.md)). Outdoor scene at night on the equinox, 20 degrees north; full moon (left, 23:00) and new moon (right, 21:00), whose moon is below the horizon.

![Outdoor scene under a full moon](images/moonlight-full-moon.png) ![Outdoor scene at new moon](images/moonlight-new-moon.png)

The lens flare is one body's exposed irradiance spread by the lens: the sun's or the moon's, whichever gives the stronger flare in the view, so the moon's flare is its irradiance share of the sun's ([ADR 0023](adr/0023-lens-flare-aperture-diffraction.md)).

[ADR 0022](adr/0022-moonlight-beside-sunlight.md) names what this leaves out.

## Known biases

- The medium is the clean air of Hillaire (2020). Its sky is darker and bluer than Preetham's turbidity 2.5, which had a hazier aerosol load.
- No ozone, so the twilight is warmer than the real sky's.
- The multiple-scattering table assumes one ground albedo and isotropic scattering after the first.
- A direction below the horizon sees the horizon's sky; the ground is whatever the scene draws.
- The sky table is recomputed on the CPU when the sun moves: the first daylight scene also builds the multiple-scattering table once.

## Cost

GPU frame time (the median of `window.__gi.measurePerformance()`'s three runs, 720x480 render size, sun at azimuth -86 and elevation 49, one Apple GPU under Chromium with Metal) against the build before this change, measured by alternating the two builds. The `outdoor` and `windowRoom` scenes are in ms, two repeats each as base / new:

| Method             | `outdoor`               | `windowRoom`                                      |
| ------------------ | ----------------------- | ------------------------------------------------- |
| ReSTIR GI          | 1.45, 1.64 / 1.55, 1.77 | 3.35, 3.17 / 3.35, 3.07                           |
| ReSTIR PT fallback | 1.75, 1.73 / 1.83, 1.75 | 3.15, 3.24 / 3.24, 3.26                           |
| ReSTIR BDPT        | 6.2, 6.1 / 6.2, 10.5    | 49.7, 49.6 / 49.7, 49.7                           |
| Denoised PT        | 1.33, 1.24 / 1.29, 1.24 | 2.51, 2.75 / 2.39, 2.69                           |
| Reference PT       | 1.14, 0.94 / 1.18, 0.99 | 4.8, 5.5 / 9.0, 9.1 (re-run: 5.4, 4.7 / 9.0, 5.8) |

Everything is within the run-to-run spread (the one BDPT 10.5 repeats nowhere) except Reference PT in `windowRoom`, which is slower in four of four runs, from about 5 ms to between 5.8 and 9 ms. That scene sends many paths out of the window, so each reads the sky table, which lives in the uniform buffer and is indexed dynamically; the other methods read it far less often per frame. The CPU side costs about 75 ms once (the multiple-scattering table) and about 25 ms each time the sun's elevation changes.
