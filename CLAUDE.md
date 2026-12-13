# web-gi

## Physical correctness first

- Aim for physically correct results; approximations (for performance, float precision) must converge toward / approximate the correct value, not replace it.
- Avoid case-specific tuned constants ("magic numbers") that fix one scene's look without a physical or estimator-level basis. Prefer fixing the estimator (e.g. correct weighting/normalisation) over compensating downstream.
- A non-physical knob that must stay (firefly clamp, history cap, etc.) → name it as a deliberate bias/perf trade-off, state what it approximates, keep it general (not scene-tuned); non-obvious ones → ADR in `docs/adr/`.
- Why: ad-hoc constants erode the scientific basis of the formulas, cause repeated tweak loops when tuning looks, and add extra effort when adopting formulas from new papers (each custom tweak must be reconciled).
