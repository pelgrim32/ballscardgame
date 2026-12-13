// Runs the game server (server/dist/worker.js) on this computer, without Cloudflare.
// It stands in for the bits of the Cloudflare runtime the server uses: Durable Objects with storage
// and alarms, hibernating WebSockets, and WebSocketPair. Everything lives in memory and is gone when it stops.
//
//   node server/build.mjs && node tests/devserver.mjs [port]      (default port 8787)
//
// Then open index.html?server=http://localhost:8787 (or beta.html?server=...) in a browser.
// No npm packages needed: the WebSocket handling below is plain Node.
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = +(process.argv[2] || process.env.PORT || 8787);

/* ---------- the runtime pieces the worker expects ---------- */
const RealResponse = globalThis.Response;
// Node's Response refuses status 101, which the worker returns to hand over a WebSocket
globalThis.Response = function Response(body, init) {
  if (init && init.webSocket) return { status: 101, webSocket: init.webSocket, headers: new Headers() };
  return new RealResponse(body, init);
};

class FakeSocket {
  constructor() { this.readyState = 1; this.peer = null; this.att = null; this.onmsg = null; this.onclose = null; }
  send(data) { if (this.readyState !== 1 || !this.peer) return; this.peer.onmsg && this.peer.onmsg(String(data)); }
  close(code = 1000, reason = '') {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    const p = this.peer; if (p && p.readyState === 1) { p.readyState = 3; p.onclose && p.onclose(code, reason); }
  }
  serializeAttachment(v) { this.att = v === undefined ? null : structuredClone(v); }
  deserializeAttachment() { return this.att === null ? null : structuredClone(this.att); }
}
globalThis.WebSocketPair = function WebSocketPair() {
  const a = new FakeSocket(), b = new FakeSocket(); a.peer = b; b.peer = a;
  return { 0: a, 1: b };
};

class Storage {
  constructor(obj) { this.map = new Map(); this.obj = obj; this.alarmAt = null; this.timer = null; }
  async get(k) {
    if (Array.isArray(k)) { const out = new Map(); for (const x of k) if (this.map.has(x)) out.set(x, structuredClone(this.map.get(x))); return out; }
    return this.map.has(k) ? structuredClone(this.map.get(k)) : undefined;
  }
  async put(k, v) {
    if (typeof k === 'object') { for (const [kk, vv] of Object.entries(k)) this.map.set(kk, structuredClone(vv)); return; }
    this.map.set(k, structuredClone(v));
  }
  async delete(k) { if (Array.isArray(k)) { let n = 0; for (const x of k) if (this.map.delete(x)) n++; return n; } return this.map.delete(k); }
  async deleteAll() { this.map.clear(); }
  async list({ prefix = '', reverse = false, limit = Infinity, start, end } = {}) {
    let keys = [...this.map.keys()].filter(k => k.startsWith(prefix) && (start === undefined || k >= start) && (end === undefined || k < end)).sort();
    if (reverse) keys.reverse();
    keys = keys.slice(0, limit);
    return new Map(keys.map(k => [k, structuredClone(this.map.get(k))]));
  }
  async getAlarm() { return this.alarmAt; }
  async setAlarm(at) {
    at = +at; this.alarmAt = at; clearTimeout(this.timer);
    this.timer = setTimeout(async () => { this.alarmAt = null; try { await this.obj().alarm(); } catch (e) { console.error('alarm failed', e); } }, Math.max(0, at - Date.now()));
  }
  async deleteAlarm() { this.alarmAt = null; clearTimeout(this.timer); }
}

function namespace(Cls, env) {
  const objs = new Map();
  const make = name => {
    if (!objs.has(name)) {
      let inst;
      const sockets = new Set();
      const ctx = {
        storage: new Storage(() => inst),
        acceptWebSocket(ws) { sockets.add(ws); ws.owner = inst; },
        getWebSockets() { return [...sockets].filter(w => w.readyState < 2); },
        setWebSocketAutoResponse() {},
        _sockets: sockets,
      };
      inst = new Cls(ctx, env);
      objs.set(name, inst);
    }
    return objs.get(name);
  };
  return {
    idFromName: n => String(n),
    get: id => ({
      fetch: (input, init) => {
        const req = input instanceof Request ? input : new Request(input, init);
        return make(id).fetch(req);
      },
    }),
  };
}

