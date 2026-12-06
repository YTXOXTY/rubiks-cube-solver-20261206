// Herbert Kociemba's two-phase algorithm, implemented here from the
// algorithm's published description (coordinates, move tables, pruning
// tables, iterative-deepening search). Phase 1 drives the cube into the
// subgroup H = <U, D, R2, F2, L2, B2> (corners and edges oriented, the four
// middle-slice edges in the slice); phase 2 finishes inside H. The search
// is deterministic: it counts nodes, never the clock.
//
// Round-2 change (2026-12-06): phase 1 now uses a third pruning table,
// (twist, flip) joint orientation distance to H, on top of sliceFlip and
// sliceTwist. It is worth ~2-2.5x the node budget (same lengths at 4M nodes
// as v1 at 10M). A (slice, corner4) table was tried and rejected: H puts no
// constraint on corner positions, so that table's distance-to-a-point
// overestimates d1 (inadmissible) and its set-distance form is dominated by
// the slice tables. Pruning-table BFS builders are specialized
// (buildPrune2/3) so the extra table costs no wall time at startup.
//
// Round-3 change (2026-12-06): fused child pruning in phase1/phase2 —
// the parent computes each child's coordinates and pruning distance and
// counts pruned children (and depth-d1 leaves) without a recursive call,
// passing the surviving child's distance down. Node counts, visit order
// and therefore solutions are identical to the unfused version; the search
// runs ~34% faster (12.2 s -> 8.1 s on the practice set), which brings the
// 3.5M-node configuration inside the 12 s wall budget. The three phase-1
// bounds are also checked one at a time, twist bound first, so a child is
// usually pruned after a single table read: ~84% of pruned children never
// touch the 4.5 MB (twist, flip) table, and most never read the second
// slice bound either. That short-circuit order is worth a further ~7-9%.
//
//   initTables()                                   builds every table once
//   solve(cube, {maxLength, nodes, first})         {moves, nodes}: shortest
//          solution found within maxLength moves and `nodes` search nodes;
//          with `first`, stops at the first solution found

import { Cube, FACE_TURNS } from './cube.mjs';

// ------------------------------------------------------------------ helpers

const binom = (n, k) => {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i > n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const fact = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};

// Precomputed binomial / factorial tables (n <= 12) and scratch arrays so
// the permutation codec allocates nothing while building move tables.
const BINOM_T = new Int16Array(13 * 13);
for (let n = 0; n <= 12; n++) {
  let c = 1;
  for (let k = 0; k <= n; k++) {
    BINOM_T[n * 13 + k] = c;
    c = (c * (n - k)) / (k + 1);
  }
}
const FACT_T = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
const _seq = new Array(12);
const _rem = new Array(12);

// Apply one quarter turn of `face` to the four raw arrays, in place, using
// module-level scratch so table building allocates nothing.
const _cp = new Array(8);
const _co = new Array(8);
const _ep = new Array(12);
const _eo = new Array(12);
function turnRaw(cp, co, ep, eo, face) {
  const t = FACE_TURNS[face];
  for (let p = 0; p < 8; p++) {
    _cp[p] = cp[t.cp[p]];
    _co[p] = (co[t.cp[p]] + t.co[p]) % 3;
  }
  for (let p = 0; p < 12; p++) {
    _ep[p] = ep[t.ep[p]];
    _eo[p] = (eo[t.ep[p]] + t.eo[p]) % 2;
  }
  for (let p = 0; p < 8; p++) {
    cp[p] = _cp[p];
    co[p] = _co[p];
  }
  for (let p = 0; p < 12; p++) {
    ep[p] = _ep[p];
    eo[p] = _eo[p];
  }
}

// ---------------------------------------------------------------- coordinates
//
// A coordinate is a number that names one aspect of a cube state, with a
// get (state -> number) and a set (number -> state, other aspects left at
// their solved values, untracked cubies parked at -1).
//
//   twist     corner orientations, 0..2186 (base 3 of the first 7 corners)
//   flip      edge orientations,   0..2047 (base 2 of the first 11 edges)
//   slicePerm permutation of the 4 slice edges FR FL BL BR, 0..11879:
//             495 ways to choose their positions x 24 orders. Its quotient
//             by 24 is the "slice" (which positions hold slice edges); the
//             remainder is their order inside the slice. Positions are
//             counted from the far end, so the quotient is 0 exactly when
//             the slice edges sit in the slice positions (the phase-2 case).
//   corner6   permutation of corners URF..DLF, 0..20159
//   edge6     permutation of edges UR..DF,    0..20159
//   edge3a    permutation of edges UR UF UL,   0..1319
//   edge3b    permutation of edges UB DR DF,   0..1319
//
// The permutation coordinates share one codec: an index packs a combination
// part (which positions hold the tracked cubies, combinatorial number
// system) times (k+1)! plus a permutation part (the order of the tracked
// cubies among those positions, Lehmer code / factorial number system).

