import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';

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
  mode: '1v1' | 'coop';
  difficulty: 'easy' | 'normal' | 'hard';
  opponentId: string;
  durationSeconds: number;
  host: PlayerConfig;
  guest: PlayerConfig | null;
  hostWs: WebSocket | null;
  guestWs: WebSocket | null;
  lastSnapshot: unknown | null;
  createdAt: number;
  updatedAt: number;
}

interface ClientMeta {
  roomCode: string | null;
  role: 'host' | 'guest' | null;
  token: string | null;
  alive: boolean;
}

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Dedicated Gemini TTS client (v1beta required for speechMetadata/speechConfig)
const ttsAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const ttsAudioCache = new Map<string, Buffer>();
const TTS_CACHE_MAX = 60;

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
    mode: room.mode,
    difficulty: room.difficulty,
    opponentId: room.opponentId,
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

function sanitizeMode(val: unknown): '1v1' | 'coop' {
  return val === 'coop' ? 'coop' : '1v1';
}

function sanitizeDifficulty(val: unknown): 'easy' | 'normal' | 'hard' {
  return val === 'easy' || val === 'hard' ? val : 'normal';
}

function sanitizeOpponentId(val: unknown): string {
  if (typeof val === 'string' && /^[a-z0-9-]{2,32}$/.test(val)) {
    return val;
  }
  return 'krc-genk';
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
    res.json({ ok: true, rooms: rooms.size, ttsConfigured: Boolean(ttsAi) });
  });

  app.post('/api/commentary-tts', async (req, res) => {
    if (!ttsAi) {
      res.status(503).json({ error: 'TTS_UNAVAILABLE', detail: 'GEMINI_API_KEY not configured' });
      return;
    }

    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const hype =
      req.body?.hype === 'peak' || req.body?.hype === 'high' ? req.body.hype : 'normal';
    if (!rawText || rawText.length > 260) {
      res.status(400).json({ error: 'INVALID_TEXT' });
      return;
    }

    const cacheKey = `v3:${hype}:${rawText}`;
    const cached = ttsAudioCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(cached);
      return;
    }

    const styleDirection =
      hype === 'peak'
        ? 'Warm, fiery Belgian Flemish television football commentator (Sporza/VTM style) roaring with pure stadium euphoria, rich chest resonance, authentic Dutch/Flemish pronunciation, crisp broadcast timing'
        : hype === 'high'
          ? 'Warm, passionate Belgian Flemish live TV football commentator reacting energetically to a big shot, save, or corner with natural Flemish cadence and rising excitement'
          : 'Warm, articulate Belgian Flemish live TV football commentator calling match highlights at a natural, human broadcast pace';

    const extractWavBase64 = (response: Awaited<ReturnType<typeof ttsAi.models.generateContent>>): string | null => {
      const parts = response.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if (part?.inlineData?.data) {
          return part.inlineData.data;
        }
      }
      return null;
    };

    const attemptModels: Array<{ model: string; voiceName: string; useMetadata: boolean }> = [
      { model: 'gemini-3.8-flash-lite-tts', voiceName: 'Charon', useMetadata: true },
      { model: 'gemini-3.8-flash-lite-tts', voiceName: 'Kore', useMetadata: false },
      { model: 'gemini-3.8-flash-tts', voiceName: 'Charon', useMetadata: true },
    ];

    let lastStatus = 502;
    let lastDetail = 'TTS_FAILED';

    for (const attempt of attemptModels) {
      try {
        const promptPart = attempt.useMetadata
          ? {
              text: rawText,
              speechMetadata: {
                style: styleDirection,
              },
            }
          : {
              text: `[Spreek als een warme, vurige Vlaamse tv-voetbalcommentator] ${rawText}`,
            };

        const response = await Promise.race([
          ttsAi.models.generateContent({
            model: attempt.model,
            contents: [
              {
                role: 'user',
                parts: [promptPart],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: attempt.voiceName },
                },
              },
            },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('TTS_TIMEOUT')), 8000)
          ),
        ]);

        const base64Audio = extractWavBase64(response);
        if (!base64Audio) {
          lastDetail = `EMPTY_AUDIO (${attempt.model})`;
          continue;
        }

        const wavBuffer = Buffer.from(base64Audio, 'base64');
        if (ttsAudioCache.size >= TTS_CACHE_MAX) {
          const oldestKey = ttsAudioCache.keys().next().value;
          if (oldestKey) ttsAudioCache.delete(oldestKey);
        }
        ttsAudioCache.set(cacheKey, wavBuffer);

        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(wavBuffer);
        return;
      } catch (err: unknown) {
        const errAny = err as { status?: number; code?: number; message?: string };
        const msg = errAny?.message || String(err);
        const code = Number(errAny?.status || errAny?.code || 502);
        lastStatus = code >= 400 && code < 600 ? code : 502;
        lastDetail = `${attempt.model}: ${msg}`;
        console.warn('Gemini TTS commentary attempt failed:', lastDetail);
      }
    }

    res.status(lastStatus).json({ error: 'TTS_FAILED', detail: lastDetail });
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
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    clientMeta.set(ws, { roomCode: null, role: null, token: null, alive: true });
    ws.on('pong', () => {
      const m = clientMeta.get(ws);
      if (m) m.alive = true;
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');
      const meta = clientMeta.get(ws) || { roomCode: null, role: null, token: null, alive: true };
      meta.alive = true;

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
          mode: sanitizeMode(msg.mode),
          difficulty: sanitizeDifficulty(msg.difficulty),
          opponentId: sanitizeOpponentId(msg.opponentId),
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
          lastSnapshot: null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        rooms.set(code, room);
        clientMeta.set(ws, { roomCode: code, role: 'host', token, alive: true });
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

        // Reconnect as existing host (only if matching host token; close stale prior host socket cleanly)
        if (room.host.token === token) {
          if (room.hostWs && room.hostWs !== ws) {
            const oldHostWs = room.hostWs;
            clientMeta.set(oldHostWs, { roomCode: null, role: null, token: null, alive: false });
            try {
              oldHostWs.close();
            } catch {
              // ignore
            }
          }
          room.hostWs = ws;
          room.host.connected = true;
          room.host.lastSeen = Date.now();
          room.updatedAt = Date.now();
          clientMeta.set(ws, { roomCode: code, role: 'host', token, alive: true });
          safeSend(ws, { type: 'joined', role: 'host', room: serializeRoom(room) });
          broadcastRoomState(room);
          return;
        }

        // Reconnect as existing guest or occupy empty guest seat
        if (room.guest && room.guest.token !== token && room.guest.connected) {
          safeSend(ws, { type: 'error', code: 'ROOM_FULL', message: 'Deze kamer zit al vol (maximaal 2 spelers).' });
          return;
        }

        const isReconnectingGuest = Boolean(room.guest && room.guest.token === token);
        if (isReconnectingGuest && room.guestWs && room.guestWs !== ws) {
          const oldGuestWs = room.guestWs;
          clientMeta.set(oldGuestWs, { roomCode: null, role: null, token: null, alive: false });
          try {
            oldGuestWs.close();
          } catch {
            // ignore
          }
        }
        room.guest = {
          token,
          captainId: String(msg.captainId || room.guest?.captainId || 'shpend').slice(0, 24),
          captainName: String(msg.captainName || room.guest?.captainName || 'Shpend').slice(0, 32),
          formation: sanitizeFormation(msg.formation || room.guest?.formation),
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
        clientMeta.set(ws, { roomCode: code, role: 'guest', token, alive: true });
        safeSend(ws, { type: 'joined', role: 'guest', room: serializeRoom(room) });
        broadcastRoomState(room);
        if (isReconnectingGuest && room.status === 'playing' && room.lastSnapshot) {
          safeSend(ws, { type: 'remote_snapshot', payload: room.lastSnapshot });
          safeSend(room.hostWs, { type: 'sync_requested' });
        }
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
        if (meta.role === 'host') {
          if (typeof msg.durationSeconds === 'number') {
            room.durationSeconds = Math.max(120, Math.min(600, Math.round(msg.durationSeconds)));
          }
          if (room.status !== 'playing' && room.status !== 'finished') {
            if (msg.mode !== undefined) room.mode = sanitizeMode(msg.mode);
            if (msg.difficulty !== undefined) room.difficulty = sanitizeDifficulty(msg.difficulty);
            if (msg.opponentId !== undefined) room.opponentId = sanitizeOpponentId(msg.opponentId);
          }
        }
        target.lastSeen = Date.now();
        broadcastRoomState(room);
        return;
      }

      if (type === 'start_match' && meta.role === 'host') {
        if (!room.guest) return;
        room.status = 'playing';
        room.lastSnapshot = null;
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
        clientMeta.set(ws, { roomCode: null, role: null, token: null, alive: true });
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
        room.lastSnapshot = msg.payload;
        safeSend(room.guestWs, { type: 'remote_snapshot', payload: msg.payload });
        return;
      }

      if (type === 'event') {
        const payload = msg.payload as Record<string, unknown> | undefined;
        const evtType = payload && typeof payload.type === 'string' ? payload.type : '';
        if (meta.role === 'host') {
          safeSend(room.guestWs, { type: 'remote_event', payload: msg.payload });
        } else if (
          meta.role === 'guest' &&
          (evtType === 'skip_cutscene' || evtType === 'pause' || evtType === 'resume_half')
        ) {
          safeSend(room.hostWs, { type: 'remote_event', payload: msg.payload });
        }
        return;
      }

      if (type === 'request_sync' && meta.role === 'guest') {
        if (room.lastSnapshot) {
          safeSend(ws, { type: 'remote_snapshot', payload: room.lastSnapshot });
        }
        safeSend(room.hostWs, { type: 'sync_requested' });
      }
    });

    ws.on('close', () => handleDisconnect(ws));
    ws.on('error', () => handleDisconnect(ws));
  });

  // WebSocket keepalive heartbeat so proxies never drop active rooms
  setInterval(() => {
    wss.clients.forEach((client) => {
      const m = clientMeta.get(client);
      if (m && !m.alive) {
        client.terminate();
        return;
      }
      if (m) m.alive = false;
      try {
        client.ping();
      } catch {
        // ignore closed client
      }
    });
  }, 15 * 1000);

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
