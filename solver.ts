// solver.ts — a Rubik's Cube solver built from scratch for this entry.
//
// Method: Herbert Kociemba's two-phase algorithm. Phase 1 drives the cube into
// the subgroup where every edge and corner is oriented and the middle-slice
// edges sit in the middle slice; phase 2 finishes inside that subgroup with
// only quarter turns of U/D and half turns of the other faces. The search is
// iterative deepening over the phase-1 depth, and for every phase-1 route it
// takes the shortest phase-2 completion; it keeps the shortest total it finds
// until a fixed node budget is spent, so it answers the same way every run
// (it counts nodes, never the clock).
//
// Coordinates (all computed from the cubie state, never from a clock):
//   twist  0..2186   corner orientations, base 3 over the first 7 corners
//   flip   0..2047   edge orientations, base 2 over the first 11 edges
//   frtobr 0..11879  which 4 of the 12 edge slots hold the middle-slice edges
//                    (combination, 495 values) times their order (24 values)
//   urftodlf 0..20159  order of the first six corners among their slots
//   urtodf   0..20159  order of the first six edges among their slots
// Pruning tables are breadth-first distances built once at startup; the
// phase-1 heuristic is the max of the (slice, twist) and (slice, flip)
// distances, and the phase-2 heuristic the max of the two
// (slice-order, corner/edge-order, parity) distances.

export const FACES = 'URFDLB';

/** Move number m: face m/3, power m%3 (0 quarter, 1 half, 2 counter-quarter). */
export const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** The 18 move numbers, in face order U R F D L B. */
export const ALL_MOVES: readonly number[] = Array.from({ length: 18 }, (_, m) => m);

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
export const MOVES2: readonly number[] = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
export const inMoves2 = (m: number): boolean => IN_MOVES2[m] === 1;

// ---------------------------------------------------------------- cube model
//
// Cubies are numbered URF=0, UFL=1, ULB=2, UBR=3, DFR=4, DLF=5, DBL=6, DRB=7
// and UR=0, UF=1, UL=2, UB=3, DR=4, DF=5, DL=6, DB=7, FR=8, FL=9, BL=10,
// BR=11. A state is four flat arrays: cp/co for the corners, ep/eo for the
// edges. A quarter turn of a face sends the cubie at slot `from` to slot
// `to`, adding the listed twist/flip on the way.

export interface CubeState {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
}

