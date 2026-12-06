# Rubik's Cube solver — rubiks-cube-solver-01-run-20261206

Herbert Kociemba's two-phase algorithm (as the kit's house baseline implements
it: `twophase.mjs` / `cube.mjs`, derived from cubejs 1.3.2, MIT — see NOTICE),
run as a multi-view, node-budgeted shortening search, with one addition: a
combined (twist, flip) pruning table that strengthens the phase-1 bound.

- Stage 1: a first solution in each of the cube's 24 rotations.
- Stage 2: shortening rounds, re-searching each rotation with maxLength one
  below the best length found so far.
- Stage 3: the same shortening on the inverse cube.

The search is budgeted by nodes, never by the wall clock, so two runs on the
same set write byte-identical outputs. Per-cube node cap: 35,000,000.

Practice set (kit): score **671,725** (house baseline two-phase 1.0.0:
585,405). Lengths 21, 20, 20, 20, 19, 19, 21, 19, 19, 18.

See BUILD_NOTES.md for the measurements and verification.
