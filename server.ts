import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality, Type } from '@google/genai';

interface PlayerConfig {
  token: string;
  captainId: string;
  captainName: string;
  formation: string;
  starterIds: string[];
  ready: boolean;
  connected: boolean;
  loaded: boolean;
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

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number((!IS_PROD ? process.env.DEFAULT_APP_PORT : undefined) || process.env.PORT || 3000);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Standard Gemini v1 client for text / structured JSON commentary packs
const textAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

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

const ttsPcmCache = new Map<string, Buffer>();
const TTS_CACHE_MAX = 140;
const TTS_DISK_CACHE_DIR = path.resolve(__dirname, '.tts-cache');
const ttsModelCooldownUntil: Record<string, number> = {};

function getDiskCachedPcm(cacheKey: string): Buffer | null {
  const mem = ttsPcmCache.get(cacheKey);
  if (mem) return mem;
  try {
    const hash = crypto.createHash('sha256').update(cacheKey).digest('hex').slice(0, 24);
    const filePath = path.join(TTS_DISK_CACHE_DIR, `${hash}.pcm`);
    if (fs.existsSync(filePath)) {
      const diskBuf = fs.readFileSync(filePath);
      if (diskBuf.length > 0) {
        if (ttsPcmCache.size >= TTS_CACHE_MAX) {
          const oldest = ttsPcmCache.keys().next().value;
          if (oldest) ttsPcmCache.delete(oldest);
        }
        ttsPcmCache.set(cacheKey, diskBuf);
        return diskBuf;
      }
    }
  } catch {
    // ignore disk cache read errors
  }
  return null;
}

function saveDiskCachedPcm(cacheKey: string, pcmBuf: Buffer): void {
  if (pcmBuf.length === 0) return;
  if (ttsPcmCache.size >= TTS_CACHE_MAX) {
    const oldest = ttsPcmCache.keys().next().value;
    if (oldest) ttsPcmCache.delete(oldest);
  }
  ttsPcmCache.set(cacheKey, pcmBuf);
  try {
    fs.mkdirSync(TTS_DISK_CACHE_DIR, { recursive: true });
    const hash = crypto.createHash('sha256').update(cacheKey).digest('hex').slice(0, 24);
    fs.writeFileSync(path.join(TTS_DISK_CACHE_DIR, `${hash}.pcm`), pcmBuf);
  } catch {
    // ignore disk cache write errors (e.g. read-only prod fs)
  }
}

interface CommentaryPackPayload {
  intro: string[];
  goalHome: string[];
  goalAway: string[];
  save: string[];
  post: string[];
  shot: string[];
  corner: string[];
  freekick: string[];
  tackle: string[];
  foul: string[];
  miss: string[];
  skill: string[];
  buildup: string[];
  backpass: string[];
  halftime: string[];
  fulltime: string[];
  penaltyGoal: string[];
  penaltySave: string[];
}

const commentaryPackCache = new Map<string, CommentaryPackPayload>();
const PACK_CACHE_MAX = 25;

function pcmToWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  if (pcm.length >= 4 && pcm.subarray(0, 4).toString('ascii') === 'RIFF') {
    return pcm;
  }
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function stripRiffHeaderIfPresent(buf: Buffer): Buffer {
  if (buf.length > 44 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    return buf.subarray(44);
  }
  return buf;
}

function buildFallbackCommentaryPack(opponentName: string, captainName: string): CommentaryPackPayload {
  return {
    intro: [
      `Welkom in het Mijnstadion van Houthalen! Met kapitein ${captainName} tegen ${opponentName} belooft het een boeiende partij te worden.`,
      `Goededag voetballiefhebbers! Alles staat klaar langs het veld voor dit duel tussen Houthalen en ${opponentName}.`,
      `Wat een prachtige sfeer hier in het Mijnstadion! ${captainName} leidt zijn ploegmaats het veld op tegen ${opponentName}.`,
      `We maken ons op voor een aantrekkelijke jeugdderby! Houthalen neemt het vandaag op tegen ${opponentName}.`,
    ],
    goalHome: [
      `Ja, doelpunt voor Houthalen! Wat een heerlijke treffer in de verre hoek tegen ${opponentName}!`,
      `Goal! Onhoudbaar binnengeschoten, het Mijnstadion ontploft van vreugde!`,
      `Prachtig doelpunt voor Houthalen! Zo zuiver afgewerkt voorbij de doelman van ${opponentName}!`,
      `Binnen! Een loepzuivere afwerking die de doelman van ${opponentName} kansloos laat!`,
      `Wat een klassegoal voor Houthalen! De hele bank springt recht langs de zijlijn!`,
      `Daar is de treffer! Koelbloedig binnengetikt na een schitterende aanval van ${captainName} en co!`,
    ],
    goalAway: [
      `Oei, tegendoelpunt aan de overkant. ${opponentName} profiteert, maar koppen omhoog want de wedstrijd is nog lang!`,
      `Jammer, die bal verdwijnt toch in doel voor ${opponentName}. Houthalen moet meteen reageren.`,
      `Tegenprik van ${opponentName}. Tijd om de rangen weer te sluiten en terug te vechten.`,
      `Even ruimte gelaten achterin en ${opponentName} straft het af. Schouders eronder, het kan nog alle kanten uit!`,
      `${opponentName} vindt toch een gaatje in de verdediging en scoort tegen.`,
    ],
    save: [
      `Wat een wereldredding van de doelman! Hij zweeft naar de hoek en houdt zijn netten schoon!`,
      `Klemvast gepakt! De doelman staat uitstekend opgesteld en brengt rustig redding!`,
      `Fenomenale reflex met de vingertoppen! Wat een knappe tussenkomst van de doelman!`,
      `Uitstekend keeperswerk! Hij maakt zich breed in de één-op-één en keert het schot!`,
      `Sublieme redding in de benedenhoek, de doelman houdt zijn elftal recht!`,
      `Wat een katachtige redding van de doelman, het doelkader blijft ongeschonden!`,
    ],
    post: [
      `Oh, knalhard op de doelpaal! Wat scheelde dat weinig zeg!`,
      `Knak! Recht op het aluminium, het doelkader trilt nog na!`,
      `Bovenop de dwarsligger! De doelman stond aan de grond genageld!`,
      `Wat een pech, de bal spat uiteen op de buitenkant van de paal!`,
    ],
    shot: [
      `Hij haalt stevig uit richting doel! Wat een gevaarlijke poging!`,
      `Kans voor de aanval, een scherp schot tussen de palen!`,
      `Meteen uitgehaald vanaf de rand van de zestien, oppassen voor de doelman!`,
      `Hij zoekt de vrije ruimte en probeert het met een geplaatst schot!`,
      `Knappe draai rond zijn tegenstander en meteen gevuurd richting doel!`,
      `Lage schuiver naar de verste hoek, daar zit heel wat kracht achter!`,
    ],
    corner: [
      `Hoekschop! De koppers schuiven mee de zestien meter in, spanning voor doel!`,
      `Goed verdedigd over de achterlijn, het wordt een gevaarlijke hoekschop!`,
      `Nieuwe stilstaande fase vanaf de hoekvlag, wie kopt deze voorzet binnen?`,
      `Hoekschop! Alles en iedereen zoekt positie bij de eerste en tweede paal!`,
    ],
    freekick: [
      `Gevaarlijke vrije trap net buiten de zestien! Kijken wie hem over de muur krult.`,
      `Fout gefloten op een interessante plek! Een vrije trap die voor veel gevaar kan zorgen.`,
      `De scheidsrechter legt de bal stil, ideale afstand voor een directe vrije schop!`,
      `De muur wordt zorgvuldig neergezet, grote spanning bij deze vrije trap!`,
    ],
    tackle: [
      `Zuivere tackle! Hij verovert de bal feilloos en zet meteen de omschakeling in!`,
      `Sterke verdedigende ingreep langs de zijlijn, propere sliding op de bal!`,
      `Uitstekend getimed duel op het middenveld, hij wint het balbezit heel proper!`,
      `Heel attent verdedigd! Met een scherpe tackle haalt hij het gevaar er meteen uit!`,
    ],
    foul: [
      `Fout gefloten door de scheidsrechter! Een iets te late ingreep in het duel.`,
      `Stevige overtreding, de scheidsrechter fluit resoluut voor een fout!`,
      `Daar zat hij net naast de bal, terechte tussenkomst van de scheidsrechter.`,
      `De scheidsrechter legt het spel stil na die stevige tackle in het duel.`,
    ],
    miss: [
      `Net naast de paal geschoten! De doelman zag die bal al bijna voorbij vliegen.`,
      `Over de dwarsligger! Hij krijgt de bal niet helemaal omlaag gedrukt.`,
      `Voorlangs gemikt, dat was een erg gevaarlijke mogelijkheid!`,
      `Scheert maar net naast de kruising! Het had niet veel gescheeld.`,
    ],
    skill: [
      `Heerlijk voetenwerk! Wat een sierlijke passeerbeweging op de flank!`,
      `Fluwelen techniek tegen ${opponentName}, hij laat zijn directe tegenstander ter plaatse!`,
      `Prachtige schijnbeweging aan de zijlijn en meteen ruimte voor de actie!`,
      `Wat een balcontrole in volle sprint, technisch heel verfijnd opgelost!`,
    ],
    buildup: [
      `Heerlijk driehoekje op het middenveld, de bal gaat vlot van voet tot voet!`,
      `Schitterende flankwissel naar de overkant, daar ligt meteen heel veel ruimte!`,
      `Korte tikjes op één tijd, wat een verzorgd combinatiespel van Houthalen!`,
      `Prachtige steekpass dwars door het hart van de verdediging, heel knap gezien!`,
      `Vlotte korte passcombinatie met ${captainName}, ze spelen zich knap onder de druk uit!`,
      `Verzorgde opbouw van achteruit met een zuivere één-twee op de flank!`,
    ],
    backpass: [
      `Rustig teruggespeeld op de eigen doelman, zo bouwen ze opnieuw op van achteruit.`,
      `Even achteruit naar de keeper om de rust in de ploeg te houden.`,
      `De verdediger kiest voor zekerheid en speelt de bal proper terug naar zijn doelman.`,
      `Kalm balbezit achterin, de doelman neemt de terugspeelbal rustig aan en zoekt een aanspeelpunt.`,
    ],
    halftime: [
      `De scheidsrechter fluit voor de rust! Tijd om even op adem te komen en tactisch bij te sturen.`,
      `Rust in het Mijnstadion! Beide ploegen trekken even naar de zijlijn voor advies van de trainer.`,
      `We zijn halverwege! Een boeiende eerste helft ligt achter de rug tegen ${opponentName}.`,
    ],
    fulltime: [
      `Eindsignaal in het Mijnstadion! Wat een boeiende voetbalwedstrijd hebben we gezien!`,
      `Het zit erop! De scheidsrechter fluit een spannende wedstrijd tegen ${opponentName} af!`,
      `Affluiten in het Mijnstadion! Bedankt voor dit mooie stukje jeugdvoetbal!`,
    ],
    penaltyGoal: [
      `IJskoud binnengeknald vanop elf meter! De doelman zit er naast!`,
      `Wat een stalen zenuwen vanaf de stip, feilloos in de hoek geschoten!`,
      `De doelman naar de verkeerde kant gestuurd, een schoolvoorbeeld van een strafschop!`,
      `Onhoudbaar hoog in doel getrapt vanop elf meter!`,
    ],
    penaltySave: [
      `Hij heeft hem! Wat een fantastische redding op die strafschop!`,
      `Gepakt vanop elf meter! De doelman kiest precies de goede hoek!`,
      `Geweldige reflex vanaf de strafschopstip, de doelman wordt de held van het moment!`,
      `Klemvast gestopt! Wat een zenuwslopende redding op deze strafschop!`,
    ],
  };
}

const FLEMISH_LIVE_SYSTEM_INSTRUCTION = `You are Peter Vandenbempt, a native Belgian Flemish football commentator on VRT Sporza from Flanders, Belgium.
Speak EXCLUSIVELY in authentic Belgian Dutch (Vlaams / nl-BE), NEVER Netherlands/Holland/Randstad Dutch!
CRITICAL PHONETIC RULES:
1. SOFT FLEMISH G & CH (ZACHTE G): Pronounce every 'g' and 'ch' smoothly and palatally/softly in the front-mid palate like Flanders/Brabant/Antwerp — NEVER a harsh throat-scraping Northern Dutch g.
2. PURE FLAT VOWELS: Pronounce 'ee', 'oo', and 'eu' as pure, flat monophthongs without any Holland diphthong glide (never 'ee-j' or 'oo-w').
3. SOFT BELGIAN R & MELODY: Use a clean Belgian r (never Gooise/American r) with the warm, rhythmic, rising-falling VRT Sporza broadcast cadence.
4. VERBATIM ONLY: Read ONLY the exact quoted Dutch sentence word for word, with zero greeting, zero intro, and zero extra words.`;

const FLEMISH_VOICE_NAME = 'Fenrir';

async function generateLiveFlemishPcm(
  client: GoogleGenAI,
  text: string,
  hype: 'peak' | 'high' | 'normal',
  onChunk?: (pcmChunk: Buffer) => void
): Promise<Buffer | null> {
  const tone =
    hype === 'peak'
      ? 'zeer enthousiaste, vurige Vlaamse Sporza goal-commentator'
      : hype === 'high'
        ? 'scherpe, meeslepende Vlaamse Sporza live sportcommentator'
        : 'warme, rustige en verzorgde Vlaamse VRT Sporza voetbalcommentator';

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let settled = false;
    let sessionRef: Awaited<ReturnType<typeof client.live.connect>> | null = null;
    const finish = (buf: Buffer | null) => {
      if (settled) return;
      settled = true;
      try {
        sessionRef?.close();
      } catch {
        // ignore
      }
      resolve(buf);
    };

    const timer = setTimeout(() => {
      const combined = chunks.length > 0 ? Buffer.concat(chunks) : null;
      finish(combined && combined.length > 1000 ? combined : null);
    }, 10500);

    client.live
      .connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: FLEMISH_VOICE_NAME },
            },
          },
          systemInstruction: FLEMISH_LIVE_SYSTEM_INSTRUCTION,
        },
        callbacks: {
          onmessage(m) {
            const parts = m.serverContent?.modelTurn?.parts || [];
            for (const part of parts) {
              const b64 = part?.inlineData?.data;
              if (!b64) continue;
              const raw = stripRiffHeaderIfPresent(Buffer.from(b64, 'base64'));
              if (raw.length === 0) continue;
              chunks.push(raw);
              onChunk?.(raw);
            }
            if (m.serverContent?.turnComplete) {
              clearTimeout(timer);
              const combined = Buffer.concat(chunks);
              finish(combined.length > 1000 ? combined : null);
            }
          },
          onerror() {
            clearTimeout(timer);
            finish(null);
          },
        },
      })
      .then((session) => {
        if (settled) {
          try {
            session.close();
          } catch {
            // ignore
          }
          return;
        }
        sessionRef = session;
        session.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: `Stijl: ${tone}. Spreek exact deze ene zin uit in authentiek Belgisch-Vlaams (zachte g, vlakke klinkers, géén Hollands accent): "${text}"`,
                },
              ],
            },
          ],
          turnComplete: true,
        });
      })
      .catch(() => {
        clearTimeout(timer);
        finish(null);
      });
  });
}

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
      loaded: room.host.loaded,
    },
    guest: room.guest
      ? {
          captainId: room.guest.captainId,
          captainName: room.guest.captainName,
          formation: room.guest.formation,
          starterIds: room.guest.starterIds,
          ready: room.guest.ready,
          connected: room.guest.connected,
          loaded: room.guest.loaded,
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
    room.host.loaded = false;
    room.host.lastSeen = Date.now();
    room.updatedAt = Date.now();
    broadcastRoomState(room);
  } else if (meta.role === 'guest' && room.guest && room.guestWs === ws) {
    room.guestWs = null;
    room.guest.connected = false;
    room.guest.loaded = false;
    room.guest.lastSeen = Date.now();
    room.updatedAt = Date.now();
    broadcastRoomState(room);
  }
}