export function solvedState(): CubeState {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

/** One quarter turn of a face: [cp, co, ep, eo] as flat source-index lists. */
const QUARTER: readonly (readonly number[])[] = [
  // U: corners UBR URF UFL ULB, edges UB UR UF UL; no twist or flip.
  [3, 0, 1, 2, 4, 5, 6, 7, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  // R: corners DFR UFL ULB URF DRB DLF DBL UBR, edges FR UF UL UB BR DF DL DB DR FL BL UR.
  [4, 1, 2, 0, 7, 5, 6, 3, 2, 0, 0, 1, 1, 0, 0, 2, 8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  // F: corners UFL DLF ULB UBR URF DFR DBL DRB, edges UR FL UL UB DR FR DL DB UF DF BL BR.
  [1, 5, 2, 3, 0, 4, 6, 7, 1, 2, 0, 0, 2, 1, 0, 0, 0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  // D: corners URF UFL ULB UBR DLF DBL DRB DFR, edges UR UF UL UB DF DL DB DR FR FL BL BR; no twist or flip.
  [0, 1, 2, 3, 5, 6, 7, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  // L: corners URF ULB DBL UBR DFR UFL DLF DRB, edges UR UF BL UB DR DF FL DB FR UL DL BR.
  [0, 2, 6, 3, 4, 1, 5, 7, 0, 1, 2, 0, 0, 2, 1, 0, 0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  // B: corners URF UFL UBR DRB DFR DLF ULB DBL, edges UR UF UL BR DR DF DL BL FR FL UB DB.
  [0, 1, 3, 7, 4, 5, 2, 6, 0, 0, 1, 2, 0, 0, 2, 1, 0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

/** Scratch buffers so a quarter turn never allocates. */
const _cp = new Array<number>(8);
const _co = new Array<number>(8);
const _ep = new Array<number>(12);
const _eo = new Array<number>(12);

/** Applies one quarter turn of face f (0..5) to the state, in place. */
export function applyQuarter(s: CubeState, f: number): void {
  const q = QUARTER[f];
  for (let to = 0; to < 8; to++) {
    const from = q[to];
    _cp[to] = s.cp[from];
    _co[to] = (s.co[from] + q[8 + to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = q[16 + to];
    _ep[to] = s.ep[from];
    _eo[to] = (s.eo[from] + q[28 + to]) % 2;
  }
  for (let i = 0; i < 8; i++) {
    s.cp[i] = _cp[i];
    s.co[i] = _co[i];
  }
  for (let i = 0; i < 12; i++) {
    s.ep[i] = _ep[i];
    s.eo[i] = _eo[i];
  }
}

/** Applies move number m (face + power) to the state, in place. */
export function applyMove(s: CubeState, m: number): void {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyQuarter(s, f);
}

export function isSolved(s: CubeState): boolean {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

// ---------------------------------------------------------------- facelets
//
// The 54-letter string is Kociemba's order: faces U, R, F, D, L, B, nine
// facelets each, read row by row as the face is seen from outside with U up
// (F at the bottom of U's picture, F at the top of D's). A letter names the
// face whose centre colour the facelet has.

const at = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;

const CORNER_FACELET: readonly (readonly number[])[] = [
  [at('U', 9), at('R', 1), at('F', 3)],
  [at('U', 7), at('F', 1), at('L', 3)],
  [at('U', 1), at('L', 1), at('B', 3)],
  [at('U', 3), at('B', 1), at('R', 3)],
  [at('D', 3), at('F', 9), at('R', 7)],
  [at('D', 1), at('L', 9), at('F', 7)],
  [at('D', 7), at('B', 9), at('L', 7)],
  [at('D', 9), at('R', 9), at('B', 7)],
];
const EDGE_FACELET: readonly (readonly number[])[] = [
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
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The cube a facelet string names, or null when it names none a cube can be in. */
export function parseFacelets(s: string): CubeState | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedState();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------- combinatorics

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];

function cnk(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) s = (s * (n - i)) / (i + 1);
  return s;
}

function rotateLeft(a: number[], l: number, r: number): void {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
}

function rotateRight(a: number[], l: number, r: number): void {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
}

// ------------------------------------------------------- permutation coordinates
//
// A permutation coordinate watches a subset of the cubies (the k cubies whose
// numbers fall in [start, end]) and names, for the current cube, both where
// they sit and in what order. The "where" part is a colex rank: for the
// members in ascending position order, sum C(position, member number). The
// "order" part is a factorial ranking built by rotating the member list into
// place from the back. `fromEnd` makes the positions count from the far end
// (used for the E-slice edges, where the slice is what matters and the
// position from the end is the natural index).

class PermCoord {
  readonly k: number;
  readonly n: number;
  readonly size: number;
  readonly isCorner: boolean;
  readonly start: number;
  readonly end: number;
  readonly fromEnd: boolean;

  constructor(isCorner: boolean, start: number, end: number, fromEnd = false) {
    this.isCorner = isCorner;
    this.start = start;
    this.end = end;
    this.fromEnd = fromEnd;
    this.k = end - start + 1;
    this.n = isCorner ? 8 : 12;
    this.size = cnk(this.n, this.k) * FACT[this.k];
  }

  encode(s: CubeState): number {
    const perm = this.isCorner ? s.cp : s.ep;
    const our = new Array<number>(this.k);
    let a = 0;
    let x = 0;
    if (!this.fromEnd) {
      for (let j = 0; j < this.n; j++) {
        const v = perm[j];
        if (v >= this.start && v <= this.end) {
          a += cnk(j, x + 1);
          our[x] = v;
          x++;
        }
      }
    } else {
      for (let j = this.n - 1; j >= 0; j--) {
        const v = perm[j];
        if (v >= this.start && v <= this.end) {
          a += cnk(this.n - 1 - j, x + 1);
          our[this.k - 1 - x] = v;
          x++;
        }
      }
    }
    let b = 0;
    for (let j = this.k - 1; j >= 0; j--) {
      let r = 0;
      while (our[j] !== this.start + j) {
        rotateLeft(our, 0, j);
        r++;
      }
      b = b * (j + 1) + r;
    }
    return a * FACT[this.k] + b;
  }

  decode(idx: number, s: CubeState): void {
    const perm = this.isCorner ? s.cp : s.ep;
    for (let j = 0; j < this.n; j++) perm[j] = -1;
    for (let j = 0; j < 8; j++) s.co[j] = 0;
    for (let j = 0; j < 12; j++) s.eo[j] = 0;
    let a = (idx / FACT[this.k]) | 0;
    let b = idx % FACT[this.k];
    const our = new Array<number>(this.k);
    for (let j = 0; j < this.k; j++) our[j] = this.start + j;
    for (let j = 1; j < this.k; j++) {
      let r = b % (j + 1);
      b = (b / (j + 1)) | 0;
      while (r-- > 0) rotateRight(our, 0, j);
    }
    let x = this.k - 1;
    if (!this.fromEnd) {
      for (let j = this.n - 1; j >= 0; j--) {
        const c = cnk(j, x + 1);
        if (a - c >= 0) {
          perm[j] = our[x];
          a -= c;
          x--;
        }
      }
    } else {
      for (let j = 0; j < this.n; j++) {
        const c = cnk(this.n - 1 - j, x + 1);
        if (a - c >= 0) {
          perm[j] = our[this.k - 1 - x];
          a -= c;
          x--;
        }
      }
    }
  }
}

// ------------------------------------------------------------ orientation coordinates

function twistEncode(co: number[]): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}

function twistDecode(idx: number, co: number[]): void {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = idx % 3;
    parity += co[i];
    idx = (idx / 3) | 0;
  }
  co[7] = (3 - (parity % 3)) % 3;
}

function flipEncode(eo: number[]): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}

function flipDecode(idx: number, eo: number[]): void {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = idx % 2;
    parity += eo[i];
    idx = (idx / 2) | 0;
  }
  eo[11] = (2 - (parity % 2)) % 2;
}

/** 0 for an even corner permutation, 1 for an odd one. */
function cornerParity(cp: number[]): number {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
}

// ------------------------------------------------------- coordinate definitions

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRTOBR = 11880;
const N_SLICE = 495;
const N_URFTODLF = 20160;
const N_URTODF = 20160;

const FRTOBR = new PermCoord(false, 8, 11, true);
const URFTODLF = new PermCoord(true, 0, 5);
const URTODF = new PermCoord(false, 0, 5);

interface CoordDef {
  size: number;
  encode: (s: CubeState) => number;
  decode: (idx: number, s: CubeState) => void;
}

const TWIST_DEF: CoordDef = {
  size: N_TWIST,
  encode: (s) => twistEncode(s.co),
  decode: (idx, s) => twistDecode(idx, s.co),
};
const FLIP_DEF: CoordDef = {
  size: N_FLIP,
  encode: (s) => flipEncode(s.eo),
  decode: (idx, s) => flipDecode(idx, s.eo),
};
const FRTOBR_DEF: CoordDef = {
  size: N_FRTOBR,
  encode: (s) => FRTOBR.encode(s),
  decode: (idx, s) => FRTOBR.decode(idx, s),
};
const URFTODLF_DEF: CoordDef = {
  size: N_URFTODLF,
  encode: (s) => URFTODLF.encode(s),
  decode: (idx, s) => URFTODLF.decode(idx, s),
};
const URTODF_DEF: CoordDef = {
  size: N_URTODF,
  encode: (s) => URTODF.encode(s),
  decode: (idx, s) => URTODF.decode(idx, s),
};

// ---------------------------------------------------------------- move tables
//
// moveTable[coord * 18 + move] is the coordinate after that move. Built by
// decoding every coordinate value into a cube, turning each face, and
// reading the coordinate back. The fourth quarter turn of a face restores
// the cube it started from, so one pass per face covers all three powers.

function buildMoveTable(def: CoordDef): Int32Array {
  const t = new Int32Array(def.size * 18);
  for (let i = 0; i < def.size; i++) {
    const s = solvedState();
    def.decode(i, s);
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) {
        applyQuarter(s, f);
        t[i * 18 + f * 3 + p] = def.encode(s);
      }
      applyQuarter(s, f);
    }
  }
  return t;
}

// ---------------------------------------------------------------- pruning tables
//
// A breadth-first distance table over a coordinate (or a pair of them):
// table[i] is the fewest moves from the solved value to i, and therefore a
// lower bound on the moves still needed from any state with that coordinate.

function bfs(size: number, moves: readonly number[], next: (cur: number, m: number) => number): Uint8Array {
  const dist = new Uint8Array(size).fill(255);
  dist[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur];
    for (const m of moves) {
      const nxt = next(cur, m);
      if (dist[nxt] === 255) {
        dist[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  if (tail !== size) throw new Error(`pruning table incomplete: ${tail}/${size} reached`);
  return dist;
}

export interface Tables {
  twistMove: Int32Array;
  flipMove: Int32Array;
  frtobrMove: Int32Array;
  urftodlfMove: Int32Array;
  urtodfMove: Int32Array;
  sliceMove: Int32Array;
  sliceTwist: Uint8Array;
  sliceFlip: Uint8Array;
  sliceUrfParity: Uint8Array;
  sliceUrParity: Uint8Array;
}

let tables: Tables | null = null;

/** Builds every move table and pruning table once; later calls reuse them. */
export function initTables(): Tables {
  if (tables) return tables;
  const twistMove = buildMoveTable(TWIST_DEF);
  const flipMove = buildMoveTable(FLIP_DEF);
  const frtobrMove = buildMoveTable(FRTOBR_DEF);
  const urftodlfMove = buildMoveTable(URFTODLF_DEF);
  const urtodfMove = buildMoveTable(URTODF_DEF);

  // The E-slice combination alone: take the slice part of the frtobr table.
  const sliceMove = new Int32Array(N_SLICE * 18);
  for (let sl = 0; sl < N_SLICE; sl++) {
    for (let m = 0; m < 18; m++) sliceMove[sl * 18 + m] = (frtobrMove[sl * 24 * 18 + m] / 24) | 0;
  }

  const sliceTwist = bfs(N_SLICE * N_TWIST, ALL_MOVES, (cur, m) => {
    const tw = (cur / N_SLICE) | 0;
    const sl = cur % N_SLICE;
    return twistMove[tw * 18 + m] * N_SLICE + sliceMove[sl * 18 + m];
  });
  const sliceFlip = bfs(N_SLICE * N_FLIP, ALL_MOVES, (cur, m) => {
    const fl = (cur / N_SLICE) | 0;
    const sl = cur % N_SLICE;
    return flipMove[fl * 18 + m] * N_SLICE + sliceMove[sl * 18 + m];
  });

  // Phase-2 tables index (order * 24 + slice-perm) * 2 + parity.
  const phase2Next =
    (move: Int32Array) =>
    (cur: number, m: number): number => {
      const parity = cur % 2;
      const rest = (cur / 2) | 0;
      const sperm = rest % 24;
      const ord = (rest / 24) | 0;
      const ord2 = move[ord * 18 + m];
      const sperm2 = frtobrMove[sperm * 18 + m] % 24;
      const parity2 = parity ^ (m % 3 !== 1 ? 1 : 0);
      return (ord2 * 24 + sperm2) * 2 + parity2;
    };
  const sliceUrfParity = bfs(24 * N_URFTODLF * 2, MOVES2, phase2Next(urftodlfMove));
  const sliceUrParity = bfs(24 * N_URTODF * 2, MOVES2, phase2Next(urtodfMove));

  tables = {
    twistMove,
    flipMove,
    frtobrMove,
    urftodlfMove,
    urtodfMove,
    sliceMove,
    sliceTwist,
    sliceFlip,
    sliceUrfParity,
    sliceUrParity,
  };
  return tables;
}

// ---------------------------------------------------------------- move ordering
//
// After a face, the same face may not follow, and an opposite face may only
// come in the order U D, R L, F B (never D U, L R, B F). Index 6 is "no
// previous move", which allows everything.

function allowedMoves(lastFace: number, phase2: boolean): number[] {
  const pool = phase2 ? MOVES2 : ALL_MOVES;
  if (lastFace === 6) return [...pool];
  const out: number[] = [];
  for (const m of pool) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 3 && f === lastFace - 3) continue;
    out.push(m);
  }
  return out;
}

const NEXT1 = Array.from({ length: 7 }, (_, lf) => allowedMoves(lf, false));
const NEXT2 = Array.from({ length: 7 }, (_, lf) => allowedMoves(lf, true));

// ---------------------------------------------------------------- the search

export interface SolveResult {
  moves: number[] | null;
  nodes: number;
}

export class TwoPhase {
  private t: Tables;

  constructor() {
    this.t = initTables();
  }

  /**
   * Solves `start` with iterative deepening over the phase-1 depth. The
   * search keeps the shortest solution it finds and stops when it has spent
   * `nodeBudget` nodes; a null result means the budget ran out first. The
   * returned length is never more than `maxLen`. Deterministic: the budget
   * counts nodes, never the clock.
   */
  solve(start: CubeState, nodeBudget: number, maxLen = 22): SolveResult {
    const t = this.t;
    const flip0 = flipEncode(start.eo);
    const twist0 = twistEncode(start.co);
    const fr0 = FRTOBR.encode(start);
    const slice0 = (fr0 / 24) | 0;

    const dist1 = (flip: number, twist: number, slice: number): number =>
      Math.max(t.sliceFlip[flip * N_SLICE + slice], t.sliceTwist[twist * N_SLICE + slice]);
    const dist2 = (urd: number, urf: number, sperm: number, parity: number): number =>
      Math.max(
        t.sliceUrParity[(urd * 24 + sperm) * 2 + parity],
        t.sliceUrfParity[(urf * 24 + sperm) * 2 + parity],
      );

    const path = new Int8Array(64);
    let best: number[] | null = null;
    let bestLen = maxLen + 1;
    let spent = 0;
    let stop = false;

    const phase2 = (depth: number, togo: number, urd: number, urf: number, sperm: number, parity: number, lastFace: number): boolean => {
      if (++spent > nodeBudget) {
        stop = true;
        return false;
      }
      if (togo === 0) return dist2(urd, urf, sperm, parity) === 0;
      if (dist2(urd, urf, sperm, parity) > togo) return false;
      for (const m of NEXT2[lastFace]) {
        path[depth] = m;
        if (
          phase2(
            depth + 1,
            togo - 1,
            t.urtodfMove[urd * 18 + m],
            t.urftodlfMove[urf * 18 + m],
            t.frtobrMove[sperm * 18 + m] % 24,
            parity ^ (m % 3 !== 1 ? 1 : 0),
            (m / 3) | 0,
          )
        )
          return true;
        if (stop) return false;
      }
      return false;
    };

    const startPhase2 = (d1: number): void => {
      const s: CubeState = {
        cp: [...start.cp],
        co: [...start.co],
        ep: [...start.ep],
        eo: [...start.eo],
      };
      for (let i = 0; i < d1; i++) applyMove(s, path[i]);
      const urd = URTODF.encode(s);
      const urf = URFTODLF.encode(s);
      const sperm = FRTOBR.encode(s) % 24;
      const parity = cornerParity(s.cp);
      const lastFace = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
      const d2min = dist2(urd, urf, sperm, parity);
      for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
        if (phase2(d1, d2, urd, urf, sperm, parity, lastFace)) {
          best = Array.from(path.subarray(0, d1 + d2));
          bestLen = d1 + d2;
          return;
        }
        if (stop) return;
      }
    };

    const phase1 = (depth: number, togo: number, flip: number, twist: number, slice: number, lastFace: number): void => {
      if (++spent > nodeBudget) {
        stop = true;
        return;
      }
      if (togo === 0) {
        if (dist1(flip, twist, slice) === 0 && (depth === 0 || !inMoves2(path[depth - 1]))) startPhase2(depth);
        return;
      }
      if (dist1(flip, twist, slice) > togo) return;
      for (const m of NEXT1[lastFace]) {
        path[depth] = m;
        phase1(depth + 1, togo - 1, t.flipMove[flip * 18 + m], t.twistMove[twist * 18 + m], t.sliceMove[slice * 18 + m], (m / 3) | 0);
        if (stop) return;
      }
    };

    for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
    return { moves: best, nodes: Math.min(spent, nodeBudget) };
  }
}

/** Parses a 54-letter facelet string and solves it, or null when unsolvable in budget. */
export function solveCube(facelets: string, nodeBudget: number): number[] | null {
  const s = parseFacelets(facelets);
  if (s === null) return null;
  return new TwoPhase().solve(s, nodeBudget).moves;
}

// Test-only exports: the coordinate definitions, so the entry's own test
// script can round-trip every coordinate value through encode/decode and
// check the move tables against the cube model. The solver never uses these.
export const TEST_COORDS = {
  twist: TWIST_DEF,
  flip: FLIP_DEF,
  frtobr: FRTOBR_DEF,
  urftodlf: URFTODLF_DEF,
  urtodf: URTODF_DEF,
};
