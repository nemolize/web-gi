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

Each of the three waves is split into a band of waves around its wavenumber, 16
in all: 8, 5 and 3. A band keeps its share `w` of the total slope variance, and
the slope covariance `C` over all 16 waves equals that of the three, so where
every wave has faded the widened sun lobe of
[ADR 0003](0003-water-ripple-prefiltering.md) is as wide as before. Where only
some have, it can differ: the wavenumbers now run from 480 to 1123 radians per
scene unit, against 541 to 1001. The spread approximates no measured sea
spectrum.

For wave `j` (from 0) of a band with `n` waves:

- **Wavenumber.** The band edges are the geometric means of neighbouring old
  wavenumbers, and each outer edge mirrors the inner one around its old
  wavenumber. The band is cut into `n` equal steps in the logarithm, and the
  waves take the step centres in the order of `frac((j + 1) / phi)`, `phi` being
  the golden ratio.
- **Slope vector.** `2 * sqrt(w / n) * sqrt(C) * u`, where the unit heading `u`
  is at `h + pi * ((j + o) / n - 1/2)`. `h` is the longest wave's old heading and
  `o` is 1/2, 1/4 and 3/4 for the three bands. The wavevector points along it.
- **Cycles per loop.** `round(63 * sqrt(k / k0))`, `k0` being the longest old
  wavenumber: deep-water dispersion, frequency proportional to `sqrt(k)`. 63 is
  the smallest multiple of 3 that gives all 16 waves different counts; waves
  sharing one leave their rough and calm patches standing still. The loop is
  336 s, 21 times the old one, so the old longest wave keeps its speed.
- **Phase.** `2 * pi * frac(i / phi)`, `i` counting all waves from 1.

The split of 16 over the bands and the offsets `o` were chosen empirically, and
so was 16 itself, by how the reflection looked.

## Rejected

- **Keep three waves and record why.** The stripes are a faithful render of that
  model, but no real water repeats that regularly.
- **8 or 12 waves.** 8 still drew a cross-hatch on the Chicago lake, and 12 a
  honeycomb in ReSTIR.
- **Fading the waves out sooner.** The coarsest stripes came from a wave two to
  four pixels long, which a pixel does resolve, and Reference would keep them.
- **An FFT ocean.** It needs extra passes and textures.

## Consequences

Measured on the initial Chicago view:

| Sun's reflection, mean linear luminance | Three waves | 16 waves |
| --------------------------------------- | ----------- | -------- |
| Reference                               | 1.221       | 1.221    |
| ReSTIR                                  | 1.219       | 1.223    |

- Median GPU frame time in ReSTIR went from 7.80 ms to 7.86 ms (one capture
  each).
- Reference does not filter, so water finer than two pixels still aliases there.
  It now shows as irregular grain, which on the generated terrain stands out
  more than the old fine grid did.
- ADR 0003's measurements were taken with three waves and were not repeated.
