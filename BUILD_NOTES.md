# BUILD_NOTES — rubiks-cube-solver-01-run-20261206 (safety entry, v1)

Entry: multi-view, node-budgeted Kociemba two-phase solver (see `main.ts`),
with a combined (twist, flip) pruning table added to the phase-1 bound.
All scores below are the kit scorer (`program/scorer/score.ts`) on the
practice set (10 cubes, pars 16/14/15/14/16/14/16/15/15/15). House baseline
two-phase 1.0.0 on the same set: **585,405** (lengths 21–22 per cube, 1.9 s).

## What changed vs the 2026-11-29 entry (score 684,838 on its practice set)

- Added a combined (twist, flip) pruning table (4,478,976 entries, built by
  BFS at startup in ~2 s): the exact distance to orient all corners and
  edges jointly. Phase-1 bound is now
  max(sliceFlip, sliceTwist, twistFlip) instead of max(sliceFlip, sliceTwist).
- Same pipeline otherwise: 24 rotations, shortening rounds, inverse cube,
  per-cube node cap 35,000,000.

## v1 — this entry (per-cube node cap 35M)

- **Score 671,725** (passed 1, answered 10/10). Lengths: i001 21, i002 20,
  i003 20, i004 20, i005 19, i006 19, i007 21, i008 19, i009 19, i010 18.
  Per-instance points: 664.4, 592, 650, 592, 767.3, 634.3, 664.4, 698.6,
  698.6, 755.6.
- Without the (twist, flip) table, same cap: 647,940 (lengths
  20, 21, 21, 21, 18, 21, 20, 19, 20, 21). The table gains +23,785.
- With a 60M cap: 682,016 in ~40 s locally — kept at 35M for wall-clock
  safety margin in the 60 s sandbox (v1 runs ~24 s locally).

## IDA* + pattern-database experiment (2026-12-06, not shipped)

Goal: near-optimal (~17-move) solutions via IDA* guided by pattern-database
heuristics, with the two-phase solver as fallback. Result: **not viable
with the PDBs that fit the 60 s budget** — IDA* found no ≤17-move solution
within 30M nodes/cube on any practice cube, so the two-phase v1 above
remains the entry.

- Built three PDBs by plain BFS (scan-based, low memory): corner
  (88,179,840 states, max depth 11, 12 s), 6-edge pattern A (edges 0–5,
  42,577,920 states, max depth 10, 5 s BFS + 11 s move-table build),
  6-edge pattern B (edges 6–11, same size/time). Heuristic
  h = max(corner, edgeA, edgeB) = 8–10 on the practice cubes.
- The gap to the true optimal (~15–17) is ~6–7 moves; the IDA* tree is
  far too large (30M nodes/cube exhausted without a ≤17-move solution).
- Lesson recorded: an early test used only corner + edgeA, whose h=0 does
  **not** imply the cube is solved (the other 6 edges are unconstrained) —
  it returned 13–14-move "solutions" that did not solve the cube. The
  three-PDB version is sound (h=0 ⟺ fully solved) and is what was tested.
- Symmetry-accelerated PDB generation was explored but not needed: the
  scan-based BFS is already fast enough (corner 12 s vs 61 s queue-based).
  The 11 s edge move-table build is the remaining cost driver; it was not
  optimised since IDA* itself was the blocker.

## Verification

- Every solution replayed on the scrambled cube by the kit scorer — all
  solve (passed 1, answered 10/10).
- Practice set run twice end-to-end with the shipped `main.ts`: outputs
  byte-identical (`diff -r` clean).
- Rotation move-mapping and inverse mapping verified by replay during
  development of the 2026-11-29 entry (240/240); unchanged since.
- Repository size: ~34 KB total (limit 1 MiB). Files: `main.ts`,
  `cube.mjs`, `twophase.mjs`, `NOTICE`, `LICENSE`, `README.md`,
  `BUILD_NOTES.md`. No personal identifiers of the entrant in any file
  (checked by grep for the entrant's names, phone numbers, e-mail addresses
  and street addresses: 0 hits; the only e-mail address present anywhere is
  the upstream cubejs author's public address in the kit's own copyright
  lines in `NOTICE` / `cube.mjs` / `twophase.mjs`, which the MIT licence
  requires keeping).