function permGet(arr, lo, hi, fromEnd) {
  const n = arr.length;
  const m = hi - lo; // tracked cubies: lo..hi, count m+1
  const seq = _seq;
  let a = 0;
  let x = 0;
  if (!fromEnd) {
    for (let j = 0; j < n; j++) {
      if (arr[j] >= lo && arr[j] <= hi) {
        a += BINOM_T[j * 13 + x + 1];
        seq[x] = arr[j];
        x++;
      }
    }
  } else {
    for (let j = n - 1; j >= 0; j--) {
      if (arr[j] >= lo && arr[j] <= hi) {
        a += BINOM_T[(n - 1 - j) * 13 + x + 1];
        seq[x] = arr[j];
        x++;
      }
    }
    // reverse only the filled prefix
    for (let l = 0, r = x - 1; l < r; l++, r--) {
      const t = seq[l]; seq[l] = seq[r]; seq[r] = t;
    }
  }
  // Lehmer code of seq against lo..hi.
  let b = 0;
  for (let j = 0; j <= m; j++) {
    let c = 0;
    for (let t = j + 1; t <= m; t++) if (seq[t] < seq[j]) c++;
    b += c * FACT_T[m - j];
  }
  return a * FACT_T[m + 1] + b;
}

function permSet(arr, lo, hi, fromEnd, index) {
  const n = arr.length;
  const m = hi - lo;
  const maxB = FACT_T[m + 1];
  let a = (index / maxB) | 0;
  let b = index % maxB;
  // Decode the Lehmer code into the tracked cubies in position order.
  const remaining = _rem;
  for (let v = lo; v <= hi; v++) remaining[v - lo] = v;
  let nRem = m + 1;
  const seq = _seq;
  for (let j = 0; j <= m; j++) {
    const f = FACT_T[m - j];
    const d = (b / f) | 0;
    b %= f;
    seq[j] = remaining[d];
    for (let t = d; t < nRem - 1; t++) remaining[t] = remaining[t + 1];
    nRem--;
  }
  for (let j = 0; j < n; j++) arr[j] = -1;
  if (!fromEnd) {
    // Positions pos_0 < ... < pos_m with sum_t C(pos_t, t+1) = a; scan down.
    let x = m;
    for (let j = n - 1; j >= 0; j--) {
      const c = BINOM_T[j * 13 + x + 1];
      if (a >= c) {
        arr[j] = seq[x];
        a -= c;
        x--;
        if (x < 0) break;
      }
    }
  } else {
    // Same sum with positions counted from the far end; scan up.
    let x = m;
    for (let j = 0; j < n; j++) {
      const c = BINOM_T[(n - 1 - j) * 13 + x + 1];
      if (a >= c) {
        arr[j] = seq[m - x];
        a -= c;
        x--;
        if (x < 0) break;
      }
    }
  }
  return arr;
}

const twistGet = (c) => {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + c.co[i];
  return v;
};
const twistSet = (c, v) => {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    c.co[i] = v % 3;
    parity += c.co[i];
    v = (v / 3) | 0;
  }
  c.co[7] = (3 - (parity % 3)) % 3;
  return c;
};
const flipGet = (c) => {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i];
  return v;
};
const flipSet = (c, v) => {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    c.eo[i] = v % 2;
    parity += c.eo[i];
    v = (v / 2) | 0;
  }
  c.eo[11] = (2 - (parity % 2)) % 2;
  return c;
};

