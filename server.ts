import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

interface PlayerConfig {
  token: string;
  captainId: string;
  captainName: string;
  formation: string;
  starterIds: string[];
  ready: boolean;
  connected: boolean;
  lastSeen: number;
}

interface RoomRecord {
  code: string;
  status: 'waiting' | 'ready' | 'playing' | 'finished';
  durationSeconds: number;
  host: PlayerConfig;
  guest: PlayerConfig | null;
  hostWs: WebSocket | null;
  guestWs: WebSocket | null;
  createdAt: number;
  updatedAt: number;
}

interface ClientMeta {
  roomCode: string | null;
  role: 'host' | 'guest' | null;
  token: string | null;
}

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rooms = new Map<string, RoomRecord>();
const clientMeta = new WeakMap<WebSocket, ClientMeta>();

function generateRoomCode(): string {
  for (let i = 0; i < 40; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Math.floor(1000 + (Date.now() % 9000)));
}

function safeSend(ws: WebSocket | null | undefined, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // ignore closed socket race
  }
}

function serializeRoom(room: RoomRecord) {
  return {
    roomCode: room.code,
    status: room.status,
    durationSeconds: room.durationSeconds,
    host: {
      captainId: room.host.captainId,
      captainName: room.host.captainName,
      formation: room.host.formation,
      starterIds: room.host.starterIds,
      ready: room.host.ready,
      connected: room.host.connected,
    },
    guest: room.guest
      ? {
          captainId: room.guest.captainId,
          captainName: room.guest.captainName,
          formation: room.guest.formation,
          starterIds: room.guest.starterIds,
          ready: room.guest.ready,
          connected: room.guest.connected,
        }
      : null,
  };
}

function broadcastRoomState(room: RoomRecord): void {
  const msg = { type: 'room_state', room: serializeRoom(room) };
  safeSend(room.hostWs, msg);
  safeSend(room.guestWs, msg);
}

function sanitizeFormation(val: unknown): string {
  return val === '1-2-3-2' || val === '1-3-2-2' || val === '1-2-2-3' ? val : '1-2-3-2';
}

function sanitizeStarters(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((x): x is string => typeof x === 'string' && /^[a-z0-9_-]{1,24}$/.test(x))
    .slice(0, 8);
}

