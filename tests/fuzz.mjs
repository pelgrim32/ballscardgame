// Fuzz test for the rules engine: plays thousands of rounds with random (often illegal) moves, bots,
// timeouts and players being removed, across every rule variant, and checks after every step that
// no card is lost or duplicated and the game state stays consistent.
// Usage: node tests/fuzz.mjs [matches per variant] [file]
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const N = +process.argv[2] || 150;
const file = process.argv[3] || (fs.existsSync(join(root, 'beta.html')) ? 'beta.html' : 'index.html');
const html = fs.readFileSync(join(root, file), 'utf8');
const a = html.indexOf('/* ================= ENGINE ================= */'), b = html.indexOf('/* ================= HELPERS ================= */');
const src = html.slice(a, b).replace(/^let lang=.*$/m, "let lang='en';").replace(/^applyLang\(\);\s*$/m, '');
const E = new Function('document', 'const label=c=>c;\n' + src + `
return {useRules,startRound,doThrow,doDraw,doCall,botThrowFor,botDraw,botWantsCall,handVal,val,rank,fullDeck,
  timeoutMove,kickPlayer,assignTeams,canCall,scoreRound,finishPlace,placings,sidesLeft,get RULES(){return RULES;}};`)({ documentElement: {}, title: '' });

let pass = 0, fail = 0; const problems = new Map();
const ok = (c, name, extra = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + name + (extra ? '  (' + extra + ')' : '')); };
const bad = (what, ctx) => { if (!problems.has(what)) problems.set(what, ctx + ' after ' + lastAct); };
const pick = a => a[Math.floor(Math.random() * a.length)];

function cardsInPlay(s) {
  const all = [...s.deck, ...s.pile, ...s.avail, ...(s.thrown || [])];
  for (const p of s.players) all.push(...(s.hands[p.id] || []));
  return all;
}
function check(s, tag) {
  if (s.phase !== 'play') return;
  const all = cardsInPlay(s), full = E.fullDeck();
  const seen = new Set();
  for (const c of all) { if (seen.has(c)) bad('a card is in two places at once', tag + ' ' + c); seen.add(c); }
  if (all.length !== full.length) bad('cards were lost or created', `${tag}: ${all.length} of ${full.length}`);
  for (const c of full) if (!seen.has(c)) { bad('a card went missing', tag + ' ' + c); break; }
  if (!s.avail.length && s.step === 'throw' && E.RULES.startHand > 0) bad('nothing face up on the table to take', tag);
  const t = s.players[s.turn]; if (!t || t.out) bad('the turn is on a player who is out', tag);
  for (const p of s.players) if (p.out && (s.hands[p.id] || []).length && p.kicked) bad('a removed player still holds cards', tag);
  if (s.step === 'draw' && !s.thrown.length) bad('draw step without a throw', tag);
}

const VARIANTS = {
  standard: {},
  twoDecks: { decks: 2, startHand: 7 },
  noJokers: { jokers: 0 },
  hotPotato: { hotPotato: true },
  teams: { teams: true },
  bigHands: { startHand: 9, decks: 2, jokers: 4 },
  tinyHands: { startHand: 1 },
  quick: { elimAt: 51 },
  noResets: { resetA: { on: false, from: 100, to: 70 }, resetB: { on: false, from: 69, to: 0 } },
  weirdValues: { jokerVal: -5, jackVal: 11, callMax: 12, falsePenalty: 0 },
};

function newMatch(nPlayers, rules) {
  const s = { v: 1, phase: 'play', players: [...Array(nPlayers)].map((_, i) => ({ id: 'p' + i, name: 'P' + i, score: 0, out: false, bot: i > 0, lvl: pick(['easy', 'normal', 'hard']) })), round: 0, dealer: 0, log: [], rules: { ...rules, speed: 'fast' }, stats: {}, history: [] };
  E.useRules(s); E.assignTeams(s); E.startRound(s); s.startAt = 0;
  return s;
}

let lastAct='';
function step(s) {
  const p = s.players[s.turn], id = p.id, r = Math.random();
  // chaos: random illegal or edge moves, then a real move
  if (r < 0.03) { lastAct='timeout'; E.timeoutMove(s, pick(s.players).id); E.timeoutMove(s, id); return; }
  if (r < 0.035 && s.players.filter(x => !x.out).length > 2) { lastAct='kick'; E.kickPlayer(s, pick(s.players.filter(x => !x.out)).id); return; }
  if (r < 0.10) { const o = pick(s.players); E.doThrow(s, o.id, [pick(s.deck.length ? s.deck : s.avail)]); }
  if (r < 0.15) { E.doDraw(s, id, 'avail', pick(s.deck.length ? s.deck : ['nope'])); }
  if (r < 0.18) { E.doCall(s, pick(s.players).id); if (s.phase !== 'play') return; }
  if (s.step === 'throw') {
    if (E.botWantsCall(s, id, p.lvl)) { if (!E.doCall(s, id)) return; }
    const h = s.hands[id];
    if (Math.random() < 0.1 && h.length > 1) { const err = E.doThrow(s, id, h.slice(0, 2)); if (!err) return; }
    const e = E.doThrow(s, id, E.botThrowFor(s, id, p.lvl)); if (e) bad('a bot throw was refused', e);
  } else {
    const [sr, c] = E.botDraw(s, id, p.lvl);
    const e = E.doDraw(s, id, sr, c);
    if (e) { bad('a bot draw was refused', `${e} src=${sr} deck=${s.deck.length} pile=${s.pile.length}`); const hp = s.avail[0]; E.doDraw(s, id, 'avail', hp); }
  }
}

