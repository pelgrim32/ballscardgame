/* ===================================================================
   Nuts game server (Cloudflare Worker + Durable Objects)
   One Table object per 4-letter code runs the whole game: it shuffles,
   deals, checks every move and sends each player only their own cards.
   The rules engine above this block is copied from index.html by build.mjs,
   so the browser (bot games) and the server always play by the same rules.
   =================================================================== */
const CORS={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'content-type'};
const json=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{'content-type':'application/json',...CORS}});
const AWAY_PLAY_MS=30000, AWAY_LOBBY_MS=60000, EMPTY_CLOSE_MS=10*60000, CHAT_KEEP=40, MAX_WATCH=20;
const ID_RE=/^[A-Za-z0-9_-]{4,40}$/;
const sid=()=>Math.random().toString(36).slice(2,10);
const clean=(t,n)=>String(t==null?'':t).replace(/[\u0000-\u001f]/g,'').trim().slice(0,n);

/* ---------- chat filter: swearing is fine, slurs are not ----------
   Each word is lowercased, accents and look-alike digits are undone (n1gg3r -> nigger), letters typed one at a time
   ("n i g g e r") are joined, and then checked against the patterns below. A hit is replaced by asterisks.
   Add a pattern here to block another word; ALLOW lists normal words that would otherwise trip a pattern. */
const SLURS=[
  /^n+i+g{2,}(a|ah|as|az|er|ers|uh|ur|ers|s)?$/, /n+i+g{2,}(a|er)s?$/, /^negro(e?s)?$/,
  /^fag{1,2}(s|ot|ots|got|gots|gy|gie)?$/, /^dykes?$/, /^trann(y|ie|ies)$/, /^retard(s|ed|ead)?$/,
  /^spics?$/, /^chinks?$/, /^gooks?$/, /^kikes?$/, /^wetbacks?$/, /^coons?$/, /^pakis?$/, /^(rag|towel)heads?$/, /^beaners?$/,
  /neger(s|in|tje|tjes)?$/, /^nikkers?$/, /^roetmop(pen)?$/, /^zwartjoekels?$/, /^flikkers$/, /^mongo(o|o)?l(en|tje|tjes)?$/, /^makak(en)?$/, /^makaken$/,
  /^(kanker|tering|tyfus|vuile?)(jood|joden|neger|negers|nikker|nikkers|mongool|mongolen|homo|homos|marokkaan|marokkanen|turk|turken)$/,
];
const SLUR_PHRASES=[/sieg\s*heil/, /heil\s*hitler/, /white\s*power/, /\b1488\b/, /\b14\s*88\b/];
const ALLOW=new Set(['snigger','sniggers','sniggered','sniggering','niggle','niggles','niggling','negeren','negeer','genegeerd','fagin']);
const LEET={'0':'o','1':'i','!':'i','|':'i','3':'e','4':'a','@':'a','5':'s','$':'s','7':'t','9':'g','6':'g','8':'b','+':'t'};
const norm=w=>w.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[0-9!|@$+]/g,c=>LEET[c]||c).replace(/[^a-z]/g,'').replace(/(.)\1{2,}/g,'$1$1');
const slurWord=w=>{ const n=norm(w); return n.length>1&&!ALLOW.has(n)&&SLURS.some(r=>r.test(n)); };
/* returns {text, hit}: the text with slurs masked */
function filterChat(text){
  let hit=false;
  const raw=String(text);
  if(SLUR_PHRASES.some(r=>r.test(raw.toLowerCase().normalize('NFKD')))){ return {text:'*'.repeat(Math.min(raw.length,12)),hit:true}; }
  const parts=raw.split(/(\s+)/);
  const words=parts.map((t,i)=>({t,i,sp:/^\s+$/.test(t)})).filter(x=>!x.sp&&x.t);
  const mask=i=>{ parts[i]=parts[i].replace(/[^\s]/g,'*'); hit=true; };
  for(let k=0;k<words.length;k++){
    const w=words[k];
    /* "flikker op" is swearing (get lost), "flikker" on its own is the slur */
    if(norm(w.t)==='flikker'){ const nx=words[k+1]; if(!nx||norm(nx.t)!=='op') mask(w.i); continue; }
    if(slurWord(w.t)){ mask(w.i); continue; }
  }
  /* letters typed one by one: n i g g e r */
  for(let k=0;k<words.length;){
    let j=k; while(j<words.length&&norm(words[j].t).length===1) j++;
    if(j-k>=3){ const joined=words.slice(k,j).map(x=>x.t).join(''); if(slurWord(joined)) for(let q=k;q<j;q++) mask(words[q].i); }
    k=Math.max(j,k+1);
  }
  /* whole message squashed together, for things like n.i.g.g.e.r */
  if(!hit&&words.length===1&&slurWord(raw)) return {text:'*'.repeat(Math.min(raw.length,12)),hit:true};
  return {text:parts.join(''),hit};
}
/* names are short, so the strongest slurs are also looked for anywhere inside them (n1gga_x, xXfaggotXx) */
const NAME_STEMS=['nigg','nigr','faggot','fagg','tranny','retard','nikker','neger','flikker','mongool','roetmop','zwartjoekel','hitler','siegheil','kike'];
const badName=n=>{ n=String(n||''); const z=norm(n); if(!ALLOW.has(z)&&!/^snigg/.test(z)&&NAME_STEMS.some(x=>z.includes(x))) return true;
  return filterChat(n).hit||slurWord(n.replace(/[^A-Za-z]/g,''))||n.split(/[_\-0-9]+/).some(x=>x&&slurWord(x)); };
/* the daily deal runs on UTC days */
const dayKey=(off=0)=>new Date(Date.now()+off*864e5).toISOString().slice(0,10);
let dailyCache=null;
async function dailyDay(st,day){
  let d=await st.get('d:'+day);
  if(!d){ d={seed:crypto.getRandomValues(new Uint32Array(1))[0],e:{}}; await st.put('d:'+day,d);
    /* keep only today and the two days before */
    const old=await st.list({prefix:'d:'}); for(const k of old.keys()) if(k<'d:'+dayKey(-2)) await st.delete(k); }
  return d;
}
function dailyBoard(d,day){
  const all=Object.values(d.e).sort((a,b)=>a.p-b.p||a.t-b.t||a.at-b.at);
  return {day,count:all.length,top:all.slice(0,20).map(x=>({n:x.n,p:x.p,t:x.t,w:x.w}))};
}