function handleDisconnect(ws: WebSocket): void {
  const meta = clientMeta.get(ws);
  if (!meta || !meta.roomCode || !meta.role) return;
  const room = rooms.get(meta.roomCode);
  if (!room) return;

  if (meta.role === 'host' && room.hostWs === ws) {
    room.hostWs = null;
    room.host.connected = false;
    room.host.lastSeen = Date.now();
    room.updatedAt = Date.now();
    broadcastRoomState(room);
  } else if (meta.role === 'guest' && room.guest && room.guestWs === ws) {
    room.guestWs = null;
    room.guest.connected = false;
    room.guest.lastSeen = Date.now();
    room.updatedAt = Date.now();
    broadcastRoomState(room);
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    clientMeta.set(ws, { roomCode: null, role: null, token: null });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');
      const meta = clientMeta.get(ws) || { roomCode: null, role: null, token: null };

      if (type === 'ping') {
        safeSend(ws, { type: 'pong', t: Date.now() });
        return;
      }

      if (type === 'create_room') {
        const token = String(msg.token || '').slice(0, 64) || `h_${Date.now()}`;
        const code = generateRoomCode();
        const duration = Number(msg.durationSeconds);
        const room: RoomRecord = {
          code,
          status: 'waiting',
          durationSeconds: Number.isFinite(duration) && duration >= 120 && duration <= 600 ? duration : 300,
          host: {
            token,
            captainId: String(msg.captainId || 'elijah').slice(0, 24),
            captainName: String(msg.captainName || 'Elijah').slice(0, 32),
            formation: sanitizeFormation(msg.formation),
            starterIds: sanitizeStarters(msg.starterIds),
            ready: true,
            connected: true,
            lastSeen: Date.now(),
          },
          guest: null,
          hostWs: ws,
          guestWs: null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        rooms.set(code, room);
        clientMeta.set(ws, { roomCode: code, role: 'host', token });
        safeSend(ws, { type: 'joined', role: 'host', room: serializeRoom(room) });
        return;
      }

      if (type === 'join_room') {
        const code = String(msg.roomCode || '').trim();
        const token = String(msg.token || '').slice(0, 64) || `g_${Date.now()}`;
        const room = rooms.get(code);
        if (!room) {
          safeSend(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Kamer niet gevonden. Controleer de 4 cijfers.' });
          return;
        }

        // Reconnect as existing host
        if (room.host.token === token) {
          room.hostWs = ws;
          room.host.connected = true;
          room.host.lastSeen = Date.now();
          room.updatedAt = Date.now();
          clientMeta.set(ws, { roomCode: code, role: 'host', token });
          safeSend(ws, { type: 'joined', role: 'host', room: serializeRoom(room) });
          broadcastRoomState(room);
          return;
        }

        // Reconnect as existing guest or occupy empty guest seat
        if (room.guest && room.guest.token !== token && room.guest.connected) {
          safeSend(ws, { type: 'error', code: 'ROOM_FULL', message: 'Deze kamer zit al vol (1 tegen 1).' });
          return;
        }

        room.guest = {
          token,
          captainId: String(msg.captainId || 'shpend').slice(0, 24),
          captainName: String(msg.captainName || 'Shpend').slice(0, 32),
          formation: sanitizeFormation(msg.formation),
          starterIds: sanitizeStarters(msg.starterIds),
          ready: true,
          connected: true,
          lastSeen: Date.now(),
        };
        room.guestWs = ws;
        if (room.status === 'waiting') {
          room.status = 'ready';
        }
        room.updatedAt = Date.now();
        clientMeta.set(ws, { roomCode: code, role: 'guest', token });
        safeSend(ws, { type: 'joined', role: 'guest', room: serializeRoom(room) });
        broadcastRoomState(room);
        return;
      }

      if (!meta.roomCode || !meta.role) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      room.updatedAt = Date.now();

      if (type === 'update_config') {
        const target = meta.role === 'host' ? room.host : room.guest;
        if (!target) return;
        if (typeof msg.captainId === 'string') target.captainId = msg.captainId.slice(0, 24);
        if (typeof msg.captainName === 'string') target.captainName = msg.captainName.slice(0, 32);
        if (typeof msg.formation === 'string') target.formation = sanitizeFormation(msg.formation);
        if (Array.isArray(msg.starterIds)) target.starterIds = sanitizeStarters(msg.starterIds);
        if (meta.role === 'host' && typeof msg.durationSeconds === 'number') {
          room.durationSeconds = Math.max(120, Math.min(600, Math.round(msg.durationSeconds)));
        }
        target.lastSeen = Date.now();
        broadcastRoomState(room);
        return;
      }

      if (type === 'start_match' && meta.role === 'host') {
        if (!room.guest) return;
        room.status = 'playing';
        const payload = { type: 'match_started', room: serializeRoom(room) };
        safeSend(room.hostWs, payload);
        safeSend(room.guestWs, payload);
        return;
      }

      if (type === 'finish_match' && meta.role === 'host') {
        room.status = 'finished';
        broadcastRoomState(room);
        return;
      }

      if (type === 'leave_room') {
        if (meta.role === 'host') {
          safeSend(room.guestWs, { type: 'room_closed', reason: 'De host heeft de kamer verlaten.' });
          rooms.delete(room.code);
        } else if (room.guest) {
          room.guest = null;
          room.guestWs = null;
          room.status = 'waiting';
          broadcastRoomState(room);
        }
        clientMeta.set(ws, { roomCode: null, role: null, token: null });
        return;
      }

      if (type === 'input' && meta.role === 'guest') {
        safeSend(room.hostWs, { type: 'remote_input', payload: msg.payload });
        return;
      }

      if (type === 'action' && meta.role === 'guest') {
        safeSend(room.hostWs, { type: 'remote_action', payload: msg.payload });
        return;
      }

      if (type === 'snapshot' && meta.role === 'host') {
        safeSend(room.guestWs, { type: 'remote_snapshot', payload: msg.payload });
        return;
      }

      if (type === 'event') {
        const peerWs = meta.role === 'host' ? room.guestWs : room.hostWs;
        safeSend(peerWs, { type: 'remote_event', payload: msg.payload });
        return;
      }

      if (type === 'request_sync' && meta.role === 'guest') {
        safeSend(room.hostWs, { type: 'sync_requested' });
      }
    });

    ws.on('close', () => handleDisconnect(ws));
    ws.on('error', () => handleDisconnect(ws));
  });

  // Periodic room garbage collection (idle > 30 min)
  setInterval(() => {
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const [code, room] of rooms.entries()) {
      if (room.updatedAt < cutoff) {
        rooms.delete(code);
      }
    }
  }, 60 * 1000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Houthalen VV U12 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
