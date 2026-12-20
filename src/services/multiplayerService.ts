import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  AiDifficulty,
  FormationId,
  MultiplayerActionPayload,
  MultiplayerInputPayload,
  MultiplayerMatchEvent,
  MultiplayerMode,
  MultiplayerRole,
  MultiplayerRoomState,
  MultiplayerSnapshot,
} from '../types/game';

export interface RoomSettings {
  mode?: MultiplayerMode;
  difficulty?: AiDifficulty;
  opponentId?: string;
}

interface PlayerSummary {
  captainId: string;
  captainName: string;
  formation: FormationId;
  starterIds: string[];
}

export interface MultiplayerCallbacks {
  onRoomState?: (room: MultiplayerRoomState) => void;
  onMatchStarted?: (room: MultiplayerRoomState) => void;
  onRemoteInput?: (input: MultiplayerInputPayload) => void;
  onRemoteAction?: (action: MultiplayerActionPayload) => void;
  onRemoteSnapshot?: (snapshot: MultiplayerSnapshot) => void;
  onRemoteEvent?: (event: MultiplayerMatchEvent) => void;
  onSyncRequested?: () => void;
  onError?: (message: string) => void;
  onRoomClosed?: (reason: string) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
  ],
};

function createInstanceToken(): string {
  return `u12_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

function gatherIceAndLocalSdp(pc: RTCPeerConnection, timeoutMs = 2600): Promise<string> {
  return new Promise((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      resolve(pc.localDescription?.sdp || '');
    };
    const timer = window.setTimeout(done, timeoutMs);
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        done();
      }
    };
  });
}

class MultiplayerSession {
  private token = createInstanceToken();
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private unsubDoc: Unsubscribe | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;

  private role: MultiplayerRole | null = null;
  private room: MultiplayerRoomState | null = null;
  private transport: 'ws' | 'webrtc' = 'ws';
  private callbacks: MultiplayerCallbacks = {};
  private lastConfig: PlayerSummary | null = null;
  private rtcAnswerApplied = false;
  private rtcOfferApplied = false;
  private intentionalClose = false;

  public setCallbacks(next: MultiplayerCallbacks): void {
    this.callbacks = next;
  }

  public getRole(): MultiplayerRole | null {
    return this.role;
  }

  public getRoom(): MultiplayerRoomState | null {
    return this.room;
  }

  private isStaticHostOnly(): boolean {
    return typeof window !== 'undefined' && /github\.io$/i.test(window.location.hostname);
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private openWsOnce(timeoutMs = 4500): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      if (this.isStaticHostOnly()) {
        reject(new Error('Static host uses P2P fallback'));
        return;
      }
      let settled = false;
      const ws = new WebSocket(this.getWsUrl());
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error('WS connect timeout'));
        }
      }, timeoutMs);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.attachWsHandlers(ws);
        resolve(ws);
      };

      ws.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(new Error('WS unavailable'));
      };
    });
  }

  private async connectWebSocket(): Promise<WebSocket> {
    try {
      return await this.openWsOnce(4500);
    } catch (firstErr) {
      if (this.isStaticHostOnly()) throw firstErr;
      await new Promise((r) => window.setTimeout(r, 250));
      return await this.openWsOnce(4500);
    }
  }

  private startWsPing(ws: WebSocket): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
    }
    this.pingTimer = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'ping', t: Date.now() }));
        } catch {
          // ignore
        }
      }
    }, 14000);
  }

  private attachWsHandlers(ws: WebSocket): void {
    this.ws = ws;
    this.transport = 'ws';
    this.startWsPing(ws);

    ws.onmessage = (evt) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');
      if (type === 'pong') return;
      if (type === 'joined' || type === 'room_state') {
        const rawRoom = msg.room as Omit<MultiplayerRoomState, 'transport'>;
        if (msg.role === 'host' || msg.role === 'guest') {
          this.role = msg.role;
        }
        this.room = { ...rawRoom, mode: rawRoom.mode === 'coop' ? 'coop' : '1v1', transport: 'ws' };
        this.callbacks.onRoomState?.(this.room);
      } else if (type === 'match_started') {
        const rawRoom = msg.room as Omit<MultiplayerRoomState, 'transport'>;
        this.room = { ...rawRoom, mode: rawRoom.mode === 'coop' ? 'coop' : '1v1', transport: 'ws' };
        this.callbacks.onRoomState?.(this.room);
        this.callbacks.onMatchStarted?.(this.room);
      } else if (type === 'remote_input') {
        if (this.role === 'host') {
          this.callbacks.onRemoteInput?.(msg.payload as MultiplayerInputPayload);
        }
      } else if (type === 'remote_action') {
        if (this.role === 'host') {
          this.callbacks.onRemoteAction?.(msg.payload as MultiplayerActionPayload);
        }
      } else if (type === 'remote_snapshot') {
        if (this.role === 'guest') {
          this.callbacks.onRemoteSnapshot?.(msg.payload as MultiplayerSnapshot);
        }
      } else if (type === 'remote_event') {
        const evt = msg.payload as MultiplayerMatchEvent;
        if (this.role === 'guest') {
          this.callbacks.onRemoteEvent?.(evt);
        } else if (
          this.role === 'host' &&
          evt &&
          (evt.type === 'skip_cutscene' ||
            evt.type === 'skip_intro' ||
            evt.type === 'start_penalties' ||
            evt.type === 'pause' ||
            evt.type === 'resume_half' ||
            evt.type === 'client_ready')
        ) {
          this.callbacks.onRemoteEvent?.(evt);
        }
      } else if (type === 'sync_requested') {
        if (this.role === 'host') {
          this.callbacks.onSyncRequested?.();
        }
      } else if (type === 'room_closed') {
        this.callbacks.onRoomClosed?.(String(msg.reason || 'Kamer gesloten.'));
        this.cleanup();
      } else if (type === 'error') {
        this.callbacks.onError?.(String(msg.message || 'Multiplayer fout.'));
      }
    };

    ws.onclose = () => {
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.ws === ws) {
        this.ws = null;
      }
      if (!this.intentionalClose && this.room && this.transport === 'ws') {
        this.scheduleWsReconnect();
      }
    };
  }

  private scheduleWsReconnect(): void {
    if (this.reconnectTimer !== null || !this.room || !this.lastConfig) return;
    this.reconnectTimer = window.setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.intentionalClose || !this.room || !this.lastConfig) return;
      try {
        const ws = await this.connectWebSocket();
        ws.send(
          JSON.stringify({
            type: 'join_room',
            roomCode: this.room.roomCode,
            token: this.token,
            ...this.lastConfig,
          })
        );
        if (this.role === 'guest') {
          window.setTimeout(() => this.requestSync(), 180);
        } else if (this.role === 'host') {
          window.setTimeout(() => this.callbacks.onSyncRequested?.(), 180);
        }
      } catch {
        this.scheduleWsReconnect();
      }
    }, 1000);
  }

  public async createRoom(
    config: PlayerSummary,
    durationSeconds: number,
    roomSettings: RoomSettings = {}
  ): Promise<MultiplayerRoomState> {
    this.cleanup();
    this.intentionalClose = false;
    this.lastConfig = config;
    const mode: MultiplayerMode = roomSettings.mode === 'coop' ? 'coop' : '1v1';
    const difficulty: AiDifficulty = roomSettings.difficulty || 'normal';
    const opponentId = roomSettings.opponentId || 'krc-genk';

    try {
      const ws = await this.connectWebSocket();
      return await new Promise<MultiplayerRoomState>((resolve, reject) => {
        const prevOnRoom = this.callbacks.onRoomState;
        const prevOnErr = this.callbacks.onError;
        const timer = window.setTimeout(() => reject(new Error('Timeout kamer maken')), 4000);

        const cleanupHooks = () => {
          window.clearTimeout(timer);
          this.callbacks.onRoomState = prevOnRoom;
          this.callbacks.onError = prevOnErr;
        };

        this.callbacks.onRoomState = (room) => {
          cleanupHooks();
          prevOnRoom?.(room);
          resolve(room);
        };
        this.callbacks.onError = (err) => {
          cleanupHooks();
          prevOnErr?.(err);
          reject(new Error(err));
        };

        ws.send(
          JSON.stringify({
            type: 'create_room',
            token: this.token,
            durationSeconds,
            mode,
            difficulty,
            opponentId,
            ...config,
          })
        );
      });
    } catch {
      return await this.createWebRtcRoom(config, durationSeconds, { mode, difficulty, opponentId });
    }
  }

  public async joinRoom(roomCode: string, config: PlayerSummary): Promise<MultiplayerRoomState> {
    const cleanCode = roomCode.replace(/\D/g, '').slice(0, 4);
    if (cleanCode.length !== 4) {
      throw new Error('Voer een geldige 4-cijferige kamercode in.');
    }

    this.cleanup();
    this.intentionalClose = false;
    this.lastConfig = config;

    try {
      const ws = await this.connectWebSocket();
      return await new Promise<MultiplayerRoomState>((resolve, reject) => {
        const prevOnRoom = this.callbacks.onRoomState;
        const prevOnErr = this.callbacks.onError;
        const timer = window.setTimeout(() => reject(new Error('Timeout kamer joinen')), 4000);

        const cleanupHooks = () => {
          window.clearTimeout(timer);
          this.callbacks.onRoomState = prevOnRoom;
          this.callbacks.onError = prevOnErr;
        };

        this.callbacks.onRoomState = (room) => {
          cleanupHooks();
          prevOnRoom?.(room);
          resolve(room);
        };
        this.callbacks.onError = (err) => {
          cleanupHooks();
          prevOnErr?.(err);
          reject(new Error(err));
        };

        ws.send(
          JSON.stringify({
            type: 'join_room',
            roomCode: cleanCode,
            token: this.token,
            ...config,
          })
        );
      });
    } catch {
      return await this.joinWebRtcRoom(cleanCode, config);
    }
  }

  private setupDataChannel(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.onopen = () => {
      if (this.role === 'guest') {
        this.requestSync();
      } else if (this.role === 'host') {
        this.callbacks.onSyncRequested?.();
      }
    };
    dc.onmessage = (evt) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = String(msg.type || '');
      if (type === 'input') {
        if (this.role === 'host') {
          this.callbacks.onRemoteInput?.(msg.payload as MultiplayerInputPayload);
        }
      } else if (type === 'action') {
        if (this.role === 'host') {
          this.callbacks.onRemoteAction?.(msg.payload as MultiplayerActionPayload);
        }
      } else if (type === 'snapshot') {
        if (this.role === 'guest') {
          this.callbacks.onRemoteSnapshot?.(msg.payload as MultiplayerSnapshot);
        }
      } else if (type === 'event') {
        const evt = msg.payload as MultiplayerMatchEvent;
        if (this.role === 'guest') {
          this.callbacks.onRemoteEvent?.(evt);
        } else if (
          this.role === 'host' &&
          evt &&
          (evt.type === 'skip_cutscene' ||
            evt.type === 'skip_intro' ||
            evt.type === 'start_penalties' ||
            evt.type === 'pause' ||
            evt.type === 'resume_half' ||
            evt.type === 'client_ready')
        ) {
          this.callbacks.onRemoteEvent?.(evt);
        }
      } else if (type === 'request_sync') {
        if (this.role === 'host') {
          this.callbacks.onSyncRequested?.();
        }
      } else if (type === 'match_started' && this.role === 'guest' && this.room) {
        const mode: MultiplayerMode = msg.mode === 'coop' ? 'coop' : this.room.mode;
        const difficulty: AiDifficulty =
          msg.difficulty === 'easy' || msg.difficulty === 'hard' || msg.difficulty === 'normal'
            ? msg.difficulty
            : this.room.difficulty || 'normal';
        const opponentId =
          typeof msg.opponentId === 'string' && msg.opponentId
            ? msg.opponentId
            : this.room.opponentId || 'krc-genk';
        this.room = { ...this.room, status: 'playing', mode, difficulty, opponentId };
        this.callbacks.onRoomState?.(this.room);
        this.callbacks.onMatchStarted?.(this.room);
      }
    };
  }

  private async createWebRtcRoom(
    config: PlayerSummary,
    durationSeconds: number,
    roomSettings: Required<RoomSettings>
  ): Promise<MultiplayerRoomState> {
    this.transport = 'webrtc';
    this.role = 'host';
    const roomCode = String(Math.floor(1000 + Math.random() * 9000));

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    const dc = pc.createDataChannel('match', { ordered: true });
    this.setupDataChannel(dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const offerSdp = await gatherIceAndLocalSdp(pc);

    const ref = doc(db, 'multiplayerRooms', roomCode);
    await setDoc(ref, {
      roomCode,
      status: 'waiting',
      mode: roomSettings.mode,
      difficulty: roomSettings.difficulty,
      opponentId: roomSettings.opponentId,
      durationSeconds,
      hostToken: this.token,
      hostCaptainId: config.captainId,
      hostCaptainName: config.captainName,
      hostFormation: config.formation,
      hostStarterIds: config.starterIds.slice(0, 8),
      offerSdp: offerSdp.slice(0, 12000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const initialState: MultiplayerRoomState = {
      roomCode,
      status: 'waiting',
      mode: roomSettings.mode,
      difficulty: roomSettings.difficulty,
      opponentId: roomSettings.opponentId,
      durationSeconds,
      transport: 'webrtc',
      host: { ...config, ready: true, connected: true },
      guest: null,
    };
    this.room = initialState;

    this.rtcAnswerApplied = false;
    this.unsubDoc = onSnapshot(ref, async (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      if (d.answerSdp && !this.rtcAnswerApplied && this.pc) {
        this.rtcAnswerApplied = true;
        try {
          await this.pc.setRemoteDescription({ type: 'answer', sdp: String(d.answerSdp) });
        } catch {
          // ignore duplicate answer
        }
      }
      const nextRoom: MultiplayerRoomState = {
        roomCode,
        status: d.status || 'waiting',
        mode: d.mode === 'coop' ? 'coop' : '1v1',
        difficulty: d.difficulty === 'easy' || d.difficulty === 'hard' ? d.difficulty : 'normal',
        opponentId: typeof d.opponentId === 'string' ? d.opponentId : 'krc-genk',
        durationSeconds: Number(d.durationSeconds || durationSeconds),
        transport: 'webrtc',
        host: {
          captainId: d.hostCaptainId,
          captainName: d.hostCaptainName,
          formation: d.hostFormation,
          starterIds: d.hostStarterIds || [],
          ready: true,
          connected: true,
        },
        guest: d.guestCaptainId
          ? {
              captainId: d.guestCaptainId,
              captainName: d.guestCaptainName,
              formation: d.guestFormation || '1-2-3-2',
              starterIds: d.guestStarterIds || [],
              ready: true,
              connected: true,
            }
          : null,
      };
      this.room = nextRoom;
      this.callbacks.onRoomState?.(nextRoom);
    });

    return initialState;
  }

  private async joinWebRtcRoom(
    roomCode: string,
    config: PlayerSummary
  ): Promise<MultiplayerRoomState> {
    this.transport = 'webrtc';
    this.role = 'guest';

    const ref = doc(db, 'multiplayerRooms', roomCode);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error('Kamer niet gevonden. Controleer de 4 cijfers.');
    }
    const d = snap.data();
    if (!d.offerSdp) {
      throw new Error('Kamer is nog niet gereed.');
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    pc.ondatachannel = (evt) => this.setupDataChannel(evt.channel);

    await pc.setRemoteDescription({ type: 'offer', sdp: String(d.offerSdp) });
    this.rtcOfferApplied = true;
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    const answerSdp = await gatherIceAndLocalSdp(pc);

    await updateDoc(ref, {
      status: 'ready',
      guestToken: this.token,
      guestCaptainId: config.captainId,
      guestCaptainName: config.captainName,
      guestFormation: config.formation,
      guestStarterIds: config.starterIds.slice(0, 8),
      answerSdp: answerSdp.slice(0, 12000),
      updatedAt: serverTimestamp(),
    });

    const initialState: MultiplayerRoomState = {
      roomCode,
      status: 'ready',
      mode: d.mode === 'coop' ? 'coop' : '1v1',
      difficulty: d.difficulty === 'easy' || d.difficulty === 'hard' ? d.difficulty : 'normal',
      opponentId: typeof d.opponentId === 'string' ? d.opponentId : 'krc-genk',
      durationSeconds: Number(d.durationSeconds || 300),
      transport: 'webrtc',
      host: {
        captainId: d.hostCaptainId,
        captainName: d.hostCaptainName,
        formation: d.hostFormation,
        starterIds: d.hostStarterIds || [],
        ready: true,
        connected: true,
      },
      guest: { ...config, ready: true, connected: true },
    };
    this.room = initialState;

    this.unsubDoc = onSnapshot(ref, (docSnap) => {
      if (!docSnap.exists()) return;
      const data = docSnap.data();
      const prevStatus = this.room?.status;
      const nextRoom: MultiplayerRoomState = {
        roomCode,
        status: data.status || 'ready',
        mode: data.mode === 'coop' ? 'coop' : '1v1',
        difficulty: data.difficulty === 'easy' || data.difficulty === 'hard' ? data.difficulty : 'normal',
        opponentId: typeof data.opponentId === 'string' ? data.opponentId : 'krc-genk',
        durationSeconds: Number(data.durationSeconds || 300),
        transport: 'webrtc',
        host: {
          captainId: data.hostCaptainId,
          captainName: data.hostCaptainName,
          formation: data.hostFormation,
          starterIds: data.hostStarterIds || [],
          ready: true,
          connected: true,
        },
        guest: {
          captainId: data.guestCaptainId || config.captainId,
          captainName: data.guestCaptainName || config.captainName,
          formation: data.guestFormation || config.formation,
          starterIds: data.guestStarterIds || config.starterIds,
          ready: true,
          connected: true,
        },
      };
      this.room = nextRoom;
      this.callbacks.onRoomState?.(nextRoom);
      if (prevStatus !== 'playing' && nextRoom.status === 'playing') {
        this.callbacks.onMatchStarted?.(nextRoom);
      }
    });

    return initialState;
  }

  public async updateConfig(config: PlayerSummary, roomSettings?: RoomSettings): Promise<void> {
    this.lastConfig = config;
    if (this.transport === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'update_config',
          ...config,
          ...(this.role === 'host' && roomSettings ? roomSettings : {}),
        })
      );
    } else if (this.transport === 'webrtc' && this.room && this.role) {
      const ref = doc(db, 'multiplayerRooms', this.room.roomCode);
      const patch =
        this.role === 'host'
          ? {
              hostCaptainId: config.captainId,
              hostCaptainName: config.captainName,
              hostFormation: config.formation,
              hostStarterIds: config.starterIds.slice(0, 8),
              ...(roomSettings?.mode ? { mode: roomSettings.mode } : {}),
              ...(roomSettings?.difficulty ? { difficulty: roomSettings.difficulty } : {}),
              ...(roomSettings?.opponentId ? { opponentId: roomSettings.opponentId } : {}),
              updatedAt: serverTimestamp(),
            }
          : {
              guestCaptainId: config.captainId,
              guestCaptainName: config.captainName,
              guestFormation: config.formation,
              guestStarterIds: config.starterIds.slice(0, 8),
              updatedAt: serverTimestamp(),
            };
      await updateDoc(ref, patch).catch(() => {});
    }
  }

  public async startMatch(): Promise<void> {
    if (this.role !== 'host' || !this.room) return;
    if (this.transport === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'start_match' }));
    } else if (this.transport === 'webrtc') {
      const ref = doc(db, 'multiplayerRooms', this.room.roomCode);
      await updateDoc(ref, { status: 'playing', updatedAt: serverTimestamp() }).catch(() => {});
      this.sendDataChannel({
        type: 'match_started',
        mode: this.room.mode,
        difficulty: this.room.difficulty,
        opponentId: this.room.opponentId,
      });
      const next = { ...this.room, status: 'playing' as const };
      this.room = next;
      this.callbacks.onMatchStarted?.(next);
    }
  }

  private sendDataChannel(msg: unknown): void {
    if (this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(JSON.stringify(msg));
      } catch {
        // ignore transient DC drop
      }
    }
  }

  public sendInput(payload: MultiplayerInputPayload): void {
    if (this.transport === 'ws') {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'input', payload }));
      }
    } else {
      this.sendDataChannel({ type: 'input', payload });
    }
  }

  public sendAction(payload: MultiplayerActionPayload): void {
    if (this.transport === 'ws') {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'action', payload }));
      }
    } else {
      this.sendDataChannel({ type: 'action', payload });
    }
  }

  public sendSnapshot(payload: MultiplayerSnapshot): void {
    if (this.transport === 'ws') {
      if (this.ws?.readyState === WebSocket.OPEN && this.ws.bufferedAmount < 131072) {
        this.ws.send(JSON.stringify({ type: 'snapshot', payload }));
      }
    } else if (!this.dc || this.dc.bufferedAmount < 65536) {
      this.sendDataChannel({ type: 'snapshot', payload });
    }
  }

  public sendEvent(payload: MultiplayerMatchEvent): void {
    if (this.transport === 'ws') {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'event', payload }));
      }
    } else {
      this.sendDataChannel({ type: 'event', payload });
    }
  }

  public sendClientReady(): void {
    if (!this.role) return;
    if (this.transport === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'client_ready' }));
    } else if (this.role === 'guest') {
      this.sendDataChannel({ type: 'event', payload: { type: 'client_ready' } });
    }
  }

  public requestSync(): void {
    if (this.transport === 'ws') {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'request_sync' }));
      }
    } else {
      this.sendDataChannel({ type: 'request_sync' });
    }
  }

  public leaveRoom(): void {
    this.intentionalClose = true;
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'leave_room' }));
      } catch {
        // ignore
      }
    }
    this.cleanup();
  }

  public cleanup(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.unsubDoc) {
      this.unsubDoc();
      this.unsubDoc = null;
    }
    if (this.dc) {
      try {
        this.dc.close();
      } catch {
        // ignore
      }
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.role = null;
    this.room = null;
    this.rtcAnswerApplied = false;
    this.rtcOfferApplied = false;
  }
}

export const multiplayerSession = new MultiplayerSession();