let lobbyCache=null, usageCache=null;
/* today's use of the Cloudflare free plan, read from Cloudflare's analytics (needs the ANALYTICS_TOKEN and ACCOUNT_ID secrets) */
const FREE={workerRequests:100000,doRequests:100000,doGbSeconds:13000,rowsRead:5000000,rowsWritten:100000,storedBytes:5e9};
async function usage(env){
  if(!env.ANALYTICS_TOKEN||!env.ACCOUNT_ID) return {configured:false,limits:FREE};
  if(usageCache&&Date.now()-usageCache.at<60000) return usageCache.data;
  const day=new Date().toISOString().slice(0,10), start=day+'T00:00:00Z', end=new Date().toISOString();
  const q=async(dataset,filter,sel)=>{
    const query=`query{viewer{accounts(filter:{accountTag:"${env.ACCOUNT_ID}"}){${dataset}(limit:10000,filter:${filter}){${sel}}}}}`;
    try{
      const r=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+env.ANALYTICS_TOKEN},body:JSON.stringify({query})});
      const j=await r.json(); if(j.errors&&j.errors.length) return {error:j.errors[0].message};
      return {rows:j.data.viewer.accounts[0][dataset]||[]};
    }catch(e){ return {error:String(e.message||e)}; }
  };
  const total=(res,pick)=>res.rows?res.rows.reduce((a,x)=>a+(pick(x)||0),0):null;
  const dt=`{datetime_geq:"${start}",datetime_leq:"${end}"}`, dd=`{date_geq:"${day}",date_leq:"${day}"}`;
  const [w,inv,act,rows,units,sto]=await Promise.all([
    q('workersInvocationsAdaptive',dt,'sum{requests}'),
    q('durableObjectsInvocationsAdaptiveGroups',dd,'sum{requests}'),
    q('durableObjectsPeriodicGroups',dd,'sum{activeTime}'),
    q('durableObjectsPeriodicGroups',dd,'sum{rowsRead rowsWritten}'),
    q('durableObjectsPeriodicGroups',dd,'sum{storageReadUnits storageWriteUnits}'),
    q('durableObjectsStorageGroups',dd,'max{storedBytes}')
  ]);
  const data={configured:true,day,limits:FREE,at:Date.now(),
    used:{
      workerRequests:total(w,x=>x.sum&&x.sum.requests),
      doRequests:total(inv,x=>x.sum&&x.sum.requests),
      /* activeTime is in microseconds; Durable Objects are billed at 128 MB */
      doGbSeconds:act.rows?Math.round(total(act,x=>x.sum&&x.sum.activeTime)/1e6*0.128):null,
      rowsRead:rows.rows?total(rows,x=>x.sum&&x.sum.rowsRead):total(units,x=>x.sum&&x.sum.storageReadUnits),
      rowsWritten:rows.rows?total(rows,x=>x.sum&&x.sum.rowsWritten):total(units,x=>x.sum&&x.sum.storageWriteUnits),
      storedBytes:sto.rows?Math.max(0,...sto.rows.map(x=>x.max&&x.max.storedBytes||0)):null
    },
    errors:Object.fromEntries(Object.entries({w,inv,act,rows,units,sto}).filter(([k,v])=>v.error).map(([k,v])=>[k,v.error]))};
  usageCache={at:Date.now(),data}; return data;
}
export default {
  async fetch(req, env){
    try{ return await route(req, env); }
    catch(e){ console.error('request failed', e && e.stack || e); return json({error:'server error', detail:String(e && e.message || e)},500); }
  }
};
async function route(req, env){
  {
    const url=new URL(req.url);
    if(req.method==='OPTIONS') return new Response(null,{status:204,headers:CORS});
    const acc=url.pathname.match(/^\/api\/account\/(register|login|me|logout|delete|password)$/);
    if(acc){
      if(req.method!=='POST') return json({error:'Use POST.'},405);
      const r=await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts')).fetch('https://acct/'+acc[1],{method:'POST',body:await req.text()});
      return new Response(await r.text(),{status:r.status,headers:{'content-type':'application/json',...CORS}});
    }
    /* developer tools: only the account with the dev role gets past the check */
    const adm=url.pathname.match(/^\/api\/admin\/(usage|get|save|list|ach|reports)$/);
    if(adm){
      if(req.method!=='POST') return json({error:'Use POST.'},405);
      const body=await req.text(); let b={}; try{ b=JSON.parse(body)||{}; }catch(e){}
      const acct=env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts'));
      const who=await acct.fetch('https://acct/verify',{method:'POST',body:JSON.stringify({token:b.token})});
      const me=who.ok?await who.json():null;
      if(!me||!me.dev) return json({error:'forbidden'},403);
      if(adm[1]==='usage') return json(await usage(env));
      const r=await acct.fetch('https://acct/admin-'+adm[1],{method:'POST',body});
      return new Response(await r.text(),{status:r.status,headers:{'content-type':'application/json',...CORS}});
    }
    if(url.pathname==='/api/daily'){
      /* today's daily deal board: asked by every home screen, so keep a copy for 20 s */
      const now=Date.now();
      if(!dailyCache||now-dailyCache.at>20000||dailyCache.day!==dayKey()){
        const r=await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts')).fetch('https://acct/daily-board',{method:'POST',body:'{}'});
        dailyCache={at:now,day:dayKey(),text:await r.text()};
      }
      return new Response(dailyCache.text,{headers:{'content-type':'application/json',...CORS}});
    }
    if(url.pathname==='/api/profile'){
      const n=url.searchParams.get('n')||''; if(!/^[A-Za-z0-9_-]{3,14}$/.test(n)) return json({error:'bad'},400);
      const r=await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts')).fetch('https://acct/profile',{method:'POST',body:JSON.stringify({name:n})});
      return new Response(await r.text(),{status:r.status,headers:{'content-type':'application/json','cache-control':'max-age=30',...CORS}});
    }
    if(url.pathname==='/api/lobby'){
      /* the open-table list is asked for every 20 s by every open home screen: keep a copy for a few seconds */
      const now=Date.now();
      if(!lobbyCache||now-lobbyCache.at>4000){
        const r=await env.LOBBY.get(env.LOBBY.idFromName('lobby')).fetch('https://lobby/list');
        lobbyCache={at:now,text:await r.text()};
      }
      return new Response(lobbyCache.text,{headers:{'content-type':'application/json',...CORS}});
    }
    const m=url.pathname.match(/^\/api\/table\/([A-Z]{4})$/);
    if(m){
      if(req.headers.get('Upgrade')!=='websocket') return json({error:'Use a WebSocket to join a table.'},426);
      return env.TABLE.get(env.TABLE.idFromName(m[1])).fetch(req);
    }
    if(url.pathname==='/'||url.pathname==='/api/health') return json({ok:true,game:'nuts',version:VERSION});
    return json({error:'not found'},404);
  }
}

/* ---------- accounts: name + scrambled password + win/loss record, nothing else ----------
   Passwords are stored as PBKDF2 hashes; sessions as hashes of a random token. */
