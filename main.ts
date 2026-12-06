// Rubik's Cube solver for rubiks-cube-solver-01-run-20261129.
//
// Approach: Herbert Kociemba's two-phase algorithm as the kit's house baseline
// implements it (twophase.mjs / cube.mjs, derived from cubejs 1.3.2, MIT — see
// NOTICE), run as a multi-view, node-budgeted shortening search:
//
//   Stage 1 — a first solution in each of the cube's 24 rotations (the
//             two-phase search only depends on which pair of opposite faces
//             is the U/D axis, so the 24 rotations give 3 distinct search
//             trees under 8 relabellings each; the relabellings matter
//             because the search finds short solutions at different points
//             of its fixed enumeration order in each labelling).
//   Stage 2 — shortening rounds: re-search each rotation with maxLength one
//             below the best length found so far, 2,000,000 nodes per view,
//             keeping the shortest solution.
//   Stage 3 — the same shortening on the inverse cube (solving the inverse
//             and inverting the moves back), which is a genuinely different
//             search and finds shorter solutions for some cubes.
//
// The search is budgeted by nodes, never by the wall clock, so two runs on
// the same set write byte-identical outputs. Per-cube node cap: 45,000,000
// (the whole 10-cube set stays under ~450M nodes, about 21 s locally, well
// inside the 60 s wall budget). No randomness, no clock reads, no network,
// no files outside /input, /output and the repository itself.
//
// Rotation handling (original code in this file): a whole-cube rotation is a
// position permutation of the 54 facelets plus a relabelling of the colours,
// computed from the 3D geometry of the facelet net. A move found on a rotated
// cube is mapped back by the inverse rotation; a move found on the inverse
// cube is inverted. Both mappings are verified by replay in the test run
// (see BUILD_NOTES.md).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

// ---------------------------------------------------------------------------
// Whole-cube rotations, from the 3D geometry of the facelet net.
// ---------------------------------------------------------------------------

const FACES = 'URFDLB';

// Facelet index -> { p: position (x, y, z), n: outward normal }, with
// x = R+, y = U+, z = F+. Rows/columns are read as the face is seen from
// outside (U: F at the bottom of the picture; D: F at the top; B/L/R: U up).
const GEO = [];
for (let f = 0; f < 6; f++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      let p, n;
      const a = c - 1, b = 1 - r;
      if (f === 0) { p = [a, 1, r - 1]; n = [0, 1, 0]; }        // U
      else if (f === 1) { p = [1, b, 1 - c]; n = [1, 0, 0]; }   // R
      else if (f === 2) { p = [a, b, 1]; n = [0, 0, 1]; }       // F
      else if (f === 3) { p = [a, -1, 1 - r]; n = [0, -1, 0]; } // D
      else if (f === 4) { p = [-1, b, c - 1]; n = [-1, 0, 0]; } // L
      else { p = [1 - c, b, -1]; n = [0, 0, -1]; }              // B
      GEO.push({ p, n });
    }
  }
}
const geoKey = (p, n) => p.join(',') + '|' + n.join(',');
const GEO_MAP = new Map(GEO.map((g, i) => [geoKey(g.p, g.n), i]));
const matVec = (M, v) => [
  M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
  M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
  M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2],
];
const matMul = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const matInv = (M) => [[M[0][0], M[1][0], M[2][0]], [M[0][1], M[1][1], M[2][1]], [M[0][2], M[1][2], M[2][2]]];
const ROT_X = [[1, 0, 0], [0, 0, -1], [0, 1, 0]]; // (x, y, z) -> (x, -z, y)
const ROT_Y = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]]; // (x, y, z) -> (z, y, -x)

// All 24 rotations of the cube, generated from X and Y.
const ROTS = [];
{
  const seen = new Set();
  const queue = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]]];
  while (queue.length) {
    const M = queue.shift();
    const k = JSON.stringify(M);
    if (seen.has(k)) continue;
    seen.add(k);
    ROTS.push(M);
    for (const G of [ROT_X, ROT_Y]) {
      const N = matMul(G, M);
      if (!seen.has(JSON.stringify(N))) queue.push(N);
    }
  }
}

const NORM2FACE = { '0,1,0': 'U', '1,0,0': 'R', '0,0,1': 'F', '0,-1,0': 'D', '-1,0,0': 'L', '0,0,-1': 'B' };
const FACE_NORM = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };

