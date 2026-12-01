# Rubik's Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/kepalababi/rubiks-cube-01/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/kepalababi/rubiks-cube-01/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129): given ten scrambled 3×3×3 cubes, it writes the shortest move string it can find for each, in the half-turn metric.

## How it works

Herbert Kociemba's two-phase algorithm, implemented from scratch in this
session. Phase 1 drives the cube into the subgroup where every edge and
corner is oriented and the middle-slice edges sit in the middle slice; phase
2 finishes inside that subgroup with only quarter turns of U/D and half turns
of the other faces. The search is iterative deepening over the phase-1 depth,
and for every phase-1 route it takes the shortest phase-2 completion; it
keeps the shortest total it finds until a fixed node budget is spent.

The coordinates are twist (corner orientation), flip (edge orientation),
FRtoBR (which edges sit in the middle slice and in what order), URFtoDLF
(order of the first six corners) and URtoDF (order of the first six edges),
with breadth-first pruning tables over the (slice, twist), (slice, flip) and
(slice-order, parity) pairs. The search counts nodes, never the clock, so the
same input always produces the same output — the entry is deterministic
across the grader's two runs.

## Results (practice set, kit scorer)

| | Score |
|---|---|
| This solver (10M nodes/cube) | **653,831** |
| House baseline (two-phase 1.0.0) | 564,967 |

All ten practice cubes solved (16–21 moves, average 19.7), in 6.4 seconds
total on this machine — table build plus ten cubes, well inside the 60-second
wall budget. Five further random 16–18 move scrambles, unseen during
development, all solved and verified by replaying the moves with the kit's
own cube model.

## Run it

```sh
node main.ts
```

with `MAKEFUN_INPUT_DIR` (default `/input`) holding one directory per cube
id, each with a `cube.txt` facelet string, and `MAKEFUN_OUTPUT_DIR` (default
`/output`) receiving one `solution.txt` per id. `RUBIKS_NODE_BUDGET`
overrides the per-cube node budget (default 10,000,000). Node 22, no
dependencies, no network, no clock reads.

## Files

- `main.ts` — the entry program: reads the cubes, solves each, writes the answers.
- `solver.ts` — the cube model, the coordinates and move tables, the pruning tables, and the two-phase search.
- `LICENSE` — MIT.