const enc=new TextEncoder();
const b64u=buf=>{ let t=''; for(const x of new Uint8Array(buf)) t+=String.fromCharCode(x); return btoa(t).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); };
const sha256=async t=>b64u(await crypto.subtle.digest('SHA-256',enc.encode(t)));
async function pwHash(pw,salt){ const k=await crypto.subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveBits']); return b64u(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},k,256)); }
const NAME_RE=/^[A-Za-z0-9_-]{3,14}$/, SESSION_MS=180*864e5;
const ACH_IDS=['a69','a69x2','a100','w0','w1','w2','w3','w4','j1','j2','j4','t3j','t4','tj','tjj','t2j','flawless',
  'win1','nuts1','quick','gotcha','oops','comeback','survivor','m10','m50',
  's5','s10','s25','out1','vsdev','beatdev','poker','t4j','early','second','sudden','red','greedy','all'];
/* poker hands to collect (best hand you hold). Jokers aren't wild: two Jokers are a pair, but they never make a straight or flush */
/* accounts from before levels start with XP for what they already did */
const xpOf=u=>u.xp!=null?u.xp:(u.played||0)*120+(u.wins||0)*100+Object.keys(u.ach||{}).length*XP.ach;
/* earned card backs: how full someone's back is, sent with the player so everyone sees the same */
const setFill=(p,e)=>{ const f=p.back?backFill(p.back,e):null; if(f!=null) p.fill=Math.round(f*100)/100; else delete p.fill; };
const POKER=['pair','twopair','trips','straight','flush','fullhouse','quads','straightflush','royal'];
function pokerHand(hand){
  const cs=(hand||[]).filter(c=>rank(c)!=='X'), by={}, su={};
  for(const c of hand||[]) by[rank(c)]=(by[rank(c)]||0)+1;
  for(const c of cs) (su[suit(c)]=su[suit(c)]||[]).push(c);
  const num=r=>({A:1,J:11,Q:12,K:13})[r]||+r;
  const vals=list=>{ const v=new Set(); for(const c of list){ const n=num(rank(c)); v.add(n); if(n===1) v.add(14); } return v; };
  const run=(v,lo)=>[0,1,2,3,4].every(k=>v.has(lo+k));
  const straight=list=>{ const v=vals(list); for(let lo=10;lo>=1;lo--) if(run(v,lo)) return lo; return 0; };
  const n=Object.values(by).sort((a,b)=>b-a);
  let sf=0; for(const list of Object.values(su)) if(list.length>=5) sf=Math.max(sf,straight(list));
  if(sf===10) return 'royal';
  if(sf) return 'straightflush';
  if(n[0]>=4) return 'quads';
  if(n[0]>=3&&n[1]>=2) return 'fullhouse';
  if(Object.values(su).some(l=>l.length>=5)) return 'flush';
  if(straight(cs)) return 'straight';
  if(n[0]>=3) return 'trips';
  if(n[0]>=2&&n[1]>=2) return 'twopair';
  if(n[0]>=2) return 'pair';
  return null;
}
/* the developer account: created on first use, before anyone else can take the name.
   Only a salted PBKDF2 hash is stored here, never the password. */
const DEV_SEED={key:'u:giel',user:{uid:'dev-giel',name:'giel',role:'dev',salt:'WMnmARFKRbPGMB2dE04Iow',hash:'GN8sQ2k_-Ob78uQMogpmAI-cnRdmCvIRjBog4zz956g',wins:0,losses:0,played:0}};
/* compare two hashes without leaking how many characters matched */
const same=(a,b)=>{ if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length) return false; let x=0; for(let i=0;i<a.length;i++) x|=a.charCodeAt(i)^b.charCodeAt(i); return x===0; };
export class Accounts {
  constructor(ctx){ this.ctx=ctx; }
  async fetch(req){
    const st=this.ctx.storage, path=new URL(req.url).pathname.slice(1);
    if(!this.seeded){ this.seeded=true; if(!(await st.get(DEV_SEED.key))) await st.put(DEV_SEED.key,{...DEV_SEED.user,created:Date.now()}); }
    let b={}; try{ b=await req.json()||{}; }catch(e){}
    const out=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{'content-type':'application/json'}});
    const no=(code,status=400)=>out({error:code},status);
    const earnedOf=u=>({calls:Math.max(0,((u.st||{}).calls||0)-((u.st||{}).falseB||0)),wins:u.wins||0});
    /* the achievement once called balls1 is now nuts1; the old key stays until the old page is gone */
    const migAch=u=>{ if(u&&u.ach&&u.ach.balls1&&!u.ach.nuts1) u.ach.nuts1=u.ach.balls1; return u; };
    const pub=u=>(migAch(u),{name:u.name,wins:u.wins||0,losses:u.losses||0,played:u.played||0,since:u.created,ach:u.ach||{},dev:u.role==='dev',streak:u.streak||0,best:u.best||0,poker:u.poker||{},log:u.log||[],st:u.st||{},xp:xpOf(u)});
    /* unlock achievements; "all" follows once every other one is in, apart from the hidden ones about meeting giel */
    const grant=(u,ids)=>{
      u.ach=u.ach||{}; migAch(u); const fr=[];
      const x0=xpOf(u);
      for(const a of ids) if(ACH_IDS.includes(a)&&a!=='all'&&!u.ach[a]){ u.ach[a]=Date.now(); fr.push(a); }
      const need=ACH_IDS.filter(a=>a!=='all'&&!ACH_HIDDEN.includes(a));
      if(!u.ach.all&&need.every(a=>u.ach[a])){ u.ach.all=Date.now(); fr.push('all'); }
      u.xp=x0+fr.reduce((n,a)=>n+achXP(a),0);
      return fr;
    };
    const keyOf=n=>'u:'+String(n||'').toLowerCase();
    const session=async tok=>{
      if(typeof tok!=='string'||tok.length<20||tok.length>100) return null;
      const se=await st.get('s:'+await sha256(tok)); if(!se||se.exp<Date.now()) return null;
      const u=await st.get(se.key); return u&&u.uid===se.uid?u:null;
    };
    const newSession=async u=>{ const tok=b64u(crypto.getRandomValues(new Uint8Array(32))); await st.put('s:'+await sha256(tok),{uid:u.uid,key:keyOf(u.name),exp:Date.now()+SESSION_MS}); return tok; };
    const pwOk=pw=>typeof pw==='string'&&pw.length>=8&&pw.length<=100;
    const pwRight=async(u,pw)=>typeof pw==='string'&&same(await pwHash(pw,u.salt),u.hash);
    switch(path){
      case 'register': {
        const name=String(b.name||'').trim();
        if(!NAME_RE.test(name)) return no('name');
        if(badName(name)) return no('badname');
        if(!pwOk(b.password)) return no('pw');
        if(await st.get(keyOf(name))) return no('taken',409);
        const salt=b64u(crypto.getRandomValues(new Uint8Array(16)));
        const u={uid:sid()+sid(),name,salt,hash:await pwHash(b.password,salt),created:Date.now(),wins:0,losses:0,played:0};
        await st.put(keyOf(name),u);
        return out({token:await newSession(u),user:pub(u)});
      }
      case 'login': {
        const u=await st.get(keyOf(String(b.name||'').trim()));
        if(!u||typeof b.password!=='string') return no('login',401);
        if(u.lockUntil&&u.lockUntil>Date.now()) return no('locked',429);
        if(!await pwRight(u,b.password)){
          u.fails=(u.fails||0)+1; if(u.fails>=8){ u.lockUntil=Date.now()+5*60e3; u.fails=0; }
          await st.put(keyOf(u.name),u); return no('login',401);
        }
        if(u.fails||u.lockUntil){ delete u.fails; delete u.lockUntil; await st.put(keyOf(u.name),u); }
        return out({token:await newSession(u),user:pub(u)});
      }
      case 'me': { const u=await session(b.token); return u?out({user:pub(u)}):no('auth',401); }
      case 'logout': { if(typeof b.token==='string') await st.delete('s:'+await sha256(b.token)); return out({ok:true}); }
      case 'delete': {
        const u=await session(b.token); if(!u) return no('auth',401);
        if(!await pwRight(u,b.password)) return no('login',401);
        await st.delete(keyOf(u.name)); await st.delete('s:'+await sha256(b.token));
        return out({ok:true});
      }
      /* only reachable from game tables, never from the internet */
      case 'password': {
        const u=await session(b.token); if(!u) return no('auth',401);
        if(!await pwRight(u,b.password)) return no('login',401);
        if(!pwOk(b.next)) return no('pw');
        u.salt=b64u(crypto.getRandomValues(new Uint8Array(16))); u.hash=await pwHash(b.next,u.salt);
        await st.put(keyOf(u.name),u); return out({ok:true});
      }
      case 'verify': { const u=await session(b.token); return u?out({uid:u.uid,name:u.name,dev:u.role==='dev',ach:Object.keys(u.ach||{}).length,xp:xpOf(u),poker:Object.keys(u.poker||{}),earned:earnedOf(u)}):no('auth',401); }
      /* ---- daily deal: one secret seed per day, one go per account ---- */
      case 'daily-seed': {
        const day=dayKey(), d=await dailyDay(st,day);
        const done=b.uid&&d.e[b.uid]?d.e[b.uid]:null;
        return out({day,seed:d.seed,done});
      }
      case 'daily-result': {
        const day=String(b.day||''); if(day!==dayKey()&&day!==dayKey(-1)) return out({ok:false});
        const d=await dailyDay(st,day), u=await st.get(keyOf(b.name));
        if(!u||u.uid!==b.uid) return out({ok:false});
        if(!d.e[u.uid]){ d.e[u.uid]={n:u.name,p:Math.round(Number(b.pts)||0),t:Math.max(0,Math.round(Number(b.turns)||0)),w:!!b.won,at:Date.now()}; await st.put('d:'+day,d); }
        return out({ok:true,mine:d.e[u.uid],board:dailyBoard(d,day)});
      }
      /* a player's public profile, shown when someone taps them at a table: no uid, no match log */
      case 'profile': { const u=await st.get(keyOf(String(b.name||''))); if(!u) return no('nouser',404); const t=u.st||{};
        const ach=Object.entries(u.ach||{}).sort((a,c)=>c[1]-a[1]).map(x=>x[0]);
        return out({name:u.name,lv:lvlInfo(xpOf(u)).lv,wins:u.wins||0,losses:u.losses||0,played:u.played||0,best:u.best||0,since:u.created,
          achN:ach.length,ach:ach.slice(0,6),calls:Math.max(0,(t.calls||0)-(t.falseB||0)),falseB:t.falseB||0,rw:t.rw||0,rounds:t.rounds||0,dev:u.role==='dev'}); }
      case 'daily-board': { const day=dayKey(), d=await dailyDay(st,day); return out(dailyBoard(d,day)); }
      /* ---- reports from the chat: kept for the dev, newest first, last 100 ---- */
      case 'report': {
        const r=b.r&&typeof b.r==='object'?b.r:null; if(!r) return no('bad');
        /* one key per report, so reports that arrive together never overwrite each other */
        const at=Date.now();
        await st.put('r:'+String(at).padStart(15,'0')+':'+sid(),{at,code:clean(r.code,4),by:clean(r.by,14),byAcct:!!r.byAcct,who:clean(r.who,14),whoAcct:!!r.whoAcct,why:clean(r.why,40),lines:(Array.isArray(r.lines)?r.lines:[]).slice(-10).map(x=>clean(x,150))});
        const all=await st.list({prefix:'r:'}); if(all.size>120){ const old=[...all.keys()].slice(0,all.size-100); await st.delete(old); }
        return out({ok:true});
      }
      case 'admin-reports': { const all=await st.list({prefix:'r:',reverse:true,limit:100}); return out({reports:[...all.values()]}); }
      /* admin-*: the worker has already checked that the caller is the dev account */
      case 'admin-list': {
        const all=await st.list({prefix:'u:',limit:1000}); const users=[];
        for(const u of all.values()) users.push({name:u.name,wins:u.wins||0,losses:u.losses||0,played:u.played||0,ach:Object.keys(u.ach||{}).length,dev:u.role==='dev',created:u.created});
        users.sort((a,b)=>b.played-a.played||a.name.localeCompare(b.name));
        return out({users,count:users.length});
      }
      case 'admin-ach': {
        const u=await st.get(keyOf(b.name)); if(!u) return no('nouser',404);
        if(!ACH_IDS.includes(b.id)) return no('noach');
        u.ach={...(u.ach||{})}; if(b.on) u.ach[b.id]=u.ach[b.id]||Date.now(); else delete u.ach[b.id];
        await st.put(keyOf(u.name),u);
        return out({user:{...pub(u),uid:u.uid,role:u.role||'player'}});
      }
      case 'admin-get': { const u=await st.get(keyOf(b.name)); return u?out({user:{...pub(u),uid:u.uid,role:u.role||'player'}}):no('nouser',404); }
      case 'admin-save': {
        const u=await st.get(keyOf(b.name)); if(!u) return no('nouser',404);
        const p=b.patch||{}, int=v=>Math.max(0,Math.min(1e6,Math.floor(Number(v)||0)));
        for(const k of ['wins','losses','played','streak','best','xp']) if(k in p) u[k]=int(p[k]);
        if(p.ach&&typeof p.ach==='object'){ const a={}; for(const id of ACH_IDS) if(p.ach[id]) a[id]=u.ach&&u.ach[id]||Date.now(); u.ach=a; }
        if(p.poker&&typeof p.poker==='object'){ const a={}; for(const h of POKER) if(p.poker[h]) a[h]=u.poker&&u.poker[h]||Date.now(); u.poker=a; }
        await st.put(keyOf(u.name),u);
        return out({user:{...pub(u),uid:u.uid,role:u.role||'player'}});
      }
      case 'achieve': {
        const u=await st.get(keyOf(b.name)); if(!u||u.uid!==b.uid) return out({fresh:[]});
        const ids=(Array.isArray(b.ids)?b.ids:[]).slice(0,40); let changed=false;
        u.poker=u.poker||{};
        const freshPoker=[];
        for(const h of (Array.isArray(b.poker)?b.poker:[])) if(POKER.includes(h)&&!u.poker[h]){ u.poker[h]=Date.now(); changed=true; freshPoker.push(h); }
        if(POKER.every(h=>u.poker[h])) ids.push('poker');
        const fresh=grant(u,ids);
        if(fresh.length||changed) await st.put(keyOf(u.name),u);
        return out({fresh,freshPoker,user:pub(u)});
      }
      case 'result': {
        const done={}, fresh={};
        for(const r of (Array.isArray(b.results)?b.results:[])){
          const u=await st.get(keyOf(r.name)); if(!u||u.uid!==r.uid||done[u.uid]) continue;
          let fr=[];
          if(r.counted!==false){
            u.played=(u.played||0)+1; if(r.win) u.wins=(u.wins||0)+1; else u.losses=(u.losses||0)+1;
            u.streak=r.win?(u.streak||0)+1:0; u.best=Math.max(u.best||0,u.streak);
            const ids=[]; for(const [n,a] of [[10,'m10'],[50,'m50']]) if(u.played>=n) ids.push(a);
            for(const [n,a] of [[5,'s5'],[10,'s10'],[25,'s25']]) if(u.streak>=n) ids.push(a);
            fr=grant(u,ids);
          }
          if(r.xp>0){ const before=lvlInfo(xpOf(u)).lv; u.xp=xpOf(u)+Math.min(2000,Math.round(Number(r.xp)||0)); r.lvUp=lvlInfo(u.xp).lv>before?lvlInfo(u.xp).lv:0; }
          /* play stats from Standard tables: calls, false calls, hand when calling, rounds won, what you throw */
          if(r.st&&typeof r.st==='object'){ const t=u.st=u.st||{}, n=v=>Math.max(0,Math.min(1e5,Math.round(Number(v)||0)));
            for(const k of ['calls','falseB','callSum','rw','rounds']) t[k]=(t[k]||0)+(k==='callSum'?Math.round(Number(r.st[k])||0):n(r.st[k]));
            t.thr=t.thr||{}; for(const [k,v] of Object.entries(r.st.thr||{})) if(/^(A|[2-9]|10|J|Q|K|X)$/.test(k)) t.thr[k]=(t.thr[k]||0)+n(v); }
          /* match log: the last 5 online matches, counted or not */
          if(r.entry&&typeof r.entry==='object') u.log=[r.entry,...(u.log||[])].slice(0,5);
          await st.put(keyOf(u.name),u); done[u.uid]={...pub(u),gained:r.xp>0?Math.round(r.xp):0,lvUp:r.lvUp||0}; fresh[u.uid]=fr;
        }
        return out({users:done,fresh});
      }
    }
    return no('nope',404);
  }
}

