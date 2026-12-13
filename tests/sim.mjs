// Plays thousands of quick bot games with the real rules engine (no browser, no server) and checks
// that games finish, rounds don't drag, and the bot levels are in the right order.
// Usage: node tests/sim.mjs [games per check] [file]     (defaults: 300, beta.html if it exists, else index.html)
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const N = +process.argv[2] || 300;
const file = process.argv[3] || (fs.existsSync(join(root, 'beta.html')) ? 'beta.html' : 'index.html');
const html = fs.readFileSync(join(root, file), 'utf8');
const a = html.indexOf('/* ================= ENGINE ================= */'), b = html.indexOf('/* ================= HELPERS ================= */');
const src = html.slice(a, b).replace(/^let lang=.*$/m, "let lang='en';").replace(/^applyLang\(\);\s*$/m, '');
const E = new Function('document', 'const label=c=>c;\n' + src + '\nreturn {useRules,startRound,doThrow,doDraw,doBalls,botThrowFor,botDraw,botWantsBalls,handVal,val,rank};')({ documentElement: {}, title: '' });

let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + name + (extra ? '  (' + extra + ')' : '')); };
const pct = x => Math.round(x * 100) + '%';

// a simple human-like player: throws its highest card (with any matching ones), takes face-up cards of 3 or less, calls at 5
function beginner(s, id) {
  const h = s.hands[id];
  if (s.step === 'throw') {
    if (E.handVal(h) <= 5 && (s.turnsTaken[id] || 0) > 0 && !E.doBalls(s, id)) return;
    const top = h.slice().sort((x, y) => E.val(y) - E.val(x))[0];
    if (E.doThrow(s, id, h.filter(c => E.rank(c) === E.rank(top)))) E.doThrow(s, id, [h[0]]);
  } else {
    const up = s.avail[s.avail.length - 1];
    if (up && E.val(up) <= 3 && !E.doDraw(s, id, 'avail', up)) return;
    E.doDraw(s, id, 'deck');
  }
}

function match(levels) {
  const s = { v: 1, phase: 'play', players: levels.map((l, i) => ({ id: 'p' + i, name: 'P' + i, score: 0, out: false, bot: l !== 'human', lvl: l })), round: 0, dealer: 0, log: [], rules: { speed: 'fast' }, stats: {}, history: [] };
  E.useRules(s); E.startRound(s); s.startAt = 0;
  const rounds = []; let draws = 0, guard = 0;
  while (s.phase !== 'over' && guard++ < 200000) {
    if (s.phase === 'reveal') { rounds.push(draws); draws = 0; E.startRound(s); s.startAt = 0; continue; }
    const p = s.players[s.turn], id = p.id;
    if (p.lvl === 'human') { const st = s.step; beginner(s, id); if (st === 'draw') draws++; continue; }
    if (s.step === 'throw') {
      if (E.botWantsBalls(s, id, p.lvl) && !E.doBalls(s, id)) continue;
      E.doThrow(s, id, E.botThrowFor(s, id, p.lvl));
    } else { const [sr, c] = E.botDraw(s, id, p.lvl); E.doDraw(s, id, sr, c); draws++; }
  }
  const w = s.players.find(p => !p.out);
  return { done: s.phase === 'over', winner: w && w.lvl, rounds };
}

console.log(`engine from ${file}, ${N} games per check\n`);

// 1. games finish and rounds don't drag (bots once passed the same cards back and forth for 40+ turns)
let unfinished = 0, allRounds = [];
for (let i = 0; i < N; i++) { const r = match(['normal', 'normal', 'normal', 'normal']); if (!r.done) unfinished++; allRounds.push(...r.rounds); }
const avg = allRounds.reduce((x, y) => x + y, 0) / allRounds.length;
const long = allRounds.filter(x => x > 40).length / allRounds.length;
ok(unfinished === 0, 'every 4-bot game finishes', unfinished + ' unfinished');
ok(avg < 30, 'rounds take a normal number of turns', avg.toFixed(1) + ' draws per round');
ok(long < 0.03, 'almost no rounds drag past 40 draws', pct(long));

// 2. in mixed games, Hard wins most and Easy least
const wins = { easy: 0, normal: 0, hard: 0 };
for (let i = 0; i < N; i++) { const lv = ['easy', 'normal', 'hard']; const seats = lv.concat(lv).sort(() => Math.random() - 0.5); const r = match(seats); if (r.winner) wins[r.winner]++; }
ok(wins.hard > wins.normal && wins.normal > wins.easy, 'in mixed bot games Hard wins most, Easy least', `hard ${pct(wins.hard / N)}, normal ${pct(wins.normal / N)}, easy ${pct(wins.easy / N)}`);

// 3. a simple human-like player against 3 bots of each level: the levels form a staircase
const vs = {};
for (const lvl of ['easy', 'normal', 'hard']) { let w = 0; for (let i = 0; i < N; i++) if (match(['human', lvl, lvl, lvl]).winner === 'human') w++; vs[lvl] = w / N; }
ok(vs.easy > vs.normal && vs.normal > vs.hard, 'a beginner wins more often against easier bots', `vs easy ${pct(vs.easy)}, normal ${pct(vs.normal)}, hard ${pct(vs.hard)} (fair share 25%)`);
ok(vs.easy > 0.25, 'Easy bots are beatable for a beginner', pct(vs.easy));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