// Each coordinate: {size, get(cube), set(cube, index)}.
const COORDS = {
  twist: { size: 2187, get: twistGet, set: twistSet },
  flip: { size: 2048, get: flipGet, set: flipSet },
  slicePerm: {
    size: 11880,
    get: (c) => permGet(c.ep, 8, 11, true),
    set: (c, v) => permSet(c.ep, 8, 11, true, v),
  },
  corner6: {
    size: 20160,
    get: (c) => permGet(c.cp, 0, 5, false),
    set: (c, v) => permSet(c.cp, 0, 5, false, v),
  },
  edge6: {
    size: 20160,
    get: (c) => permGet(c.ep, 0, 5, false),
    set: (c, v) => permSet(c.ep, 0, 5, false, v),
  },
  edge3a: {
    size: 1320,
    get: (c) => permGet(c.ep, 0, 2, false),
    set: (c, v) => permSet(c.ep, 0, 2, false, v),
  },
  edge3b: {
    size: 1320,
    get: (c) => permGet(c.ep, 3, 5, false),
    set: (c, v) => permSet(c.ep, 3, 5, false, v),
  },
};

const cornerParity = (c) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------------- tables

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495; // ways to choose 4 positions out of 12
const N_SLICE2 = 24; // orders of 4 slice edges inside the slice
const N_C6 = 20160;
const N_E6 = 20160;

// Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// The opposite face of each face (U<->D, R<->L, F<->B).
const OPP = [3, 4, 5, 0, 1, 2];
// Faces allowed after a move of face `last`: any face but the same one, and
// an opposite face only when it comes after its partner (U then D, R then
// L, F then B) so commuting opposite turns are never tried both ways round.
// `last` 6 means "no previous move".
function allowedFaces(last) {
  const out = [];
  for (let g = 0; g < 6; g++) {
    if (last !== 6 && (g === last || (g === OPP[last] && last > g))) continue;
    out.push(g);
  }
  return out;
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (const f of allowedFaces(last)) for (let p = 0; p < 3; p++) out.push(f * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (const f of allowedFaces(last)) {
    for (const p of f === 0 || f === 3 ? [0, 1, 2] : [1]) out.push(f * 3 + p);
  }
  return Int8Array.from(out);
});
// A quarter turn flips corner parity; a half turn leaves it. parity' =
// parity ^ (power == 1 ? 0 : 1), tabulated per move and incoming parity.
const PARITY_AFTER = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
// Flattened: PARITY_FLAT[p*18+m].
const PARITY_FLAT = new Uint8Array(36);
for (let p = 0; p < 2; p++) for (let m = 0; m < 18; m++) PARITY_FLAT[p * 18 + m] = PARITY_AFTER[p][m];

const T = {};
// 4-bit packing for pruning tables (all values are 0..14, verified): halves
// table bytes, improving cache residency. nib(t, i) reads entry i.
function pack4(u8) {
  const out = new Uint8Array((u8.length + 1) >> 1);
  for (let i = 0; i < u8.length; i++) out[i >> 1] |= u8[i] << ((i & 1) << 2);
  return out;
}
const nib = (t, i) => (t[i >> 1] >> ((i & 1) << 2)) & 15;


// Move table for one coordinate: table[i*18 + m] = coordinate after move m.
// Two passes: first compute only the quarter turns (one turnRaw + get per
// face), then derive the half and counter-quarter turns by table lookup
// (applying a quarter turn twice / three times). Identical values to the
// direct method, about half the turnRaw/get work. Exception: edge6, whose
// coordinate range (20160) is only the in-H subset of the full 665280 -
// a quarter turn of a non-H face leaves that subset, so composition through
// the table is invalid there and edge6 is built directly (its out-of-H
// entries are never read: phase 2 and its prune BFS stay inside H).
function buildMoveTable(name) {
  const coord = COORDS[name];
  const table = new Uint16Array(coord.size * 18);
  const cube = new Cube();
  const reset = () => {
    for (let k = 0; k < 8; k++) { cube.cp[k] = k; cube.co[k] = 0; }
    for (let k = 0; k < 12; k++) { cube.ep[k] = k; cube.eo[k] = 0; }
  };
  if (name === 'edge6') {
    // Only MOVES2 entries are ever read (phase 2 and its prune BFS); build
    // just those: U/D all powers, R/F/L/B half turns only.
    const need = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
    for (let i = 0; i < coord.size; i++) {
      for (const mm of need) {
        reset();
        coord.set(cube, i);
        const f = (mm / 3) | 0;
        const times = (mm % 3) + 1;
        for (let k = 0; k < times; k++) turnRaw(cube.cp, cube.co, cube.ep, cube.eo, f);
        table[i * 18 + mm] = coord.get(cube);
      }
    }
    return table;
  }
  for (let i = 0; i < coord.size; i++) {
    for (let f = 0; f < 6; f++) {
      reset();
      coord.set(cube, i);
      turnRaw(cube.cp, cube.co, cube.ep, cube.eo, f);
      table[i * 18 + f * 3] = coord.get(cube);
    }
  }
  for (let i = 0; i < coord.size; i++) {
    for (let f = 0; f < 6; f++) {
      const q = table[i * 18 + f * 3];
      const h = table[q * 18 + f * 3];
      table[i * 18 + f * 3 + 1] = h;
      table[i * 18 + f * 3 + 2] = table[h * 18 + f * 3];
    }
  }
  return table;
}

