// Rubik's Cube solver — my own two-phase (Kociemba) implementation.
// Reads /input/<id>/cube.txt (54-letter Kociemba facelet strings) and writes
// /output/<id>/solution.txt for each of the 10 instances. Node 22, stdlib only,
// deterministic: the search is bounded by a fixed node budget, never by the clock.
//
// Cube model: 8 corners (permutation + orientation) and 12 edges (permutation +
// orientation). Faces U, R, F, D, L, B; a move is face*3 + power where power 0 is a
// clockwise quarter turn, 1 a half turn, 2 a counter-clockwise quarter turn.
// Applying a move m to a cube means new = old * m (the move happens after the
// current state), exactly as the task's checker defines it.

const FACES = "URFDLB";

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF,
// DL, DB, FR, FL, BL, BR.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7,
  FR = 8, FL = 9, BL = 10, BR = 11;

// The six face turns as cubie permutations and orientation changes, in the order
// U, R, F, D, L, B. For a turn, cp[to] is the corner that moves into position
// `to`, and co[to] is the orientation twist added to it (same for edges).
const BASIC_CP: number[][] = [
  [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB],
  [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR],
  [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB],
  [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR],
  [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB],
  [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL],
];
const BASIC_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP: number[][] = [
  [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR],
  [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR],
  [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR],
  [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR],
  [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR],
  [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB],
];
const BASIC_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Facelet positions (Kociemba order: faces U, R, F, D, L, B, nine facelets each,
// row by row as seen from outside with U up). CORNER_FACELET[i] lists the three
// facelets of corner i in the order of its colour name; EDGE_FACELET likewise.
const faceIdx = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET: number[][] = [
  [faceIdx("U", 9), faceIdx("R", 1), faceIdx("F", 3)],
  [faceIdx("U", 7), faceIdx("F", 1), faceIdx("L", 3)],
  [faceIdx("U", 1), faceIdx("L", 1), faceIdx("B", 3)],
  [faceIdx("U", 3), faceIdx("B", 1), faceIdx("R", 3)],
  [faceIdx("D", 3), faceIdx("F", 9), faceIdx("R", 7)],
  [faceIdx("D", 1), faceIdx("L", 9), faceIdx("F", 7)],
  [faceIdx("D", 7), faceIdx("B", 9), faceIdx("L", 7)],
  [faceIdx("D", 9), faceIdx("R", 9), faceIdx("B", 7)],
];
const EDGE_FACELET: number[][] = [
  [faceIdx("U", 6), faceIdx("R", 2)],
  [faceIdx("U", 8), faceIdx("F", 2)],
  [faceIdx("U", 4), faceIdx("L", 2)],
  [faceIdx("U", 2), faceIdx("B", 2)],
  [faceIdx("D", 6), faceIdx("R", 8)],
  [faceIdx("D", 2), faceIdx("F", 8)],
  [faceIdx("D", 4), faceIdx("L", 8)],
  [faceIdx("D", 8), faceIdx("B", 8)],
  [faceIdx("F", 6), faceIdx("R", 4)],
  [faceIdx("F", 4), faceIdx("L", 6)],
  [faceIdx("B", 6), faceIdx("L", 4)],
  [faceIdx("B", 4), faceIdx("R", 6)],
];
const CORNER_COLOR = ["URF", "UFL", "ULB", "UBR", "DFR", "DLF", "DBL", "DRB"];
const EDGE_COLOR = ["UR", "UF", "UL", "UB", "DR", "DF", "DL", "DB", "FR", "FL", "BL", "BR"];

type CubeState = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCube(): CubeState {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneCube(c: CubeState): CubeState {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Apply one basic face turn (face 0..5) to the cube, in place.
function applyFace(c: CubeState, face: number): void {
  const cp = BASIC_CP[face], co = BASIC_CO[face], ep = BASIC_EP[face], eo = BASIC_EO[face];
  const ncp = new Array<number>(8), nco = new Array<number>(8);
  for (let to = 0; to < 8; to++) {
    const from = cp[to];
    ncp[to] = c.cp[from];
    nco[to] = (c.co[from] + co[to]) % 3;
  }
  const nep = new Array<number>(12), neo = new Array<number>(12);
  for (let to = 0; to < 12; to++) {
    const from = ep[to];
    nep[to] = c.ep[from];
    neo[to] = (c.eo[from] + eo[to]) % 2;
  }
  c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
}

// Apply move m (face*3 + power: 0 quarter, 1 half, 2 counter-quarter).
function applyMove(c: CubeState, m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(c, face);
}

function applyMoves(c: CubeState, moves: number[]): void {
  for (const m of moves) applyMove(c, m);
}

function isSolved(c: CubeState): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

function moveName(m: number): string {
  return FACES[(m / 3) | 0] + ["", "2", "'"][m % 3];
}

function movesToString(moves: number[]): string {
  return moves.map(moveName).join(" ");
}

// The cube a 54-letter facelet string names, or null when it names no cube.
function cubeFromFacelets(s: string): CubeState | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== "U" && s[CORNER_FACELET[i][ori]] !== "D") ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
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

// The inverse of a cube: undoing it returns to solved.
function inverseCube(c: CubeState): CubeState {
  const inv = solvedCube();
  for (let i = 0; i < 8; i++) {
    inv.cp[c.cp[i]] = i;
    inv.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[c.ep[i]] = i;
    inv.eo[c.ep[i]] = c.eo[i];
  }
  return inv;
}

// The move that undoes m.
function inverseMove(m: number): number {
  const face = (m / 3) | 0, p = m % 3;
  return face * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
}

// ---------------------------------------------------------------------------
// Coordinates. Each coordinate is a small integer naming one aspect of the
// cube; move tables map (coordinate, move) -> new coordinate, built here by
// applying the move to a cubie state that carries the coordinate and reading
// the result back. Phase 1 uses twist (corner orientation, 2187), flip (edge
// orientation, 2048) and slice (where the four middle-layer edges sit, 495).
// Phase 2 uses corner permutation (40320), the permutation of the eight
// U/D-layer edges (40320) and the permutation of the four slice edges (24).
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const POW3 = [1, 3, 9, 27, 81, 243, 729, 2187];
const POW2 = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048];

function binom(n: number, k: number): number {
  if (n < k || k < 0) return 0;
  if (k === 0) return 1;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// --- coordinate readers (from a cubie state) ---

function twistOf(c: CubeState): number {
  let v = 0;
  for (let i = 6; i >= 0; i--) v = v * 3 + c.co[i];
  return v;
}

function flipOf(c: CubeState): number {
  let v = 0;
  for (let i = 10; i >= 0; i--) v = v * 2 + c.eo[i];
  return v;
}

// Rank of the combination of the four positions holding slice edges (8..11).
function sliceOf(c: CubeState): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  return binom(pos[0], 1) + binom(pos[1], 2) + binom(pos[2], 3) + binom(pos[3], 4);
}

// Lehmer code of the corner permutation.
function cornPermOf(c: CubeState): number {
  let v = 0;
  for (let i = 0; i < 8; i++) {
    let smaller = 0;
    for (let j = i + 1; j < 8; j++) if (c.cp[j] < c.cp[i]) smaller++;
    v += smaller * FACT[7 - i];
  }
  return v;
}

// Lehmer code of the eight U/D edges over their eight positions.
function edgePermOf(c: CubeState): number {
  let v = 0;
  for (let i = 0; i < 8; i++) {
    let smaller = 0;
    for (let j = i + 1; j < 8; j++) if (c.ep[j] < c.ep[i]) smaller++;
    v += smaller * FACT[7 - i];
  }
  return v;
}

// Lehmer code of the four slice edges over the slice positions.
function slicePermOf(c: CubeState): number {
  let v = 0;
  for (let i = 0; i < 4; i++) {
    let smaller = 0;
    for (let j = i + 1; j < 4; j++) if (c.ep[8 + j] < c.ep[8 + i]) smaller++;
    v += smaller * FACT[3 - i];
  }
  return v;
}

// --- coordinate writers (build a cubie state carrying a coordinate) ---

function twistState(v: number, c: CubeState): void {
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    c.co[i] = v % 3;
    sum += c.co[i];
    v = (v / 3) | 0;
  }
  c.co[7] = (3 - (sum % 3)) % 3;
}