const worker = await import(pathToFileURL(join(here, '..', 'server', 'dist', 'worker.js')).href);
const env = {};
env.TABLE = namespace(worker.Table, env);
env.LOBBY = namespace(worker.Lobby, env);
env.ACCOUNTS = namespace(worker.Accounts, env);

/* ---------- a small WebSocket server (RFC 6455, text frames only) ---------- */
function frame(text) {
  const data = Buffer.from(text);
  let head;
  if (data.length < 126) head = Buffer.from([0x81, data.length]);
  else if (data.length < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(data.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(data.length), 2); }
  return Buffer.concat([head, data]);
}
function control(op, payload = Buffer.alloc(0)) { return Buffer.concat([Buffer.from([0x80 | op, payload.length]), payload]); }

function linkSocket(sock, clientEnd) {
  let buf = Buffer.alloc(0), parts = [], closed = false;
  const serverEnd = clientEnd.peer, obj = serverEnd.owner;
  const finish = (code = 1006, reason = '') => {
    if (closed) return; closed = true;
    if (clientEnd.readyState === 1) { clientEnd.readyState = 3; }
    if (serverEnd.readyState === 1) { serverEnd.readyState = 3; Promise.resolve(obj.webSocketClose && obj.webSocketClose(serverEnd, code, reason, true)).catch(e => console.error(e)); }
    try { sock.end(); } catch (e) {}
  };
  // server -> browser
  clientEnd.onmsg = text => { if (!closed) sock.write(frame(text)); };
  clientEnd.onclose = (code) => { if (closed) return; try { const p = Buffer.alloc(2); p.writeUInt16BE(code || 1000); sock.write(control(8, p)); } catch (e) {} closed = true; try { sock.end(); } catch (e) {} };
  // browser -> server
  sock.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const need = off + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      let data = buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) { const mask = buf.subarray(off, off + 4); data = Buffer.from(data.map((b, i) => b ^ mask[i % 4])); }
      buf = buf.subarray(need);
      if (op === 8) { const code = data.length >= 2 ? data.readUInt16BE(0) : 1005; try { sock.write(control(8, data.subarray(0, 2))); } catch (e) {} finish(code); return; }
      if (op === 9) { sock.write(control(10, data)); continue; }
      if (op === 10) continue;
      parts.push(data);
      if (!fin) continue;
      const text = Buffer.concat(parts).toString('utf8'); parts = [];
      if (text === 'ping') { sock.write(frame('pong')); continue; }   // the Cloudflare runtime answers this itself
      Promise.resolve(obj.webSocketMessage(serverEnd, text)).catch(e => console.error('message failed', e));
    }
  });
  sock.on('close', () => finish(1006));
  sock.on('error', () => finish(1006));
}

function toRequest(req, body) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  const init = { method: req.method, headers };
  if (body && body.length && req.method !== 'GET' && req.method !== 'HEAD') init.body = body;
  return new Request(`http://localhost:${PORT}${req.url}`, init);
}

const server = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  try {
    const r = await worker.default.fetch(toRequest(req, Buffer.concat(chunks)), env);
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    res.writeHead(r.status, headers);
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error(e); res.writeHead(500); res.end(String(e)); }
});
server.on('upgrade', async (req, sock) => {
  try {
    const r = await worker.default.fetch(toRequest(req), env);
    if (r.status !== 101 || !r.webSocket) { sock.end(`HTTP/1.1 ${r.status} No\r\n\r\n`); return; }
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sock.setNoDelay(true);
    linkSocket(sock, r.webSocket);
  } catch (e) { console.error(e); sock.destroy(); }
});
server.listen(PORT, () => console.log(`game server running on http://localhost:${PORT}`));