const stats = {};
for (const [name, rules] of Object.entries(VARIANTS)) {
  let unfinished = 0, rounds = 0, stuck = 0;
  for (let m = 0; m < N; m++) {
    const n = rules.teams ? pick([4, 6]) : pick([2, 3, 4, 5, 6]);
    const s = newMatch(n, rules);
    let guard = 0, lastV = '';
    while (s.phase !== 'over' && guard++ < 60000) {
      if (s.phase === 'reveal') { rounds++; E.startRound(s); s.startAt = 0; check(s, name + ' start'); continue; }
      const before = s.turn + s.step + s.round + s.phase;
      lastAct = 'move'; step(s);
      check(s, name);
      if (s.phase === 'play') {
        const now = s.turn + s.step + s.round + s.phase;
        if (now === before) { if (++stuck > 50) { bad('the game got stuck on one turn', name); break; } } else stuck = 0;
      }
      // scores: team members share one score
      if (s.players.some(p => p.team != null)) for (const p of s.players) { const q = s.players.find(x => x.team === p.team && x !== p); if (q && !p.out && !q.out && q.score !== p.score) bad('team partners have different scores', `${name} ${p.score} vs ${q.score}`); }
      for (const p of s.players) if (!p.out && p.score >= E.RULES.elimAt) bad('a player above the limit is still in', name);
      lastV = s.v;
    }
    if (s.phase !== 'over') unfinished++;
    else {
      const places = s.players.map(p => E.finishPlace(s, p.id)).filter(x => x != null);
      if (!places.includes(1)) bad('nobody finished first', name + ' ' + JSON.stringify(s.players.map(p => [p.score, p.out, p.outRound])));
    }
  }
  stats[name] = { unfinished, rounds };
  ok(unfinished === 0, `${name}: every match finishes`, `${unfinished} unfinished, ${rounds} rounds`);
}
for (const [what, ctx] of problems) ok(false, what, ctx);
if (!problems.size) ok(true, 'no lost, duplicated or stuck cards in any variant');

// targeted checks
{
  // a player removed in the middle of their own turn (after throwing) must not take the thrown cards with them
  const s = newMatch(4, {}); const id = s.players[s.turn].id;
  E.doThrow(s, id, [s.hands[id][0]]); E.kickPlayer(s, id);
  const nx = s.players[s.turn].id; E.doThrow(s, nx, [s.hands[nx][0]]); E.doDraw(s, nx, 'deck'); check(s, 'kick mid-turn');
  ok(cardsInPlay(s).length === E.fullDeck().length, 'removing a player after they threw keeps every card in the game', cardsInPlay(s).length + ' of ' + E.fullDeck().length);
}
{
  // everyone eliminated in the same round: sudden death, they all come back at 99 and the match goes on
  const s = newMatch(3, {}); s.players.forEach(p => p.score = 99);
  const ids = s.players.map(p => p.id); const vals = Object.fromEntries(ids.map(i => [i, 30]));
  s.turnsTaken[ids[0]] = 1; E.scoreRound(s, ids[0], vals, {});
  const back = s.players.filter(p => !p.out && p.score === 99).length;
  ok(s.phase === 'reveal' && back === 3 && s.sudden, 'when everyone goes out in the same round they play sudden death from 99', `phase ${s.phase}, back at 99: ${back}`);
}
{
  // hot potato: the joker has to be taken, and a bot can always find a legal draw
  const s = newMatch(3, { hotPotato: true }); const id = s.players[s.turn].id; const j = E.fullDeck().find(c => c[0] === 'X');
  for (const p of s.players) s.hands[p.id] = s.hands[p.id].filter(c => c !== j);
  s.deck = s.deck.filter(c => c !== j); s.pile = s.pile.filter(c => c !== j); s.avail = s.avail.filter(c => c !== j);
  s.hands[id].push(j); E.doThrow(s, id, [j]); E.doDraw(s, id, 'deck');
  const nx = s.players[s.turn].id; E.doThrow(s, nx, [s.hands[nx][0]]);
  const err = E.doDraw(s, nx, 'deck');
  ok(!!err, 'hot potato: the next player cannot draw from the deck while the Joker is up');
}

{
  // the round replay: a Nuts call leaves the full move list, starting with the face-up card and ending with the call
  const s = newMatch(4, {}); let g = 0;
  while (s.phase === 'play' && g++ < 5000) step(s);
  const lm = s.lastMoves;
  const moves = lm ? lm.m.filter(x => x.p && x.c) : [];
  ok(!!lm && lm.r === s.round && !!lm.m[0].up && lm.m[lm.m.length - 1].b != null, 'the replay of a round starts with the face-up card and ends with the call');
  ok(moves.every(x => x.c.length >= 1 && (x.g === null || typeof x.g === 'string')), 'every move in the replay has the thrown cards and the taken card (or the deck)');
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