function flipState(v: number, c: CubeState): void {
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    c.eo[i] = v % 2;
    sum += c.eo[i];
    v = (v / 2) | 0;
  }
  c.eo[11] = sum % 2;
}

function slicePositions(v: number): number[] {
  const pos = [0, 0, 0, 0];
  let rem = v;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (binom(p + 1, k) <= rem) p++;
    pos[k - 1] = p;
    rem -= binom(p, k);
  }
  return pos;
}

function sliceState(v: number, c: CubeState): void {
  const pos = slicePositions(v);
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  let ri = 0;
  for (let i = 0; i < 12; i++) c.ep[i] = -1;
  for (let k = 0; k < 4; k++) c.ep[pos[k]] = 8 + k;
  for (let i = 0; i < 12; i++) if (c.ep[i] === -1) c.ep[i] = rest[ri++];
}

function permState(v: number, n: number, out: number[]): void {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (v / f) | 0;
    v -= q * f;
    out[i] = avail[q];
    avail.splice(q, 1);
  }
}

function cornPermState(v: number, c: CubeState): void {
  permState(v, 8, c.cp);
}

function edgePermState(v: number, c: CubeState): void {
  const p: number[] = new Array<number>(8);
  permState(v, 8, p);
  for (let i = 0; i < 8; i++) c.ep[i] = p[i];
  for (let i = 8; i < 12; i++) c.ep[i] = i;
}