/* ---------- public table list ---------- */
export class Lobby {
  constructor(ctx){ this.ctx=ctx; }
  async fetch(req){
    let list=(await this.ctx.storage.get('list'))||{};
    const now=Date.now();
    for(const k of Object.keys(list)) if(now-(list[k].at||0)>2*3600e3) delete list[k];
    if(req.method==='POST'){
      const b=await req.json();
      if(b&&/^[A-Z]{4}$/.test(b.code)){ if(b.drop) delete list[b.code]; else list[b.code]={n:clean(b.info.n,14),p:b.info.p|0,m:b.info.m|0,s:clean(b.info.s,80),k:b.info.k==='s'?'s':'c',g:b.info.g?1:0,at:now}; }
      await this.ctx.storage.put('list',list);
      return new Response('ok');
    }
    return new Response(JSON.stringify(Object.entries(list).map(([code,x])=>({code,...x}))),{headers:{'content-type':'application/json'}});
  }
}

/* ---------- one game table ---------- */
export class Table {
  constructor(ctx, env){
    this.ctx=ctx; this.env=env; this.loaded=false; this.saved={};
    /* heartbeat: the runtime answers "ping" with "pong" itself, so it costs no request and doesn't wake the table */
    try{ if(typeof WebSocketRequestResponsePair!=='undefined') ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong')); }catch(e){}
  }

  async load(){
    if(this.loaded) return;
    const got=await this.ctx.storage.get(['s','sec','chat','meta']);
    this.s=got.get('s')||null; this.sec=got.get('sec')||{}; this.chat=got.get('chat')||[]; this.meta=got.get('meta')||{away:{},listed:null,code:null};
    for(const k of ['s','sec','chat','meta']) if(got.has(k)) this.saved[k]=JSON.stringify(got.get(k));
    this.loaded=true;
  }
  /* every key written is a "row written" on the free plan (100k a day), so only write what changed */
  async save(){
    const out={};
    for(const [k,v] of Object.entries({s:this.s,sec:this.sec,chat:this.chat,meta:this.meta})){ const j=JSON.stringify(v); if(this.saved[k]!==j){ out[k]=v; this.saved[k]=j; } }
    if(Object.keys(out).length) await this.ctx.storage.put(out);
  }

  async fetch(req){
    const code=(new URL(req.url).pathname.match(/([A-Z]{4})$/)||[])[1];
    await this.load();
    if(code&&!this.meta.code){ this.meta.code=code; }
    const pair=new WebSocketPair(); const [client,server]=Object.values(pair);
    this.ctx.acceptWebSocket(server);
    return new Response(null,{status:101,webSocket:client});
  }

  /* ---- sockets ---- */
  sockets(){ return this.ctx.getWebSockets(); }
  att(ws){ try{ return ws.deserializeAttachment()||{}; }catch(e){ return {}; } }
  online(id,except){ return this.sockets().some(w=>w!==except&&this.att(w).id===id&&w.readyState===1); }
  sendTo(ws,o){ try{ ws.send(JSON.stringify(o)); }catch(e){} }
  err(ws,msg,code){ this.sendTo(ws,{t:'err',msg,code}); }
  view(id){
    const s=this.s, v=JSON.parse(JSON.stringify(s));
    v.hands={}; for(const [pid,h] of Object.entries(s.hands||{})) v.hands[pid]=pid===id?h.slice():h.map(()=> 'back');
    v.deck=(s.deck||[]).map(()=>0); delete v.seed;
    v.now=Date.now(); v.watchers=this.watchers();
    return v;
  }
  broadcast(){ if(!this.s) return; for(const ws of this.sockets()){ const a=this.att(ws); if(ws.readyState!==1) continue; if(a.id) this.sendTo(ws,{t:'state',s:this.view(a.id)}); else if(a.watch) this.sendTo(ws,{t:'state',s:this.view(null)}); } }
  /* spectators: connected sockets that watch without a seat; they only ever get the face-down view */
  watchers(){ return this.sockets().filter(w=>w.readyState===1&&this.att(w).watch).length; }
  humans(){ return this.s?this.s.players.filter(p=>!p.bot):[]; }

  async webSocketMessage(ws,raw){
    await this.load();
    let m; try{ m=JSON.parse(raw); }catch(e){ return; }
    if(!m||typeof m!=='object') return;
    lang=m.lang==='nl'||this.att(ws).lang==='nl'?'nl':'en';
    if(m.t==='hello') return m.watch?this.watch(ws,m):this.hello(ws,m);
    const a=this.att(ws); if(a.watch) return; if(!a.id||!this.s){ return this.err(ws,L('Join the table first.','Doe eerst mee aan de tafel.')); }
    if(m.t==='chat') return this.chatMsg(ws,a,m);
    if(m.t==='report') return this.report(ws,a,m);
    if(m.t==='act') return this.action(ws,a,m);
  }

  async hello(ws,m){
    const id=String(m.id||''), secret=String(m.secret||'');
    let name=clean(m.name,14)||'Player'; if(badName(name)) name='Player';
    if(!ID_RE.test(id)||secret.length<8) return this.err(ws,'Bad hello.');
    let account=null;
    if(m.token){ try{ const r=await this.acctStub().fetch('https://acct/verify',{method:'POST',body:JSON.stringify({token:String(m.token)})}); if(r.ok) account=await r.json(); }catch(e){} }
    if(account) name=account.name;
    const code=this.meta.code;
    if(m.create&&m.daily){
      /* daily deal: you and three bots, standard rules, one round from today's seed */
      if(this.s&&this.humans().some(p=>this.online(p.id,ws))) return this.err(ws,'That code is taken.','exists');
      const r=await this.acctStub().fetch('https://acct/daily-seed',{method:'POST',body:JSON.stringify({uid:account&&account.uid})});
      const d=await r.json();
      if(account&&d.done) return this.err(ws,L('You already played today\'s deal.','Je hebt de deal van vandaag al gespeeld.'),'dailydone');
      const bots=[['bd1','Priya'],['bd2','Malik'],['bd3','Grace']].map(([bid,n])=>({id:bid,name:n,score:0,out:false,bot:true,lvl:'normal'}));
      this.s={v:1,phase:'lobby',host:id,code,mode:'standard',daily:{day:d.day},seed:d.seed>>>0,players:[{id,name,score:0,out:false},...bots],round:0,dealer:3,log:[],v_round:1,created:Date.now(),rules:standardize(sanitizeRules({speed:'normal',autoNext:false})),stats:{},history:[]};
      this.sec={}; this.chat=[]; this.meta.away={}; this.meta.listed=null; this.meta.recorded=null; this.meta.achT={}; this.meta.pokerSeen={}; this.meta.thr={};
      useRules(this.s); startRound(this.s);
    }
    else if(m.create){
      const live=this.s&&this.humans().some(p=>this.online(p.id,ws));
      if(live) return this.err(ws,'That code is taken.','exists');
      /* Standard tables count for stats and achievements and always play the standard card rules */
      const tmode=m.mode==='standard'?'standard':'custom';
      const rules=tmode==='standard'?standardize(sanitizeRules(m.rules)):sanitizeRules(m.rules);
      this.s={v:1,phase:'lobby',host:id,code,mode:tmode,players:[{id,name,score:0,out:false}],round:0,dealer:0,log:[],v_round:0,created:Date.now(),rules,stats:{},history:[]};
      this.sec={}; this.chat=[]; this.meta.away={}; this.meta.listed=null; this.meta.sum=clean(m.sum,80);
    }
    const s=this.s;
    if(!s) return this.err(ws,L(`No table with code ${code}.`,`Er is geen tafel met code ${code}.`),'notfound');
    if(this.sec[id]&&this.sec[id]!==secret) return this.err(ws,L('That seat belongs to someone else.','Die plek is van iemand anders.'),'secret');
    let p=s.players.find(x=>x.id===id);
    if(!p){
      if(s.phase!=='lobby') return this.err(ws,L('That game has already started.','Dat spel is al begonnen.'),'started');
      const mx=deriveRules(s.rules).maxPlayers;
      if(s.players.length>=mx) return this.err(ws,L(`That table is full (${mx} players).`,`Die tafel is vol (${mx} spelers).`),'full');
      p={id,name,score:0,out:false}; s.players.push(p); s.v++;
    }
    this.sec[id]=secret; delete this.meta.away[id]; if(p.left){ delete p.left; }
    this.meta.acct=this.meta.acct||{};
    if(account){ this.meta.acct[id]={uid:account.uid,name:account.name,ach:account.ach||0,lv:lvlInfo(account.xp||0).lv,earned:account.earned||{},poker:Array.isArray(account.poker)?account.poker:[]}; p.name=account.name; p.acct=true; p.lv=lvlInfo(account.xp||0).lv; if(account.dev) p.dev=true; else delete p.dev;
      /* title: checked against the level this account has right now */
      if(m.title&&titleOK(String(m.title),p.lv)) p.title=String(m.title); else delete p.title;
      if(s.phase==='lobby'||!p.back){ if(m.back&&m.back!=='std'&&backOK(String(m.back),account.ach||0,account.earned)) p.back=String(m.back); else delete p.back; setFill(p,account.earned); if(m.nc&&m.nc!=='std'&&ncOK(String(m.nc),account.ach||0)) p.nc=String(m.nc); else delete p.nc; } }
    else if(s.phase==='lobby'){ delete this.meta.acct[id]; delete p.acct; delete p.dev; delete p.lv; delete p.title; }
    ws.serializeAttachment({id,lang:m.lang==='nl'?'nl':'en'});
    await this.save();
    this.sendTo(ws,{t:'chatlog',list:this.chat});
    this.broadcast(); await this.listing(); await this.schedule();
  }

  async watch(ws,m){
    const s=this.s, code=this.meta.code;
    if(!s) return this.err(ws,L(`No table with code ${code}.`,`Er is geen tafel met code ${code}.`),'notfound');
    /* everyone plays the same daily deal, so watching one would spoil it */
    if(s.daily) return this.err(ws,L('You can\'t watch a daily deal.','Je kunt niet meekijken bij een dagelijkse deal.'),'nowatch');
    if(this.watchers()>=MAX_WATCH) return this.err(ws,L('Too many people are watching this table.','Er kijken al te veel mensen mee aan deze tafel.'),'nowatch');
    ws.serializeAttachment({watch:true,lang:m.lang==='nl'?'nl':'en'});
    this.sendTo(ws,{t:'chatlog',list:this.chat});
    this.broadcast();
  }

  async chatMsg(ws,a,m){
    let t=clean(m.text,140); if(!t) return;
    const k=m.k==='r'?'r':'m';
    const p=this.s.players.find(x=>x.id===a.id); if(!p) return;
    const strikes=(this.meta.slur=this.meta.slur||{});
    if(strikes[a.id]>=3) return this.err(ws,L('Your chat is off at this table.','Je chat staat uit aan deze tafel.'));
    if(k==='m'){ const f=filterChat(t); if(f.hit){ t=f.text; strikes[a.id]=(strikes[a.id]||0)+1;
      if(strikes[a.id]===3){ this.err(ws,L('That was the third slur. Your chat is off at this table.','Dat was de derde keer. Je chat staat uit aan deze tafel.'));
        try{ await this.acctStub().fetch('https://acct/report',{method:'POST',body:JSON.stringify({r:{code:this.s.code||this.meta.code,by:'Chat filter',byAcct:false,who:p.name,whoAcct:!!p.acct,why:'slurs',lines:[m.text].map(x=>clean(x,140))}})}); }catch(e){} }
      else this.err(ws,L('Slurs are blocked here.','Scheldwoorden over afkomst, geloof, geaardheid of beperking worden hier geblokkeerd.')); } }
    const now=Date.now();
    if(this.meta.lastChat&&this.meta.lastChat[a.id]&&now-this.meta.lastChat[a.id]<400) return;
    (this.meta.lastChat=this.meta.lastChat||{})[a.id]=now;
    const msg={k,id:a.id,n:p.name,t,at:now,key:now.toString(36)+sid()}; if(p.dev) msg.dev=true; if(p.nc) msg.nc=p.nc;
    if(k==='m'){ this.chat.push(msg); if(this.chat.length>CHAT_KEEP) this.chat=this.chat.slice(-CHAT_KEEP); await this.save(); }
    for(const w of this.sockets()){ const x=this.att(w); if((x.id||x.watch)&&w.readyState===1) this.sendTo(w,{t:'chat',m:msg}); }
  }

  /* report a player: up to 3 reports per person per table, with that player's last chat lines */
  async report(ws,a,m){
    const s=this.s, who=s.players.find(p=>p.id===m.id&&!p.bot), by=s.players.find(p=>p.id===a.id);
    if(!who||!by||who.id===by.id) return;
    const n=(this.meta.rep=this.meta.rep||{})[a.id]||0; if(n>=3) return this.sendTo(ws,{t:'reported'});
    this.meta.rep[a.id]=n+1; await this.save();
    const lines=this.chat.filter(c=>c.id===who.id&&c.k==='m').slice(-10).map(c=>c.t);
    try{ await this.acctStub().fetch('https://acct/report',{method:'POST',body:JSON.stringify({r:{code:s.code||this.meta.code,by:by.name,byAcct:!!by.acct,who:who.name,whoAcct:!!who.acct,why:m.why,lines}})}); }catch(e){}
    this.sendTo(ws,{t:'reported'});
  }

  async action(ws,a,m){
    const s=this.s, id=a.id, me=s.players.find(p=>p.id===id), host=s.host===id;
    useRules(s);
    const fail=msg=>{ this.err(ws,msg); return true; };
    let err=null;
    switch(m.a){
      case 'throw': { if(!Array.isArray(m.cards)) return; const cs=m.cards.map(String).slice(0,12); err=doThrow(s,id,cs); if(!err){ movedSelf(s,id); this.achThrow(id,cs); const t=((this.meta.thr=this.meta.thr||{})[id]=this.meta.thr[id]||{}); for(const c of cs){ const k=rank(c); t[k]=(t[k]||0)+1; } } break; }
      case 'draw': { err=doDraw(s,id,m.src==='avail'?'avail':'deck',String(m.card||'')); if(!err){ movedSelf(s,id); const h=s.hands[id]; this.achDraw(id,h[h.length-1]); } break; }
      case 'call': case 'balls': { const was=s.timeouts&&s.timeouts[id]; err=doCall(s,id); if(!err&&was) movedSelf(s,id); break; }
      case 'start': {
        if(!host||s.phase!=='lobby') return;
        if(s.players.length<2) err=L('You need at least 2 players.','Je hebt minstens 2 spelers nodig.');
        else if(notReady(s).length) err=L('Waiting for '+notReady(s).map(p=>p.name).join(', ')+' to ready up.','Wachten tot '+notReady(s).map(p=>p.name).join(', ')+' klaar is.');
        else if(deriveRules(s.rules).teams&&!teamsOK(s.players.length)) err=L('Teams need 4, 6 or 8 players.','Teams hebben 4, 6 of 8 spelers nodig.');
        else { const cn=cardsNeeded(s.rules,s.players.length); if(cn.need>cn.have) err=L('Not enough cards for this many players.','Niet genoeg kaarten voor zoveel spelers.'); else { s.stats={}; s.history=[]; assignTeams(s); s.dealer=Math.floor(Math.random()*s.players.length); s.v_round=1; startRound(s); this.meta.thr={};
          /* win/loss only counts on Standard rules with at least 2 people at the table */
          s.ranked=this.isStd()&&this.humans().length>=2; this.meta.recorded=null; this.meta.achT={}; this.meta.achRes=null; this.meta.pokerSeen={}; } }
        break; }
      case 'addBot': {
        if(!host||s.phase!=='lobby'||s.daily) return;
        if(s.players.length>=deriveRules(s.rules).maxPlayers) return;
        const used=new Set(s.players.map(p=>p.name)); const n=BOT_NAMES.find(x=>!used.has(x))||'Bot';
        s.players.push({id:'b'+sid(),name:n,score:0,out:false,bot:true,lvl:BOT_LEVELS.includes(m.lvl)?m.lvl:'normal'}); break; }
      case 'kick': {
        if(!host||s.phase!=='lobby'||m.id===id) return;
        s.players=s.players.filter(p=>p.id!==m.id);
        for(const w of this.sockets()) if(this.att(w).id===m.id){ this.sendTo(w,{t:'gone',msg:L('The host removed you from the table.','De host heeft je van de tafel gehaald.')}); try{ w.close(1000,'removed'); }catch(e){} }
        delete this.sec[m.id]; break; }
      case 'botLvl': { if(!host||s.phase!=='lobby'||!BOT_LEVELS.includes(m.lvl)) return; const b=s.players.find(p=>p.id===m.id&&p.bot); if(b) b.lvl=m.lvl; break; }
      case 'rules': {
        if(!host||s.phase!=='lobby'||s.daily) return;
        const r=s.mode==='standard'?standardize(sanitizeRules(m.rules)):sanitizeRules(m.rules);
        if(s.players.length>deriveRules(r).maxPlayers) err=L('There are already more players than that.','Er zitten al meer spelers aan tafel.');
        else { s.rules=r; this.meta.sum=clean(m.sum,80); s.players.forEach(p=>{ if(p.id!==s.host) p.ready=false; }); }
        break; }
      /* card back and name colour, checked against the achievements this account had when it sat down */
      case 'look': { const ac=(this.meta.acct||{})[id]; if(!ac||!me) return; const n=ac.ach||0;
        if(m.back&&m.back!=='std'&&backOK(String(m.back),n,ac.earned)) me.back=String(m.back); else delete me.back; setFill(me,ac.earned);
        if(m.nc&&m.nc!=='std'&&ncOK(String(m.nc),n)) me.nc=String(m.nc); else delete me.nc;
        if(m.title&&titleOK(String(m.title),ac.lv||0)) me.title=String(m.title); else if('title' in m) delete me.title; break; }
      case 'ready': { if(s.phase!=='lobby'||!me||host) return; me.ready=!!m.on; break; }
      case 'next': { if(s.phase!=='reveal'||!host||s.daily) return; s.v_round=(s.v_round||0)+1; startRound(s); break; }
      case 'toLobby': { if(s.phase!=='over'||!me||s.daily) return; this.toLobby(); break; }
      case 'leave': {
        if(!me) return;
        if(host) this.passHost();
        if(s.phase==='lobby'){ s.players=s.players.filter(p=>p.id!==id); delete this.sec[id]; }
        else { me.left=true; this.meta.away[id]=Date.now()-AWAY_PLAY_MS; }
        break; }
      default: return;
    }
    if(err) return fail(err);
    s.v=(s.v||0)+1; s.lastActAt=Date.now();
    if(!this.s.players.some(p=>!p.bot)){ return this.close(); }
    await this.record();
    await this.save(); this.broadcast(); await this.listing(); await this.schedule();
  }

  /* match over on Standard rules: 1st place is a win, everyone else a loss (leaving counts as a loss) */
  acctStub(){ return this.env.ACCOUNTS.get(this.env.ACCOUNTS.idFromName('accounts')); }
  /* ---- achievements: Standard rules on a server table, players with an account, only their own moves ---- */
  isStd(){ const s=this.s; return !!(s&&s.mode==='standard'&&rankedRules(s.rules)); }
  achOn(id){ return !!(this.isStd()&&(this.meta.acct||{})[id]); }
  achT(id){ const s=this.s, all=this.meta.achT=this.meta.achT||{}; const t=all[id]=all[id]||{h69:0,lost:false}; if(t.round!==s.round){ t.round=s.round; t.jok=0; t.jack=false; } return t; }
  achGive(id,a){ if(!this.achOn(id)) return; (this.pend=this.pend||{})[id]=this.pend[id]||new Set(); this.pend[id].add(a); }
  achPoker(){
    const s=this.s; if(!s||!s.hands||!this.isStd()) return;
    const seen=this.meta.pokerSeen=this.meta.pokerSeen||{};
    for(const [pid,h] of Object.entries(s.hands)){
      if(!this.achOn(pid)) continue;
      const k=pokerHand(h); if(!k) continue;
      const mine=seen[pid]=seen[pid]||[]; if(mine.includes(k)) continue;
      const owned=((this.meta.acct||{})[pid]||{}).poker||[]; if(owned.includes(k)){ mine.push(k); continue; }
      mine.push(k); ((this.pokerPend=this.pokerPend||{})[pid]=this.pokerPend[pid]||new Set()).add(k);
    }
  }
  achThrow(id,cards){
    if(!this.achOn(id)) return;
    const t=this.achT(id), by={}; for(const c of cards){ const r=rank(c); by[r]=(by[r]||0)+1; }
    const jok=by.X||0, jacks=by.J||0;
    if(Object.values(by).some(n=>n>=4)) this.achGive(id,'t4');
    if(jok>=3) this.achGive(id,'t3j');
    if(jok>=4) this.achGive(id,'t4j');
    if(jacks>=1) this.achGive(id,'tj');
    if(jacks>=2) this.achGive(id,'t2j');
    t.jack=jacks>=1;
  }
  achDraw(id,c){
    if(!this.achOn(id)) return;
    const t=this.achT(id);
    if(c&&rank(c)==='X'){ t.jok++; this.achGive(id,'j1'); if(t.jok>=2) this.achGive(id,'j2'); if(t.jok>=4) this.achGive(id,'j4'); if(t.jack) this.achGive(id,'tjj'); }
    t.jack=false;
  }
  achRound(){
    const s=this.s, res=s&&s.result;
    if(!res||this.meta.achRes===res.id||!this.isStd()) return;
    this.meta.achRes=res.id;
    const place=placings(s), alive=s.players.filter(p=>!p.out), worst=Math.max(0,...Object.values(place));
    if(this.achOn(res.caller)){
      if((s.turnsTaken||{})[res.caller]===1) this.achGive(res.caller,'early');
      if(res.falseB){ this.achGive(res.caller,'oops');
        const bv=(res.rows||[]).filter(r=>(res.beaters||[]).includes(r.id)).map(r=>r.v);
        if(res.cv===5&&bv.length&&Math.min(...bv)===4) this.achGive(res.caller,'greedy'); }
      else if(res.winner===res.caller){ this.achGive(res.caller,'nuts1'); if((s.turnsTaken||{})[res.caller]===1) this.achGive(res.caller,'quick'); }
    }
    for(const b of res.beaters||[]) this.achGive(b,'gotcha');
    for(const row of res.rows){
      if(!this.achOn(row.id)) continue;
      const t=this.achT(row.id), pre=row.before+row.gain;
      if(s.phase!=='over'&&alive.length>=3&&place[row.id]===worst) t.last=true;
      if(pre===69){ t.h69++; this.achGive(row.id,'a69'); if(t.h69>=2) this.achGive(row.id,'a69x2'); }
      if(pre===100){ this.achGive(row.id,'a100'); t.hit100=true; }
      if(res.winner!==row.id) t.lost=true;
      else if(row.v<=0&&row.v>=-4) this.achGive(row.id,'w'+(-row.v));
    }
    if(res.round===1||s.round===1) for(const p of s.players) if(p.out) this.achGive(p.id,'out1');
    const dev=s.players.find(p=>p.dev&&!p.bot);
    if(s.phase==='over'&&dev) for(const p of s.players){
      if(p.bot||p.id===dev.id) continue;
      this.achGive(p.id,'vsdev');
      if(place[p.id]===1&&place[dev.id]!==1) this.achGive(p.id,'beatdev');
    }
    if(s.phase==='over') for(const p of s.players){
      if(place[p.id]!==1||!this.achOn(p.id)) continue;
      const t=this.achT(p.id);
      this.achGive(p.id,'win1');
      if(!t.lost) this.achGive(p.id,'flawless');
      if(t.last) this.achGive(p.id,'comeback');
      if(p.score>=90) this.achGive(p.id,'survivor');
      if(t.hit100) this.achGive(p.id,'second');
      if(s.sudden) this.achGive(p.id,'sudden');
      if(p.score<0) this.achGive(p.id,'red');
    }
  }
  async achFlush(){
    const pend=this.pend||{}, pp=this.pokerPend||{}; this.pend=null; this.pokerPend=null;
    for(const pid of new Set([...Object.keys(pend),...Object.keys(pp)])){
      const a=(this.meta.acct||{})[pid], set=pend[pid]||new Set(), pk=pp[pid]||new Set(); if(!a||(!set.size&&!pk.size)) continue;
      try{
        const r=await this.acctStub().fetch('https://acct/achieve',{method:'POST',body:JSON.stringify({uid:a.uid,name:a.name,ids:[...set],poker:[...pk]})});
        const {fresh,freshPoker,user}=await r.json();
        /* remember what the account owns now, and only tell the player about hands that are new for them */
        if(user&&user.poker) a.poker=Object.keys(user.poker);
        const np=Array.isArray(freshPoker)?freshPoker:[];
        if((fresh&&fresh.length)||np.length) for(const w of this.sockets()) if(this.att(w).id===pid) this.sendTo(w,{t:'ach',ids:fresh||[],user,poker:np});
      }catch(e){}
    }
  }

  async record(){
    this.achRound(); this.achPoker(); await this.achFlush();
    const s=this.s;
    if(!s||s.phase!=='over'||!s.result||this.meta.recorded===s.result.id) return;
    this.meta.recorded=s.result.id;
    const place=placings(s), acct=this.meta.acct||{}, results=[], byUid={};
    if(s.daily) await this.dailyRecord();
    const players=s.players.map(p=>({n:p.name,sc:p.score,bot:!!p.bot,pl:place[p.id]||null,out:!!p.out,k:!!p.kicked}));
    for(const p of s.players){ const a=acct[p.id]; if(p.bot||!a) continue;
      const entry={at:Date.now(),mode:s.mode==='standard'?'standard':'custom',counted:!!s.ranked,rounds:s.round,place:place[p.id]||null,win:place[p.id]===1,score:p.score,kicked:!!p.kicked,players};
      if(s.daily) entry.daily=true;
      const t=(s.stats||{})[p.id]||{};
      const st=this.isStd()?{calls:(t.called||0)+(t.falseB||0),falseB:t.falseB||0,callSum:t.callSum||0,rw:t.wins||0,rounds:s.round,thr:(this.meta.thr||{})[p.id]||{}}:null;
      /* XP on Standard tables: rounds you played, rounds you won, good calls, finishing, winning, the daily deal */
      const played=(s.history||[]).filter(h=>h.rows&&h.rows[p.id]).length, stayed=!p.kicked&&!p.left;
      /* half XP when nobody else at the table is human, so XP can't be farmed against bots */
      const parts=this.isStd()?{rounds:played*XP.round,roundWins:(t.wins||0)*XP.roundWin,calls:(t.called||0)*XP.call,finish:stayed?XP.finish:0,win:stayed&&place[p.id]===1&&!s.daily?XP.win:0,daily:s.daily?XP.daily:0}:null;
      if(parts&&!s.daily&&!s.players.some(q=>q.id!==p.id&&!q.bot)){ for(const k in parts) parts[k]=Math.round(parts[k]/2); parts.half=true; }
      const xp=parts?parts.rounds+parts.roundWins+parts.calls+parts.finish+parts.win+parts.daily:0;
      results.push({uid:a.uid,name:a.name,win:place[p.id]===1,counted:!!s.ranked,entry,st,xp,parts}); byUid[a.uid]=p.id; }
    if(!results.length) return;
    try{
      const r=await this.acctStub().fetch('https://acct/result',{method:'POST',body:JSON.stringify({results})});
      const {users,fresh}=await r.json();
      for(const [uid,user] of Object.entries(users||{})){ const pid=byUid[uid]; const x=results.find(y=>y.uid===uid);
        for(const w of this.sockets()) if(this.att(w).id===pid) this.sendTo(w,{t:'record',win:x.win,counted:x.counted,user,fresh:(fresh||{})[uid]||[],parts:x.parts}); }
    }catch(e){}
  }

  /* daily deal over: your points this round (lower is better), then turns taken */
  async dailyRecord(){
    const s=this.s, acct=this.meta.acct||{}, row=(s.result&&s.result.rows||[]);
    for(const p of s.players){ if(p.bot) continue; const a=acct[p.id], me=row.find(x=>x.id===p.id); if(!me) continue;
      const res={day:s.daily.day,pts:me.gain,turns:(s.turnsTaken||{})[p.id]||0,won:s.result.winner===p.id};
      let board=null, mine=null;
      if(a){ try{ const r=await this.acctStub().fetch('https://acct/daily-result',{method:'POST',body:JSON.stringify({uid:a.uid,name:a.name,...res})}); const d=await r.json(); board=d.board; mine=d.mine; }catch(e){} }
      for(const w of this.sockets()) if(this.att(w).id===p.id) this.sendTo(w,{t:'daily',res,mine,board,acct:!!a});
    }
  }

  /* back to the lobby: players who left during the match lose their seat */
  toLobby(){
    const s=this.s; resetToLobby(s);
    const gone=s.players.filter(p=>!p.bot&&(p.left||!this.online(p.id)));
    if(gone.some(p=>p.id===s.host)) this.passHost();
    s.players=s.players.filter(p=>p.bot||!(p.left)||p.id===s.host);
    for(const p of s.players) delete p.left;
    for(const id of Object.keys(this.sec)) if(!s.players.some(p=>p.id===id)) delete this.sec[id];
  }
  /* next person in seat order after the host; someone who is connected comes first */
  passHost(){
    const s=this.s; if(!s) return;
    const n=s.players.length, i=s.players.findIndex(p=>p.id===s.host), order=[];
    for(let k=1;k<=n;k++){ const p=s.players[((i<0?-1:i)+k+n)%n]; if(p&&!p.bot&&!p.left&&p.id!==s.host) order.push(p); }
    const next=order.find(p=>this.online(p.id))||order[0];
    if(next){ s.host=next.id; next.ready=false; }
  }

  async webSocketClose(ws){ await this.gone(ws); }
  async webSocketError(ws){ await this.gone(ws); }
  async gone(ws){
    await this.load(); if(!this.s) return;
    const a=this.att(ws); if(a.watch){ this.broadcast(); return; } if(!a.id) return;
    if(!this.online(a.id,ws)){ this.meta.away[a.id]=Date.now(); await this.save(); await this.schedule(); }
  }

  /* ---- what the table has to do next, and when ---- */
  dueList(){
    const s=this.s, now=Date.now(), out=[];
    if(!s) return out;
    const R=deriveRules(s.rules), humans=this.humans();
    const anyOnline=humans.some(p=>this.online(p.id));
    if(!anyOnline){ const since=Math.max(0,...humans.map(p=>this.meta.away[p.id]||0)); out.push({at:(since||now)+EMPTY_CLOSE_MS,run:()=>'close'}); }
    if(s.phase==='lobby'){
      for(const p of humans){ const t=this.meta.away[p.id]; if(t&&!this.online(p.id)) out.push({at:t+AWAY_LOBBY_MS,run:()=>{ if(p.id===s.host) this.passHost(); s.players=s.players.filter(x=>x.id!==p.id); delete this.sec[p.id]; delete this.meta.away[p.id]; return s.players.some(x=>!x.bot)?true:'close'; }}); }
    }
    const hp=s.players.find(p=>p.id===s.host);
    if(s.phase!=='lobby'&&hp&&!hp.bot&&!this.online(hp.id)&&this.meta.away[hp.id]&&humans.some(p=>p.id!==hp.id&&this.online(p.id)))
      out.push({at:this.meta.away[hp.id]+AWAY_PLAY_MS,run:()=>{ const was=s.host; this.passHost(); return s.host!==was; }});
    /* nobody connected: bots and timers wait (saves requests); they carry on when someone comes back */
    if(s.phase==='play'&&anyOnline){
      const cur=s.players[s.turn];
      if(cur){
        const start=s.startAt||0, last=s.lastActAt||0, sp=(SPEED[R.speed]||SPEED.normal).bot;
        const stepDelay=(s.step==='throw'?1000:750)*sp;
        const away=!cur.bot&&(cur.left||(this.meta.away[cur.id]&&!this.online(cur.id)));
        if(cur.bot) out.push({at:Math.max(start,last+stepDelay),run:()=>this.botStep(cur.id,lvlOf(s,cur))});
        else if(away) out.push({at:Math.max(start,last+stepDelay,(this.meta.away[cur.id]||0)+AWAY_PLAY_MS),run:()=>this.botStep(cur.id,'normal')});
        else if(R.turnTimer) out.push({at:Math.max(start,s.turnAt||start)+R.turnTimer*1000+400,run:()=>this.timeoutStep(cur.id)});
      }
    }
    if(s.phase==='reveal'&&R.autoNext&&s.revealAt) out.push({at:s.revealAt+NEXT_ROUND_MS,run:()=>{ s.v_round=(s.v_round||0)+1; startRound(s); return true; }});
    if(s.phase==='over'&&s.overAt&&!s.daily) out.push({at:s.overAt+LOBBY_AFTER_MS,run:()=>{ this.toLobby(); return true; }});
    return out;
  }
  botStep(id,lvl){
    const s=this.s;
    if(s.step==='throw'){
      if(botWantsCall(s,id,lvl)) return !doCall(s,id);
      const h=s.hands[id]; const stuck=(s.turnsTaken[id]||0)>25&&Math.random()<.3;
      return !doThrow(s,id,stuck?[h[Math.floor(Math.random()*h.length)]]:botThrowFor(s,id,lvl));
    }
    const [src,card]=botDraw(s,id,lvl); return !doDraw(s,id,src,card);
  }
  /* out of time: Hard-bot move; the third timeout in a row removes the player (see timeoutMove in the engine) */
  timeoutStep(id){
    const s=this.s;
    if(timeoutMove(s,id)) return false;
    const p=s.players.find(x=>x.id===id);
    if(p&&p.kicked){
      for(const w of this.sockets()) if(this.att(w).id===id){ this.sendTo(w,{t:'gone',msg:L('You were removed from the match for not playing three turns in a row.','Je bent uit het potje gehaald omdat je drie beurten niet speelde.')}); try{ w.close(1000,'removed'); }catch(e){} }
      if(s.host===id) this.passHost();
    }
    return true;
  }
  async alarm(){
    await this.load(); if(!this.s) return;
    let changed=false;
    for(let i=0;i<8;i++){
      const now=Date.now();
      const due=this.dueList().filter(d=>d.at<=now).sort((a,b)=>a.at-b.at)[0];
      if(!due) break;
      useRules(this.s);
      const r=due.run();
      if(r==='close') return this.close();
      /* a step that can't go through waits a little longer each time, so a stuck table never spins */
      if(!r){ this.meta.stuck=(this.meta.stuck||0)+1; this.meta.waitUntil=Date.now()+Math.min(60000,1000*2**this.meta.stuck); changed=true; break; }
      this.meta.stuck=0; this.meta.waitUntil=0;
      this.s.v=(this.s.v||0)+1; this.s.lastActAt=Date.now(); changed=true;
    }
    if(changed){ await this.record(); await this.save(); this.broadcast(); await this.listing(); }
    await this.schedule();
  }
  /* setting an alarm is also a row written: only touch it when the time actually moves */
  async schedule(){
    const next=this.dueList().sort((a,b)=>a.at-b.at)[0];
    const cur=await this.ctx.storage.getAlarm();
    if(next){ const at=Math.max(Date.now()+250,next.at,this.meta.waitUntil||0); if(cur==null||Math.abs(cur-at)>200) await this.ctx.storage.setAlarm(at); }
    else if(cur!=null) await this.ctx.storage.deleteAlarm();
  }
  async close(){
    try{ await this.unlist(); }catch(e){}
    for(const w of this.sockets()){ try{ w.close(1000,'closed'); }catch(e){} }
    await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); this.saved={};
    this.s=null; this.sec={}; this.chat=[]; this.meta={away:{},listed:null,code:this.meta.code};
  }

