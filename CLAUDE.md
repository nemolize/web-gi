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

- Before/after comparison → remove `web-gi.last-scene` from `localStorage`, then open the bare address (no query): a reload keeps the `repro` query, which restores the scene, settings and camera; without the key removed the app reopens the last scene, and its sun time carries into the next one picked unless that scene sets its own (`SCENE_SUN_TIMES` in `src/gi/settings.ts`; brightness measured 10× off).
- `?scene=` selects only the scenes in `CONTROLLED_SCENES` (`src/gi/scene-controls.ts`) → pick any other, e.g. Chicago or London, from the scene dropdown.
- Claiming something is _not_ drawn (double surface, leak) → also put the camera inside and between surfaces (underwater, between water and riverbed) and look at each enclosing face, bed and walls included (#617 was missed from 3 top-down views).
- Water-flagged mesh faces render as water from both sides.