function slicePermState(v: number, c: CubeState): void {
  const p: number[] = new Array<number>(4);
  permState(v, 4, p);
  for (let i = 0; i < 8; i++) c.ep[i] = i;
  for (let i = 0; i < 4; i++) c.ep[8 + i] = 8 + p[i];
}

// --- move tables ---

// All 18 moves, in order 0..17.
const ALL_MOVES: number[] = [];
for (let m = 0; m < 18; m++) ALL_MOVES.push(m);
// The ten moves of the phase-2 subgroup: U, U2, U', D, D2, D', R2, L2, F2, B2.
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

let TWIST_MOVE: Uint16Array;
let FLIP_MOVE: Uint16Array;
let SLICE_MOVE: Uint16Array;
let CORN_MOVE: Uint16Array;
let EDGE_MOVE: Uint16Array;
let SLICE_PERM_MOVE: Uint8Array;

function buildMoveTables(): void {
  TWIST_MOVE = new Uint16Array(2187 * 18);
  for (let v = 0; v < 2187; v++) {
    const base = solvedCube();
    twistState(v, base);
    for (let m = 0; m < 18; m++) {
      const t = cloneCube(base);
      applyMove(t, m);
      TWIST_MOVE[v * 18 + m] = twistOf(t);
    }
  }
  FLIP_MOVE = new Uint16Array(2048 * 18);
  for (let v = 0; v < 2048; v++) {
    const base = solvedCube();
    flipState(v, base);
    for (let m = 0; m < 18; m++) {
      const t = cloneCube(base);
      applyMove(t, m);
      FLIP_MOVE[v * 18 + m] = flipOf(t);
    }
  }
  SLICE_MOVE = new Uint16Array(495 * 18);
  for (let v = 0; v < 495; v++) {
    const base = solvedCube();
    sliceState(v, base);
    for (let m = 0; m < 18; m++) {
      const t = cloneCube(base);
      applyMove(t, m);
      SLICE_MOVE[v * 18 + m] = sliceOf(t);
    }
  }
  CORN_MOVE = new Uint16Array(40320 * 10);
  for (let v = 0; v < 40320; v++) {
    const base = solvedCube();
    cornPermState(v, base);
    for (let k = 0; k < 10; k++) {
      const t = cloneCube(base);
      applyMove(t, PHASE2_MOVES[k]);
      CORN_MOVE[v * 10 + k] = cornPermOf(t);
    }
  }
  EDGE_MOVE = new Uint16Array(40320 * 10);
  for (let v = 0; v < 40320; v++) {
    const base = solvedCube();
    edgePermState(v, base);
    for (let k = 0; k < 10; k++) {
      const t = cloneCube(base);
      applyMove(t, PHASE2_MOVES[k]);
      EDGE_MOVE[v * 10 + k] = edgePermOf(t);
    }
  }
  SLICE_PERM_MOVE = new Uint8Array(24 * 10);
  for (let v = 0; v < 24; v++) {
    const base = solvedCube();
    slicePermState(v, base);
    for (let k = 0; k < 10; k++) {
      const t = cloneCube(base);
      applyMove(t, PHASE2_MOVES[k]);
      SLICE_PERM_MOVE[v * 10 + k] = slicePermOf(t);
    }
  }
}