// The cube as seen after rotating it by M: stickers move with the rotation
// (position permutation) and colours are relabelled by the same rotation, so
// the centres stay put and the result is a valid facelet string.
function rotString(s, M) {
  const Mi = matInv(M);
  const out = new Array(54);
  for (let i = 0; i < 54; i++) {
    const src = GEO_MAP.get(geoKey(matVec(Mi, GEO[i].p), matVec(Mi, GEO[i].n)));
    out[i] = NORM2FACE[matVec(M, FACE_NORM[s[src]]).join(',')];
  }
  return out.join('');
}

// A move on the rotated cube, mapped back to a move on the original cube:
// the face with normal n in the rotated frame is the face with normal
// M^-1 n in the original frame; the power (quarter / half / counter) is kept.
function mapMoves(moves, M) {
  const Mi = matInv(M);
  return moves.map((m) => {
    const f = FACES[(m / 3) | 0];
    return FACES.indexOf(NORM2FACE[matVec(Mi, FACE_NORM[f]).join(',')]) * 3 + (m % 3);
  });
}

// Invert a move list: reverse the order, invert each move.
function invertMoves(moves) {
  return moves.slice().reverse().map((m) => (m % 3 === 1 ? m : ((m / 3) | 0) * 3 + (2 - (m % 3))));
}

// Facelet string of the inverse cube (undoes the scramble).
function inverseFacelets(s) {
  const c = Cube.fromFacelets(s);
  const inv = new Cube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv.toFacelets();
}

// ---------------------------------------------------------------------------
// The solver.
// ---------------------------------------------------------------------------

const PER_CUBE_NODE_CAP = 35000000;
const SHORTEN_NODE_CAP = 2000000;

// Returns { moves: [move numbers], nodes: nodes spent }. Deterministic.
export function solveCube(facelets, perCubeCap = PER_CUBE_NODE_CAP) {
  if (Cube.fromFacelets(facelets) === null) return { moves: [], nodes: 0 };
  let best = null;
  let bestLen = Infinity;
  let spent = 0;
  const take = (moves, mapFn) => {
    if (moves && moves.length < bestLen) {
      best = mapFn(moves);
      bestLen = moves.length;
      return true;
    }
    return false;
  };

  // Stage 1: a first solution in each of the 24 rotations.
  for (let r = 0; r < 24; r++) {
    const res = solve(Cube.fromFacelets(rotString(facelets, ROTS[r])), { maxLength: 22, first: true });
    spent += res.nodes;
    take(res.moves, (mv) => mapMoves(mv, ROTS[r]));
  }

  // Stage 2: shortening rounds on the original cube.
  for (let round = 0; round < 3 && bestLen > 15 && spent < perCubeCap; round++) {
    const target = bestLen - 1;
    let improved = false;
    for (let r = 0; r < 24 && spent < perCubeCap; r++) {
      const cap = Math.min(SHORTEN_NODE_CAP, perCubeCap - spent);
      const res = solve(Cube.fromFacelets(rotString(facelets, ROTS[r])), { maxLength: target, nodes: cap });
      spent += res.nodes;
      if (take(res.moves, (mv) => mapMoves(mv, ROTS[r]))) improved = true;
    }
    if (!improved) break;
  }

  // Stage 3: the same shortening on the inverse cube.
  if (spent < perCubeCap && bestLen > 15) {
    const inv = inverseFacelets(facelets);
    for (let round = 0; round < 2 && bestLen > 15 && spent < perCubeCap; round++) {
      const target = bestLen - 1;
      let improved = false;
      for (let r = 0; r < 24 && spent < perCubeCap; r++) {
        const cap = Math.min(SHORTEN_NODE_CAP, perCubeCap - spent);
        const res = solve(Cube.fromFacelets(rotString(inv, ROTS[r])), { maxLength: target, nodes: cap });
        spent += res.nodes;
        if (take(res.moves, (mv) => invertMoves(mapMoves(mv, ROTS[r])))) improved = true;
      }
      if (!improved) break;
    }
  }

  return { moves: best ?? [], nodes: spent };
}

// ---------------------------------------------------------------------------
// Entry point: read /input/<id>/cube.txt, write /output/<id>/solution.txt.
// ---------------------------------------------------------------------------

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  initTables();
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const { moves } = solveCube(facelets);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

const isMain = process.argv[1] !== undefined &&
  pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) main();
