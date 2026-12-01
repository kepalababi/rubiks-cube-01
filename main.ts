// main.ts — the entry program. Reads one scrambled cube per id from the
// input directory, solves each with the two-phase solver, and writes the
// move string to the matching output directory. Nothing here reads the
// clock or the environment for variation: the same input always produces
// the same output, because the node budget is fixed and the search counts
// nodes, never time.
//
// Usage (as the grader runs it): node /bot/main.ts
//   with MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR set by the harness.
// RUBIKS_NODE_BUDGET overrides the per-cube node budget (default 10000000).

import * as fs from 'node:fs';
import * as path from 'node:path';
import { TwoPhase, parseFacelets, moveName } from './solver.ts';

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const NODE_BUDGET = Number(process.env.RUBIKS_NODE_BUDGET ?? '10000000');

const solver = new TwoPhase();

const ids = fs
  .readdirSync(INPUT)
  .filter((d) => fs.statSync(path.join(INPUT, d)).isDirectory())
  .sort();

for (const id of ids) {
  const facelets = fs.readFileSync(path.join(INPUT, id, 'cube.txt'), 'utf8').trim();
  const state = parseFacelets(facelets);
  const moves = state ? solver.solve(state, NODE_BUDGET).moves : null;
  const text = moves ? moves.map(moveName).join(' ') : '';
  const dir = path.join(OUTPUT, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'solution.txt'), text, 'utf8');
}
