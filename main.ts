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

// One bounded re-solve per cube, worst first, at most three attempts:
// a fourth attempt hangs proving exhaustion. Fresh calls only, never next().
// Target depth is best-1 on purpose: a fresh search at maxDepth M returns
// the first solution at most M long in DFS order, landing near M, so
// best-1 forces exactly one step shorter (18 -> 16 on i003/i007) instead of
// stopping at the incumbent length. ProbeMax 75000, measured: cap 60000
// fails i003 fresh ("Error 8") while 75000 finds 16; i008 stays 19 and
// i009 stays 18 (both fail at every cap tested: 60k/75k/90k, fresh and
// next()). i009 is never attempted (3 attempts max, worst first) which is
// good: its re-solve burns ~9s CPU and always fails.
const cands = ids
  .map((id) => ({ id, len: tokensOf(best.get(id).sol).length }))
  .filter((c) => c.len >= 18)
  .sort((a, b) => b.len - a.len || (a.id < b.id ? -1 : 1));
let attempts = 0;
for (const c of cands) {
  if (attempts >= 3) break;
  attempts++;
  const rec = best.get(c.id);
  const shorter = solveFresh(rec.facelets, c.len - 1, 75000, 0);
  if (shorter !== null && replays(rec.facelets, shorter)) {
    const slen = tokensOf(shorter).length;
    if (slen < c.len) best.set(c.id, { facelets: rec.facelets, sol: shorter });
  }
}

for (const id of ids) {
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), tokensOf(best.get(id).sol).join(' ') + '\n');
}
