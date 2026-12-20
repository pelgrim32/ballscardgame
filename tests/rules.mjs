// Checks the web engine against the official test cases in .claude/skills/nuts-rules/references/test-cases.md.
// The Roblox engine runs the same cases in roblox/tests/rules.spec.luau, so both versions play the same game.
// Usage: node tests/rules.mjs [file]     (default: beta.html if it exists, else index.html)
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = process.argv[2] || (fs.existsSync(join(root, 'beta.html')) ? 'beta.html' : 'index.html');
const html = fs.readFileSync(join(root, file), 'utf8');
const a = html.indexOf('/* ================= ENGINE ================= */'), b = html.indexOf('/* ================= HELPERS ================= */');
const src = html.slice(a, b).replace(/^let lang=.*$/m, "let lang='en';").replace(/^applyLang\(\);\s*$/m, '');
const E = new Function('document', 'const label=c=>c;\n' + src + '\nreturn {useRules,scoreRound,handVal,val,lvlInfo,achXP,ACH_TIER};')({ documentElement: {}, title: '' });
E.useRules(null);

let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + name + (extra ? '  (' + extra + ')' : '')); };
const eq = (got, want, name) => ok(got === want, name, `got ${got}, want ${want}`);

// a table: [id, score] pairs in seat order; the caller's hand value and everyone else's
function round(seats, callerId, vals) {
  const s = { players: seats.map(([id, score]) => ({ id, name: id, score, out: false })), round: 3, dealer: 0, hands: {}, log: [], stats: {}, history: [], seed: 7 };
  E.scoreRound(s, callerId, vals);
  const by = id => s.players.find(p => p.id === id);
  return { s, res: s.result, score: id => by(id).score, out: id => by(id).out, dealer: s.players[s.dealer].id };
}

// card values
eq(E.handVal(['S-J', 'H-A', 'D-2', 'C-3']), 5, 'hand value with a jack is 5');
eq(E.handVal(['S-3', 'H-3']), 6, 'hand 3, 3 is 6');
eq(E.val('X-1'), 25, 'joker is 25');
eq(E.val('H-Q'), 10, 'queen is 10');

// correct call: caller 2; others 7 and 30
{ const r = round([['c', 10], ['b', 10], ['d', 10]], 'c', { c: 2, b: 7, d: 30 });
  eq(r.res.falseB, false, 'correct call is not false');
  eq(r.score('c'), 10, 'correct call: caller +0'); eq(r.score('b'), 17, 'correct call: b +7'); eq(r.score('d'), 40, 'correct call: d +30');
  eq(r.dealer, 'c', 'correct call: caller deals next'); }
// negative hands on a correct call
eq(round([['c', 0], ['b', 0]], 'c', { c: -1, b: 9 }).score('c'), -1, 'correct call with -1 from 0 ends on -1');
eq(round([['c', 70], ['b', 0]], 'c', { c: -1, b: 9 }).score('c'), 0, 'correct call with -1 from 70 lands on 69 and resets to 0');
// resets and elimination
eq(round([['c', 0], ['b', 95]], 'c', { c: 1, b: 5 }).score('b'), 70, 'exactly 100 resets to 70');
eq(round([['c', 0], ['b', 60]], 'c', { c: 1, b: 9 }).score('b'), 0, 'exactly 69 resets to 0');
{ const r = round([['c', 0], ['b', 92], ['d', 0]], 'c', { c: 1, b: 9, d: 9 }); eq(r.score('b'), 101, 'over 100 lands on 101'); eq(r.out('b'), true, '101 is out'); }
// false call, one lower: caller 4 at 40; others 3 and 12
{ const r = round([['c', 40], ['low', 20], ['high', 20]], 'c', { c: 4, low: 3, high: 12 });
  eq(r.res.falseB, true, 'false call when someone is lower');
  eq(r.score('c'), 65, 'false call: caller +25'); eq(r.score('low'), 20, 'false call: the 3 scores 0');
  eq(r.score('high'), 32, 'false call: the 12 adds 12'); eq(r.dealer, 'low', 'false call: the 3 deals next'); }
// false call, tie for lowest
{ const r = round([['c', 40], ['a', 20], ['b', 20]], 'c', { c: 4, a: 3, b: 3 });
  eq(r.score('c'), 65, 'tie for lowest: caller +25'); eq(r.score('a'), 23, 'tie for lowest: a adds 3'); eq(r.score('b'), 23, 'tie for lowest: b adds 3');
  eq(r.res.winner, null, 'tie for lowest: nobody wins the round'); eq(r.res.coin, true, 'tie for lowest: random dealer'); }
// a tie with the caller is a false call
eq(round([['c', 0], ['b', 0], ['d', 0]], 'c', { c: 4, b: 4, d: 9 }).res.falseB, true, 'a tie with the caller is a false call');
// false call onto 69
eq(round([['c', 44], ['b', 0]], 'c', { c: 5, b: 2 }).score('c'), 0, 'false call from 44 lands on 69 and resets to 0');
// sudden death: everyone still in goes out in the same round -> all back at 99, match goes on
{ const r = round([['c', 80], ['b', 98], ['d', 97]], 'c', { c: 5, b: 4, d: 4 });
  eq(r.score('c'), 99, 'sudden death: caller back at 99'); eq(r.score('b'), 99, 'sudden death: b back at 99'); eq(r.score('d'), 99, 'sudden death: d back at 99');
  eq(r.out('c') || r.out('b') || r.out('d'), false, 'sudden death: nobody is out'); eq(r.s.phase, 'reveal', 'sudden death: the match goes on'); eq(r.s.sudden, true, 'sudden death is marked'); }
// one player left wins
{ const r = round([['c', 80], ['b', 98]], 'c', { c: 5, b: 4 }); eq(r.out('c'), true, 'a false call can knock the caller out'); eq(r.s.phase, 'over', 'the match ends with one player left'); }

// levels: the curve flattens from level 30
eq(E.lvlInfo(0).need, 200, 'level 1 needs 200 XP');
eq(E.lvlInfo(5400).lv, 10, '5,400 XP is level 10');
eq(E.lvlInfo(46400).lv, 30, '46,400 XP is level 30');
eq(E.lvlInfo(46400).need, 3100, 'level 30 needs 3,100 XP');
eq(E.lvlInfo(46400 + 3100).need, 3100, 'level 31 also needs 3,100 XP');
// achievement tiers
eq(E.achXP('win1'), 50, 'bronze achievement gives 50 XP');
eq(E.achXP('flawless'), 250, 'gold achievement gives 250 XP');
eq(E.achXP('all'), 500, 'platinum achievement gives 500 XP');
ok(['second', 'sudden', 'red', 'greedy'].every(id => E.ACH_TIER[id]), 'the four new achievements have a tier');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