  /* ---- public table list ---- */
  lobbyStub(){ return this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby')); }
  async listing(){
    const s=this.s; if(!s) return;
    const R=deriveRules(s.rules);
    if(R.pub&&!s.daily){
      const host=s.players.find(p=>p.id===s.host);
      const info={n:host?host.name:'Host',p:s.players.length,m:R.maxPlayers,s:this.meta.sum||'',k:s.mode==='standard'?'s':'c',g:s.phase==='lobby'?0:1};
      const sig=JSON.stringify(info);
      if(sig!==this.meta.listed){ this.meta.listed=sig; await this.save(); await this.lobbyStub().fetch('https://lobby/',{method:'POST',body:JSON.stringify({code:s.code,info})}); }
    } else if(this.meta.listed){ await this.unlist(); }
  }
  async unlist(){ const code=(this.s&&this.s.code)||this.meta.code; this.meta.listed=null; if(code) await this.lobbyStub().fetch('https://lobby/',{method:'POST',body:JSON.stringify({code,drop:true})}); }
}

function sanitizeRules(r){
  const d=DEFAULT_RULES, x={...d}; r=r&&typeof r==='object'?r:{};
  const num=(k,lo,hi)=>{ const v=Number(r[k]); if(Number.isFinite(v)&&v>=lo&&v<=hi) x[k]=Math.round(v); };
  num('startHand',3,8); num('decks',1,3); num('jokers',0,4); num('maxPlayers',2,8); num('callMax',0,15); num('falsePenalty',0,100);
  num('elimAt',20,500); num('jokerVal',-10,60); num('jackVal',-10,20); num('turnTimer',0,120);
  if(['relaxed','normal','fast'].includes(r.speed)) x.speed=r.speed;
  if(BOT_LEVELS.includes(r.botLevel)) x.botLevel=r.botLevel;
  x.autoNext=r.autoNext!==false; x.pub=!!r.pub; x.hotPotato=!!r.hotPotato; x.teams=!!r.teams;
  for(const k of ['resetA','resetB']){ const v=r[k]; if(v&&typeof v==='object'){ const f=Number(v.from), t=Number(v.to); if(Number.isFinite(f)&&Number.isFinite(t)) x[k]={on:!!v.on,from:Math.round(f),to:Math.round(t)}; } }
  return x;
}