// ---------------------------------------------------------------------------
// Pruning tables: exact depths from solved, built here by breadth-first
// search over coordinate pairs. A depth table answers how many moves at
// least are needed to reach the goal from a coordinate, which is what makes
// the IDA* search below fast enough.
// ---------------------------------------------------------------------------

let TWIST_DEPTH: Uint8Array;
let FLIP_DEPTH: Uint8Array;
let SLICE_DEPTH: Uint8Array;
let SLICE_TWIST: Uint8Array;
let SLICE_FLIP: Uint8Array;
let CORN_SLICE: Uint8Array;
let EDGE_SLICE: Uint8Array;

// The slice coordinate of the solved cube (slice edges in the slice).
const SLICE_SOLVED = 494;

// Breadth-first depths over one coordinate with a move table.
function bfsSingle(size: number, start: number, move: Uint16Array, moves: number[]): Uint8Array {
  const depth = new Uint8Array(size);
  depth.fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  depth[start] = 0;
  queue[tail++] = start;
  const nMoves = moves.length;
  while (head < tail) {
    const cur = queue[head++];
    const d = depth[cur] + 1;
    const base = cur * nMoves;
    for (let k = 0; k < nMoves; k++) {
      const nxt = move[base + moves[k]];
      if (depth[nxt] === 255) {
        depth[nxt] = d;
        queue[tail++] = nxt;
      }
    }
  }
  return depth;
}

// Breadth-first depths over a pair of coordinates. Index is a * n2 + b.
function bfsPair(n1: number, n2: number, startA: number, startB: number,
                 moveA: Uint16Array, moveB: Uint16Array, moves: number[]): Uint8Array {
  const size = n1 * n2;
  const depth = new Uint8Array(size);
  depth.fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  const start = startA * n2 + startB;
  depth[start] = 0;
  queue[tail++] = start;
  const nMoves = moves.length;
  while (head < tail) {
    const cur = queue[head++];
    const d = depth[cur] + 1;
    const a = (cur / n2) | 0;
    const b = cur - a * n2;
    for (let k = 0; k < nMoves; k++) {
      const m = moves[k];
      const nxt = moveA[a * nMoves + m] * n2 + moveB[b * nMoves + m];
      if (depth[nxt] === 255) {
        depth[nxt] = d;
        queue[tail++] = nxt;
      }
    }
  }
  return depth;
}

