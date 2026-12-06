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

// Node budget per solve, by portfolio slot. Six solves run per cube (three
// orientations x {cube, inverse}), in slot order (axis 0, 1, 2) x (cube,
// inverse). v1 used 2,500,000; v3 raises the base to 3,500,000 because the
// (twist, flip) pruning table makes each node count for ~2-2.5x: 3.5M nodes
// here match v1's 10M-node lengths (189 steps) on the practice set, and
// 3.5M is the smallest budget that flips the practice set from 191 to 190
// steps. v4 (round 3) fuses the phase-1/phase-2 child pruning into the
// parent loop (no call for pruned children; slice bounds checked one at a
// time, twist bound first, before the twistFlip table), same node counts
// and visit order, so the same 190 steps at ~9.9 s local wall.
// v5 (round F1) keeps the 3.5M base but raises the first four slots (axes
// 0 and 1) to 5,300,000: measured flip thresholds are 5.26M (practice
// i008, 19->18), 5.15M (practice i009, 20->19) and 4.19M (random-set B
// i006, 20->18), all delivered by axes 0/1 slots, so 5.3M captures them
// (practice 716,323) while the total node count (4x5.3M + 2x3.5M = 28.2M
// per cube) keeps the full set at ~11 s local wall, inside the 12 s line.
// The choice is structural (fixed slots, same for every cube), not a
// per-cube rule: per-slot lengths are monotone in budget, so the score can
// never fall below v4's on any set.
const NODES_BASE = 3_500_000;
const NODES_BOOST = 5_300_000;
const MAX_LENGTH = 22;

// One rotation per choice of which original face sits on top.
const AXES = axisRotations();

function solveCube(cube) {
  const inv = invertCube(cube);
  let best = null;
  let slot = 0;
  for (const M of AXES) {
    for (const [c, isInv] of [
      [cube, false],
      [inv, true],
    ]) {
      const rotated = Cube.fromFacelets(rotateFacelets(c.facelets(), M));
      const nodes = slot < 4 ? NODES_BOOST : NODES_BASE;
      slot++;
      const res = solve(rotated, { maxLength: MAX_LENGTH, nodes });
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
