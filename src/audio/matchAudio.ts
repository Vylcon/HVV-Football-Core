class MatchAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private voiceEnabled = true;
  private lastSpokenAt = 0;
  private speechPrimed = false;
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private voicesListenerBound = false;
  private speakQueueTimer: number | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private ttsCache = new Map<string, AudioBuffer>();
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private voiceReqSeq = 0;
  private voicePlayingUntil = 0;
  private ttsBackoffUntil = 0;

  private initVoices(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const load = () => {
      try {
        const list = synth.getVoices();
        if (list && list.length > 0) {
          this.cachedVoices = list;
        }
      } catch {
        // ignore
      }
    };
    load();
    if (!this.voicesListenerBound) {
      this.voicesListenerBound = true;
      synth.addEventListener?.('voiceschanged', load);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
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
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Warm pink-tinted noise sounds much fuller and less harsh than pure white noise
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

  private pickEnthusiasticDutchVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
    if (!voices.length) return null;
    const score = (v: SpeechSynthesisVoice): number => {
      const lang = v.lang.toLowerCase();
      const name = v.name.toLowerCase();
      let s = 0;
      if (lang.startsWith('nl-be')) s += 42;
      else if (lang.startsWith('nl-nl')) s += 38;
      else if (lang.startsWith('nl')) s += 32;
      else return -100;

      if (/google|natural|neural|online|enhanced|premium/.test(name)) s += 26;
      if (/maarten|arnaud|ruben|xander|daan|bart|willem/.test(name)) s += 16;
      if (/colette|fenna|ellen|lot/.test(name)) s += 8;
      if (!v.localService) s += 8;
      if (v.default) s += 4;
      return s;
    };

    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -50;
    for (const v of voices) {
      const sc = score(v);
      if (sc > bestScore) {
        bestScore = sc;
        best = v;
      }
    }
    return best;
  }

  private energizeCommentaryText(raw: string): { text: string; hype: 'peak' | 'high' | 'normal' } {
    const clean = raw.replace(/\s*·\s*/g, ', ').trim();
    const upper = clean.toUpperCase();
    const isPeak =
      /GOAL|DOELPUNT|KRUISING|WERELD|FENOMENAAL|STIFT|PAAL|LAT|OH+!|JUICHT/.test(upper);
    const isHigh =
      isPeak || /SCHOT|KOPBAL|HOEKSCHOP|STEEKPASS|DIEPTEBAL|VANGBAL|REDDING|TACKLE|AFTRAP|!/.test(upper);

    let spoken = clean
      .replace(/^Goal!!?/i, 'Jaa, doelpunt!')
      .replace(/^DOELPUNT!!?/i, 'Jaa! Goooaaal!')
      .replace(/GOOOAAAL!!?/gi, 'Goooaaal!')
      .replace(/Wat een knal van/i, 'Wat een onwaarschijnlijke pegel van')
      .replace(/OP DE PAAL!/i, 'Ooooh, op de paal!');

    if (isPeak && !spoken.includes('!')) {
      spoken += '!';
    }
    return { text: spoken, hype: isPeak ? 'peak' : isHigh ? 'high' : 'normal' };
  }

  private stopActiveVoice(): void {
    this.voiceReqSeq++;
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
        this.activeVoiceSource.disconnect();
      } catch {
        // ignore stopped buffer source
      }
      this.activeVoiceSource = null;
    }
    this.voicePlayingUntil = 0;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  private playDecodedCommentary(buffer: AudioBuffer, hype: 'peak' | 'high' | 'normal'): boolean {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.voiceEnabled) return false;

    this.stopActiveVoice();
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    // Warm broadcast studio presence & gentle limiting so goal shouts punch clearly over crowd SFX
    const warmth = ctx.createBiquadFilter();
    warmth.type = 'lowshelf';
    warmth.frequency.setValueAtTime(220, ctx.currentTime);
    warmth.gain.setValueAtTime(2.5, ctx.currentTime);

    const clarity = ctx.createBiquadFilter();
    clarity.type = 'peaking';
    clarity.frequency.setValueAtTime(2800, ctx.currentTime);
    clarity.Q.setValueAtTime(1.1, ctx.currentTime);
    clarity.gain.setValueAtTime(2.0, ctx.currentTime);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-14, ctx.currentTime);
    comp.ratio.setValueAtTime(3.2, ctx.currentTime);
    comp.attack.setValueAtTime(0.004, ctx.currentTime);
    comp.release.setValueAtTime(0.14, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(hype === 'peak' ? 1.05 : 0.92, ctx.currentTime);

    src.connect(warmth);
    warmth.connect(clarity);
    clarity.connect(comp);
    comp.connect(gain);
    gain.connect(ctx.destination);

    this.activeVoiceSource = src;
    this.voicePlayingUntil = performance.now() + buffer.duration * 1000;
    src.onended = () => {
      if (this.activeVoiceSource === src) {
        this.activeVoiceSource = null;
        this.voicePlayingUntil = 0;
      }
    };
    src.start(0);
    return true;
  }

  private speakWithBrowserFallback(spokenText: string, hype: 'peak' | 'high' | 'normal', urgent: boolean): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.initVoices();

    const triggerSpeak = () => {
      try {
        const synth = window.speechSynthesis;
        if (synth.paused) synth.resume();

        const voices = this.cachedVoices.length > 0 ? this.cachedVoices : synth.getVoices();
        const nlVoice = this.pickEnthusiasticDutchVoice(voices);

        const utt = new SpeechSynthesisUtterance(spokenText);
        if (nlVoice) {
          utt.voice = nlVoice;
          utt.lang = nlVoice.lang;
        } else {
          const fallback = voices.find((v) => v.default) || voices[0];
          if (fallback) {
            utt.voice = fallback;
            utt.lang = fallback.lang;
          } else {
            utt.lang = 'nl-NL';
          }
        }

        // Natural human broadcast cadence (never sped up or chipmunky)
        if (hype === 'peak' || urgent) {
          utt.rate = 1.02;
          utt.pitch = 1.10;
          utt.volume = 1.0;
        } else if (hype === 'high') {
          utt.rate = 0.99;
          utt.pitch = 1.05;
          utt.volume = 0.94;
        } else {
          utt.rate = 0.96;
          utt.pitch = 1.01;
          utt.volume = 0.88;
        }
        synth.speak(utt);
      } catch {
        // ignore browser speech synthesis quirks
      }
    };

    try {
      const synth = window.speechSynthesis;
      if (this.speakQueueTimer !== null) {
        window.clearTimeout(this.speakQueueTimer);
        this.speakQueueTimer = null;
      }
      if ((urgent || hype === 'peak') && (synth.speaking || synth.pending)) {
        synth.cancel();
        this.speakQueueTimer = window.setTimeout(triggerSpeak, 45);
      } else if (!synth.speaking && !synth.pending) {
        triggerSpeak();
      }
    } catch {
      // ignore
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx) {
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

    this.initVoices();
    if (!this.speechPrimed && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.speechPrimed = true;
      try {
        const synth = window.speechSynthesis;
        synth.resume();
        const prime = new SpeechSynthesisUtterance('');
        prime.volume = 0;
        prime.rate = 1;
        synth.speak(prime);
      } catch {
        // ignore speech prime failure
      }
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopActiveVoice();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVoiceEnabled(enabled: boolean): void {
    this.voiceEnabled = enabled;
    if (!enabled) {
      this.stopActiveVoice();
    }
  }

  public isVoiceEnabled(): boolean {
    return this.voiceEnabled;
  }

  public speakCommentary(text: string, urgent = false): void {
    if (this.muted || !this.voiceEnabled || !text.trim() || typeof window === 'undefined') {
      return;
    }

    const now = performance.now();
    const { text: spokenText, hype } = this.energizeCommentaryText(text);

    if (!urgent && now - this.lastSpokenAt < 3400) return;
    if (!urgent && now < this.voicePlayingUntil) return;
    this.lastSpokenAt = now;

    const cacheKey = `${hype}:${spokenText}`;
    const cachedBuf = this.ttsCache.get(cacheKey);
    if (cachedBuf) {
      this.playDecodedCommentary(cachedBuf, hype);
      return;
    }

    if (now < this.ttsBackoffUntil) {
      if (this.speechPrimed) this.speakWithBrowserFallback(spokenText, hype, urgent);
      return;
    }

    const reqSeq = ++this.voiceReqSeq;
    const ctx = this.ensureContext();
    if (!ctx) return;

    fetch('/api/commentary-tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: spokenText, hype }),
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`TTS HTTP ${res.status}`);
        }
        return await res.arrayBuffer();
      })
      .then(async (arr) => {
        if (this.muted || !this.voiceEnabled) return;
        const decoded = await ctx.decodeAudioData(arr.slice(0));
        if (this.ttsCache.size >= 40) {
          const oldest = this.ttsCache.keys().next().value;
          if (oldest) this.ttsCache.delete(oldest);
        }
        this.ttsCache.set(cacheKey, decoded);

        // Drop stale non-urgent response if a newer urgent commentary already superseded it
        if (reqSeq !== this.voiceReqSeq && !urgent) return;
        this.playDecodedCommentary(decoded, hype);
      })
      .catch(() => {
        // Brief backoff only on network/503 error, then seamlessly fall back to natural-cadence voice
        this.ttsBackoffUntil = performance.now() + 20000;
        if (this.speechPrimed && reqSeq === this.voiceReqSeq) {
          this.speakWithBrowserFallback(spokenText, hype, urgent);
        }
      });
  }

  public playKick(power = 0.7): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.2, Math.min(1.2, power));

    // 1. Deep leather ball sub-thump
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

    // 2. Crisp boot-on-leather transient snap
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

    // Dual detuned referee pea-whistle oscillators + FM pea-flutter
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

    // Subtle breath air rush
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
    // Hollow aluminium crossbar/post metallic clang partials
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

  public playGoalCelebration(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Stadium brass fanfare + punchy low stadium horn
    const horn = ctx.createOscillator();
    const hornFilter = ctx.createBiquadFilter();
    const hornGain = ctx.createGain();
    horn.type = 'sawtooth';
    horn.frequency.setValueAtTime(130.81, now); // C3 stadium horn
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

    // 2. Massive two-stage stadium crowd roar surge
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
}

export const matchAudio = new MatchAudioEngine();
