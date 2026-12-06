// Cubie model of the 3x3x3 cube, written for this entry from the standard
// definitions (Kociemba facelet order, faces U R F D L B; corners URF UFL ULB
// UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR). A state
// holds, for each of the 8 corner positions, which corner cubie sits there and
// its twist, and likewise for the 12 edge positions. Applying a face turn
// permutes the cubies: after the turn, the cubie at a position is the one the
// turn's table names for that position. Pure: reads nothing but its arguments.
//
// Facelet string: 54 letters, faces in the order U, R, F, D, L, B, nine
// facelets each, read row by row as the face is seen from outside with U up
// for R, F, L and B. The solved cube is U*9 R*9 F*9 D*9 L*9 B*9.

export const FACES = 'URFDLB';

// The six quarter turns, in face order U R F D L B. Each entry lists, for
// every corner / edge position, the position the cubie now there came from,
// plus the orientation added at that position (corners mod 3, edges mod 2).
// Exported so the two-phase table builder can apply turns in place.
export const FACE_TURNS = [
  { // U
    cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  { // R
    cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  { // F
    cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  },
  { // D
    cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  { // L
    cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  { // B
    cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
  },
];

export class Cube {
  constructor(other) {
    if (other) {
      this.cp = other.cp.slice();
      this.co = other.co.slice();
      this.ep = other.ep.slice();
      this.eo = other.eo.slice();
    } else {
      this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
      this.co = [0, 0, 0, 0, 0, 0, 0, 0];
      this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    }
  }

  clone() {
    return new Cube(this);
  }

  // One quarter turn of face f (0..5), clockwise as seen looking at the face.
  turnFace(f) {
    const t = FACE_TURNS[f];
    const cp = new Array(8);
    const co = new Array(8);
    for (let p = 0; p < 8; p++) {
      cp[p] = this.cp[t.cp[p]];
      co[p] = (this.co[t.cp[p]] + t.co[p]) % 3;
    }
    const ep = new Array(12);
    const eo = new Array(12);
    for (let p = 0; p < 12; p++) {
      ep[p] = this.ep[t.ep[p]];
      eo[p] = (this.eo[t.ep[p]] + t.eo[p]) % 2;
    }
    this.cp = cp;
    this.co = co;
    this.ep = ep;
    this.eo = eo;
    return this;
  }

  // Move number m: face m/3, power m%3 (0 quarter, 1 half, 2 counter-quarter).
  turn(m) {
    const face = (m / 3) | 0;
    const times = (m % 3) + 1;
    for (let k = 0; k < times; k++) this.turnFace(face);
    return this;
  }

  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }

  solved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  facelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 3; n++) {
        out[CORNER_STICKERS[i][(n + this.co[i]) % 3]] = CORNER_NAMES[this.cp[i]][n];
      }
    }
    for (let i = 0; i < 12; i++) {
      for (let n = 0; n < 2; n++) {
        out[EDGE_STICKERS[i][(n + this.eo[i]) % 2]] = EDGE_NAMES[this.ep[i]][n];
      }
    }
    return out.join('');
  }

  // The cube a facelet string names, or null when no cube can be in that state.
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_STICKERS[i][ori]] !== 'U' && s[CORNER_STICKERS[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_STICKERS[i][(ori + 1) % 3]];
      const col2 = s[CORNER_STICKERS[i][(ori + 2) % 3]];
      const j = CORNER_NAMES.findIndex(
        (cc) => cc[0] === s[CORNER_STICKERS[i][ori]] && cc[1] === col1 && cc[2] === col2,
      );
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_STICKERS[i][0]];
      const b = s[EDGE_STICKERS[i][1]];
      let j = EDGE_NAMES.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_NAMES.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.facelets() !== s) return null;
    return c;
  }
}

// Facelet index of a face's n-th sticker (n 1..9): face index * 9 + n - 1.
const at = (face, n) => 9 * FACES.indexOf(face) + n - 1;
// The three stickers of each corner position, in the order of its colour name.
const CORNER_STICKERS = [
  [at('U', 9), at('R', 1), at('F', 3)],
  [at('U', 7), at('F', 1), at('L', 3)],
  [at('U', 1), at('L', 1), at('B', 3)],
  [at('U', 3), at('B', 1), at('R', 3)],
  [at('D', 3), at('F', 9), at('R', 7)],
  [at('D', 1), at('L', 9), at('F', 7)],
  [at('D', 7), at('B', 9), at('L', 7)],
  [at('D', 9), at('R', 9), at('B', 7)],
];
// The two stickers of each edge position, in the order of its colour name.
const EDGE_STICKERS = [
  [at('U', 6), at('R', 2)],
  [at('U', 8), at('F', 2)],
  [at('U', 4), at('L', 2)],
  [at('U', 2), at('B', 2)],
  [at('D', 6), at('R', 8)],
  [at('D', 2), at('F', 8)],
  [at('D', 4), at('L', 8)],
  [at('D', 8), at('B', 8)],
  [at('F', 6), at('R', 4)],
  [at('F', 4), at('L', 6)],
  [at('B', 6), at('L', 4)],
  [at('B', 4), at('R', 6)],
];
const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The name of move number m: U, U2, U', R, ... */
export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** A move string (moves separated by white space) as move numbers, or null when a token is no move. */
export function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}
