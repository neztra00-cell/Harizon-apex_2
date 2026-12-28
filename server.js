const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const INDEX_PATH = path.join(__dirname, 'index.html');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// ==================== ZERO-DEPENDENCY RFC 6455 WEBSOCKET SERVER ====================
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const rooms = new Map();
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

function roomSnapshot(room) {
  return {
    code: room.code,
    matchId: room.matchId || 0,
    inProgress: !!room.inProgress,
    goAt: room.goAt || 0,
    serverNow: Date.now(),
    hostId: room.hostId,
    maxPlayers: room.maxPlayers,
    mapIdx: room.mapIdx,
    raceMode: room.raceMode,
    raceTargetLaps: room.raceTargetLaps,
    raceDurationSec: room.raceDurationSec,
    members: room.members
  };
}

function broadcastRoom(room, type, payload, excludeId) {
  if (!room) return;
  const msg = { type, payload };
  for (const [mid, ws] of room.sockets.entries()) {
    if (mid !== excludeId) wsSend(ws, msg);
  }
}

function removeFromRoom(ws) {
  if (!ws.roomCode) return;
  const room = rooms.get(ws.roomCode);
  const pid = ws.peerId;
  ws.roomCode = null;
  if (!room) return;

  room.sockets.delete(pid);
  room.members = room.members.filter((m) => m.id !== pid);

  if (room.sockets.size === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === pid) {
    const nextLive = room.members.find((m) => m.live);
    if (nextLive) {
      room.hostId = nextLive.id;
      room.members.forEach((m) => { m.isHost = m.id === room.hostId; });
    }
  }

  broadcastRoom(room, 'PLAYER_LEFT', { id: pid, code: room.code });
  broadcastRoom(room, 'ROOM_SYNC', roomSnapshot(room));
}

