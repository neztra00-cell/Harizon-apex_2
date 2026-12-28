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

const rooms = new Map(); // code -> { code, hostId, maxPlayers, mapIdx, raceMode, raceTargetLaps, raceDurationSec, members: [], sockets: Map<memberId, ws> }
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

  // Host migration if host left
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
      mapIdx: parseInt(payload.mapIdx, 10) || 0,
      raceMode: payload.raceMode || 'laps',
      raceTargetLaps: parseInt(payload.raceTargetLaps, 10) || 3,
      raceDurationSec: parseInt(payload.raceDurationSec, 10) || 0,
      members: [{
        id: pid,
        name: String(payload.name || 'HOST_RACER').slice(0, 14),
        ready: true,
        isHost: true,
        carIdx: parseInt(payload.carIdx, 10) || 0,
        colorHex: payload.colorHex || '#ff2a5f',
        live: true
      }],
      standings: [],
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
    if (room.members.length >= room.maxPlayers) {
      wsSend(ws, { type: 'ROOM_ERROR', payload: { message: `Room ${code} is full (${room.maxPlayers}/${room.maxPlayers}).` } });
      return;
    }

    removeFromRoom(ws);
    const pid = String(payload.id || ('P_' + crypto.randomBytes(3).toString('hex').toUpperCase()));
    ws.peerId = pid;
    ws.roomCode = code;

    const existing = room.members.find((m) => m.id === pid);
    if (!existing) {
      room.members.push({
        id: pid,
        name: String(payload.name || 'RACER').slice(0, 14),
        ready: false,
        isHost: false,
        carIdx: parseInt(payload.carIdx, 10) || 0,
        colorHex: payload.colorHex || '#00f5d4',
        live: true
      });
    }
    room.sockets.set(pid, ws);
    broadcastRoom(room, 'PLAYER_JOINED', { id: pid, name: String(payload.name || 'RACER').slice(0, 14) }, pid);
    broadcastRoom(room, 'ROOM_SYNC', roomSnapshot(room));
    return;
  }

  const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
  if (!room) return;

  if (type === 'READY_TOGGLE' && payload) {
    const m = room.members.find((x) => x.id === ws.peerId);
    if (m) m.ready = !!payload.ready;
    broadcastRoom(room, 'ROOM_SYNC', roomSnapshot(room));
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
  } else if (type === 'START_MATCH' && room.hostId === ws.peerId) {
    if (payload) {
      if (payload.raceMode) room.raceMode = payload.raceMode;
      if (payload.raceTargetLaps != null) room.raceTargetLaps = payload.raceTargetLaps;
      if (payload.raceDurationSec != null) room.raceDurationSec = payload.raceDurationSec;
    }
    room.standings = [];
    broadcastRoom(room, 'START_MATCH', roomSnapshot(room));
  } else if (type === 'BOT_STATES' && room.hostId === ws.peerId && payload) {
    broadcastRoom(room, 'BOT_STATES', payload, ws.peerId);
  } else if (type === 'RACER_FINISHED' && payload && payload.id) {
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
    broadcastRoom(room, 'RACE_STANDINGS', { code: room.code, standings: room.standings });
  } else if (type === 'PLAYER_STATE' && payload) {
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

  const ws = { socket, peerId: null, roomCode: null, closed: false, buf: Buffer.alloc(0), alive: true };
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
    removeFromRoom(ws);
  };
  socket.on('end', () => { onEnd(); try { socket.end(); } catch (e) {} });
  socket.on('close', onEnd);
  socket.on('error', onEnd);
}

// Keepalive ping every 25s so Render reverse proxy keeps WebSockets alive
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

// ==================== HTTP STATIC + HEALTH SERVER ====================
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
