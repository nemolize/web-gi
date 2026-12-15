# ADR 0012 — Chicago's walls and roofs are textured with invented facades

- Status: accepted
- Date: 2026-12-15

## Context

The lidar gives buildings a shape and nothing about how they look, so the
[Chicago scene](../chicago.md) drew them as flat blocks. The renderer samples
one texture atlas with the nearest texel and no mipmaps.

## Decision

1. **Five images made with Codex image generation** are kept in
   `scripts/chicago-textures/`: four walls of four bays by four floors and one
   roof. They are committed because generating them again gives different ones.
2. **A building's wall style and tint follow from its index**, taller buildings
   leaning to glass and stone. Willis Tower and 875 North Michigan Avenue are
   bronze.
3. **Each image's mean is scaled to a rough reflectance for its material**, so
   that the level does not come from the generator.
4. **A roof takes its colour from the imagery**, from the brighter half of the
   samples on it and drawn most of the way to grey, to leave shadow out.

The styles, tints, shares, reflectances and saturations were chosen by eye and
have no source. So were the knobs that place the uncalibrated imagery and the
generated images on an albedo: a roof's gain of 1.1 and ceiling of 0.7, the
99th percentile an image's highlights are held to, and the 0.9 that no texel's
albedo passes.

## Rejected

- **Draping the aerial imagery over roofs and ground.** Its shadows would be lit
  a second time by the renderer's sun.

## Known limits

- No wall looks like the real one.
- A roof wholly in a tower's shadow keeps that shadow and is shaded again.
- Nearest sampling without mipmaps can shimmer on distant walls while the camera
  moves; it was not measured.
- Curved towers repeat the same flat window grid.
- The ground has no texture.

The prompts asked for square, straight-on, seamlessly tiling albedo images in
even light with no shadows or reflections: a blue-green glass curtain wall, a
dark bronze steel grid, limestone and red brick with punched windows, and a flat
grey gravel roof with mechanical units.
