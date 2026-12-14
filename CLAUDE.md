# web-gi

## Physical correctness first

- Aim for physically correct results; approximations (for performance, float precision) must converge toward / approximate the correct value, not replace it.
- Avoid case-specific tuned constants ("magic numbers") that fix one scene's look without a physical or estimator-level basis. Prefer fixing the estimator (e.g. correct weighting/normalisation) over compensating downstream.
- A non-physical knob that must stay (firefly clamp, history cap, etc.) → name it as a deliberate bias/perf trade-off, state what it approximates, keep it general (not scene-tuned); non-obvious ones → ADR in `docs/adr/`.
- Why: ad-hoc constants erode the scientific basis of the formulas, cause repeated tweak loops when tuning looks, and add extra effort when adopting formulas from new papers (each custom tweak must be reconciled).

## Scene meshes — smooth shading on rounded shapes

Building or converting a scene mesh → rounded surfaces (cylindrical towers, curved facades, domes, tree canopies / trunks) get per-vertex smooth normals; real corners keep hard edges.

∵ flat per-face normals on a faceted curve light each facet separately → visible bands; the shape reads as a polygon.

- `normalsByAngle` (`scripts/mesh-normals.ts`) w/ a crease angle. Precedents: `scripts/convert-london.ts` (trees), `wallSmoothing` in `scripts/convert-shinjuku.ts`.
- Pick the crease angle per shape class (curves blend, true corners stay sharp); check the result in the renderer.

## Verifying renders in the browser

- Before/after comparison → `localStorage.clear()` then reload, every time: the app persists settings (sun time etc.) in `localStorage`, so skipped clears shift conditions silently (brightness measured 10× off).
- Mesh scenes are not selectable via `?scene=` → pick from the scene dropdown.
- Claiming something is _not_ drawn (double surface, leak) → also check camera positions inside/between surfaces (underwater, between water and riverbed), not only overhead views (#617 was missed from 3 top-down views).
- Mesh hits flip the normal toward the ray (`scene-mesh.wgsl`), so a wrong winding shows only on emitters (back face emits nothing); water-flagged faces render as water from both sides.
