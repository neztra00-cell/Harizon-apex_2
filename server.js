const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const PORT = process.env.PORT || 3000;
const INDEX_PATH = path.join(__dirname, 'index.html');

const PAGE = fs.readFileSync(INDEX_PATH);
const PAGE_GZ = zlib.gzipSync(PAGE); // about 4x smaller download on mobile data

// ==================== ZERO-DEPENDENCY RFC 6455 WEBSOCKET SERVER ====================
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const OFFLINE_GRACE_MS = 25000; // a dropped phone keeps its seat this long
const LOAD_WAIT_MS = 20000;     // longest wait for slow phones before GO
const GO_DELAY_MS = 3000;       // same READY / STEADY / GO moment for everybody

const rooms = new Map(); // code -> room
const clients = new Set();

function makeRoomCode() {
  for (let tries = 0; tries < 60; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(crypto.randomInt(1000, 9999));
}

function cleanCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

function encodeFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function wsSend(ws, obj) {
  if (!ws || ws.closed || !ws.socket || ws.socket.destroyed) return;
  try {
    const buf = Buffer.from(JSON.stringify(obj), 'utf8');
    ws.socket.write(encodeFrame(0x1, buf));
  } catch (e) {}
}

function wsSendControl(ws, opcode, payload = Buffer.alloc(0)) {
  if (!ws || ws.closed || !ws.socket || ws.socket.destroyed) return;
  try {
    ws.socket.write(encodeFrame(opcode, payload));
  } catch (e) {}
}

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clampInt = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d));
const cleanName = (v, d) => (String(v || '').replace(/[<>&"]/g, '').trim().slice(0, 14) || d);
const cleanColor = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : d);
const cleanId = (v) => (/^[A-Za-z0-9_]{3,40}$/.test(String(v || '')) ? String(v) : 'P_' + crypto.randomBytes(5).toString('hex').toUpperCase());

function roomSnapshot(room) {
  return {
    code: room.code, hostId: room.hostId, simId: room.simId, state: room.state, matchId: room.matchId,
    maxPlayers: room.maxPlayers, mapIdx: room.mapIdx, pub: !!room.pub,
    raceMode: room.raceMode, raceTargetLaps: room.raceTargetLaps, raceDurationSec: room.raceDurationSec,
    members: room.members.map((m) => ({
      id: m.id, name: m.name, ready: m.ready, isHost: m.id === room.hostId, carIdx: m.carIdx, colorHex: m.colorHex,
      live: m.live, offline: !!m.offline, racing: !!m.racing, finished: !!m.finished
    }))
  };
}

function broadcastRoom(room, type, payload, excludeId, racingOnly) {
  const msg = { type, payload };
  for (const [mid, ws] of room.sockets.entries()) {
    if (mid === excludeId) continue;
    if (racingOnly) { const m = room.members.find((x) => x.id === mid); if (!m || !m.racing) continue; }
    wsSend(ws, msg);
  }
}
const syncRoom = (room) => broadcastRoom(room, 'ROOM_SYNC', roomSnapshot(room));

function applyRaceSettings(room, p) {
  if (!p) return;
  if (p.raceMode === 'laps' || p.raceMode === 'timed') room.raceMode = p.raceMode;
  if (p.raceTargetLaps != null) room.raceTargetLaps = clampInt(p.raceTargetLaps, 1, 10, 3);
  if (p.raceDurationSec != null) room.raceDurationSec = clampInt(p.raceDurationSec, 0, 1800, 0);
  if (room.raceMode === 'timed' && !room.raceDurationSec) room.raceDurationSec = 180;
}

// One phone drives the bots for the whole room. If it leaves, sleeps or finishes loading late, another takes over.
function pickSim(room) {
  const ok = (m) => m && m.live && !m.offline && !m.away && (room.state === 'lobby' || m.racing);
  const cur = room.members.find((m) => m.id === room.simId);
  if (ok(cur)) return false;
  const host = room.members.find((m) => m.id === room.hostId);
  const next = ok(host) ? host : room.members.find(ok);
  const id = next ? next.id : room.hostId;
  if (id === room.simId) return false;
  room.simId = id;
  return true;
}
function pickHost(room) {
  const cur = room.members.find((m) => m.id === room.hostId);
  if (cur && cur.live && !cur.offline) return;
  const next = room.members.find((m) => m.live && !m.offline);
  if (next) { room.hostId = next.id; next.ready = true; }
}

function closeRoom(room) {
  clearTimeout(room.loadTimer); clearTimeout(room.rematchTimer);
  room.members.forEach((m) => clearTimeout(m.dropTimer));
  rooms.delete(room.code);
}

function startMatch(room) {
  clearTimeout(room.loadTimer); clearTimeout(room.rematchTimer); room.rematchTimer = null;
  room.matchId++;
  room.state = 'loading';
  room.rematch = false;
  room.standings = [];
  room.members.forEach((m) => { m.racing = m.live && !m.offline; m.finished = false; m.loaded = false; });
  pickSim(room);
  broadcastRoom(room, 'START_MATCH', roomSnapshot(room));
  room.loadTimer = setTimeout(() => goMatch(room), LOAD_WAIT_MS);
}
function checkLoaded(room) {
  if (room.state !== 'loading') return;
  if (room.members.every((m) => !m.racing || m.offline || m.loaded)) goMatch(room);
}
function goMatch(room) {
  if (room.state !== 'loading') return;
  clearTimeout(room.loadTimer);
  room.state = 'racing';
  room.goAt = Date.now() + GO_DELAY_MS;
  broadcastRoom(room, 'GO', { m: room.matchId, inMs: GO_DELAY_MS });
  syncRoom(room);
}
function checkEnd(room) {
  if (room.state === 'lobby') return;
  if (room.members.some((m) => m.racing && !m.finished)) return;
  clearTimeout(room.loadTimer);
  room.state = 'lobby';
  syncRoom(room);
  if (room.rematch && !room.rematchTimer) room.rematchTimer = setTimeout(() => { room.rematchTimer = null; if (rooms.has(room.code) && room.sockets.size) startMatch(room); }, 3500);
}

// Final exit: LEAVE button, or the 25 s grace ran out
function removeMember(room, pid) {
  const m = room.members.find((x) => x.id === pid);
  if (!m) return;
  clearTimeout(m.dropTimer);
  room.sockets.delete(pid);
  room.members = room.members.filter((x) => x.id !== pid);
  if (!room.members.some((x) => x.live)) { closeRoom(room); return; }
  pickHost(room); pickSim(room);
  broadcastRoom(room, 'PLAYER_LEFT', { id: pid, name: m.name });
  syncRoom(room);
  checkLoaded(room); checkEnd(room);
}
function leaveRoom(ws) {
  const room = ws.roomCode && rooms.get(ws.roomCode);
  ws.roomCode = null;
  if (room && room.sockets.get(ws.peerId) === ws) removeMember(room, ws.peerId);
}
// Network drop: keep the seat, the car and the lap count
function dropSocket(ws) {
  const room = ws.roomCode && rooms.get(ws.roomCode);
  ws.roomCode = null;
  if (!room || room.sockets.get(ws.peerId) !== ws) return;
  room.sockets.delete(ws.peerId);
  const m = room.members.find((x) => x.id === ws.peerId);
  if (!m) return;
  m.offline = true;
  clearTimeout(m.dropTimer);
  m.dropTimer = setTimeout(() => { if (m.offline && rooms.has(room.code)) removeMember(room, m.id); }, OFFLINE_GRACE_MS);
  pickHost(room); pickSim(room);
  syncRoom(room);
  checkLoaded(room);
}

function uniqueName(room, name, selfId) {
  const taken = (n) => room.members.some((m) => m.id !== selfId && m.name === n);
  if (!taken(name)) return name;
  for (let i = 2; i < 20; i++) { const n = name.slice(0, 12) + '_' + i; if (!taken(n)) return n; }
  return name;
}

const roomError = (ws, message, gone) => wsSend(ws, { type: 'ROOM_ERROR', payload: { message, gone: !!gone } });

function handleMessage(ws, rawText) {
  let msg;
  try { msg = JSON.parse(rawText); } catch (e) { return; }
  const { type, payload } = msg || {};
  if (!type) return;

  if (type === 'CREATE_ROOM' && payload) {
    leaveRoom(ws);
    const code = makeRoomCode(), pid = cleanId(payload.id);
    ws.peerId = pid; ws.roomCode = code;
    const room = {
      code, hostId: pid, simId: pid, state: 'lobby', matchId: 0, goAt: 0, rematch: false, loadTimer: null, rematchTimer: null,
      maxPlayers: clampInt(payload.maxPlayers, 2, 10, 4), mapIdx: clampInt(payload.mapIdx, 0, 6, 0),
      raceMode: 'laps', raceTargetLaps: 3, raceDurationSec: 0,
      members: [{ id: pid, token: String(payload.token || ''), name: cleanName(payload.name, 'HOST_RACER'), ready: true, carIdx: clampInt(payload.carIdx, 0, 28, 0), colorHex: cleanColor(payload.colorHex, '#ff2a5f'), live: true }],
      standings: [], sockets: new Map([[pid, ws]])
    };
    applyRaceSettings(room, payload);
    rooms.set(code, room);
    syncRoom(room);
    return;
  }

  // Public open world: join the fullest one that has a seat, or open a new one
  if (type === 'JOIN_WORLD' && payload) {
    let best = null;
    for (const r of rooms.values()) if (r.pub && r.members.length < r.maxPlayers && (!best || r.members.length > best.members.length)) best = r;
    if (best) { handleMessage(ws, JSON.stringify({ type: 'JOIN_ROOM', payload: Object.assign({}, payload, { code: best.code }) })); return; }
    handleMessage(ws, JSON.stringify({ type: 'CREATE_ROOM', payload: Object.assign({}, payload, { maxPlayers: 10, mapIdx: 6 }) }));
    const r = rooms.get(ws.roomCode);
    if (!r) return;
    r.pub = true; r.matchId = 1; r.state = 'racing'; r.goAt = Date.now();
    r.members.forEach((m) => { m.racing = true; m.loaded = true; });
    wsSend(ws, { type: 'START_MATCH', payload: roomSnapshot(r) });
    syncRoom(r);
    return;
  }

  if ((type === 'JOIN_ROOM' || type === 'REJOIN_ROOM') && payload) {
    const code = cleanCode(payload.code), back = type === 'REJOIN_ROOM';
    if (code.length !== 4) { roomError(ws, 'Enter a valid 4-character room code.'); return; }
    const room = rooms.get(code);
    if (!room) { roomError(ws, back ? 'Room closed. Create a new one.' : `Room ${code} not found on server.`, back); return; }
    let pid = cleanId(payload.id);
    const old = room.members.find((m) => m.id === pid);
    if (old && old.live && old.token && old.token === String(payload.token || '')) {
      const prev = room.sockets.get(pid);
      if (prev && prev !== ws) { prev.roomCode = null; try { prev.socket.destroy(); } catch (e) {} }
      if (ws.roomCode && ws.roomCode !== code) leaveRoom(ws);
      clearTimeout(old.dropTimer);
      old.offline = false; old.away = false;
      ws.peerId = pid; ws.roomCode = code;
      room.sockets.set(pid, ws);
      pickHost(room); pickSim(room);
      syncRoom(room);
      if (old.racing && room.state === 'racing') wsSend(ws, { type: 'GO', payload: { m: room.matchId, inMs: room.goAt - Date.now() } });
      if (room.standings.length) wsSend(ws, { type: 'RACE_STANDINGS', payload: { m: room.matchId, standings: room.standings } });
      return;
    }
    if (back) { roomError(ws, 'You were away too long. Join the room again.', true); return; }
    if (old) pid = cleanId('');
    leaveRoom(ws);
    if (room.members.length >= room.maxPlayers) {
      const bot = room.members.map((m) => m.live).lastIndexOf(false); // a real friend replaces a pretend one
      if (bot < 0) { roomError(ws, `Room ${code} is full (${room.maxPlayers}/${room.maxPlayers}).`); return; }
      room.members.splice(bot, 1);
    }
    ws.peerId = pid; ws.roomCode = code;
    const name = uniqueName(room, cleanName(payload.name, 'RACER'), pid);
    room.members.push({ id: pid, token: String(payload.token || ''), name, ready: false, carIdx: clampInt(payload.carIdx, 0, 28, 0), colorHex: cleanColor(payload.colorHex, '#00f5d4'), live: true });
    room.sockets.set(pid, ws);
    broadcastRoom(room, 'PLAYER_JOINED', { id: pid, name }, pid);
    syncRoom(room);
    if (room.mapIdx === 6 && room.state !== 'lobby') { // free drive: friends can drop in at any time
      const m = room.members[room.members.length - 1]; m.racing = true; m.finished = false; m.loaded = true;
      wsSend(ws, { type: 'START_MATCH', payload: roomSnapshot(room) }); syncRoom(room);
    } else if (room.state !== 'lobby') wsSend(ws, { type: 'NOTICE', payload: { title: 'RACE IN PROGRESS', text: 'YOU JOIN THE NEXT RACE' } });
    return;
  }

  const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
  if (!room) return;
  const me = room.members.find((x) => x.id === ws.peerId);
  if (!me) return;
  const isHost = room.hostId === me.id, sameMatch = payload && payload.m === room.matchId;

  if (type === 'PLAYER_STATE') {
    if (!sameMatch || !me.racing) return;
    const p = payload;
    broadcastRoom(room, 'PLAYER_STATE', {
      id: me.id, m: p.m, x: num(p.x), y: num(p.y), z: num(p.z), h: num(p.h), vx: num(p.vx), vz: num(p.vz), spd: num(p.spd),
      hp: num(p.hp, 100), prog: num(p.prog), laps: num(p.laps), nitro: !!p.nitro, wrecked: !!p.wrecked,
      finishTimeSec: p.finishTimeSec == null ? null : num(p.finishTimeSec)
    }, me.id, true);
  } else if (type === 'TEAM') { // open world: invitations, team events and missions between the players of one room
    if (!sameMatch || !me.racing || room.mapIdx !== 6 || rawText.length > 4096) return;
    const t = Date.now();
    if (t - (ws.teamAt || 0) > 1000) { ws.teamAt = t; ws.teamN = 0; }
    if (++ws.teamN > 40) return;
    broadcastRoom(room, 'TEAM', Object.assign({}, payload, { id: me.id, name: me.name }), me.id, true);
  } else if (type === 'BOT_STATES') {
    if (sameMatch && room.simId === me.id && Array.isArray(payload.b) && payload.b.length <= 10) broadcastRoom(room, 'BOT_STATES', payload, me.id, true);
  } else if (type === 'BOT_HIT') {
    if (sameMatch && me.racing) wsSend(room.sockets.get(room.simId), { type: 'BOT_HIT', payload: { m: payload.m, i: clampInt(payload.i, 0, 9, 0), dmg: Math.min(70, Math.max(0, num(payload.dmg))), side: num(payload.side) < 0 ? -1 : 1, spd: Math.min(150, num(payload.spd)) } });
  } else if (type === 'HIT_EVENT') {
    if (sameMatch && me.racing && !me.finished) {
      const lim = (v) => Math.max(-25, Math.min(25, num(v)));
      wsSend(room.sockets.get(payload.targetId), { type: 'HIT_EVENT', payload: { m: payload.m, targetId: payload.targetId, by: me.id, attackerName: me.name, dmg: Math.min(35, Math.max(0, num(payload.dmg))), kx: lim(payload.kx), kz: lim(payload.kz) } });
    }
  } else if (type === 'RACER_FINISHED' && room.mapIdx === 6) {
    return; // free drive has no finish
  } else if (type === 'RACER_FINISHED') {
    const id = String(payload && payload.id), bot = /^ai_\d$/.test(id);
    if (!sameMatch || !(id === me.id || (bot && room.simId === me.id))) return;
    if (!room.standings.some((r) => r.id === id)) room.standings.push({ id, name: bot ? cleanName(payload.name, 'BOT') : me.name, timeSec: Math.max(0.1, num(payload.timeSec, 0.1)), prog: num(payload.prog), finished: true, isBot: bot });
    room.standings.sort((a, b) => (room.raceMode === 'timed' && room.mapIdx !== 4 ? b.prog - a.prog : a.timeSec - b.timeSec));
    broadcastRoom(room, 'RACE_STANDINGS', { m: room.matchId, standings: room.standings });
    if (id === me.id) { me.finished = true; checkEnd(room); if (room.state !== 'lobby') syncRoom(room); }
  } else if (type === 'LOADED') {
    if (sameMatch) {
      me.loaded = true;
      if (room.state === 'racing') wsSend(ws, { type: 'GO', payload: { m: room.matchId, inMs: room.goAt - Date.now() } });
      checkLoaded(room);
    }
  } else if (type === 'READY_TOGGLE' && payload) {
    me.ready = !!payload.ready; syncRoom(room);
  } else if (type === 'UPDATE_ME' && payload) {
    if (payload.carIdx != null) me.carIdx = clampInt(payload.carIdx, 0, 28, me.carIdx);
    if (payload.colorHex) me.colorHex = cleanColor(payload.colorHex, me.colorHex);
    syncRoom(room);
  } else if (type === 'AWAY' && payload) {
    me.away = !!payload.away;
    if (pickSim(room)) syncRoom(room);
  } else if (type === 'SET_ROOM' && payload && isHost) {
    if (room.state !== 'lobby') { roomError(ws, 'Finish this race first.'); return; }
    if (payload.mapIdx != null) room.mapIdx = clampInt(payload.mapIdx, 0, 6, room.mapIdx);
    applyRaceSettings(room, payload);
    syncRoom(room);
  } else if (type === 'ADD_BOT_FRIEND' && isHost) {
    if (room.members.length < room.maxPlayers) {
      const n = room.members.filter((m) => !m.live).length + 1;
      room.members.push({ id: 'FRIEND_' + n + '_' + crypto.randomInt(1000, 9999), name: uniqueName(room, 'BOT_FRIEND_' + n), ready: true, carIdx: n % 29, colorHex: '#ffd166', live: false });
      syncRoom(room);
    }
  } else if (type === 'START_MATCH' && isHost && room.state === 'lobby') {
    const slow = room.members.filter((m) => m.live && !m.offline && !m.ready).map((m) => m.name);
    if (slow.length) { roomError(ws, 'Waiting for ready: ' + slow.join(', ')); return; }
    applyRaceSettings(room, payload);
    startMatch(room);
  } else if (type === 'REMATCH' || type === 'START_MATCH') {
    if (room.mapIdx === 6 && room.state !== 'lobby') return;
    if (room.state === 'lobby') { if (!room.rematchTimer) startMatch(room); return; }
    if (isHost && payload && payload.force) { startMatch(room); return; }
    if (!me.finished) return;
    room.rematch = true;
    const left = room.members.filter((m) => m.racing && !m.finished).map((m) => m.name);
    broadcastRoom(room, 'REMATCH_WAIT', { by: me.name, waiting: left });
  } else if (type === 'LEAVE_ROOM') {
    leaveRoom(ws);
  }
}

function attachWebSocket(req, socket, head) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  socket.setNoDelay(true);
  const ws = { socket, peerId: null, roomCode: null, closed: false, buf: Buffer.alloc(0), alive: true, missed: 0 };
  clients.add(ws);
  wsSend(ws, { type: 'HELLO', payload: { ok: true } });

  function parseFrames() {
    while (ws.buf.length >= 2) {
      const b0 = ws.buf[0];
      const b1 = ws.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (ws.buf.length < 4) return;
        len = ws.buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (ws.buf.length < 10) return;
        len = Number(ws.buf.readBigUInt64BE(2));
        offset = 10;
      }
      if (len > 1024 * 1024) { socket.destroy(); return; }

      const frameLen = offset + (masked ? 4 : 0) + len;
      if (ws.buf.length < frameLen) return;

      let payload = ws.buf.subarray(offset + (masked ? 4 : 0), frameLen);
      if (masked) {
        const mask = ws.buf.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i & 3];
        payload = unmasked;
      }
      ws.buf = ws.buf.subarray(frameLen);

      if (opcode === 0x8) {
        wsSendControl(ws, 0x8);
        socket.end();
        return;
      } else if (opcode === 0x9) {
        wsSendControl(ws, 0xA, payload);
      } else if (opcode === 0xA) {
        ws.alive = true;
      } else if (opcode === 0x1) {
        handleMessage(ws, payload.toString('utf8'));
      }
    }
  }

  if (head && head.length) {
    ws.buf = Buffer.concat([ws.buf, head]);
    parseFrames();
  }

  socket.on('data', (chunk) => {
    ws.alive = true;
    ws.buf = Buffer.concat([ws.buf, chunk]);
    parseFrames();
  });

  const onEnd = () => {
    if (ws.closed) return;
    ws.closed = true;
    clients.delete(ws);
    dropSocket(ws);
  };
  socket.on('end', () => { onEnd(); try { socket.end(); } catch (e) {} });
  socket.on('close', onEnd);
  socket.on('error', onEnd);
}