const MAX_ROOMS = 200;
const rateBuckets = new Map<string, number[]>();

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function allowRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(key) || [];
  const fresh = prev.filter((ts) => now - ts < windowMs);
  if (fresh.length >= maxRequests) {
    rateBuckets.set(key, fresh);
    return false;
  }
  fresh.push(now);
  rateBuckets.set(key, fresh);
  return true;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, ttsConfigured: Boolean(ttsAi) });
  });

  app.post('/api/commentary-pack', async (req, res) => {
    if (!allowRateLimit(`pack:${getClientIp(req)}`, 20, 60_000)) {
      res.status(429).json({ error: 'RATE_LIMITED' });
      return;
    }
    const opponentName =
      typeof req.body?.opponentName === 'string' && req.body.opponentName.trim()
        ? req.body.opponentName.trim().slice(0, 48)
        : 'KRC Genk';
    const captainName =
      typeof req.body?.captainName === 'string' && req.body.captainName.trim()
        ? req.body.captainName.trim().slice(0, 32)
        : 'Elijah';

    const cacheKey = `be-v2:${opponentName.toLowerCase()}::${captainName.toLowerCase()}`;
    const cachedPack = commentaryPackCache.get(cacheKey);
    if (cachedPack) {
      res.json({ pack: cachedPack, source: 'cache' });
      return;
    }

    const fallback = buildFallbackCommentaryPack(opponentName, captainName);
    if (!textAi) {
      res.json({ pack: fallback, source: 'fallback' });
      return;
    }

    try {
      const response = await Promise.race([
        textAi.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Je bent Peter Vandenbempt, een geboren en getogen Vlaamse Sporza tv-voetbalcommentator (stijl VRT Sporza / Peter Vandenbempt & Filip Joos). Schrijf 5 gevarieerde, levendige commentaarzinnen per categorie (maximaal 14 woorden per zin) voor K. Houthalen VV U12 (kapitein ${captainName}) tegen ${opponentName} in het Mijnstadion. Gebruik UITSLUITEND verzorgd, meeslepend Belgisch-Nederlands (VRT/Sporza-taal: zeg altijd "doelman", "hoekschop", "vrije schop", "doelschop", "strafschop", "vanop elf meter", "dwarsligger", "propere tackle", "allez"; vermijd strikt Hollandse woorden zoals "keeper", "corner", "vrije trap", "achterbal", "'m", "lekker", "gaaf"). Vooral bij 'buildup' veel variatie over korte passes, driehoekjes en flankwissels; bij 'backpass' rustig terugspelen op de eigen doelman (géén redding). Belangrijk: schrijf bij categorie 'backpass', 'shot', 'miss', 'save', 'post', 'tackle', 'foul', 'buildup' of 'skill' NOOIT dat het een goal of doelpunt is.`,
                },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                intro: { type: Type.ARRAY, items: { type: Type.STRING } },
                goalHome: { type: Type.ARRAY, items: { type: Type.STRING } },
                goalAway: { type: Type.ARRAY, items: { type: Type.STRING } },
                save: { type: Type.ARRAY, items: { type: Type.STRING } },
                post: { type: Type.ARRAY, items: { type: Type.STRING } },
                shot: { type: Type.ARRAY, items: { type: Type.STRING } },
                corner: { type: Type.ARRAY, items: { type: Type.STRING } },
                freekick: { type: Type.ARRAY, items: { type: Type.STRING } },
                tackle: { type: Type.ARRAY, items: { type: Type.STRING } },
                foul: { type: Type.ARRAY, items: { type: Type.STRING } },
                miss: { type: Type.ARRAY, items: { type: Type.STRING } },
                skill: { type: Type.ARRAY, items: { type: Type.STRING } },
                buildup: { type: Type.ARRAY, items: { type: Type.STRING } },
                backpass: { type: Type.ARRAY, items: { type: Type.STRING } },
                halftime: { type: Type.ARRAY, items: { type: Type.STRING } },
                fulltime: { type: Type.ARRAY, items: { type: Type.STRING } },
                penaltyGoal: { type: Type.ARRAY, items: { type: Type.STRING } },
                penaltySave: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'intro',
                'goalHome',
                'goalAway',
                'save',
                'post',
                'shot',
                'corner',
                'freekick',
                'tackle',
                'foul',
                'miss',
                'skill',
                'buildup',
                'backpass',
                'halftime',
                'fulltime',
                'penaltyGoal',
                'penaltySave',
              ],
            },
          },
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('PACK_TIMEOUT')), 10000)),
      ]);

      const rawJson = response.text || '';
      const parsed = JSON.parse(rawJson) as Partial<CommentaryPackPayload>;
      const pack: CommentaryPackPayload = {
        intro: parsed.intro?.length ? parsed.intro.slice(0, 5) : fallback.intro,
        goalHome: parsed.goalHome?.length ? parsed.goalHome.slice(0, 6) : fallback.goalHome,
        goalAway: parsed.goalAway?.length ? parsed.goalAway.slice(0, 5) : fallback.goalAway,
        save: parsed.save?.length ? parsed.save.slice(0, 6) : fallback.save,
        post: parsed.post?.length ? parsed.post.slice(0, 5) : fallback.post,
        shot: parsed.shot?.length ? parsed.shot.slice(0, 6) : fallback.shot,
        corner: parsed.corner?.length ? parsed.corner.slice(0, 5) : fallback.corner,
        freekick: parsed.freekick?.length ? parsed.freekick.slice(0, 5) : fallback.freekick,
        tackle: parsed.tackle?.length ? parsed.tackle.slice(0, 5) : fallback.tackle,
        foul: parsed.foul?.length ? parsed.foul.slice(0, 5) : fallback.foul,
        miss: parsed.miss?.length ? parsed.miss.slice(0, 5) : fallback.miss,
        skill: parsed.skill?.length ? parsed.skill.slice(0, 5) : fallback.skill,
        buildup: parsed.buildup?.length ? parsed.buildup.slice(0, 6) : fallback.buildup,
        backpass: parsed.backpass?.length ? parsed.backpass.slice(0, 5) : fallback.backpass,
        halftime: parsed.halftime?.length ? parsed.halftime.slice(0, 4) : fallback.halftime,
        fulltime: parsed.fulltime?.length ? parsed.fulltime.slice(0, 4) : fallback.fulltime,
        penaltyGoal: parsed.penaltyGoal?.length ? parsed.penaltyGoal.slice(0, 5) : fallback.penaltyGoal,
        penaltySave: parsed.penaltySave?.length ? parsed.penaltySave.slice(0, 5) : fallback.penaltySave,
      };
      if (commentaryPackCache.size >= PACK_CACHE_MAX) {
        const oldest = commentaryPackCache.keys().next().value;
        if (oldest) commentaryPackCache.delete(oldest);
      }
      commentaryPackCache.set(cacheKey, pack);
      res.json({ pack, source: 'gemini-3.5-flash-lite' });
    } catch (err) {
      console.warn('Commentary pack generation fell back cleanly:', err instanceof Error ? err.message : err);
      res.json({ pack: fallback, source: 'fallback' });
    }
  });

  app.post('/api/commentary-tts-stream', async (req, res) => {
    if (!allowRateLimit(`tts:${getClientIp(req)}`, 60, 60_000)) {
      res.status(429).json({ error: 'RATE_LIMITED' });
      return;
    }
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

    const cacheKey = `pcm-v9-nlbe:${hype}:${rawText}`;
    const cachedPcm = getDiskCachedPcm(cacheKey);
    if (cachedPcm) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Audio-Sample-Rate', '24000');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(cachedPcm);
      return;
    }

    const styleDirection =
      hype === 'peak'
        ? 'Authentic Belgian Flemish (Vlaams, Flanders Belgium) VRT Sporza TV football commentator (Peter Vandenbempt style) at peak goal excitement. Mandatory phonetics: soft palatal Flemish g and ch (zachte g, never harsh Holland throat g), pure flat vowels ee and oo, soft Belgian r, warm melodic Flemish Sporza cadence. Strictly nl-BE Belgian Dutch, zero Netherlands accent.'
        : hype === 'high'
          ? 'Authentic Belgian Flemish (Vlaams, Flanders Belgium) VRT Sporza live sports commentator (Peter Vandenbempt style). Sharp, engaged Belgian broadcast delivery with soft palatal Flemish g and ch (zachte g), pure flat vowels ee and oo, soft Belgian r, natural Flemish TV intonation. Strictly nl-BE Belgian Dutch, never Holland accent.'
          : 'Warm, articulate Belgian Flemish (Vlaams, Flanders Belgium) VRT Sporza football commentator (Peter Vandenbempt / Filip Joos style). Clear Belgian broadcast voice with soft palatal Flemish g and ch (zachte g), pure flat ee/oo vowels, soft Belgian r, authentic Flemish TV cadence. Strictly nl-BE Belgian Dutch, never Netherlands Dutch.';

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) clientClosed = true;
    });

    let lastStatus = 502;
    const nowTs = Date.now();

    const tryInteractionsTtsStream = async (model: string): Promise<boolean> => {
      if ((ttsModelCooldownUntil[model] || 0) > Date.now()) {
        lastStatus = 429;
        return false;
      }
      try {
        const stream = await ttsAi.interactions.create({
          model,
          input: [
            {
              type: 'text',
              text: rawText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: styleDirection,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ language: 'nl-BE', voice: FLEMISH_VOICE_NAME }],
          },
          stream: true,
          store: false,
        });

        const pcmChunks: Buffer[] = [];
        let headersSent = false;

        for await (const event of stream) {
          if (clientClosed) break;
          if (event.event_type === 'step.delta' && event.delta.type === 'audio' && event.delta.data) {
            const rawChunk = stripRiffHeaderIfPresent(Buffer.from(event.delta.data, 'base64'));
            if (rawChunk.length === 0) continue;

            if (!headersSent) {
              res.status(200);
              res.setHeader('Content-Type', 'application/octet-stream');
              res.setHeader('X-Audio-Sample-Rate', '24000');
              res.setHeader('Cache-Control', 'no-store');
              res.flushHeaders?.();
              headersSent = true;
            }
            pcmChunks.push(rawChunk);
            res.write(rawChunk);
          }
        }

        if (headersSent) {
          res.end();
          if (pcmChunks.length > 0 && !clientClosed) {
            saveDiskCachedPcm(cacheKey, Buffer.concat(pcmChunks));
          }
          return true;
        }
      } catch (err: unknown) {
        const errAny = err as { status?: number; code?: number; message?: string };
        const msg = errAny?.message || String(err);
        const rawCode = Number(errAny?.status || errAny?.code || 0);
        const code =
          rawCode >= 400 && rawCode < 600
            ? rawCode
            : /429|RESOURCE_EXHAUSTED/i.test(msg)
              ? 429
              : 502;
        lastStatus = code;
        if (code === 429) {
          ttsModelCooldownUntil[model] = Date.now() + 60000;
          console.info(`TTS stream ${model} rate-limited (429), failing over to Flemish Live/Lite.`);
        } else {
          console.warn(`Streaming TTS attempt (${model}) failed (${code}):`, msg.slice(0, 180));
        }
        if (res.headersSent) {
          res.end();
          return true;
        }
      }
      return false;
    };

    // 1. Flagship nl-BE TTS (gemini-3.8-flash-tts + Fenrir)
    if (await tryInteractionsTtsStream('gemini-3.8-flash-tts')) return;

    // 2. High-authenticity 9/10 Flemish Sporza voice via gemini-4-live (Fenrir + VRT Sporza rules)
    if (!clientClosed && !res.headersSent && (ttsModelCooldownUntil['gemini-4-live'] || 0) <= nowTs) {
      let liveHeadersSent = false;
      const livePcm = await generateLiveFlemishPcm(ttsAi, rawText, hype, (chunk) => {
        if (clientClosed) return;
        if (!liveHeadersSent) {
          res.status(200);
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('X-Audio-Sample-Rate', '24000');
          res.setHeader('Cache-Control', 'no-store');
          res.flushHeaders?.();
          liveHeadersSent = true;
        }
        res.write(chunk);
      });
      if (liveHeadersSent) {
        res.end();
        if (livePcm && !clientClosed) {
          saveDiskCachedPcm(cacheKey, livePcm);
        }
        return;
      }
    }

    // 3. Secondary nl-BE TTS fallback (gemini-3.8-flash-lite-tts + Fenrir)
    if (!clientClosed && !res.headersSent) {
      if (await tryInteractionsTtsStream('gemini-3.8-flash-lite-tts')) return;
    }

    if (!res.headersSent) {
      res.status(lastStatus).json({ error: 'TTS_STREAM_FAILED', status: lastStatus });
    }
  });

  app.post('/api/commentary-tts', async (req, res) => {
    if (!allowRateLimit(`tts:${getClientIp(req)}`, 60, 60_000)) {
      res.status(429).json({ error: 'RATE_LIMITED' });
      return;
    }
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

    const cacheKey = `pcm-v9-nlbe:${hype}:${rawText}`;
    const cachedPcm = getDiskCachedPcm(cacheKey);
    if (cachedPcm) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(pcmToWav(cachedPcm));
      return;
    }

    const styleDirection =
      hype === 'peak'
        ? 'Authentic Belgian Flemish (Vlaams, Flanders Belgium) VRT Sporza TV football commentator (Peter Vandenbempt style) at peak goal excitement. Mandatory phonetics: soft palatal Flemish g and ch (zachte g, never harsh Holland throat g), pure flat vowels ee and oo, soft Belgian r, warm melodic Flemish Sporza cadence. Strictly nl-BE Belgian Dutch, zero Netherlands accent.'
        : hype === 'high'
          ? 'Authentic Belgian Flemish (Vlaams, Flanders Belgium) VRT Sporza live sports commentator (Peter Vandenbempt style). Sharp, engaged Belgian broadcast delivery with soft palatal Flemish g and ch (zachte g), pure flat vowels ee and oo, soft Belgian r, natural Flemish TV intonation. Strictly nl-BE Belgian Dutch, never Holland accent.'
          : 'Warm, articulate Belgian Flemish (Vlaams, Flanders Belgium) VRT Sporza football commentator (Peter Vandenbempt / Filip Joos style). Clear Belgian broadcast voice with soft palatal Flemish g and ch (zachte g), pure flat ee/oo vowels, soft Belgian r, authentic Flemish TV cadence. Strictly nl-BE Belgian Dutch, never Netherlands Dutch.';

    let lastStatus = 502;
    let lastDetail = 'TTS_FAILED';

    const tryInteractionsTtsUnary = async (model: string): Promise<boolean> => {
      if ((ttsModelCooldownUntil[model] || 0) > Date.now()) {
        lastStatus = 429;
        return false;
      }
      try {
        const interaction = await Promise.race([
          ttsAi.interactions.create({
            model,
            input: [
              {
                type: 'text',
                text: rawText,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: styleDirection,
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [{ language: 'nl-BE', voice: FLEMISH_VOICE_NAME }],
            },
            store: false,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('TTS_TIMEOUT')), 8000)
          ),
        ]);

        const base64Audio = interaction.output_audio?.data || null;
        if (!base64Audio) {
          lastDetail = `EMPTY_AUDIO (${model})`;
          return false;
        }

        const rawBuf = Buffer.from(base64Audio, 'base64');
        const pcmOnly = stripRiffHeaderIfPresent(rawBuf);
        saveDiskCachedPcm(cacheKey, pcmOnly);

        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(pcmToWav(pcmOnly));
        return true;
      } catch (err: unknown) {
        const errAny = err as { status?: number; code?: number; message?: string };
        const msg = errAny?.message || String(err);
        const rawCode = Number(errAny?.status || errAny?.code || 0);
        lastStatus =
          rawCode >= 400 && rawCode < 600
            ? rawCode
            : /429|RESOURCE_EXHAUSTED/i.test(msg)
              ? 429
              : 502;
        lastDetail = `${model}: ${msg.slice(0, 180)}`;
        if (lastStatus === 429) {
          ttsModelCooldownUntil[model] = Date.now() + 60000;
          console.info(`Unary TTS ${model} rate-limited (429).`);
        } else {
          console.warn('Gemini TTS commentary attempt failed:', lastDetail);
        }
        return false;
      }
    };

    // 1. Flagship nl-BE TTS
    if (await tryInteractionsTtsUnary('gemini-3.8-flash-tts')) return;

    // 2. Authentic 9/10 Flemish Sporza voice via gemini-4-live (Fenrir + VRT Sporza pronunciation rules)
    const livePcm = await generateLiveFlemishPcm(ttsAi, rawText, hype);
    if (livePcm) {
      saveDiskCachedPcm(cacheKey, livePcm);
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(pcmToWav(livePcm));
      return;
    }

    // 3. Secondary nl-BE TTS fallback
    if (await tryInteractionsTtsUnary('gemini-3.8-flash-lite-tts')) return;

    res.status(lastStatus).json({ error: 'TTS_FAILED', status: lastStatus, detail: lastDetail });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

  let viteReadyPromise: Promise<import('vite').ViteDevServer> | null = null;
  if (!IS_PROD) {
    viteReadyPromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: 'spa',
      })
    );
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      // Vite 8 still opens an HMR WebSocket from /@vite/client even when hmr: false and
      // ws: false are set in middlewareMode; serve the matching exports without opening a socket.
      if (req.path === '/@vite/client') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(
          [
            'const sheets = new Map();',
            'export function createHotContext() {',
            '  return {',
            '    accept() {},',
            '    dispose() {},',
            '    prune() {},',
            '    invalidate() {},',
            '    on() {},',
            '    off() {},',
            '    send() {},',
            '    data: {},',
            '  };',
            '}',
            'export function updateStyle(id, content) {',
            '  let el = sheets.get(id);',
            '  if (!el) {',
            '    el = document.createElement("style");',
            '    el.setAttribute("type", "text/css");',
            '    el.setAttribute("data-vite-dev-id", id);',
            '    document.head.appendChild(el);',
            '    sheets.set(id, el);',
            '  }',
            '  el.textContent = content;',
            '}',
            'export function removeStyle(id) {',
            '  const el = sheets.get(id);',
            '  if (el) {',
            '    el.remove();',
            '    sheets.delete(id);',
            '  }',
            '}',
            'export function injectQuery(url) { return url; }',
            'export class ErrorOverlay extends HTMLElement {}',
          ].join('\n')
        );
        return;
      }
      viteReadyPromise!
        .then((vite) => vite.middlewares(req, res, next))
        .catch((err) => next(err));
    });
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
        if (rooms.size >= MAX_ROOMS) {
          safeSend(ws, {
            type: 'error',
            code: 'SERVER_BUSY',
            message: 'Er zijn momenteel te veel actieve kamers. Probeer het over enkele minuten opnieuw.',
          });
          return;
        }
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
            loaded: false,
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
          loaded: isReconnectingGuest ? Boolean(room.guest?.loaded) : false,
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
        room.host.loaded = false;
        room.guest.loaded = false;
        room.lastSnapshot = null;
        const payload = { type: 'match_started', room: serializeRoom(room) };
        safeSend(room.hostWs, payload);
        safeSend(room.guestWs, payload);
        return;
      }

      if (type === 'client_ready') {
        const target = meta.role === 'host' ? room.host : room.guest;
        if (target) {
          target.loaded = true;
          target.lastSeen = Date.now();
          broadcastRoomState(room);
        }
        if (meta.role === 'guest') {
          safeSend(room.hostWs, { type: 'remote_event', payload: { type: 'client_ready' } });
        }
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
          (evtType === 'skip_cutscene' ||
            evtType === 'skip_intro' ||
            evtType === 'start_penalties' ||
            evtType === 'pause' ||
            evtType === 'resume_half' ||
            evtType === 'client_ready')
        ) {
          if (evtType === 'client_ready' && room.guest) {
            room.guest.loaded = true;
            broadcastRoomState(room);
          }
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

  // Periodic room & rate-limit bucket garbage collection
  setInterval(() => {
    const now = Date.now();
    const cutoff = now - 30 * 60 * 1000;
    for (const [code, room] of rooms.entries()) {
      if (room.updatedAt < cutoff) {
        rooms.delete(code);
      }
    }
    const rateCutoff = now - 60 * 1000;
    for (const [key, timestamps] of rateBuckets.entries()) {
      const fresh = timestamps.filter((ts) => ts >= rateCutoff);
      if (fresh.length === 0) rateBuckets.delete(key);
      else rateBuckets.set(key, fresh);
    }
  }, 60 * 1000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Houthalen VV U12 server listening on http://0.0.0.0:${PORT}`);
  });

  if (viteReadyPromise) {
    viteReadyPromise.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });
  }
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
