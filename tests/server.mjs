// Checks the game server over real WebSockets, the way the browser talks to it.
// Needs tests/devserver.mjs running (tests/run.sh starts it). Usage: node tests/server.mjs [http://localhost:8787]
const BASE = process.argv[2] || 'http://localhost:8787';
const WS = BASE.replace(/^http/, 'ws') + '/api/table/';
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || !extra ? '' : '  → ' + extra)); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const uniq = () => Math.random().toString(36).slice(2, 8);
// table codes are 4 letters; each run uses fresh ones so the tests can run against a server that has state
const code = () => Array.from({ length: 4 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('');

async function post(path, body) {
  const r = await fetch(BASE + path, { method: 'POST', body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
// one connection to a table: remembers the latest state, errors and chat
function client(tableCode, hello) {
  const c = { st: null, errs: [], chat: [], ws: new WebSocket(WS + tableCode) };
  c.send = m => c.ws.send(JSON.stringify(m));
  c.act = (a, more = {}) => c.send({ t: 'act', a, ...more });
  c.until = async (pred, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (c.st && pred(c.st)) return true; await wait(40); } return false; };
  c.ws.onmessage = e => {
    if (e.data === 'pong') return;
    const m = JSON.parse(e.data);
    if (m.t === 'state') c.st = m.s;
    if (m.t === 'err') c.errs.push(m.code || m.msg);
    if (m.t === 'chat') c.chat.push(m.m.t);
    if (m.t === 'chatlog') c.chat.push(...m.list.map(x => x.t));
  };
  c.ready = new Promise(r => { c.ws.onopen = () => { c.send({ t: 'hello', lang: 'en', ...hello }); r(); }; });
  c.close = () => c.ws.close();
  return c;
}
const player = (name) => ({ id: 'p' + uniq() + uniq(), secret: 'secret-' + uniq(), name });

// plays my turns simply (call Balls when the server allows it, otherwise throw a card and draw from the deck) until the round ends
async function playRound(c, ms = 60000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const s = c.st;
    if (s && s.phase !== 'play') return true;
    const cur = s && s.players[s.turn];
    if (s && cur && cur.id === c.id && Date.now() >= (s.startAt || 0)) {
      if (s.step === 'throw') {
        const errs = c.errs.length; c.act('balls'); await wait(150);
        if (c.st.phase === 'play' && c.errs.length > errs && c.st.step === 'throw') { c.act('throw', { cards: [c.st.hands[c.id][0]] }); await wait(150); }
      } else if (s.step === 'draw') { c.act('draw', { src: 'deck' }); await wait(150); }
    }
    await wait(60);
  }
  return false;
}

/* ---------- server is up ---------- */
const h = await fetch(BASE + '/api/health').then(r => r.json()).catch(() => null);
ok(h && h.ok, 'server answers /api/health', JSON.stringify(h));
if (!h) process.exit(1);

/* ---------- accounts ---------- */
const name = 'Test' + uniq().slice(0, 5);
const reg = await post('/api/account/register', { name, password: 'secret123' });
ok(reg.status === 200 && reg.body.token, 'register an account', JSON.stringify(reg));
const dup = await post('/api/account/register', { name, password: 'secret123' });
ok(dup.status !== 200, 'the same name cannot register twice');
const bad = await post('/api/account/login', { name, password: 'wrongpass1' });
ok(bad.status !== 200, 'wrong password is refused');
const log = await post('/api/account/login', { name, password: 'secret123' });
ok(log.status === 200 && log.body.token, 'log in');
const me = await post('/api/account/me', { token: log.body.token });
ok(me.status === 200 && me.body.user && me.body.user.name === name, 'session token works', JSON.stringify(me.body));

/* ---------- titles need the level: a new account (level 1) can't wear one ---------- */
{ const T0 = code(), tp = player('Titel');
  const C = client(T0, { ...tp, token: log.body.token, title: 'dealer', create: true, mode: 'custom', rules: {} }); C.id = tp.id; await C.ready;
  ok(await C.until(s => s.phase === 'lobby'), 'create a table with an account');
  ok(!C.st.players.find(p => p.id === tp.id).title, 'a title above your level is refused');
  C.act('look', { title: 'legend' }); await wait(300);
  ok(!C.st.players.find(p => p.id === tp.id).title, 'changing to a locked title is refused too');
  C.act('look', { back: 'calls' }); await wait(300);
  ok(!C.st.players.find(p => p.id === tp.id).back, 'an earned card back is refused before you earned it');
  C.act('leave'); C.close(); }
{ const r = await fetch(BASE + '/api/profile?n=' + name); const pr = await r.json();
  ok(r.status === 200 && pr.name === name && 'wins' in pr && 'lv' in pr, 'a player profile can be looked up', JSON.stringify(pr).slice(0, 120));
  ok(!('uid' in pr) && !('log' in pr), 'the profile does not give away the account id or match log');
  const miss = await fetch(BASE + '/api/profile?n=Nobody' + uniq().slice(0, 4));
  ok(miss.status === 404, 'an unknown name gets no profile'); }

/* ---------- a custom table: lobby, bots, a full round ---------- */
const T = code(); const hp = player('Hanna');
const H = client(T, { ...hp, create: true, mode: 'custom', rules: { pub: true, speed: 'fast' } }); H.id = hp.id; await H.ready;
ok(await H.until(s => s.phase === 'lobby'), 'create a table');
H.act('addBot'); H.act('addBot');
ok(await H.until(s => s.players.length === 3), 'add two bots');
const gp = player('Gijs');
const G = client(T, gp); G.id = gp.id; await G.ready;
ok(await G.until(s => s.players.some(p => p.id === gp.id)), 'a second player joins the lobby');
await wait(4500); // the open-table list is cached for 4 s
let list = await fetch(BASE + '/api/lobby').then(r => r.json());
ok(list.some(t => t.code === T && !t.g), 'public table shows in the open list with Join', JSON.stringify(list).slice(0, 200));
G.act('ready', { on: true }); await wait(200);
H.act('start');
ok(await H.until(s => s.phase === 'play'), 'host starts the game');
ok(H.st.hands[hp.id].every(c => c !== 'back') && H.st.hands[gp.id].every(c => c === 'back'), 'you see your own hand and nobody else\'s');
const late = client(T, player('Laat')); await late.ready; await wait(600);
ok(late.errs.includes('started'), 'joining a game that already started is refused');
late.close();

/* ---------- spectators ---------- */
const V = client(T, { watch: true, name: 'Kijker' }); await V.ready;
ok(await V.until(s => s.phase === 'play'), 'a watcher gets the game');
ok(Object.values(V.st.hands).every(h => h.every(c => c === 'back')), 'a watcher sees every hand face down');
ok(V.st.deck.every(c => c === 0), 'a watcher cannot see the deck order');
ok(await H.until(s => s.watchers === 1), 'players see 1 watching');
const before = JSON.stringify(H.st.players);
V.act('balls'); V.act('leave'); V.send({ t: 'chat', k: 'm', text: 'hi from the stands' }); await wait(400);
ok(JSON.stringify(H.st.players) === before && !H.chat.includes('hi from the stands'), 'watcher moves and chat are ignored');
H.send({ t: 'chat', k: 'm', text: 'hello watcher' }); await wait(400);
ok(V.chat.includes('hello watcher'), 'a watcher reads the chat');
G.send({ t: 'chat', k: 'r', text: '#q:gg' }); await wait(400);
ok(H.chat.includes('#q:gg'), 'a quick line reaches the other players');
V.close();
ok(await H.until(s => !s.watchers), 'the count drops when the watcher leaves');
await wait(4500);
list = await fetch(BASE + '/api/lobby').then(r => r.json());
ok(list.some(t => t.code === T && t.g === 1), 'a game in progress is listed for watching', JSON.stringify(list).slice(0, 200));

/* ---------- reconnecting keeps your seat ---------- */
const handBefore = JSON.stringify(G.st.hands[gp.id]);
G.close(); await wait(300);
const G2 = client(T, gp); G2.id = gp.id; await G2.ready;
ok(await G2.until(s => s.phase === 'play' && JSON.stringify(s.hands[gp.id]) === handBefore), 'reconnecting puts you back in your seat with the same hand');

/* ---------- play the round to the end ---------- */
const both = Promise.all([playRound(H), playRound(G2)]);
await both;
ok(H.st.phase === 'reveal' || H.st.phase === 'over', 'a round plays through to the result', H.st.phase);
ok(H.st.result && H.st.players.some(p => p.score > 0), 'the result gives out points');

/* ---------- a standard table ---------- */
const S = code(); const sp = player('Sanne');
const SC = client(S, { ...sp, create: true, mode: 'standard', rules: { startHand: 3, callMax: 15 } }); await SC.ready;
ok(await SC.until(s => s.phase === 'lobby' && s.mode === 'standard'), 'create a standard table');
ok(SC.st.rules.startHand !== 3 || SC.st.rules.callMax !== 15, 'standard tables keep the standard rules');
SC.close();

/* ---------- watching: unknown code and daily deals ---------- */
const N = client(code(), { watch: true, name: 'Kijker' }); await N.ready; await wait(500);
ok(N.errs.includes('notfound'), 'watching an unknown code fails');
const D = code(); const dp = player('Dora');
const DC = client(D, { ...dp, create: true, daily: true, token: log.body.token }); DC.id = dp.id; await DC.ready;
ok(await DC.until(s => s.daily && s.phase === 'play'), 'start today\'s daily deal');
const DV = client(D, { watch: true, name: 'Kijker' }); await DV.ready; await wait(500);
ok(DV.errs.includes('nowatch'), 'a daily deal cannot be watched');
await playRound(DC);
ok(await DC.until(s => s.phase === 'over', 12000), 'the daily deal ends after one round', DC.st.phase);
await wait(500);
const D2 = code();
const again = client(D2, { ...player('Dora'), create: true, daily: true, token: log.body.token }); await again.ready; await wait(800);
ok(again.errs.includes('dailydone'), 'an account gets one daily deal per day');

for (const c of [H, G2, DC, DV, N, again]) try { c.close(); } catch (e) {}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
