// Whole-cube rotations and the inverse cube, written for this entry.
//
// A facelet is a sticker at a 3D point on the cube's surface, on a face with
// an outward normal. A rotation M moves the sticker at point p to M.p and
// repaints its colour: a sticker of the colour of face f takes the colour of
// the face whose normal is M times f's normal. The result is the same
// physical cube seen from a rotated reference frame, so a solution of the
// rotated cube maps back to a solution of the original one (a move of face
// f' on the rotated cube is a move of the face M^-1 sends f' to, same power).
//
// Rotations are generated from quarter turns about the x and y axes, which
// generate the cube's 24-element rotation group.

import { Cube, FACES } from './cube.mjs';

// Outward normals, row directions (increasing row, downward in the face's
// picture) and column directions (increasing column), per face U R F D L B.
const DIR = [
  [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1],
];
const ROWDIR = [
  [0, 0, 1], [0, -1, 0], [0, -1, 0], [0, 0, -1], [0, -1, 0], [0, -1, 0],
];
const COLDIR = [
  [1, 0, 0], [0, 0, -1], [1, 0, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0],
];

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const key3 = (v) => v[0] + ',' + v[1] + ',' + v[2];
const faceOfNormal = (d) => DIR.findIndex((v) => v[0] === d[0] && v[1] === d[1] && v[2] === d[2]);

// A rotation is a flat 3x3 matrix, row-major. matVec applies it to a vector;
// compose(A, B) is the rotation "B then A".
const matVec = (M, v) => [
  M[0] * v[0] + M[1] * v[1] + M[2] * v[2],
  M[3] * v[0] + M[4] * v[1] + M[5] * v[2],
  M[6] * v[0] + M[7] * v[1] + M[8] * v[2],
];
const compose = (A, B) => {
  const C = new Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
    }
  }
  return C;
};
const transpose = (M) => [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]];
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
// Quarter turn about +x (y -> z, z -> -y) and about +y (z -> x, x -> -z).
const ROT_X = [1, 0, 0, 0, 0, -1, 0, 1, 0];
const ROT_Y = [0, 0, 1, 0, 1, 0, -1, 0, 0];

/** All 24 rotation matrices, in a fixed deterministic order. */
export function allRotations() {
  const mkey = (M) => M.join(',');
  const seen = new Map();
  const out = [];
  const queue = [IDENTITY];
  seen.set(mkey(IDENTITY), true);
  while (queue.length > 0) {
    const M = queue.shift();
    out.push(M);
    for (const G of [ROT_X, ROT_Y]) {
      const N = compose(G, M);
      const k = mkey(N);
      if (!seen.has(k)) {
        seen.set(k, true);
        queue.push(N);
      }
    }
  }
  return out;
}

// Each facelet's 3D point and normal, and a lookup from (point, normal) to
// the facelet index at that sticker.
const STICKER = (() => {
  const pos = new Array(54);
  const nrm = new Array(54);
  const lookup = new Map();
  for (let f = 0; f < 6; f++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const i = f * 9 + r * 3 + c;
        const p = add(add(DIR[f], scale(ROWDIR[f], r - 1)), scale(COLDIR[f], c - 1));
        pos[i] = p;
        nrm[i] = DIR[f];
        lookup.set(key3(p) + '|' + key3(DIR[f]), i);
      }
    }
  }
  return { pos, nrm, lookup };
})();

// The rotated facelet string: stickers move with M, colours renamed with M.
export function rotateFacelets(str, M) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) {
    const j = STICKER.lookup.get(key3(matVec(M, STICKER.pos[i])) + '|' + key3(matVec(M, STICKER.nrm[i])));
    out[j] = FACES[faceOfNormal(matVec(M, DIR[FACES.indexOf(str[i])]))];
  }
  return out.join('');
}

// A move number on the rotated cube, mapped back to the original cube.
export function mapMoveBack(m, M) {
  const Mi = transpose(M);
  const face = (m / 3) | 0;
  const orig = faceOfNormal(matVec(Mi, DIR[face]));
  return orig * 3 + (m % 3);
}

// One rotation per choice of which original face sits on top: the first
// rotation (in generation order) sending that face's normal to U's.
export function axisRotations() {
  const rots = allRotations();
  const out = [];
  for (const target of [0, 1, 2]) {
    // target is a face index (U, R, F): find M with M * DIR[target] == DIR[0].
    out.push(rots.find((M) => faceOfNormal(matVec(M, DIR[target])) === 0));
  }
  return out;
}

// Two rotations per axis: each axis rotation and the same rotation followed
// by a quarter turn about the U/D axis. The second keeps the same face on
// top but permutes R, F, L, B, so the search tries its moves in a different
// order and can find a different-length solution within a node budget.
export function axisRotationsWide() {
  const out = [];
  for (const M of axisRotations()) {
    out.push(M);
    out.push(compose(ROT_Y, M));
  }
  return out;
}

// The inverse cube: the state that undoes this one. cp inverts as a
// permutation, orientations negate (corners mod 3, edges mod 2, and edge
// orientation is its own negation).
export function invertCube(c) {
  const n = new Cube();
  for (let i = 0; i < 8; i++) {
    n.cp[c.cp[i]] = i;
    n.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    n.ep[c.ep[i]] = i;
    n.eo[c.ep[i]] = c.eo[i];
  }
  return n;
}

// Invert a move list: reverse the order, invert each move (a quarter turn
// becomes a counter-quarter and vice versa, a half turn stays).
export function invertMoves(moves) {
  return moves
    .slice()
    .reverse()
    .map((m) => ((m / 3) | 0) * 3 + (m % 3 === 1 ? 1 : m % 3 === 0 ? 2 : 0));
}
