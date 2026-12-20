export type CommentaryCategory =
  | 'intro'
  | 'goalHome'
  | 'goalAway'
  | 'save'
  | 'post'
  | 'shot'
  | 'corner'
  | 'freekick'
  | 'tackle'
  | 'foul'
  | 'miss'
  | 'skill'
  | 'buildup'
  | 'backpass'
  | 'halftime'
  | 'fulltime'
  | 'penaltyGoal'
  | 'penaltySave';

export type CommentaryPack = Record<CommentaryCategory, string[]>;
export type VoiceCommentaryCategory = CommentaryCategory | 'kickoff';

class MatchAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private voiceEnabled = true;
  private lastSpokenAt = 0;
  private lastCoachSpokenAt = 0;
  private noiseBuffer: AudioBuffer | null = null;

  private ttsCache = new Map<string, AudioBuffer>();
  private activeVoiceNodes = new Set<AudioBufferSourceNode>();
  private activeVoiceAbort: AbortController | null = null;
  private inFlightStartAt = 0;
  private inFlightText = '';
  private inFlightCategory: VoiceCommentaryCategory | null = null;
  private activeVoiceCategory: VoiceCommentaryCategory | null = null;
  private pendingCommentary: {
    text: string;
    hype: 'peak' | 'high' | 'normal';
    category?: VoiceCommentaryCategory;
  } | null = null;
  private pendingBuffer: { buffer: AudioBuffer; hype: 'peak' | 'high' | 'normal' } | null = null;
  private voiceReqSeq = 0;
  private voicePlayingUntil = 0;
  private ttsBackoffUntil = 0;

  // Bundled real Gemini Sporza voice clips (used seamlessly during 429/503 rate windows — zero robot speech)
  private sporzaBufferCache = new Map<string, AudioBuffer>();
  private sporzaInFlight = new Map<string, Promise<AudioBuffer | null>>();
  private sporzaPrewarmStarted = false;
  private lastFallbackClip = '';
  private clipCooldownUntil = new Map<string, number>();
  private clipVariantCursors = new Map<string, number>();

  private pickVariantClip(key: string, paths: string[]): string {
    const next = ((this.clipVariantCursors.get(key) ?? -1) + 1) % paths.length;
    this.clipVariantCursors.set(key, next);
    return paths[next];
  }

  // Dynamic AI-generated Belgian Flemish commentary line bank
  private commentaryPack: CommentaryPack | null = null;
  private packRequestedFor = '';
  private packCursors = new Map<CommentaryCategory, number>();

  // Continuous stadium crowd ambience nodes
  private ambienceActive = false;
  private ambienceMasterGain: GainNode | null = null;
  private ambienceLowGain: GainNode | null = null;
  private ambienceMidGain: GainNode | null = null;
  private ambienceHighGain: GainNode | null = null;
  private ambienceMidFilter: BiquadFilterNode | null = null;
  private ambienceSources: Array<AudioBufferSourceNode | OscillatorNode> = [];
  private crowdTension = 0.16;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.ctx.onstatechange = () => {
        if (this.ctx?.state === 'running') {
          this.flushPendingVoice();
        }
      };
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Warm pink-tinted noise sounds fuller and natural like a live stadium terrace
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  public setMatchContext(opponentName: string, captainName: string): void {
    if (typeof window === 'undefined') return;
    const key = `${opponentName}::${captainName}`;
    if (this.packRequestedFor === key) return;
    this.packRequestedFor = key;
    this.packCursors.clear();

    fetch('/api/commentary-pack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ opponentName, captainName }),
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: { pack?: CommentaryPack }) => {
        if (data?.pack) {
          this.commentaryPack = data.pack;
        }
      })
      .catch(() => {
        // Keep safe static lines if network unavailable
      });
  }

  public pickCommentaryLine(category: CommentaryCategory, fallbackText: string): string {
    const lines = this.commentaryPack?.[category];
    if (!lines || lines.length === 0) return fallbackText;
    const prev = this.packCursors.get(category) ?? -1;
    const next = (prev + 1) % lines.length;
    this.packCursors.set(category, next);
    return lines[next] || fallbackText;
  }

  public startStadiumAmbience(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || this.ambienceActive) return;

    this.ambienceActive = true;
    const now = ctx.currentTime;
    const noise = this.getNoiseBuffer(ctx);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.setTargetAtTime(0.95, now, 0.7);
    master.connect(ctx.destination);

    // 1. Deep stadium terrace murmur
    const srcLow = ctx.createBufferSource();
    srcLow.buffer = noise;
    srcLow.loop = true;
    const fLow = ctx.createBiquadFilter();
    fLow.type = 'bandpass';
    fLow.frequency.setValueAtTime(220, now);
    fLow.Q.setValueAtTime(0.8, now);
    const gLow = ctx.createGain();
    gLow.gain.setValueAtTime(0.055, now);
    srcLow.connect(fLow);
    fLow.connect(gLow);
    gLow.connect(master);
    srcLow.start(now, 0.1);

    // 2. Main crowd swell (pitch excitement layer)
    const srcMid = ctx.createBufferSource();
    srcMid.buffer = noise;
    srcMid.loop = true;
    const fMid = ctx.createBiquadFilter();
    fMid.type = 'bandpass';
    fMid.frequency.setValueAtTime(620, now);
    fMid.Q.setValueAtTime(0.9, now);
    const gMid = ctx.createGain();
    gMid.gain.setValueAtTime(0.032, now);
    srcMid.connect(fMid);
    fMid.connect(gMid);
    gMid.connect(master);
    srcMid.start(now, 0.85);

    // 3. Subtle applause / high stadium air shimmer
    const srcHigh = ctx.createBufferSource();
    srcHigh.buffer = noise;
    srcHigh.loop = true;
    const fHigh = ctx.createBiquadFilter();
    fHigh.type = 'bandpass';
    fHigh.frequency.setValueAtTime(1780, now);
    fHigh.Q.setValueAtTime(1.2, now);
    const gHigh = ctx.createGain();
    gHigh.gain.setValueAtTime(0.009, now);
    srcHigh.connect(fHigh);
    fHigh.connect(gHigh);
    gHigh.connect(master);
    srcHigh.start(now, 1.55);

    // Slow organic crowd breathing LFO
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.19, now);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0.014, now);
    lfo.connect(lfoGain);
    lfoGain.connect(gMid.gain);
    lfo.start(now);

    this.ambienceMasterGain = master;
    this.ambienceLowGain = gLow;
    this.ambienceMidGain = gMid;
    this.ambienceHighGain = gHigh;
    this.ambienceMidFilter = fMid;
    this.ambienceSources = [srcLow, srcMid, srcHigh, lfo];
    this.applyAmbienceLevels();
  }

  public stopStadiumAmbience(): void {
    this.ambienceActive = false;
    const ctx = this.ctx;
    if (ctx && this.ambienceMasterGain) {
      const now = ctx.currentTime;
      try {
        this.ambienceMasterGain.gain.setTargetAtTime(0.0001, now, 0.14);
      } catch {
        // ignore
      }
    }
    const sources = this.ambienceSources;
    const master = this.ambienceMasterGain;
    this.ambienceSources = [];
    this.ambienceMasterGain = null;
    this.ambienceLowGain = null;
    this.ambienceMidGain = null;
    this.ambienceHighGain = null;
    this.ambienceMidFilter = null;

    window.setTimeout(() => {
      for (const s of sources) {
        try {
          s.stop();
          s.disconnect();
        } catch {
          // ignore already stopped
        }
      }
      try {
        master?.disconnect();
      } catch {
        // ignore
      }
    }, 320);
  }

  public setCrowdTension(level: number): void {
    const clamped = Math.max(0, Math.min(1, level));
    if (Math.abs(clamped - this.crowdTension) < 0.03) return;
    this.crowdTension = clamped;
    this.applyAmbienceLevels();
  }

  private applyAmbienceLevels(): void {
    const ctx = this.ctx;
    if (!ctx || !this.ambienceActive || !this.ambienceMasterGain) return;
    const now = ctx.currentTime;
    const t = this.crowdTension;
    const voiceDuck = performance.now() < this.voicePlayingUntil ? 0.34 : 1.0;

    this.ambienceMasterGain.gain.setTargetAtTime(voiceDuck, now, 0.16);
    this.ambienceLowGain?.gain.setTargetAtTime(0.045 + t * 0.065, now, 0.35);
    this.ambienceMidGain?.gain.setTargetAtTime(0.024 + t * 0.085, now, 0.3);
    this.ambienceHighGain?.gain.setTargetAtTime(0.007 + t * 0.032, now, 0.3);
    this.ambienceMidFilter?.frequency.setTargetAtTime(520 + t * 540, now, 0.38);
  }

  private energizeCommentaryText(
    raw: string,
    category?: VoiceCommentaryCategory
  ): { text: string; hype: 'peak' | 'high' | 'normal' } {
    const clean = raw.replace(/\s*·\s*/g, ', ').trim();
    const upper = clean.toUpperCase();
    const isPeakByCategory =
      category === 'goalHome' ||
      category === 'goalAway' ||
      category === 'post' ||
      category === 'penaltyGoal' ||
      category === 'penaltySave';
    const isPeakByText =
      !category &&
      /(?:DOELPUNT|GOOO?AA+L|PAAL|LAT|GEPAKT|WERELDREDDING)/.test(upper) &&
      !/SCHOT|KOPBAL|STIFT|KRUISING|HOEKSCHOP|VRIJE/.test(upper);
    const isPeak = isPeakByCategory || isPeakByText;
    const isHigh =
      isPeak ||
      (category !== 'backpass' &&
        (category === 'shot' ||
          category === 'save' ||
          category === 'corner' ||
          category === 'freekick' ||
          /SCHOT|KOPBAL|HOEKSCHOP|STEEKPASS|DIEPTEBAL|VANGBAL|REDDING|TRUUK|COMBO|AFTRAP|VRIJE TRAP|!/.test(upper)));

    let spoken = clean
      .replace(/^Goal!!?/i, 'Ja, doelpunt!')
      .replace(/^DOELPUNT!!?/i, 'Ja, doelpunt!')
      .replace(/GOOOAAAL!!?/gi, 'Goal! Wat een treffer!')
      .replace(/OOOOH!/gi, 'Oh!')
      .replace(/JAAA+!/gi, 'Ja!')
      .replace(/SUPERKNAL/gi, 'Superknal')
      .replace(/WAT EEN/gi, 'Wat een')
      .replace(/HOEKSCHOP/gi, 'Hoekschop')
      .replace(/\s+'m\b/gi, ' hem')
      .replace(/\bkeeper\b/gi, 'doelman')
      .replace(/!!+/g, '!');

    if (isPeak && !spoken.includes('!')) {
      spoken += '!';
    }
    return { text: spoken, hype: isPeak ? 'peak' : isHigh ? 'high' : 'normal' };
  }

  private inferSporzaClipPath(
    spokenText: string,
    _hype: 'peak' | 'high' | 'normal',
    category?: VoiceCommentaryCategory
  ): string | null {
    if (category) {
      switch (category) {
        case 'goalHome':
          return this.pickVariantClip('goalHome', [
            '/audio/sporza/goal_home_1.wav',
            '/audio/sporza/goal_home_2.wav',
            '/audio/sporza/goal_home_3.wav',
            '/audio/sporza/goal_home_4.wav',
            '/audio/sporza/goal_home_5.wav',
          ]);
        case 'goalAway':
          return this.pickVariantClip('goalAway', [
            '/audio/sporza/goal_away.wav',
            '/audio/sporza/goal_away_2.wav',
          ]);
        case 'penaltyGoal':
          return '/audio/sporza/pen_goal.wav';
        case 'penaltySave':
          return '/audio/sporza/pen_save.wav';
        case 'save':
          return this.pickVariantClip('save', [
            '/audio/sporza/save_1.wav',
            '/audio/sporza/save_2.wav',
            '/audio/sporza/save_3.wav',
            '/audio/sporza/save_4.wav',
            '/audio/sporza/save_5.wav',
          ]);
        case 'post':
          return this.pickVariantClip('post', [
            '/audio/sporza/post.wav',
            '/audio/sporza/post_2.wav',
          ]);
        case 'corner':
          return this.pickVariantClip('corner', [
            '/audio/sporza/corner.wav',
            '/audio/sporza/corner_2.wav',
          ]);
        case 'freekick':
          return this.pickVariantClip('freekick', [
            '/audio/sporza/freekick.wav',
            '/audio/sporza/freekick_2.wav',
          ]);
        case 'intro':
          return '/audio/sporza/intro.wav';
        case 'kickoff':
          return '/audio/sporza/kickoff.wav';
        case 'shot':
          return this.pickVariantClip('shot', [
            '/audio/sporza/shot.wav',
            '/audio/sporza/shot_2.wav',
            '/audio/sporza/shot_3.wav',
            '/audio/sporza/shot_4.wav',
            '/audio/sporza/shot_5.wav',
          ]);
        case 'tackle':
          return this.pickVariantClip('tackle', [
            '/audio/sporza/tackle.wav',
            '/audio/sporza/tackle_2.wav',
            '/audio/sporza/tackle_3.wav',
          ]);
        case 'foul':
          return this.pickVariantClip('foul', [
            '/audio/sporza/foul.wav',
            '/audio/sporza/foul_2.wav',
          ]);
        case 'miss':
          return this.pickVariantClip('miss', [
            '/audio/sporza/miss_1.wav',
            '/audio/sporza/miss_2.wav',
            '/audio/sporza/miss_3.wav',
          ]);
        case 'skill':
          return this.pickVariantClip('skill', [
            '/audio/sporza/skill.wav',
            '/audio/sporza/skill_2.wav',
          ]);
        case 'buildup':
          return this.pickVariantClip('buildup', [
            '/audio/sporza/buildup_1.wav',
            '/audio/sporza/buildup_2.wav',
            '/audio/sporza/buildup_3.wav',
            '/audio/sporza/buildup_4.wav',
          ]);
        case 'backpass':
          return this.pickVariantClip('backpass', [
            '/audio/sporza/backpass_1.wav',
            '/audio/sporza/backpass_2.wav',
            '/audio/sporza/backpass_3.wav',
          ]);
        case 'halftime':
          return '/audio/sporza/halftime.wav';
        case 'fulltime':
          return '/audio/sporza/fulltime.wav';
      }
    }

    const upper = spokenText.toUpperCase();
    if (/STRAFSCHOP.*(RAKT|BINNEN|GOAL|SCOORT|ONHOUDBAAR|IJZKOUD|ELF METER)/.test(upper)) {
      return '/audio/sporza/pen_goal.wav';
    }
    if (/STRAFSCHOP.*(REDDING|GEPAKT|GERED|STOPT|HEEFT HEM|MIST|OVER)/.test(upper)) {
      return '/audio/sporza/pen_save.wav';
    }
    if (/TEGENDOELPUNT|SCOORT TEGEN|TEGENPRIK/.test(upper)) {
      return this.pickVariantClip('goalAway', [
        '/audio/sporza/goal_away.wav',
        '/audio/sporza/goal_away_2.wav',
      ]);
    }
    if (/RUSTSTAND|RUST IN HET/.test(upper)) {
      return '/audio/sporza/halftime.wav';
    }
    if (/EINDSIGNAAL|ZIT EROP|AFFLUITEN/.test(upper)) {
      return '/audio/sporza/fulltime.wav';
    }
    if (/PAAL|LAT|ALUMINIUM|DWARSLIGGER/.test(upper) && !/OVER DE DWARSLIGGER/.test(upper)) {
      return this.pickVariantClip('post', [
        '/audio/sporza/post.wav',
        '/audio/sporza/post_2.wav',
      ]);
    }
    if (/TERUGGESPEELD|TERUG OP DE DOELMAN|TERUG NAAR DE KEEPER|TERUGSPEELBAL|OPNIEUW OPBOUWEN VAN ACHTERUIT/.test(upper)) {
      return this.pickVariantClip('backpass', [
        '/audio/sporza/backpass_1.wav',
        '/audio/sporza/backpass_2.wav',
        '/audio/sporza/backpass_3.wav',
      ]);
    }
    if (/WERELDREDDING|REDDING|KLEMVAST|REFLEX|VINGERTPPEN/.test(upper)) {
      return this.pickVariantClip('save', [
        '/audio/sporza/save_1.wav',
        '/audio/sporza/save_2.wav',
        '/audio/sporza/save_3.wav',
        '/audio/sporza/save_4.wav',
        '/audio/sporza/save_5.wav',
      ]);
    }
    if (/HOEKSCHOP|CORNER/.test(upper)) {
      return this.pickVariantClip('corner', [
        '/audio/sporza/corner.wav',
        '/audio/sporza/corner_2.wav',
      ]);
    }
    if (/VRIJE SCHOP|VRIJE TRAP|MUURTJE|MUUR/.test(upper)) {
      return this.pickVariantClip('freekick', [
        '/audio/sporza/freekick.wav',
        '/audio/sporza/freekick_2.wav',
      ]);
    }
    if (/OVERTREDING|FOUT GEFLOTEN|VOORDEEL|GELE KAART/.test(upper)) {
      return this.pickVariantClip('foul', [
        '/audio/sporza/foul.wav',
        '/audio/sporza/foul_2.wav',
      ]);
    }
    if (/TACKLE|SLIDING|BAL VEROVERD|INGREEP/.test(upper)) {
      return this.pickVariantClip('tackle', [
        '/audio/sporza/tackle.wav',
        '/audio/sporza/tackle_2.wav',
        '/audio/sporza/tackle_3.wav',
      ]);
    }
    if (/STEEKPASS|BOOGPASS|COMBINATIE|SAMENSPEL|DRIEHOEK|FLANKWISSEL|TIKJES/.test(upper)) {
      return this.pickVariantClip('buildup', [
        '/audio/sporza/buildup_1.wav',
        '/audio/sporza/buildup_2.wav',
        '/audio/sporza/buildup_3.wav',
        '/audio/sporza/buildup_4.wav',
      ]);
    }
    if (/PASSEERBEWEGING|VOETENWERK|DRIBBEL|TRUUK/.test(upper)) {
      return this.pickVariantClip('skill', [
        '/audio/sporza/skill.wav',
        '/audio/sporza/skill_2.wav',
      ]);
    }
    if (/NAAST|OVER HET DOEL|DWARSLIGGER|VOORLANGS/.test(upper)) {
      return this.pickVariantClip('miss', [
        '/audio/sporza/miss_1.wav',
        '/audio/sporza/miss_2.wav',
        '/audio/sporza/miss_3.wav',
      ]);
    }
    if (/AFTRAP|VERTROKKEN|AAN HET ROLLEN/.test(upper)) {
      return '/audio/sporza/kickoff.wav';
    }
    if (/WELKOM|MIJNSTADION|GOEDEDAG/.test(upper)) {
      return '/audio/sporza/intro.wav';
    }
    if (
      /\b(DOELPUNT|GOAL|TREFFER)\b/.test(upper) &&
      !/\b(SCHOT|KOPBAL|STIFT|PAAL|LAT|REDDING|HOEKSCHOP|VRIJE|OVER|NAAST|MIS)\b/.test(upper)
    ) {
      return this.pickVariantClip('goalHome', [
        '/audio/sporza/goal_home_1.wav',
        '/audio/sporza/goal_home_2.wav',
        '/audio/sporza/goal_home_3.wav',
        '/audio/sporza/goal_home_4.wav',
        '/audio/sporza/goal_home_5.wav',
      ]);
    }
    if (/SCHOT|UITHAAL|POGING|KOPBAL|KANONSCHOT|PEGEL|STIFTBAL/.test(upper)) {
      return this.pickVariantClip('shot', [
        '/audio/sporza/shot.wav',
        '/audio/sporza/shot_2.wav',
        '/audio/sporza/shot_3.wav',
        '/audio/sporza/shot_4.wav',
        '/audio/sporza/shot_5.wav',
      ]);
    }
    return null;
  }

  private getFallbackClipCooldownKey(clipPath: string): string {
    if (clipPath.includes('/shot')) return 'shot';
    if (clipPath.includes('/save_')) return 'save';
    if (clipPath.includes('/corner')) return 'corner';
    if (clipPath.includes('/goal_home')) return 'goalHome';
    if (clipPath.includes('/goal_away')) return 'goalAway';
    if (clipPath.includes('/tackle')) return 'tackle';
    if (clipPath.includes('/foul')) return 'foul';
    if (clipPath.includes('/freekick')) return 'freekick';
    if (clipPath.includes('/post')) return 'post';
    if (clipPath.includes('/skill')) return 'skill';
    if (clipPath.includes('/miss_')) return 'miss';
    if (clipPath.includes('/buildup_')) return 'buildup';
    if (clipPath.includes('/backpass_')) return 'backpass';
    return clipPath;
  }

  private getFallbackClipCooldownMs(cooldownKey: string): number {
    if (cooldownKey === 'shot') return 11000;
    if (cooldownKey === 'save') return 9500;
    if (cooldownKey === 'backpass') return 9000;
    if (cooldownKey === 'tackle' || cooldownKey === 'buildup' || cooldownKey === 'miss') return 10000;
    if (cooldownKey === 'foul' || cooldownKey === 'skill') return 13000;
    if (cooldownKey === 'corner' || cooldownKey === 'freekick') return 14000;
    return 3000;
  }

  private async loadSporzaClipBuffer(ctx: AudioContext, clipPath: string): Promise<AudioBuffer | null> {
    const existing = this.sporzaBufferCache.get(clipPath);
    if (existing) return existing;

    let inflight = this.sporzaInFlight.get(clipPath);
    if (!inflight) {
      inflight = (async () => {
        try {
          const res = await fetch(clipPath);
          if (!res.ok) return null;
          const arr = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr.slice(0));
          this.sporzaBufferCache.set(clipPath, decoded);
          return decoded;
        } catch {
          return null;
        } finally {
          this.sporzaInFlight.delete(clipPath);
        }
      })();
      this.sporzaInFlight.set(clipPath, inflight);
    }
    return inflight;
  }

  private playSporzaClipFallback(
    ctx: AudioContext,
    spokenText: string,
    hype: 'peak' | 'high' | 'normal',
    reqSeq: number,
    category?: VoiceCommentaryCategory
  ): void {
    const primaryPath = this.inferSporzaClipPath(spokenText, hype, category);
    if (!primaryPath) {
      this.playStadiumFallback(hype);
      return;
    }

    const now = performance.now();
    const isDecisiveEvent =
      category === 'goalHome' ||
      category === 'goalAway' ||
      category === 'post' ||
      category === 'penaltyGoal' ||
      category === 'penaltySave' ||
      category === 'intro' ||
      category === 'kickoff' ||
      category === 'halftime' ||
      category === 'fulltime';

    const cooldownKey = this.getFallbackClipCooldownKey(primaryPath);
    const clipBlockedUntil = this.clipCooldownUntil.get(cooldownKey) ?? 0;
    const isExactRepeat = !isDecisiveEvent && this.lastFallbackClip === cooldownKey;
    if (now < clipBlockedUntil || isExactRepeat) {
      this.playStadiumFallback(hype);
      return;
    }

    void (async () => {
      const decoded = await this.loadSporzaClipBuffer(ctx, primaryPath);
      if (!decoded || this.muted || !this.voiceEnabled || reqSeq !== this.voiceReqSeq) {
        if (!decoded) this.playStadiumFallback(hype);
        return;
      }
      this.lastFallbackClip = cooldownKey;
      this.clipCooldownUntil.set(
        cooldownKey,
        performance.now() + this.getFallbackClipCooldownMs(cooldownKey)
      );
      if (ctx.state === 'running') {
        this.pendingCommentary = null;
        this.pendingBuffer = null;
        this.playDecodedCommentary(decoded, hype);
      } else {
        this.pendingBuffer = { buffer: decoded, hype };
      }
    })();
  }

  private stopActiveVoice(): void {
    for (const node of this.activeVoiceNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // ignore stopped source
      }
    }
    this.activeVoiceNodes.clear();
    this.voicePlayingUntil = 0;
    this.activeVoiceCategory = null;
    this.applyAmbienceLevels();
  }

  private createBroadcastVoiceChain(ctx: AudioContext, hype: 'peak' | 'high' | 'normal'): AudioNode {
    const warmth = ctx.createBiquadFilter();
    warmth.type = 'lowshelf';
    warmth.frequency.setValueAtTime(200, ctx.currentTime);
    warmth.gain.setValueAtTime(2.4, ctx.currentTime);

    const clarity = ctx.createBiquadFilter();
    clarity.type = 'peaking';
    clarity.frequency.setValueAtTime(2550, ctx.currentTime);
    clarity.Q.setValueAtTime(0.9, ctx.currentTime);
    clarity.gain.setValueAtTime(1.6, ctx.currentTime);

    const preGain = ctx.createGain();
    preGain.gain.setValueAtTime(hype === 'peak' ? 1.24 : hype === 'high' ? 1.18 : 1.12, ctx.currentTime);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-15, ctx.currentTime);
    comp.knee.setValueAtTime(8, ctx.currentTime);
    comp.ratio.setValueAtTime(3.6, ctx.currentTime);
    comp.attack.setValueAtTime(0.004, ctx.currentTime);
    comp.release.setValueAtTime(0.14, ctx.currentTime);

    const outTrim = ctx.createGain();
    outTrim.gain.setValueAtTime(0.92, ctx.currentTime);

    warmth.connect(clarity);
    clarity.connect(preGain);
    preGain.connect(comp);
    comp.connect(outTrim);
    outTrim.connect(ctx.destination);
    return warmth;
  }

  private playDecodedCommentary(
    buffer: AudioBuffer,
    hype: 'peak' | 'high' | 'normal'
  ): boolean {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.voiceEnabled) return false;

    const seqAtSchedule = this.voiceReqSeq;
    const startPlayback = () => {
      if (this.muted || !this.voiceEnabled || seqAtSchedule !== this.voiceReqSeq) return;
      this.stopActiveVoice();

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const chainInput = this.createBroadcastVoiceChain(ctx, hype);
      src.connect(chainInput);

      this.activeVoiceNodes.add(src);
      this.voicePlayingUntil = performance.now() + buffer.duration * 1000;
      this.applyAmbienceLevels();

      src.onended = () => {
        this.activeVoiceNodes.delete(src);
        if (this.activeVoiceNodes.size === 0) {
          this.voicePlayingUntil = 0;
          this.applyAmbienceLevels();
        }
      };
      src.start(0);
    };

    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') {
            startPlayback();
          } else {
            this.playStadiumFallback(hype);
          }
        })
        .catch(() => {
          this.playStadiumFallback(hype);
        });
      return true;
    }

    startPlayback();
    return true;
  }

  private playStadiumFallback(hype: 'peak' | 'high' | 'normal'): void {
    if (this.muted) return;
    if (hype === 'peak') {
      this.playCrowdCheer();
    } else if (hype === 'high') {
      this.playCrowdOoh();
    }
  }

  public isAudioRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  public prewarmCommentary(): void {
    if (this.sporzaPrewarmStarted || typeof window === 'undefined') return;
    const ctx = this.ctx;
    if (!ctx) return;
    this.sporzaPrewarmStarted = true;
    for (const clipPath of [
      '/audio/sporza/intro.wav',
      '/audio/sporza/kickoff.wav',
      '/audio/sporza/backpass_1.wav',
      '/audio/sporza/backpass_2.wav',
      '/audio/sporza/backpass_3.wav',
      '/audio/sporza/shot.wav',
      '/audio/sporza/shot_2.wav',
      '/audio/sporza/shot_3.wav',
      '/audio/sporza/shot_4.wav',
      '/audio/sporza/shot_5.wav',
      '/audio/sporza/goal_home_1.wav',
      '/audio/sporza/goal_home_2.wav',
      '/audio/sporza/goal_home_3.wav',
      '/audio/sporza/goal_home_4.wav',
      '/audio/sporza/goal_home_5.wav',
      '/audio/sporza/save_1.wav',
      '/audio/sporza/save_2.wav',
      '/audio/sporza/save_3.wav',
      '/audio/sporza/save_4.wav',
      '/audio/sporza/save_5.wav',
      '/audio/sporza/corner.wav',
      '/audio/sporza/corner_2.wav',
      '/audio/sporza/freekick.wav',
      '/audio/sporza/freekick_2.wav',
      '/audio/sporza/tackle.wav',
      '/audio/sporza/tackle_2.wav',
      '/audio/sporza/tackle_3.wav',
      '/audio/sporza/foul.wav',
      '/audio/sporza/foul_2.wav',
      '/audio/sporza/miss_1.wav',
      '/audio/sporza/miss_2.wav',
      '/audio/sporza/miss_3.wav',
      '/audio/sporza/buildup_1.wav',
      '/audio/sporza/buildup_2.wav',
      '/audio/sporza/buildup_3.wav',
      '/audio/sporza/buildup_4.wav',
      '/audio/sporza/skill.wav',
      '/audio/sporza/skill_2.wav',
      '/audio/sporza/post.wav',
      '/audio/sporza/post_2.wav',
      '/audio/sporza/halftime.wav',
      '/audio/sporza/fulltime.wav',
      '/audio/sporza/goal_away.wav',
      '/audio/sporza/goal_away_2.wav',
    ]) {
      void this.loadSporzaClipBuffer(ctx, clipPath);
    }
  }

  private flushPendingVoice(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.muted || !this.voiceEnabled) return;

    const bufPending = this.pendingBuffer;
    if (bufPending) {
      this.pendingBuffer = null;
      this.pendingCommentary = null;
      this.playDecodedCommentary(bufPending.buffer, bufPending.hype);
      return;
    }

    const pending = this.pendingCommentary;
    if (!pending) return;
    // If Gemini TTS is currently fetching this exact pending line, let it deliver directly on completion.
    if (
      this.activeVoiceAbort &&
      this.inFlightText === pending.text &&
      performance.now() - this.inFlightStartAt < 5000
    ) {
      return;
    }
    this.pendingCommentary = null;
    this.lastSpokenAt = 0;
    this.speakCommentary(pending.text, true, pending.category);
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.prewarmCommentary();

    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          this.flushPendingVoice();
        })
        .catch(() => {});
    } else {
      this.flushPendingVoice();
    }

    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // ignore iOS unlock edge cases
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.voiceReqSeq++;
      this.activeVoiceAbort?.abort();
      this.activeVoiceAbort = null;
      this.inFlightText = '';
      this.pendingCommentary = null;
      this.pendingBuffer = null;
      this.stopActiveVoice();
      this.stopStadiumAmbience();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVoiceEnabled(enabled: boolean): void {
    this.voiceEnabled = enabled;
    if (!enabled) {
      this.voiceReqSeq++;
      this.activeVoiceAbort?.abort();
      this.activeVoiceAbort = null;
      this.inFlightText = '';
      this.pendingCommentary = null;
      this.pendingBuffer = null;
      this.stopActiveVoice();
    }
  }

  public isVoiceEnabled(): boolean {
    return this.voiceEnabled;
  }

  private getCategoryPriority(category?: VoiceCommentaryCategory | null, hype?: 'peak' | 'high' | 'normal'): number {
    if (
      category === 'goalHome' ||
      category === 'goalAway' ||
      category === 'penaltyGoal' ||
      category === 'penaltySave' ||
      category === 'halftime' ||
      category === 'fulltime'
    ) {
      return 4;
    }
    if (category === 'post' || category === 'save' || category === 'miss') return 3;
    if (hype === 'peak') return 3;
    if (
      category === 'corner' ||
      category === 'freekick' ||
      category === 'intro' ||
      category === 'kickoff' ||
      category === 'foul'
    ) {
      return 2;
    }
    return 1;
  }

  public speakCommentary(text: string, urgent = false, category?: VoiceCommentaryCategory): void {
    if (this.muted || !this.voiceEnabled || !text.trim() || typeof window === 'undefined') {
      return;
    }

    const now = performance.now();
    const { text: spokenText, hype } = this.energizeCommentaryText(text, category);
    const reqPriority = this.getCategoryPriority(category, hype);
    const isPlaying = now < this.voicePlayingUntil;
    const isFetching = this.activeVoiceAbort !== null;

    // Never starve active or in-flight commentary with rapid lower-priority updates;
    // decisive outcomes (goal/post/save) cleanly pre-empt routine shot/set-piece lines.
    if (isPlaying) {
      const activePriority = this.getCategoryPriority(this.activeVoiceCategory, 'normal');
      if (!urgent || (reqPriority <= activePriority && hype !== 'peak')) return;
    }
    if (isFetching) {
      const inFlightPriority = this.getCategoryPriority(this.inFlightCategory, 'normal');
      const ageMs = now - this.inFlightStartAt;
      const canPreempt =
        reqPriority > inFlightPriority ||
        (hype === 'peak' ? ageMs >= 220 : urgent && ageMs >= 850);
      if (!canPreempt) return;
    }
    if (!urgent && now - this.lastSpokenAt < 4600) return;

    const ctx = this.ensureContext();
    if (!ctx) {
      this.playStadiumFallback(hype);
      return;
    }

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      this.pendingCommentary = { text: spokenText, hype, category };
    } else {
      this.pendingCommentary = null;
    }

    this.lastSpokenAt = now;
    const reqSeq = ++this.voiceReqSeq;
    const cacheKey = `${category || 'auto'}:${hype}:${spokenText}`;
    const cachedBuf = this.ttsCache.get(cacheKey);
    if (cachedBuf) {
      this.activeVoiceAbort?.abort();
      this.activeVoiceAbort = null;
      this.inFlightStartAt = 0;
      this.inFlightText = '';
      this.inFlightCategory = null;
      this.activeVoiceCategory = category ?? null;
      if (ctx.state === 'running') {
        this.pendingCommentary = null;
        this.pendingBuffer = null;
        this.playDecodedCommentary(cachedBuf, hype);
      } else {
        this.pendingBuffer = { buffer: cachedBuf, hype };
      }
      return;
    }

    if (now < this.ttsBackoffUntil) {
      this.pendingBuffer = null;
      this.activeVoiceCategory = category ?? null;
      this.playSporzaClipFallback(ctx, spokenText, hype, reqSeq, category);
      return;
    }

    this.activeVoiceAbort?.abort();
    const ctrl = new AbortController();
    this.activeVoiceAbort = ctrl;
    this.inFlightStartAt = now;
    this.inFlightText = spokenText;
    this.inFlightCategory = category ?? null;
    this.activeVoiceCategory = category ?? null;
    const timeoutId = window.setTimeout(() => ctrl.abort(), 14000);

    void this.streamCommentaryAudio(ctx, spokenText, hype, cacheKey, reqSeq, ctrl, timeoutId, category);
  }

  public isVoiceBusy(): boolean {
    const now = performance.now();
    return now < this.voicePlayingUntil || this.activeVoiceAbort !== null;
  }

  /**
   * Plays a short Flemish sideline encouragement from Trainer Marniq using the existing
   * voice pipeline, strictly yielding to active/in-flight match commentary so voices never overlap.
   */
  public speakCoachEncouragement(text: string, urgent = false): void {
    if (this.muted || !this.voiceEnabled || !text.trim() || typeof window === 'undefined') {
      return;
    }
    const now = performance.now();
    if (this.isVoiceBusy()) return;
    if (!urgent && (now - this.lastCoachSpokenAt < 9000 || now - this.lastSpokenAt < 3800)) return;
    if (urgent && now - this.lastCoachSpokenAt < 4500) return;
    if (now < this.ttsBackoffUntil) return;

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    this.lastCoachSpokenAt = now;
    this.lastSpokenAt = now;
    const reqSeq = ++this.voiceReqSeq;
    const cleanText = text.trim();
    const hype: 'peak' | 'high' | 'normal' = urgent ? 'high' : 'normal';
    const cacheKey = `coach:${hype}:${cleanText}`;
    const cachedBuf = this.ttsCache.get(cacheKey);
    if (cachedBuf) {
      this.activeVoiceCategory = null;
      this.playDecodedCommentary(cachedBuf, hype);
      return;
    }

    const ctrl = new AbortController();
    this.activeVoiceAbort = ctrl;
    this.inFlightStartAt = now;
    this.inFlightText = cleanText;
    this.inFlightCategory = null;
    this.activeVoiceCategory = null;
    const timeoutId = window.setTimeout(() => ctrl.abort(), 9000);
    void this.streamCommentaryAudio(ctx, cleanText, hype, cacheKey, reqSeq, ctrl, timeoutId);
  }

  private async fallbackUnaryCommentary(
    ctx: AudioContext,
    spokenText: string,
    hype: 'peak' | 'high' | 'normal',
    cacheKey: string,
    reqSeq: number,
    signal: AbortSignal
  ): Promise<boolean> {
    const res = await fetch('/api/commentary-tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: spokenText, hype }),
      signal,
    });
    if (!res.ok) {
      const err = new Error(`Unary TTS HTTP ${res.status}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const arr = await res.arrayBuffer();
    if (this.muted || !this.voiceEnabled || reqSeq !== this.voiceReqSeq) return false;
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    if (this.muted || !this.voiceEnabled || reqSeq !== this.voiceReqSeq) return false;

    if (this.ttsCache.size >= 60) {
      const oldest = this.ttsCache.keys().next().value;
      if (oldest) this.ttsCache.delete(oldest);
    }
    this.ttsCache.set(cacheKey, decoded);
    if (ctx.state === 'running') {
      this.pendingCommentary = null;
      this.pendingBuffer = null;
      this.playDecodedCommentary(decoded, hype);
    } else {
      this.pendingBuffer = { buffer: decoded, hype };
      this.pendingCommentary = { text: spokenText, hype };
    }
    return true;
  }

  private async streamCommentaryAudio(
    ctx: AudioContext,
    spokenText: string,
    hype: 'peak' | 'high' | 'normal',
    cacheKey: string,
    reqSeq: number,
    ctrl: AbortController,
    timeoutId: number,
    category?: VoiceCommentaryCategory
  ): Promise<void> {
    const clearInFlight = () => {
      if (this.activeVoiceAbort === ctrl) {
        this.activeVoiceAbort = null;
        this.inFlightStartAt = 0;
        this.inFlightText = '';
        this.inFlightCategory = null;
      }
    };

    try {
      const res = await fetch('/api/commentary-tts-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: spokenText, hype }),
        signal: ctrl.signal,
      });

      if (!res.ok || !res.body) {
        const err = new Error(`TTS Stream HTTP ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const sampleRate = Number(res.headers.get('X-Audio-Sample-Rate') || '24000') || 24000;
      const reader = res.body.getReader();
      const chainInput = this.createBroadcastVoiceChain(ctx, hype);

      let startedStream = false;
      let nextPlayTime = ctx.currentTime + 0.04;
      let trailingByte: number | null = null;
      const fullFloatChunks: Float32Array<ArrayBuffer>[] = [];
      let totalSamples = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (this.muted || !this.voiceEnabled || reqSeq !== this.voiceReqSeq) {
          await reader.cancel().catch(() => {});
          window.clearTimeout(timeoutId);
          clearInFlight();
          return;
        }
        if (!value || value.byteLength === 0) continue;

        let byteChunk = value;
        if (trailingByte !== null) {
          const merged = new Uint8Array(1 + value.byteLength);
          merged[0] = trailingByte;
          merged.set(value, 1);
          byteChunk = merged;
          trailingByte = null;
        }

        if (byteChunk.byteLength % 2 === 1) {
          trailingByte = byteChunk[byteChunk.byteLength - 1];
          byteChunk = byteChunk.subarray(0, byteChunk.byteLength - 1);
        }

        const sampleCount = byteChunk.byteLength >> 1;
        if (sampleCount === 0) continue;

        const floatSamples = new Float32Array(sampleCount);
        const view = new DataView(byteChunk.buffer, byteChunk.byteOffset, byteChunk.byteLength);
        for (let i = 0; i < sampleCount; i++) {
          floatSamples[i] = view.getInt16(i * 2, true) / 32768;
        }

        fullFloatChunks.push(floatSamples);
        totalSamples += sampleCount;

        const scheduleFloatChunk = (chunk: Float32Array<ArrayBuffer>) => {
          const audioBuf = ctx.createBuffer(1, chunk.length, sampleRate);
          audioBuf.copyToChannel(chunk, 0);

          const src = ctx.createBufferSource();
          src.buffer = audioBuf;
          src.connect(chainInput);

          const startAt = Math.max(ctx.currentTime + 0.006, nextPlayTime);
          src.start(startAt);
          nextPlayTime = startAt + audioBuf.duration;

          this.activeVoiceNodes.add(src);
          this.voicePlayingUntil = performance.now() + (nextPlayTime - ctx.currentTime) * 1000;
          this.applyAmbienceLevels();

          src.onended = () => {
            this.activeVoiceNodes.delete(src);
            if (this.activeVoiceNodes.size === 0) {
              this.voicePlayingUntil = 0;
              this.applyAmbienceLevels();
            }
          };
        };

        if (ctx.state === 'running') {
          if (!startedStream) {
            startedStream = true;
            this.pendingCommentary = null;
            this.pendingBuffer = null;
            this.stopActiveVoice();
            nextPlayTime = ctx.currentTime + 0.025;
            for (const bufferedChunk of fullFloatChunks) {
              scheduleFloatChunk(bufferedChunk);
            }
          } else {
            scheduleFloatChunk(floatSamples);
          }
        }
      }

      window.clearTimeout(timeoutId);
      clearInFlight();

      if (totalSamples > 0) {
        const combined = ctx.createBuffer(1, totalSamples, sampleRate);
        const target = combined.getChannelData(0);
        let offset = 0;
        for (const c of fullFloatChunks) {
          target.set(c, offset);
          offset += c.length;
        }
        if (this.ttsCache.size >= 60) {
          const oldest = this.ttsCache.keys().next().value;
          if (oldest) this.ttsCache.delete(oldest);
        }
        this.ttsCache.set(cacheKey, combined);
        if (!startedStream) {
          if (ctx.state === 'running') {
            this.pendingCommentary = null;
            this.pendingBuffer = null;
            this.playDecodedCommentary(combined, hype);
          } else {
            this.pendingBuffer = { buffer: combined, hype };
          }
        }
      } else {
        throw new Error('EMPTY_STREAM');
      }
    } catch (err: unknown) {
      window.clearTimeout(timeoutId);
      clearInFlight();
      if (this.muted || !this.voiceEnabled || reqSeq !== this.voiceReqSeq) return;

      const errWithStatus = err as Error & { status?: number };
      const isAbort = err instanceof Error && err.name === 'AbortError';
      let httpStatus = Number(errWithStatus?.status || 0);

      // Avoid hammering unary TTS when quota/service is clearly exhausted (429 / 503)
      if (!isAbort && httpStatus !== 429 && httpStatus !== 503) {
        try {
          const fallbackCtrl = new AbortController();
          const fbTimeout = window.setTimeout(() => fallbackCtrl.abort(), 12000);
          try {
            const ok = await this.fallbackUnaryCommentary(
              ctx,
              spokenText,
              hype,
              cacheKey,
              reqSeq,
              fallbackCtrl.signal
            );
            if (ok) return;
          } finally {
            window.clearTimeout(fbTimeout);
          }
        } catch (fbErr: unknown) {
          const fbStatus = Number((fbErr as { status?: number })?.status || 0);
          if (fbStatus === 429 || fbStatus === 503) httpStatus = fbStatus;
          if (httpStatus !== 429 && httpStatus !== 503) {
            console.warn('Commentary stream + unary TTS fallback failed:', err, fbErr);
          }
        }
      }

      if (isAbort) return;

      this.ttsBackoffUntil =
        performance.now() + (httpStatus === 429 ? 35000 : httpStatus === 503 ? 12000 : 6000);
      this.pendingCommentary = null;
      this.pendingBuffer = null;
      this.playSporzaClipFallback(ctx, spokenText, hype, reqSeq, category);
    }
  }

  public playComboUnlocked(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.055);
      gain.gain.setValueAtTime(0.001, now + idx * 0.055);
      gain.gain.linearRampToValueAtTime(0.11, now + idx * 0.055 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.26);
    });
  }

  public playSkillTrick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playPowerShotBoom(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playKick(1.2);
    const now = ctx.currentTime;
    const sub = ctx.createOscillator();
    const g = ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(190, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.22);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    sub.connect(g);
    g.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.26);
  }

  public playKick(power = 0.7): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.2, Math.min(1.2, power));

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145 + p * 70, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.11);
    subGain.gain.setValueAtTime(0.24 + p * 0.18, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.14);

    try {
      const snap = ctx.createBufferSource();
      snap.buffer = this.getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(950 + p * 750, now);
      bp.Q.setValueAtTime(1.6, now);
      const snapGain = ctx.createGain();
      snapGain.gain.setValueAtTime(0.20 + p * 0.16, now);
      snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
      snap.connect(bp);
      bp.connect(snapGain);
      snapGain.connect(ctx.destination);
      snap.start(now, Math.random() * 0.5, 0.055);
    } catch {
      // ignore
    }
  }

  public playWhistle(long = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = long ? 0.62 : 0.25;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const masterGain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(2810, now);
    osc2.frequency.setValueAtTime(2915, now);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(42, now);
    lfoGain.gain.setValueAtTime(125, now);

    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
    lfoGain.connect(osc2.frequency);

    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.gain.linearRampToValueAtTime(0.11, now + 0.025);
    masterGain.gain.setValueAtTime(0.10, now + dur - 0.06);
    masterGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    const g2 = ctx.createGain();
    g2.gain.value = 0.28;
    osc1.connect(masterGain);
    osc2.connect(g2);
    g2.connect(masterGain);
    masterGain.connect(ctx.destination);

    lfo.start(now);
    osc1.start(now);
    osc2.start(now);
    lfo.stop(now + dur);
    osc1.stop(now + dur);
    osc2.stop(now + dur);

    try {
      const air = ctx.createBufferSource();
      air.buffer = this.getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(3200, now);
      hp.Q.setValueAtTime(2.4, now);
      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.045, now);
      airGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      air.connect(hp);
      hp.connect(airGain);
      airGain.connect(ctx.destination);
      air.start(now, 0, dur);
    } catch {
      // ignore
    }
  }

  public playPostHit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const partials: Array<[number, number, number]> = [
      [412, 0.22, 0.42],
      [658, 0.14, 0.34],
      [1135, 0.08, 0.22],
    ];
    for (const [freq, amp, dec] of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.94, now + dec);
      gain.gain.setValueAtTime(amp, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dec + 0.02);
    }
  }

  public playBoardingBounce(power = 0.65): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const amp = Math.min(0.42, Math.max(0.08, power * 0.34));
    // Warm hollow wood-panel thud
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(148 + power * 42, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.14);
    gain.gain.setValueAtTime(amp, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);

    // Subtle crisp surface slap
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, now);
      bp.Q.setValueAtTime(1.6, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(amp * 0.45, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.09);
    }
  }

  public playGoalCelebration(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const horn = ctx.createOscillator();
    const hornFilter = ctx.createBiquadFilter();
    const hornGain = ctx.createGain();
    horn.type = 'sawtooth';
    horn.frequency.setValueAtTime(130.81, now);
    hornFilter.type = 'lowpass';
    hornFilter.frequency.setValueAtTime(720, now);
    hornGain.gain.setValueAtTime(0.001, now);
    hornGain.gain.linearRampToValueAtTime(0.09, now + 0.08);
    hornGain.gain.setValueAtTime(0.08, now + 0.75);
    hornGain.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    horn.connect(hornFilter);
    hornFilter.connect(hornGain);
    hornGain.connect(ctx.destination);
    horn.start(now);
    horn.stop(now + 1.3);

    const freqs = [261.63, 329.63, 392.0, 523.25, 659.25];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + idx * 0.065);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1900, now + idx * 0.065);
      gain.gain.setValueAtTime(0.001, now + idx * 0.065);
      gain.gain.linearRampToValueAtTime(0.055, now + idx * 0.065 + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.78);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.82);
    });

    try {
      const dur = 2.0;
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.linearRampToValueAtTime(980, now + 0.35);
      filter.frequency.exponentialRampToValueAtTime(480, now + dur);
      filter.Q.setValueAtTime(0.7, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.28, now + 0.16);
      nGain.gain.setValueAtTime(0.24, now + 0.9);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now, 0, dur);
    } catch {
      // ignore audio buffer edge cases
    }
  }

  public playGkCatch(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.085);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);

    try {
      const slap = ctx.createBufferSource();
      slap.buffer = this.getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600, now);
      bp.Q.setValueAtTime(2.0, now);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.18, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      slap.connect(bp);
      bp.connect(sg);
      sg.connect(ctx.destination);
      slap.start(now, 0.2, 0.045);
    } catch {
      // ignore
    }
  }

  public playNetSwish(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      const dur = 0.34;
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1650, now);
      filter.frequency.exponentialRampToValueAtTime(920, now + dur);
      filter.Q.setValueAtTime(1.5, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now, 0.4, dur);
    } catch {
      // ignore buffer errors
    }
  }

  public playCrowdOoh(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      const dur = 0.9;
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.linearRampToValueAtTime(640, now + 0.16);
      filter.frequency.exponentialRampToValueAtTime(300, now + dur);
      filter.Q.setValueAtTime(2.0, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now, 0.1, dur);
    } catch {
      // ignore buffer errors
    }
  }

  public playCrowdCheer(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      const dur = 1.05;
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(780, now);
      filter.frequency.linearRampToValueAtTime(1120, now + 0.25);
      filter.frequency.exponentialRampToValueAtTime(620, now + dur);
      filter.Q.setValueAtTime(0.9, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.15);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now, 0.6, dur);
    } catch {
      // ignore
    }
  }

  public triggerHaptic(ms: number | number[]): void {
    if (this.muted || typeof navigator === 'undefined' || !navigator.vibrate) return;
    try {
      navigator.vibrate(ms);
    } catch {
      // ignore unsupported vibration API
    }
  }

  public playUiSelect(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(580, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.055);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playCoinPurchase(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [880, 1174.66, 1567.98];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.048;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.085, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  public playEquipItem(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.08);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }
}

export const matchAudio = new MatchAudioEngine();