function buildPruningTables(): void {
  TWIST_DEPTH = bfsSingle(2187, 0, TWIST_MOVE, ALL_MOVES);
  FLIP_DEPTH = bfsSingle(2048, 0, FLIP_MOVE, ALL_MOVES);
  SLICE_DEPTH = bfsSingle(495, SLICE_SOLVED, SLICE_MOVE, ALL_MOVES);
  SLICE_TWIST = bfsPair(495, 2187, SLICE_SOLVED, 0, SLICE_MOVE, TWIST_MOVE, ALL_MOVES);
  SLICE_FLIP = bfsPair(495, 2048, SLICE_SOLVED, 0, SLICE_MOVE, FLIP_MOVE, ALL_MOVES);
  CORN_SLICE = bfsPair(40320, 24, 0, 0, CORN_MOVE, SLICE_PERM_MOVE, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  EDGE_SLICE = bfsPair(40320, 24, 0, 0, EDGE_MOVE, SLICE_PERM_MOVE, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
}

// Lower bound on the moves still needed in phase 1.
function hPhase1(t: number, f: number, s: number): number {
  let h = TWIST_DEPTH[t];
  const hf = FLIP_DEPTH[f];
  if (hf > h) h = hf;
  const hs = SLICE_DEPTH[s];
  if (hs > h) h = hs;
  const hst = SLICE_TWIST[s * 2187 + t];
  if (hst > h) h = hst;
  const hsf = SLICE_FLIP[s * 2048 + f];
  if (hsf > h) h = hsf;
  return h;
}

// Lower bound on the moves still needed in phase 2.
function hPhase2(cp: number, ep: number, sp: number): number {
  const a = CORN_SLICE[cp * 24 + sp];
  const b = EDGE_SLICE[ep * 24 + sp];
  return a > b ? a : b;
}

// ---------------------------------------------------------------------------
// Search: IDA* in both phases, bounded by a fixed node budget (never by the
// clock, so two runs write the same bytes). Phase 1 walks the cube into the
// subgroup H (oriented, slice edges in place) in at most 12 moves; phase 2
// finishes inside H with quarter turns of U/D and half turns of R/L/F/B.
//
// Two passes. Pass A collects phase-1 solutions (capped per depth, so every
// depth is covered) and records each one's phase-2 lower bound. Pass B tries
// them in order of d1 + h2 — the most promising first — running phase 2 for
// the shortest completion that beats the best total so far, so the answer
// keeps improving while the budget lasts.
// ---------------------------------------------------------------------------

let nodesUsed = 0;
let nodeLimit = 0;
let exhausted = false; // the whole per-cube budget is spent
let callCut = false; // the current phase-2 call spent its own cap
let callLimit = 0;

function faceOf(m: number): number {
  return (m / 3) | 0;
}

function isOpposite(a: number, b: number): boolean {
  return (a + 3) % 6 === b;
}

// A move may follow a move on face `last` (-1 at the start) when it is not on
// the same face, and when it is on the opposite face only in one canonical
// order (the two orders commute, so one of them is enough).
function moveAllowed(m: number, last: number): boolean {
  const f = faceOf(m);
  if (f === last) return false;
  if (last >= 0 && isOpposite(f, last) && f < last) return false;
  return true;
}

function dfsPhase2(
  cp: number, ep: number, sp: number,
  depth: number, last: number, path: number[],
): boolean {
  nodesUsed++;
  if (nodesUsed >= nodeLimit) {
    exhausted = true;
    return false;
  }
  if (nodesUsed >= callLimit) {
    callCut = true;
    return false;
  }
  if (depth === 0) return cp === 0 && ep === 0 && sp === 0;
  if (hPhase2(cp, ep, sp) > depth) return false;
  for (let k = 0; k < 10; k++) {
    const m = PHASE2_MOVES[k];
    if (!moveAllowed(m, last)) continue;
    const ncp = CORN_MOVE[cp * 10 + k];
    const nep = EDGE_MOVE[ep * 10 + k];
    const nsp = SLICE_PERM_MOVE[sp * 10 + k];
    path.push(m);
    if (dfsPhase2(ncp, nep, nsp, depth - 1, faceOf(m), path)) return true;
    path.pop();
    if (exhausted || callCut) return false;
  }
  return false;
}

// Outcome of the last searchPhase2 call: "found", "none" (no completion within
// maxDepth, searched exhaustively), "cut" (a depth level spent its node cap)
// or "exhausted" (the whole per-cube budget is spent).
let phase2Status = "none";

// Shortest phase-2 completion within maxDepth, or null. The whole call gets one
// node cap (totalCap), so one hopeless candidate cannot eat the budget.
function searchPhase2(cp: number, ep: number, sp: number, maxDepth: number, totalCap: number): number[] | null {
  const h = hPhase2(cp, ep, sp);
  callLimit = nodesUsed + totalCap;
  callCut = false;
  for (let d = h; d <= maxDepth; d++) {
    const path: number[] = [];
    if (dfsPhase2(cp, ep, sp, d, -1, path)) {
      phase2Status = "found";
      return path;
    }
    if (exhausted) {
      phase2Status = "exhausted";
      return null;
    }
    if (callCut) {
      phase2Status = "cut";
      return null;
    }
  }
  phase2Status = "none";
  return null;
}

function phase2CoordsAfter(cube: CubeState, moves: number[]): { cp: number; ep: number; sp: number } {
  const c = cloneCube(cube);
  applyMoves(c, moves);
  return { cp: cornPermOf(c), ep: edgePermOf(c), sp: slicePermOf(c) };
}

type Candidate = {
  moves: number[];
  d1: number;
  cp: number;
  ep: number;
  sp: number;
  h2: number;
};

// Solve one cube. Returns a move list that solves it, or null when the budget
// ran out before any solution was found.
function solveTwoPhase(cube: CubeState, nodeLimitIn: number): number[] | null {
  nodesUsed = 0;
  nodeLimit = nodeLimitIn;
  exhausted = false;
  const t0 = twistOf(cube), f0 = flipOf(cube), s0 = sliceOf(cube);
  const h0 = hPhase1(t0, f0, s0);

  // Pass A: collect phase-1 solutions, at most 400 per depth.
  const cands: Candidate[] = [];
  const perDepthCap = 10000;
  const phaseANodes = Math.floor(nodeLimitIn * 0.6);
  let phaseAStop = false;

  function dfs1Collect(
    t: number, f: number, s: number,
    depth: number, last: number, path: number[], sols: Candidate[], stop: { v: boolean },
  ): void {
    nodesUsed++;
    if (nodesUsed >= phaseANodes) {
      phaseAStop = true;
      return;
    }
    if (sols.length >= perDepthCap) {
      stop.v = true;
      return;
    }
    if (depth === 0) {
      if (t === 0 && f === 0 && s === SLICE_SOLVED) {
        const p2 = phase2CoordsAfter(cube, path);
        sols.push({
          moves: path.slice(),
          d1: path.length,
          cp: p2.cp,
          ep: p2.ep,
          sp: p2.sp,
          h2: hPhase2(p2.cp, p2.ep, p2.sp),
        });
      }
      return;
    }
    if (hPhase1(t, f, s) > depth) return;
    for (let m = 0; m < 18; m++) {
      if (!moveAllowed(m, last)) continue;
      const nt = TWIST_MOVE[t * 18 + m];
      const nf = FLIP_MOVE[f * 18 + m];
      const ns = SLICE_MOVE[s * 18 + m];
      path.push(m);
      dfs1Collect(nt, nf, ns, depth - 1, faceOf(m), path, sols, stop);
      path.pop();
      if (phaseAStop || stop.v) return;
    }
  }

  for (let d1 = h0; d1 <= 12 && !phaseAStop; d1++) {
    const sols: Candidate[] = [];
    dfs1Collect(t0, f0, s0, d1, -1, [], sols, { v: false });
    for (const s of sols) cands.push(s);
  }

  // Pass B: most promising candidates first, in two stages. Stage 1 scans many
  // candidates with a small node cap each; stage 2 deepens the ones stage 1
  // left open (cut off) or never reached, with a large cap each.
  cands.sort((a, b) => (a.d1 + a.h2) - (b.d1 + b.h2) || a.d1 - b.d1);
  let best: number[] | null = null;
  let bestLen = 30;
  const outcome: string[] = new Array<string>(cands.length).fill("untested");
  const stage1Allowance = Math.floor(nodeLimitIn * 0.5);
  const stage1Start = nodesUsed;
  for (let i = 0; i < cands.length; i++) {
    if (exhausted) break;
    if (nodesUsed - stage1Start >= stage1Allowance) break;
    const cand = cands[i];
    if (cand.d1 + cand.h2 >= bestLen) break; // sorted: nothing later can improve
    const maxD2 = best === null ? Math.min(18, 29 - cand.d1) : bestLen - 1 - cand.d1;
    if (maxD2 < cand.h2) {
      outcome[i] = "none";
      continue;
    }
    const sol2 = searchPhase2(cand.cp, cand.ep, cand.sp, maxD2, 100000);
    if (sol2 !== null) {
      outcome[i] = "found";
      best = cand.moves.concat(sol2);
      bestLen = best.length;
    } else {
      outcome[i] = phase2Status === "cut" ? "cut" : "none";
    }
  }
  for (let i = 0; i < cands.length; i++) {
    if (exhausted) break;
    if (outcome[i] === "found" || outcome[i] === "none") continue;
    const cand = cands[i];
    if (cand.d1 + cand.h2 >= bestLen) break; // sorted: nothing later can improve
    const maxD2 = bestLen - 1 - cand.d1;
    if (maxD2 < cand.h2) continue;
    const sol2 = searchPhase2(cand.cp, cand.ep, cand.sp, maxD2, 2000000);
    if (sol2 !== null) {
      outcome[i] = "found";
      best = cand.moves.concat(sol2);
      bestLen = best.length;
    } else {
      outcome[i] = phase2Status === "cut" ? "cut" : "none";
    }
  }
  return best;
}

// Solve one cube, also trying the inverse cube and keeping the shorter
// answer: the two searches explore different phase-1 solutions. Skipped when
// the first pass already found a 17-move answer.
function solveCube(cube: CubeState, nodeLimit: number): number[] {
  const sol = solveTwoPhase(cube, nodeLimit);
  if (sol !== null && sol.length <= 17) return sol;
  const invSol = solveTwoPhase(inverseCube(cube), nodeLimit);
  if (invSol === null) return sol !== null ? sol : [];
  const inv: number[] = [];
  for (let i = invSol.length - 1; i >= 0; i--) inv.push(inverseMove(invSol[i]));
  if (sol === null || inv.length < sol.length) return inv;
  return sol;
}
// Entry point: solve /input/i001..i010, write /output/<id>/solution.txt.
// ---------------------------------------------------------------------------

import * as fs from "node:fs";
import * as path from "node:path";

// Input/output locations: the sandbox exposes them as mounts at /input and
// /output, and as MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR env vars (the local
// process driver's stand-ins for the mounts). The env vars win when set.
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const IDS = ["i001", "i002", "i003", "i004", "i005", "i006", "i007", "i008", "i009", "i010"];
// Fixed node budget per cube: the only bound on the search, so two runs of
// the program on the same set write the same bytes.
const NODE_BUDGET_PER_CUBE = 20000000;

function main(): void {
  buildMoveTables();
  buildPruningTables();
  for (const id of IDS) {
    const text = fs.readFileSync(path.join(INPUT_DIR, id, "cube.txt"), "utf8").trim();
    const cube = cubeFromFacelets(text);
    let moves: number[] = [];
    if (cube !== null) {
      moves = solveCube(cube, NODE_BUDGET_PER_CUBE);
      // Verify before writing: a solution that does not solve earns nothing,
      // so try the inverse cube once if the first answer fails the check.
      const check = cloneCube(cube);
      applyMoves(check, moves);
      if (!isSolved(check) && moves.length > 0) {
        const invSol = solveTwoPhase(inverseCube(cube), NODE_BUDGET_PER_CUBE);
        if (invSol !== null) {
          const alt: number[] = [];
          for (let i = invSol.length - 1; i >= 0; i--) alt.push(inverseMove(invSol[i]));
          const check2 = cloneCube(cube);
          applyMoves(check2, alt);
          if (isSolved(check2)) moves = alt;
        }
      }
    }
    const dir = path.join(OUTPUT_DIR, id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "solution.txt"), movesToString(moves) + "\n", "utf8");
  }
}

main();