function handleMessage(ws, rawText) {
  let msg;
  try { msg = JSON.parse(rawText); } catch (e) { return; }
  const { type, payload } = msg || {};
  if (!type) return;

  if (type === 'CREATE_ROOM' && payload) {
    removeFromRoom(ws);
    const code = makeRoomCode();
    const pid = String(payload.id || ('P_' + crypto.randomBytes(3).toString('hex').toUpperCase()));
    ws.peerId = pid;
    ws.roomCode = code;

    const room = {
      code,
      hostId: pid,
      maxPlayers: Math.min(10, Math.max(2, parseInt(payload.maxPlayers, 10) || 4)),
      mapIdx: Math.min(5, Math.max(0, parseInt(payload.mapIdx, 10) || 0)),
      raceMode: payload.raceMode === 'timed' ? 'timed' : 'laps',
      raceTargetLaps: Math.min(10, Math.max(1, parseInt(payload.raceTargetLaps, 10) || 3)),
      raceDurationSec: Math.min(900, Math.max(0, parseInt(payload.raceDurationSec, 10) || 0)),
      matchId: 0,
      inProgress: false,
      standings: [],
      members: [{
        id: pid,
        name: String(payload.name || 'HOST_RACER').trim().slice(0, 14) || 'HOST_RACER',
        ready: true,
        isHost: true,
        carIdx: Math.min(7, Math.max(0, parseInt(payload.carIdx, 10) || 0)),
        colorHex: String(payload.colorHex || '#ff2a5f').slice(0, 10),
        live: true
      }],
      sockets: new Map([[pid, ws]])
    };
    rooms.set(code, room);
    wsSend(ws, { type: 'ROOM_SYNC', payload: roomSnapshot(room) });
    return;
  }

  if (type === 'JOIN_ROOM' && payload) {
    const code = cleanCode(payload.code);
    if (code.length !== 4) {
      wsSend(ws, { type: 'ROOM_ERROR', payload: { message: 'Enter a valid 4-character room code.' } });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      wsSend(ws, { type: 'ROOM_ERROR', payload: { message: `Room ${code} not found on server.` } });
      return;
    }
    if (room.inProgress) {
      wsSend(ws, { type: 'ROOM_ERROR', payload: { message: `Room ${code} is currently racing. Wait for next match.` } });
      return;
    }
    if (room.members.length >= room.maxPlayers) {
      wsSend(ws, { type: 'ROOM_ERROR', payload: { message: `Room ${code} is full (${room.maxPlayers}/${room.maxPlayers}).` } });
      return;
    }

    removeFromRoom(ws);
    const pid = String(payload.id || ('P_' + crypto.randomBytes(3).toString('hex').toUpperCase()));
    ws.peerId = pid;
    ws.roomCode = code;

    const cleanName = String(payload.name || 'RACER').trim().slice(0, 14) || 'RACER';
    const existing = room.members.find((m) => m.id === pid);
    if (!existing) {
      room.members.push({
        id: pid,
        name: cleanName,
        ready: false,
        isHost: false,
        carIdx: Math.min(7, Math.max(0, parseInt(payload.carIdx, 10) || 0)),
        colorHex: String(payload.colorHex || '#00f5d4').slice(0, 10),
        live: true
      });
    }
    room.sockets.set(pid, ws);
    broadcastRoom(room, 'PLAYER_JOINED', { id: pid, name: cleanName }, pid);
    broadcastRoom(room, 'ROOM_SYNC', roomSnapshot(room));
    return;
  }

  const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
  if (!room) return;

  if (type === 'READY_TOGGLE' && payload) {
    const m = room.members.find((x) => x.id === ws.peerId);
    if (m) m.ready = !!payload.ready;
    broadcastRoom(room, 'ROOM_SYNC', roomSnapshot(room));
  } else if (type === 'CAR_UPDATE' && payload) {
    const m = room.members.find((x) => x.id === ws.peerId);
    if (m) {
      if (payload.carIdx != null) m.carIdx = Math.min(7, Math.max(0, parseInt(payload.carIdx, 10) || 0));
      if (payload.colorHex) m.colorHex = String(payload.colorHex).slice(0, 10);
      broadcastRoom(room, 'ROOM_SYNC', roomSnapshot(room));
    }
  } else if (type === 'ADD_BOT_FRIEND' && room.hostId === ws.peerId) {
    if (room.members.length < room.maxPlayers) {
      const fNum = room.members.length + 1;
      room.members.push({
        id: 'FRIEND_' + fNum + '_' + crypto.randomInt(10, 99),
        name: 'FRIEND_0' + fNum,
        ready: true,
        isHost: false,
        carIdx: fNum % 8,
        colorHex: '#ffd166',
        live: false
      });
      broadcastRoom(room, 'ROOM_SYNC', roomSnapshot(room));
    }
  } else if ((type === 'START_MATCH' && room.hostId === ws.peerId) || type === 'RESTART_MATCH') {
    // Only Host updates race mode/laps/timer so non-host Race Again never overwrites Host's settings
    if (payload && room.hostId === ws.peerId) {
      if (payload.raceMode) room.raceMode = payload.raceMode === 'timed' ? 'timed' : 'laps';
      if (payload.raceTargetLaps != null) room.raceTargetLaps = Math.min(10, Math.max(1, parseInt(payload.raceTargetLaps, 10) || 3));
      if (payload.raceDurationSec != null) room.raceDurationSec = Math.min(900, Math.max(0, parseInt(payload.raceDurationSec, 10) || 0));
    }
    room.matchId = (room.matchId || 0) + 1;
    room.inProgress = true;
    room.goAt = Date.now() + 5500;
    room.standings = [];
    broadcastRoom(room, 'START_MATCH', roomSnapshot(room));
  } else if (type === 'BOT_STATES' && room.hostId === ws.peerId && payload) {
    if (payload.matchId != null && room.matchId && payload.matchId !== room.matchId) return;
    broadcastRoom(room, 'BOT_STATES', payload, ws.peerId);
  } else if (type === 'BOT_HIT' && payload) {
    const hostWs = room.sockets.get(room.hostId);
    if (hostWs && room.hostId !== ws.peerId) wsSend(hostWs, { type: 'BOT_HIT', payload });
  } else if (type === 'RACER_FINISHED' && payload && payload.id) {
    if (payload.matchId != null && room.matchId && payload.matchId !== room.matchId) return;
    if (!room.standings) room.standings = [];
    const existing = room.standings.find((r) => r.id === payload.id);
    if (!existing) {
      room.standings.push({
        id: String(payload.id),
        name: String(payload.name || 'RACER').slice(0, 24),
        timeSec: Number(payload.timeSec) || 0.1,
        prog: Number(payload.prog) || 0,
        finished: true,
        isBot: !!payload.isBot
      });
    } else if (payload.timeSec && (!existing.finished || payload.timeSec < existing.timeSec)) {
      existing.timeSec = Number(payload.timeSec);
      existing.finished = true;
    }
    room.standings.sort((a, b) => {
      if (a.finished && b.finished) return a.timeSec - b.timeSec;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.prog - a.prog;
    });
    // Mark room back to joinable once all live humans have finished
    const liveIds = room.members.filter((m) => m.live).map((m) => m.id);
    if (liveIds.length > 0 && liveIds.every((lid) => room.standings.some((s) => s.id === lid && s.finished))) {
      room.inProgress = false;
        room.goAt = 0;
    }
    broadcastRoom(room, 'RACE_STANDINGS', { code: room.code, matchId: room.matchId, standings: room.standings });
  } else if (type === 'PLAYER_STATE' && payload) {
    if (payload.matchId != null && room.matchId && payload.matchId !== room.matchId) return;
    payload.id = ws.peerId;
    broadcastRoom(room, 'PLAYER_STATE', payload, ws.peerId);
  } else if (type === 'HIT_EVENT' && payload) {
    const targetWs = room.sockets.get(payload.targetId);
    if (targetWs) wsSend(targetWs, { type: 'HIT_EVENT', payload });
  } else if (type === 'LEAVE_ROOM') {
    removeFromRoom(ws);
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

  const ws = { socket, peerId: null, roomCode: null, closed: false, buf: Buffer.alloc(0), fragChunks: [], alive: true };
  clients.add(ws);
  wsSend(ws, { type: 'HELLO', payload: { ok: true } });

  function parseFrames() {
    while (ws.buf.length >= 2) {
      const b0 = ws.buf[0];
      const b1 = ws.buf[1];
      const fin = (b0 & 0x80) !== 0;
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
      if (len > 512 * 1024) { socket.destroy(); return; }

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
      } else if (opcode === 0x1 || opcode === 0x0) {
        if (opcode === 0x1) ws.fragChunks = [payload];
        else ws.fragChunks.push(payload);
        if (fin) {
          const full = ws.fragChunks.length === 1 ? ws.fragChunks[0] : Buffer.concat(ws.fragChunks);
          ws.fragChunks = [];
          handleMessage(ws, full.toString('utf8'));
        }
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
    removeFromRoom(ws);
  };
  socket.on('end', () => { onEnd(); try { socket.end(); } catch (e) {} });
  socket.on('close', onEnd);
  socket.on('error', onEnd);
}

setInterval(() => {
  for (const ws of clients) {
    if (!ws.alive) {
      try { ws.socket.destroy(); } catch (e) {}
      continue;
    }
    ws.alive = false;
    wsSendControl(ws, 0x9);
  }
}, 25000);

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];

  if (cleanUrl === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: clients.size }));
    return;
  }

  let filePath = cleanUrl === '/' ? INDEX_PATH : path.join(__dirname, path.normalize(cleanUrl).replace(/^(\.\.[/\\])+/, ''));
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = INDEX_PATH;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Permissions-Policy': 'gyroscope=*, accelerometer=*, magnetometer=*',
    'Cache-Control': 'no-cache'
  });
  fs.createReadStream(filePath).pipe(res);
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