// Ping every 10 s: keeps Render's proxy open and spots a dead phone within about 20 s
setInterval(() => {
  for (const ws of clients) {
    if (!ws.alive) {
      try { ws.socket.destroy(); } catch (e) {}
      continue;
    }
    ws.alive = false;
    wsSendControl(ws, 0x9);
  }
}, 10000);

// ==================== HTTP STATIC + HEALTH SERVER ====================
const MODELS = new Map();
try {
  const dir = path.join(__dirname, 'models');
  fs.readdirSync(dir).forEach((n) => {
    if (!/^[\w.-]+\.(glb|json)$/.test(n)) return;
    const raw = fs.readFileSync(path.join(dir, n));
    MODELS.set(n, { raw, gz: zlib.gzipSync(raw), type: n.endsWith('.json') ? 'application/json; charset=utf-8' : 'model/gltf-binary' });
  });
} catch (e) { /* no models folder: the game uses its built-in shapes */ }
if (!MODELS.has('index.json')) { const raw = Buffer.from('{}'); MODELS.set('index.json', { raw, gz: zlib.gzipSync(raw), type: 'application/json; charset=utf-8' }); }
const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];

  if (cleanUrl === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ ok: true, version: 'v50', rooms: rooms.size, players: clients.size }));
    return;
  }

  // 3D models: only the files that were in the models folder when the server started
  if (cleanUrl.startsWith('/models/')) {
    const f = MODELS.get(cleanUrl.slice(8));
    if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('no such model'); return; }
    const z = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    res.writeHead(200, Object.assign({ 'Content-Type': f.type, 'Cache-Control': 'public, max-age=3600', 'Vary': 'Accept-Encoding' }, z ? { 'Content-Encoding': 'gzip' } : {}));
    res.end(z ? f.gz : f.raw); return;
  }

  // Only the game page is public; everything else gets the same page
  const gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  const head = { 'Content-Type': 'text/html; charset=utf-8', 'Permissions-Policy': 'gyroscope=*, accelerometer=*, magnetometer=*', 'Cache-Control': 'no-cache', 'Vary': 'Accept-Encoding' };
  if (gz) head['Content-Encoding'] = 'gzip';
  res.writeHead(200, head);
  res.end(gz ? PAGE_GZ : PAGE);
});

server.on('upgrade', (req, socket, head) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  if (cleanUrl === '/ws') {
    attachWebSocket(req, socket, head);
  } else {
    socket.destroy();
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`HORIZON APEX multiplayer server running on port ${PORT}`);
});
