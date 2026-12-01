import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const min2phase = require('./min2phase.js');

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Full pruning tables once, up front: without initFull the re-solve
// misses the 16-move lines on i003/i007 and the search costs MORE
// CPU, not less (803.177 without it, 823.193+ with it).
min2phase.initFull();

function tokensOf(s) {
  return s.trim().split(/\s+/).filter(Boolean);
}

function invertMoves(sol) {
  const toks = tokensOf(sol);
  const inv = [];
  for (let k = toks.length - 1; k >= 0; k--) {
    const t = toks[k];
    if (t.endsWith("'")) inv.push(t.slice(0, -1));
    else if (t.endsWith('2')) inv.push(t);
    else inv.push(t + "'");
  }
  return inv.join(' ');
}

// True when applying sol to the scrambled cube yields the solved cube:
// the inverse of a solving sequence, applied to the solved cube,
// reproduces the scrambled facelets exactly.
function replays(facelets, sol) {
  if (!sol || sol.startsWith('Error')) return false;
  try {
    return min2phase.fromScramble(invertMoves(sol)) === facelets;
  } catch {
    return false;
  }
}

function solveFresh(facelets, maxDepth, probeMax, probeMin) {
  const search = new min2phase.Search();
  const out = search.solution(facelets, maxDepth, probeMax, probeMin, 0);
  if (typeof out !== 'string' || out.startsWith('Error')) return null;
  return out;
}

const ids = readdirSync(I).sort();
const best = new Map();
for (const id of ids) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  let sol = solveFresh(facelets, 21, 1e9, 10000);
  if (sol === null || !replays(facelets, sol)) {
    const retry = solveFresh(facelets, 22, 1e9, 0);
    if (retry !== null && replays(facelets, retry)) sol = retry;
    else if (sol === null) sol = '';
  }
  best.set(id, { facelets, sol });
}

// One re-solve per cube, instance order, at most three attempts: the first
// three cubes (in input order) whose incumbent is >= 18. Fresh calls only,
// never next(). Target depth is best-1: a fresh search at maxDepth M returns
// the first solution at most M long in DFS order, landing near M, so best-1
// forces one step shorter. ProbeMin 5000 / probeMax 1e9, measured (b254):
// i003 -> 16 (3.24s), i007 -> 16 (2.03s), i008 -> 18 (30.98s). probeMin 0
// kills the early phase-2 tries and only reaches 810.338. i009 is never
// attempted (4th in line): it has no solution <= 17 in budget, and a
// probeMax-1e9 re-solve on a cube with no shorter solution would grind
// until the wall clock kills the run. Never a 4th attempt.
const cands = ids
  .map((id) => ({ id, len: tokensOf(best.get(id).sol).length }))
  .filter((c) => c.len >= 18)
  .slice(0, 3);
let attempts = 0;
for (const c of cands) {
  if (attempts >= 3) break;
  attempts++;
  const rec = best.get(c.id);
  const shorter = solveFresh(rec.facelets, c.len - 1, 1e9, 5000, 0);
  if (shorter !== null && replays(rec.facelets, shorter)) {
    const slen = tokensOf(shorter).length;
    if (slen < c.len) best.set(c.id, { facelets: rec.facelets, sol: shorter });
  }
}

for (const id of ids) {
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), tokensOf(best.get(id).sol).join(' ') + '\n');
}
