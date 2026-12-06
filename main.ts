// Rubik's Cube solver: Kociemba two-phase search (twophase.mjs, written for
// this entry) run as a portfolio over three whole-cube orientations, each
// solving the cube and its inverse, keeping the shortest solution found.
// Deterministic: every search runs on a fixed node budget, never the clock,
// so the same input always writes the same bytes. Node 22, standard library
// only; reads /input/<id>/cube.txt, writes /output/<id>/solution.txt.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';
import { axisRotations, invertCube, invertMoves, mapMoveBack, rotateFacelets } from './rotate.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fixed node budget per solve. Six solves run per cube (three orientations
// x {cube, inverse}), so the whole set of ten costs sixty solves of this
// size plus one table build, inside the wall budget by work, not by clock.
// v1 used 2,500,000; v3 raises it to 3,500,000 because the (twist, flip)
// pruning table makes each node count for ~2-2.5x: 3.5M nodes here match
// v1's 10M-node lengths (189 steps) on the practice set, and 3.5M is the
// smallest budget that flips the practice set from 191 to 190 steps.
// v4 (round 3) fuses the phase-1/phase-2 child pruning into the parent loop
// (no call for pruned children; slice bounds checked one at a time, twist
// bound first, before the twistFlip table), same node counts and visit
// order, so the same 190 steps at ~9.9 s local wall (init ~1.6 s +
// search ~7.5 s), inside the 12 s line with ~2 s margin.
const NODES_PER_SOLVE = 3_500_000;
const MAX_LENGTH = 22;

// One rotation per choice of which original face sits on top.
const AXES = axisRotations();

function solveCube(cube) {
  const inv = invertCube(cube);
  let best = null;
  for (const M of AXES) {
    for (const [c, isInv] of [
      [cube, false],
      [inv, true],
    ]) {
      const rotated = Cube.fromFacelets(rotateFacelets(c.facelets(), M));
      const res = solve(rotated, { maxLength: MAX_LENGTH, nodes: NODES_PER_SOLVE });
      if (!res.moves) continue;
      let back = res.moves.map((m) => mapMoveBack(m, M));
      if (isInv) back = invertMoves(back);
      // Safety: only accept a solution that replays to solved on the cube.
      if (!cube.clone().apply(back).solved()) continue;
      if (best === null || back.length < best.length) best = back;
    }
  }
  return best;
}

initTables();
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveCube(cube) ?? [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
