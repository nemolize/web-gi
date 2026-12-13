# ADR 0005 — Water ripples are a spread of many waves

- Status: accepted
- Date: 2026-12-14

## Context

Water was tilted by three sine waves, each running unbroken across the whole
surface. The longest one carried about 61% of the slope variance, so it drew
regular diagonal stripes across the sun's reflection wherever a pixel could
resolve it: on the Chicago lake, London's river and New York's river, in
Reference mode too. The other two were under two pixels long on the Chicago lake
and added a fine grid in Reference mode.

## Decision

The three waves are replaced by 24 whose wavenumbers cover three octaves, from
just below the old longest wave to about four times the old shortest: 493 to
3618 radians per scene unit, about 13 m to 1.7 m where a unit is a kilometre.
Each octave carries about a third of the slope variance (34, 33 and 33%), so
the short waves are no longer a small remainder. Single waves differ by up to
1.7 times with their heading, `C` not being the same in every direction. The
slope covariance `C` over all of them equals that of the three, so where every wave has faded the widened sun
lobe of [ADR 0003](0003-water-ripple-prefiltering.md) is as wide as before.
Where only some have, it differs. The spread follows no measured sea spectrum.

For wave `j` (from 0) of the `n = 24`:

- **Wavenumber.** `low * 2 ^ (3 * (r + 0.5) / n)`, `low` being
  `k0 * sqrt(k0 / k1)` of the two longest old wavenumbers. `r` is the rank of
  `j` when the waves are ordered by `frac((j + 1) / phi)`, `phi` being the
  golden ratio.
- **Slope vector.** `2 / sqrt(n) * sqrt(C) * u`, where the unit heading `u` is
  at `h + pi * ((j + 0.5) / n - 1/2)`, `h` being the longest wave's old heading.
  The wavevector points along it.
- **Cycles per loop.** The deep-water frequency `sqrt(9.81 * k / 1000)` radians
  per second, rounded to whole cycles in the loop. It takes a scene unit as a
  kilometre, as in Chicago and New York; a scene with a smaller unit moves
  slower than real water. The loop is 52 s, the shortest whole number of seconds
  that gives all 24 waves different counts: waves sharing one leave their rough
  and calm patches standing still.
- **Phase.** `2 * pi * frac((j + 1) / phi)`.

The three octaves and the 24 waves were chosen by how the water looked.

## Rejected

- **Keep three waves and record why.** The stripes are a faithful render of that
  model, but no real water repeats that regularly.
- **Split each old wave into a band (16 in all).** The stripes went, but most of
  the slope stayed in the long waves and the water looked sluggish.
- **The old waves' speed.** About half that of real water at a kilometre a unit,
  which added to the sluggish look.
- **Fading the waves out sooner.** The coarsest stripes came from a wave two to
  four pixels long, which a pixel does resolve, and Reference would keep them.
- **An FFT ocean.** It needs extra passes and textures.

## Consequences

Measured on the initial Chicago view:

| Sun's reflection, mean linear luminance | Three waves | 24 waves |
| --------------------------------------- | ----------- | -------- |
| Reference                               | 1.221       | 1.221    |
| ReSTIR                                  | 1.219       | 1.225    |

- Median GPU frame time in ReSTIR went from 11.08 ms to 11.21 ms (one capture
  each).
- Reference does not filter, so water finer than two pixels still aliases there.
  It now shows as irregular grain, which on the generated terrain stands out
  more than the old fine grid did.
- ADR 0003's measurements were taken with three waves and were not repeated.