// Fast two-coordinate BFS: index i = a*NB + b, moves act as
// a' = Am[a*18+m], b' = Bm[b*18+m]. Same result as buildPrune, but the
// per-state division happens once, not once per transition.
function buildPrune2(NA, NB, Am, Bm) {
  const size = NA * NB;
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    const a = (i / NB) | 0;
    const b = i % NB;
    const ab = a * 18;
    const bb = b * 18;
    for (let m = 0; m < 18; m++) {
      const j = Am[ab + m] * NB + Bm[bb + m];
      if (table[j] === 255) {
        table[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

// Fast three-coordinate BFS: index i = (a*NB + b)*NC + c, moves from `moves`
// act as a' = Am[a*18+m], b' = Bm[b*18+m], c' = Cm[c*18+m].
function buildPrune3(NA, NB, NC, Am, Bm, Cm, moves) {
  const size = NA * NB * NC;
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    const c = i % NC;
    const ab = (i / NC) | 0;
    const a = (ab / NB) | 0;
    const b = ab % NB;
    const a18 = a * 18;
    const b18 = b * 18;
    const c18 = c * 18;
    for (let k = 0; k < moves.length; k++) {
      const m = moves[k];
      const j = (Am[a18 + m] * NB + Bm[b18 + m]) * NC + Cm[c18 + m];
      if (table[j] === 255) {
        table[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

/** Builds every table once. */
export function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable('twist');
  T.flip = buildMoveTable('flip');
  T.slicePerm = buildMoveTable('slicePerm');
  T.corner6 = buildMoveTable('corner6');
  T.edge6 = buildMoveTable('edge6');
  T.edge3a = buildMoveTable('edge3a');
  T.edge3b = buildMoveTable('edge3b');
  // edge6 from its two halves: edge3a names where UR UF UL sit, edge3b
  // where UB DR DF sit; together they place UR..DF. After phase 1 those six
  // edges sit in the eight non-slice positions, so each half is under 336.
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORDS.edge3a.set(a, x);
      COORDS.edge3b.set(b, y);
      let ok = true;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            ok = false;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = ok ? COORDS.edge6.get(b) : -1;
    }
  }
  // Slice-only move table: sliceMove[slice*18+m] = next slice (no /24 in
  // the phase-1 hot loop). Built before the prune tables that use it.
  T.sliceMove = new Int16Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    for (let m = 0; m < 18; m++) {
      T.sliceMove[s * 18 + m] = (T.slicePerm[s * N_SLICE2 * 18 + m] / N_SLICE2) | 0;
    }
  }
  // Phase-1 distance: twist and flip against the slice, both admissible.
  // Index i = coord*495 + slice.
  T.sliceTwist = pack4(buildPrune2(N_TWIST, N_SLICE, T.twist, T.sliceMove));
  T.sliceFlip = pack4(buildPrune2(N_FLIP, N_SLICE, T.flip, T.sliceMove));
  // Third phase-1 pruning table: (twist, flip) joint orientation distance
  // to H. H fixes every orientation, so the goal is the single point (0,0):
  // admissible, and it captures the twist-flip interaction the two slice
  // tables miss (it beats max(sliceFlip, sliceTwist) on ~29% of states, by
  // 1-2). 2187*2048 entries; built at runtime by a specialized BFS, too big
  // to ship (4.5 MB > 1 MiB cap). Same effective enumeration as ~2-2.5x the
  // node budget without it.
  {
    const size = N_TWIST * N_FLIP;
    const table = new Uint8Array(size).fill(255);
    table[0] = 0;
    const queue = new Int32Array(size);
    let head = 0;
    let tail = 0;
    queue[tail++] = 0;
    const twM = T.twist, flM = T.flip;
    while (head < tail) {
      const i = queue[head++];
      const d = table[i] + 1;
      const twist = (i / N_FLIP) | 0;
      const flip = i % N_FLIP;
      const tb = twist * 18;
      const fb = flip * 18;
      for (let m = 0; m < 18; m++) {
        const j = twM[tb + m] * N_FLIP + flM[fb + m];
        if (table[j] === 255) {
          table[j] = d;
          queue[tail++] = j;
        }
      }
    }
    T.twistFlip = pack4(table);
  }
  // Phase-2 distance: the two halves of the cube against the slice order.
  // Here the slice coordinate is the order of the slice edges (0..23); the
  // slicePerm table at value `slice` (quotient 0) gives the next order.
  // Index i = (coord*24 + sliceOrder)*2 + parity.
  T.sliceCorner6 = pack4(buildPrune3(N_C6, N_SLICE2, 2, T.corner6, T.slicePerm, PARITY_FLAT, MOVES2));
  T.sliceEdge6 = pack4(buildPrune3(N_E6, N_SLICE2, 2, T.edge6, T.slicePerm, PARITY_FLAT, MOVES2));
  T.ready = true;
}

// ------------------------------------------------------------------ the search

/**
 * The shortest solution of `cube` the search finds: phase 1 by iterative
 * deepening into the subgroup, then for each phase-1 prefix phase 2 inside
 * the moves left. With `first` it stops at its first solution; otherwise it
 * keeps going for shorter ones until `nodes` are spent. {moves, nodes};
 * moves is null when nothing fits maxLength.
 */
export function solve(cube, { maxLength = 22, nodes = Infinity, first = false } = {}) {
  initTables();
  const twistMove = T.twist, flipMove = T.flip, sliceMove = T.sliceMove,
    slicePermMove = T.slicePerm, corner6Move = T.corner6, edge6Move = T.edge6,
    edge3aMove = T.edge3a, edge3bMove = T.edge3b, sliceTwist = T.sliceTwist,
    sliceFlip = T.sliceFlip, twistFlip = T.twistFlip, sliceEdge6 = T.sliceEdge6,
    sliceCorner6 = T.sliceCorner6, mergeTab = T.merge;
  const flip0 = COORDS.flip.get(cube);
  const twist0 = COORDS.twist.get(cube);
  const slicePerm0 = COORDS.slicePerm.get(cube);
  const slice0 = (slicePerm0 / N_SLICE2) | 0;
  const parity0 = cornerParity(cube);
  const corner60 = COORDS.corner6.get(cube);
  const edge3a0 = COORDS.edge3a.get(cube);
  const edge3b0 = COORDS.edge3b.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => {
    let d = Math.max(nib(sliceFlip, N_SLICE * flip + slice), nib(sliceTwist, N_SLICE * twist + slice));
    const d3 = nib(twistFlip, twist * N_FLIP + flip);
    if (d3 > d) d = d3;
    return d;
  };
  const dist2 = (edge6, corner6, sliceOrder, parity) =>
    Math.max(
      nib(sliceEdge6, (N_SLICE2 * edge6 + sliceOrder) * 2 + parity),
      nib(sliceCorner6, (N_SLICE2 * corner6 + sliceOrder) * 2 + parity),
    );

  // Fused child pruning: the parent computes the child's dist2 (edge table
  // first; the corner table is read only when the edge table alone does not
  // prune) and counts pruned children without a call. Node counting and
  // visit order are identical to the unfused version: every child is counted
  // exactly once, in DFS order, and `stop` unwinds the same way.
  function phase2(depth, togo, edge6, corner6, sliceOrder, parity, last, d2) {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return d2 === 0;
    if (d2 > togo) return false;
    const next = NEXT2[last];
    const eb = edge6 * 18;
    const cb = corner6 * 18;
    const sb = sliceOrder * 18;
    const pb = parity * 18;
    const rem = togo - 1;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const ce = edge6Move[eb + m];
      const cs = slicePermMove[sb + m];
      const cp = PARITY_FLAT[pb + m];
      const ie = (N_SLICE2 * ce + cs) * 2 + cp;
      const de = (sliceEdge6[ie >> 1] >> ((ie & 1) << 2)) & 15;
      if (de > rem) {
        if (++spent > nodes) {
          stop = true;
          return false;
        }
        continue;
      }
      const cc = corner6Move[cb + m];
      const ic = (N_SLICE2 * cc + cs) * 2 + cp;
      const dc = (sliceCorner6[ic >> 1] >> ((ic & 1) << 2)) & 15;
      if (dc > rem) {
        if (++spent > nodes) {
          stop = true;
          return false;
        }
        continue;
      }
      const cd2 = de > dc ? de : dc;
      path[depth] = m;
      if (rem === 0) {
        if (++spent > nodes) {
          stop = true;
          return false;
        }
        if (cd2 === 0) return true;
        continue;
      }
      if (phase2(depth + 1, rem, ce, cc, cs, cp, (m / 3) | 0, cd2)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let corner6 = corner60;
    let sliceOrder = slicePerm0;
    let parity = parity0;
    let edge3a = edge3a0;
    let edge3b = edge3b0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      corner6 = corner6Move[corner6 * 18 + m];
      sliceOrder = slicePermMove[sliceOrder * 18 + m];
      parity = PARITY_AFTER[parity][m];
      edge3a = edge3aMove[edge3a * 18 + m];
      edge3b = edge3bMove[edge3b * 18 + m];
    }
    const edge6 = mergeTab[edge3a * 336 + edge3b];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(edge6, corner6, sliceOrder, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, edge6, corner6, sliceOrder, parity, last, d2min)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  // Fused child pruning: the parent computes each child's coordinates and
  // its dist1 (slice bounds first, so the 4.5 MB twistFlip table is read
  // only when the slice bounds alone do not prune: ~84% of pruned children
  // never touch it) and counts pruned children and depth-d1 leaves without
  // a call, passing the surviving child's dist1 down. Node counting and
  // visit order are identical to the unfused version.
  function phase1(depth, togo, flip, twist, slice, last, d) {
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (togo === 0) {
      // In the subgroup; start phase 2 unless the last phase-1 move already
      // belongs to phase 2 (that solution is found with it there instead).
      if (d === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) {
        startPhase2(depth);
      }
      return;
    }
    if (d > togo) return;
    const next = NEXT1[last];
    const fb = flip * 18;
    const tb = twist * 18;
    const sb = slice * 18;
    const rem = togo - 1;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const ct = twistMove[tb + m];
      const cs = sliceMove[sb + m];
      // Slice bounds short-circuit, like phase2's edge-first check: the
      // flip bound alone prunes most children, so the twist bound is read
      // only when the flip bound does not prune (and twistFlip only when
      // neither slice bound prunes). max > rem iff any one exceeds rem.
      const it = N_SLICE * ct + cs;
      const dst = (sliceTwist[it >> 1] >> ((it & 1) << 2)) & 15;
      if (dst > rem) {
        if (++spent > nodes) {
          stop = true;
          return;
        }
        continue;
      }
      const cf = flipMove[fb + m];
      const isf = N_SLICE * cf + cs;
      const dsf = (sliceFlip[isf >> 1] >> ((isf & 1) << 2)) & 15;
      if (dsf > rem) {
        if (++spent > nodes) {
          stop = true;
          return;
        }
        continue;
      }
      const ds = dsf > dst ? dsf : dst;
      const i3 = ct * N_FLIP + cf;
      const d3 = (twistFlip[i3 >> 1] >> ((i3 & 1) << 2)) & 15;
      if (d3 > rem) {
        if (++spent > nodes) {
          stop = true;
          return;
        }
        continue;
      }
      const cd = d3 > ds ? d3 : ds;
      path[depth] = m;
      if (rem === 0) {
        if (++spent > nodes) {
          stop = true;
          return;
        }
        if (cd === 0 && !IN_MOVES2[m]) startPhase2(depth + 1);
        continue;
      }
      phase1(depth + 1, rem, cf, ct, cs, (m / 3) | 0, cd);
      if (stop) return;
    }
  }

  const d0 = dist1(flip0, twist0, slice0);
  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, slice0, 6, d0);
  }
  return { moves: best, nodes: Math.min(spent, nodes) };
}
