# ADR 0003 — Water ripples are filtered by the pixel footprint

- Status: accepted
- Date: 2026-12-13

## Context

Visible water tilted a level normal with three sinusoidal ripples and traced one
mirror ray per pixel ([ADR 0005](0005-water-ripple-spectrum.md) later replaced
them with more waves). The ripple wavelengths are fixed in scene units and are
shorter than a pixel on distant or grazing water. Sampling them once per pixel
drew a grain that changed with the ripple phase. The water also keeps almost no
temporal history while it animates, so nothing averaged the grain away.

## Decision

The shader does two things in `src/gi/shaders/scene-water.wgsl`. Neither is
useful to read without the other.

1. **Fade each ripple by its phase change across one pixel.** A ripple keeps its
   full slope at four pixels per wavelength and has none at two, the sampling
   limit. Where the fade starts was chosen empirically.
2. **Give the removed slopes back to the sun's reflection.** A faded ripple still
   spreads the reflection. Its slope variance is mapped into reflected-direction
   space and widens the sun lobe, as an anisotropic Phong lobe (Ashikhmin and
   Shirley). With nothing faded this is the unwidened lobe.

The second step is the same idea as
[LEAN mapping](https://userpages.cs.umbc.edu/olano/papers/lean/lean.pdf).

## Rejected

- **Fade alone.** It removes the grain, but with a sun 8 degrees up reflecting
  into the camera the far sea came out 12.5% brighter than the reference.
- **A widened Gaussian lobe.** It matched as closely, but it does not reduce to
  the unwidened lobe: its peak is about 0.5% lower with nothing faded.
- **One exponent for all directions.** Not tried. At a grazing angle the slopes
  spread the reflection much further vertically than sideways.

## Consequences

Reference mode does not filter: it averages many samples inside each pixel, so
it is the reference the filtered renderers are judged against. It shares this
renderer's simplified water lighting, so agreement with it says nothing about
real water. The "Fade alone" and "widened lobe" luminance figures below came
from a temporary build that also filtered Reference mode.

Measured on the generated terrain from a low camera over the river mouth:

| Far sea                                               | Before | Fade alone | Fade and widened lobe |
| ----------------------------------------------------- | ------ | ---------- | --------------------- |
| Frame-to-frame change, sun out of view (0-255)        | 1.567  | 0.007      | 0.005                 |
| Frame-to-frame change, low sun in view (0-255)        | 2.235  | 0.011      | 0.016                 |
| Mean luminance against the reference, low sun in view | —      | +12.5%     | +0.3%                 |

- Water too fine to resolve looks smooth. Ripples near the camera remain.
- The widening uses the variance over all phases, not the slopes inside one
  pixel. With a low sun in view, single mid-distance pixels can still differ
  widely from the reference (up to 94% at worst, 8% on average).
- Within about 1 degree of the horizon, with that low sun, the far sea came out
  2 to 9% darker than the reference. Reflected rays that would point below the
  water fall back to the mirror direction, which the widened lobe does not
  model.
- Only the sun is widened. The sky and reflected geometry are still looked up
  along one ray.
- A new or changed ripple must go through `addRipple`, which does both steps.
- The ripple wavelengths are in scene units, and scenes use different scales:
  London has 2 units to a kilometre and New York 1. This decision does not
  change that.
