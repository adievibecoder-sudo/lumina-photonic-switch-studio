/**
 * Zero-dependency Web Audio API procedural tactile acoustics.
 * Synthesizes a damped ceramic mechanical click + soft harmonic shimmer on toggle/detent.
 */
class TactileAcousticEngine {
  private ctx: AudioContext | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playDetent(toNight: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // 1. Short crisp mechanical click impulse
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(toNight ? 280 : 360, now);
    clickOsc.frequency.exponentialRampToValueAtTime(75, now + 0.032);

    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.linearRampToValueAtTime(0.11, now + 0.004);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

    clickOsc.connect(clickGain);
    clickGain.connect(ctx.destination);
    clickOsc.start(now);
    clickOsc.stop(now + 0.042);

    // 2. Subtle airy harmonic tone reflecting day (bright fifth) vs night (warm fourth)
    const chimeOsc = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chimeOsc.type = 'sine';
    const baseFreq = toNight ? 523.25 : 659.25; // C5 vs E5
    chimeOsc.frequency.setValueAtTime(baseFreq, now + 0.015);
    chimeOsc.frequency.exponentialRampToValueAtTime(toNight ? 392.0 : 783.99, now + 0.16);

    chimeGain.gain.setValueAtTime(0.0001, now + 0.015);
    chimeGain.gain.linearRampToValueAtTime(0.035, now + 0.035);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    chimeOsc.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chimeOsc.start(now + 0.015);
    chimeOsc.stop(now + 0.19);
  }

  public playPressDown(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.022);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.028);
  }

  public playSkyshotSupernova(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // 1. Soft mortar launch thump (0.00s)
    const thumpOsc = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thumpOsc.type = 'sine';
    thumpOsc.frequency.setValueAtTime(118, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(38, now + 0.14);
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(0.11, now + 0.01);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    thumpOsc.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.17);

    // 2. Airy ascending skyshot rocket whistle (0.02s -> 0.41s)
    const whistleOsc = ctx.createOscillator();
    const whistleGain = ctx.createGain();
    whistleOsc.type = 'sine';
    whistleOsc.frequency.setValueAtTime(540, now + 0.02);
    whistleOsc.frequency.exponentialRampToValueAtTime(1480, now + 0.39);
    whistleGain.gain.setValueAtTime(0.0001, now + 0.02);
    whistleGain.gain.linearRampToValueAtTime(0.022, now + 0.14);
    whistleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    whistleOsc.connect(whistleGain);
    whistleGain.connect(ctx.destination);
    whistleOsc.start(now + 0.02);
    whistleOsc.stop(now + 0.43);

    // 3. Aerial zenith skyshot burst boom + soft filtered concussion noise (0.43s)
    const burstAt = now + 0.43;
    const boomOsc = ctx.createOscillator();
    const boomGain = ctx.createGain();
    boomOsc.type = 'triangle';
    boomOsc.frequency.setValueAtTime(155, burstAt);
    boomOsc.frequency.exponentialRampToValueAtTime(30, burstAt + 0.34);
    boomGain.gain.setValueAtTime(0.0001, burstAt);
    boomGain.gain.linearRampToValueAtTime(0.14, burstAt + 0.014);
    boomGain.gain.exponentialRampToValueAtTime(0.0001, burstAt + 0.38);
    boomOsc.connect(boomGain);
    boomGain.connect(ctx.destination);
    boomOsc.start(burstAt);
    boomOsc.stop(burstAt + 0.4);

    // Filtered noise puff for authentic aerial shell expansion
    const noiseLen = Math.floor(ctx.sampleRate * 0.48);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.14));
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(920, burstAt);
    noiseFilter.frequency.exponentialRampToValueAtTime(280, burstAt + 0.44);
    noiseFilter.Q.value = 0.85;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, burstAt);
    noiseGain.gain.linearRampToValueAtTime(0.095, burstAt + 0.018);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, burstAt + 0.46);
    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noiseSrc.start(burstAt);

    // 4. Delicate staggered sparkling crossette crackle pops (0.72s -> 1.38s)
    for (let k = 0; k < 8; k++) {
      const popAt = now + 0.72 + k * 0.075 + ((k * 37) % 10) * 0.006;
      const popOsc = ctx.createOscillator();
      const popGain = ctx.createGain();
      popOsc.type = 'sine';
      popOsc.frequency.setValueAtTime(2200 + ((k * 731) % 2400), popAt);
      popOsc.frequency.exponentialRampToValueAtTime(880, popAt + 0.028);
      popGain.gain.setValueAtTime(0.0001, popAt);
      popGain.gain.linearRampToValueAtTime(0.016, popAt + 0.004);
      popGain.gain.exponentialRampToValueAtTime(0.0001, popAt + 0.032);
      popOsc.connect(popGain);
      popGain.connect(ctx.destination);
      popOsc.start(popAt);
      popOsc.stop(popAt + 0.035);
    }
  }

  public playKintsugiReforge(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // 1. Crisp porcelain strike + hairline crystalline fracture ping (0.00s)
    const strikeOsc = ctx.createOscillator();
    const strikeGain = ctx.createGain();
    strikeOsc.type = 'triangle';
    strikeOsc.frequency.setValueAtTime(1680, now);
    strikeOsc.frequency.exponentialRampToValueAtTime(520, now + 0.075);
    strikeGain.gain.setValueAtTime(0.0001, now);
    strikeGain.gain.linearRampToValueAtTime(0.085, now + 0.005);
    strikeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    strikeOsc.connect(strikeGain);
    strikeGain.connect(ctx.destination);
    strikeOsc.start(now);
    strikeOsc.stop(now + 0.095);

    // 2. Staggered porcelain seam crackle sparkles (0.04s -> 0.42s)
    for (let i = 0; i < 6; i++) {
      const t = now + 0.04 + i * 0.058;
      const crackOsc = ctx.createOscillator();
      const crackGain = ctx.createGain();
      crackOsc.type = 'sine';
      crackOsc.frequency.setValueAtTime(2400 + ((i * 593) % 1900), t);
      crackOsc.frequency.exponentialRampToValueAtTime(1120, t + 0.024);
      crackGain.gain.setValueAtTime(0.0001, t);
      crackGain.gain.linearRampToValueAtTime(0.022, t + 0.003);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);
      crackOsc.connect(crackGain);
      crackGain.connect(ctx.destination);
      crackOsc.start(t);
      crackOsc.stop(t + 0.032);
    }

    // 3. Resonant molten-gold harmonic fifth swell (0.28s -> 1.15s)
    const notes = [440, 659.25, 880];
    notes.forEach((freq, idx) => {
      const bellOsc = ctx.createOscillator();
      const bellGain = ctx.createGain();
      bellOsc.type = 'sine';
      const startAt = now + 0.24 + idx * 0.055;
      bellOsc.frequency.setValueAtTime(freq, startAt);
      bellOsc.frequency.exponentialRampToValueAtTime(freq * 1.012, startAt + 0.72);
      bellGain.gain.setValueAtTime(0.0001, startAt);
      bellGain.gain.linearRampToValueAtTime(0.028 - idx * 0.005, startAt + 0.06);
      bellGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.78);
      bellOsc.connect(bellGain);
      bellGain.connect(ctx.destination);
      bellOsc.start(startAt);
      bellOsc.stop(startAt + 0.8);
    });
  }

  public playThunderboltStrike(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // 1. Stepped-leader ionized ozone crackles (0.00s -> 0.22s)
    for (let i = 0; i < 5; i++) {
      const t = now + i * 0.042;
      const crackLen = Math.floor(ctx.sampleRate * 0.025);
      const buf = ctx.createBuffer(1, crackLen, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let s = 0; s < crackLen; s++) {
        data[s] = (Math.random() * 2 - 1) * Math.exp(-s / (crackLen * 0.26));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2800 + i * 520, t);
      hp.Q.setValueAtTime(1.8, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.035 + i * 0.008, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);
      src.connect(hp);
      hp.connect(g);
      g.connect(ctx.destination);
      src.start(t);
    }

    // 2. Main return-stroke lightning whip-crack + sub-bass pressure boom (0.22s)
    const strikeAt = now + 0.21;
    const snapLen = Math.floor(ctx.sampleRate * 0.14);
    const snapBuf = ctx.createBuffer(1, snapLen, ctx.sampleRate);
    const snapData = snapBuf.getChannelData(0);
    for (let s = 0; s < snapLen; s++) {
      snapData[s] = (Math.random() * 2 - 1) * Math.exp(-s / (snapLen * 0.2));
    }
    const snapSrc = ctx.createBufferSource();
    snapSrc.buffer = snapBuf;
    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = 'bandpass';
    snapFilter.frequency.setValueAtTime(1650, strikeAt);
    snapFilter.frequency.exponentialRampToValueAtTime(280, strikeAt + 0.13);
    snapFilter.Q.setValueAtTime(0.9, strikeAt);
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.16, strikeAt);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, strikeAt + 0.14);
    snapSrc.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(ctx.destination);
    snapSrc.start(strikeAt);

    // Deep atmospheric shockwave thump
    const boomOsc = ctx.createOscillator();
    const boomGain = ctx.createGain();
    boomOsc.type = 'sine';
    boomOsc.frequency.setValueAtTime(108, strikeAt);
    boomOsc.frequency.exponentialRampToValueAtTime(34, strikeAt + 0.36);
    boomGain.gain.setValueAtTime(0.0001, strikeAt);
    boomGain.gain.linearRampToValueAtTime(0.15, strikeAt + 0.014);
    boomGain.gain.exponentialRampToValueAtTime(0.0001, strikeAt + 0.42);
    boomOsc.connect(boomGain);
    boomGain.connect(ctx.destination);
    boomOsc.start(strikeAt);
    boomOsc.stop(strikeAt + 0.44);

    // 3. Rolling atmospheric canyon thunder decay (0.24s -> 1.65s)
    const rumbleLen = Math.floor(ctx.sampleRate * 1.45);
    const rumbleBuf = ctx.createBuffer(1, rumbleLen, ctx.sampleRate);
    const rumbleData = rumbleBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    for (let s = 0; s < rumbleLen; s++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.992 * b0 + white * 0.07;
      b1 = 0.96 * b1 + b0 * 0.12;
      const u = s / rumbleLen;
      // Realistic rolling re-strike & mountain echo swell
      const swell = 0.65 + 0.35 * Math.sin(u * Math.PI * 5.2) * (1 - u * 0.5);
      const env = Math.pow(1 - u, 1.55) * swell;
      rumbleData[s] = b1 * env * 2.8;
    }
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = rumbleBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, strikeAt);
    lp.frequency.exponentialRampToValueAtTime(95, strikeAt + 1.4);
    const rGain = ctx.createGain();
    rGain.gain.setValueAtTime(0.0001, strikeAt);
    rGain.gain.linearRampToValueAtTime(0.13, strikeAt + 0.045);
    rGain.gain.exponentialRampToValueAtTime(0.0001, strikeAt + 1.45);
    rumbleSrc.connect(lp);
    lp.connect(rGain);
    rGain.connect(ctx.destination);
    rumbleSrc.start(strikeAt);
  }

  public playSunflowerToNight(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // 1. Soft breezy flutter sweep as petals lift and scatter
    const windLen = Math.floor(ctx.sampleRate * 0.92);
    const windBuf = ctx.createBuffer(1, windLen, ctx.sampleRate);
    const windData = windBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < windLen; i++) {
      const w = Math.random() * 2 - 1;
      last = 0.92 * last + w * 0.08;
      const u = i / windLen;
      const env = Math.sin(u * Math.PI) * (0.68 + 0.32 * Math.sin(u * 26));
      windData[i] = last * env * 3.1;
    }
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = windBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now + 0.04);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.88);
    bp.Q.value = 1.25;
    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.0001, now);
    windGain.gain.linearRampToValueAtTime(0.095, now + 0.18);
    windGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.94);
    windSrc.connect(bp);
    bp.connect(windGain);
    windGain.connect(ctx.destination);
    windSrc.start(now);

    // 2. Descending nocturnal celesta / firefly chime cascade
    const notes = [880, 659.25, 523.25, 392.0];
    notes.forEach((freq, idx) => {
      const t = now + 0.28 + idx * 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.985, t + 0.65);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.024 - idx * 0.003, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.74);
    });
  }

  public playSunflowerToDay(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // 1. Swirling magnetic rewind whoosh swelling upward into daylight
    const whooshLen = Math.floor(ctx.sampleRate * 0.82);
    const whooshBuf = ctx.createBuffer(1, whooshLen, ctx.sampleRate);
    const whooshData = whooshBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < whooshLen; i++) {
      const w = Math.random() * 2 - 1;
      last = 0.9 * last + w * 0.1;
      const u = i / whooshLen;
      const env = Math.pow(u, 1.8) * Math.sin(u * Math.PI * 0.98);
      whooshData[i] = last * env * 2.9;
    }
    const whooshSrc = ctx.createBufferSource();
    whooshSrc.buffer = whooshBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(340, now);
    bp.frequency.exponentialRampToValueAtTime(1920, now + 0.72);
    bp.Q.value = 1.1;
    const whooshGain = ctx.createGain();
    whooshGain.gain.setValueAtTime(0.0001, now);
    whooshGain.gain.linearRampToValueAtTime(0.085, now + 0.56);
    whooshGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.84);
    whooshSrc.connect(bp);
    bp.connect(whooshGain);
    whooshGain.connect(ctx.destination);
    whooshSrc.start(now);

    // 2. Warm bright blooming harp chord (Fmaj9 shimmer)
    const chord = [523.25, 659.25, 783.99, 987.77, 1174.66];
    chord.forEach((freq, idx) => {
      const t = now + 0.44 + idx * 0.068;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.022 - idx * 0.002, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.82);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.84);
    });
  }

  public playCatBlink(toNight: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Soft plush eyelid puff (low-passed short noise burst)
    const len = Math.floor(ctx.sampleRate * 0.22);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = 0.88 * last + (Math.random() * 2 - 1) * 0.12;
      const u = i / len;
      data[i] = last * Math.sin(u * Math.PI) * 2.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(toNight ? 620 : 880, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.06, now);
    src.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);

    // Subtle iris pop chirp at eyelid flip
    const popAt = now + 0.26;
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(toNight ? 320 : 420, popAt);
    osc.frequency.exponentialRampToValueAtTime(toNight ? 185 : 640, popAt + 0.085);
    og.gain.setValueAtTime(0.0001, popAt);
    og.gain.linearRampToValueAtTime(0.045, popAt + 0.01);
    og.gain.exponentialRampToValueAtTime(0.0001, popAt + 0.095);
    osc.connect(og);
    og.connect(ctx.destination);
    osc.start(popAt);
    osc.stop(popAt + 0.1);
  }

  public playLotusToggle(toNight: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Water droplet plink
    const drop = ctx.createOscillator();
    const dg = ctx.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(toNight ? 540 : 620, now);
    drop.frequency.exponentialRampToValueAtTime(toNight ? 980 : 1240, now + 0.09);
    dg.gain.setValueAtTime(0.0001, now);
    dg.gain.linearRampToValueAtTime(0.05, now + 0.008);
    dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    drop.connect(dg);
    dg.connect(ctx.destination);
    drop.start(now);
    drop.stop(now + 0.17);

    // Pentatonic pond bell arpeggio
    const notes = toNight ? [523.25, 440, 392, 329.63] : [392, 493.88, 587.33, 783.99];
    notes.forEach((freq, i) => {
      const t = now + 0.12 + i * 0.095;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.022, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.68);
    });
  }

  public playDandelionBlast(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.95);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = 0.84 * last + (Math.random() * 2 - 1) * 0.16;
      const u = i / len;
      data[i] = last * Math.pow(1 - u, 1.35) * Math.sin(Math.min(1, u * 10) * Math.PI * 0.5) * 3.1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(340, now + 0.88);
    bp.Q.value = 0.85;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.92);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  public playDandelionUndo(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, i) => {
      const t = now + i * 0.055;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.02, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.48);
    });
  }

  public playMatchStrike(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // 1. Abrasive grit friction scratch across diamond striker strip (0..0.28s)
    const scratchLen = Math.floor(ctx.sampleRate * 0.28);
    const scratchBuf = ctx.createBuffer(1, scratchLen, ctx.sampleRate);
    const sData = scratchBuf.getChannelData(0);
    for (let i = 0; i < scratchLen; i++) {
      const u = i / scratchLen;
      const env = Math.sin(u * Math.PI) * (0.65 + 0.35 * Math.sin(u * 95));
      const grit = (Math.random() * 2 - 1) * (Math.random() > 0.35 ? 1 : 0.35);
      sData[i] = grit * env * 0.9;
    }
    const scratchSrc = ctx.createBufferSource();
    scratchSrc.buffer = scratchBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, now);
    bp.frequency.exponentialRampToValueAtTime(4200, now + 0.24);
    bp.Q.value = 1.65;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.11, now);
    scratchSrc.connect(bp);
    bp.connect(sg);
    sg.connect(ctx.destination);
    scratchSrc.start(now);

    // 2. Ignition flare whoosh (0.20s..0.72s)
    const flareAt = now + 0.19;
    const flareLen = Math.floor(ctx.sampleRate * 0.56);
    const flareBuf = ctx.createBuffer(1, flareLen, ctx.sampleRate);
    const fData = flareBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < flareLen; i++) {
      const u = i / flareLen;
      last = 0.86 * last + (Math.random() * 2 - 1) * 0.14;
      const env = Math.pow(u, 0.35) * Math.pow(1 - u, 1.8) * 3.8;
      fData[i] = last * env;
    }
    const flareSrc = ctx.createBufferSource();
    flareSrc.buffer = flareBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(520, flareAt);
    lp.frequency.exponentialRampToValueAtTime(220, flareAt + 0.52);
    lp.Q.value = 0.7;
    const fg = ctx.createGain();
    fg.gain.setValueAtTime(0.0001, flareAt);
    fg.gain.linearRampToValueAtTime(0.16, flareAt + 0.055);
    fg.gain.exponentialRampToValueAtTime(0.0001, flareAt + 0.55);
    flareSrc.connect(lp);
    lp.connect(fg);
    fg.connect(ctx.destination);
    flareSrc.start(flareAt);

    // 3. Soft spark pop crackles
    for (let k = 0; k < 5; k++) {
      const t = now + 0.18 + k * 0.055;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(1800 + k * 460, t);
      o.frequency.exponentialRampToValueAtTime(480, t + 0.018);
      g.gain.setValueAtTime(0.018, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.024);
    }
  }

  public playMatchExtinguish(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Soft breath blow-out puff
    const len = Math.floor(ctx.sampleRate * 0.36);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      last = 0.90 * last + (Math.random() * 2 - 1) * 0.10;
      const env = Math.sin(u * Math.PI) * Math.pow(1 - u, 0.9) * 3.0;
      data[i] = last * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(950, now);
    bp.frequency.exponentialRampToValueAtTime(280, now + 0.34);
    bp.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  public playSnowFreeze(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Crisp crystalline frost crackle burst
    const len = Math.floor(ctx.sampleRate * 0.42);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const u = i / len;
      const env = Math.pow(1 - u, 1.8) * Math.sin(Math.min(1, u * 16) * Math.PI * 0.5);
      data[i] = (Math.random() * 2 - 1) * env * 0.72;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3400, now);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.08, now);
    src.connect(hp);
    hp.connect(hg);
    hg.connect(ctx.destination);
    src.start(now);

    // Sparkling high crystal harmonic chimes
    const chimes = [1760, 2349.32, 2637.02, 3520, 4186.01];
    chimes.forEach((freq, i) => {
      const t = now + i * 0.048;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.018 - i * 0.002, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.58);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.62);
    });
  }

  public playSnowThaw(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Soft liquid ripple shimmer descending warmly
    const notes = [1046.5, 880, 783.99, 659.25];
    notes.forEach((freq, i) => {
      const t = now + i * 0.065;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(freq * 0.94, t + 0.45);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.022, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.52);
    });
  }
}

export const acousticEngine = new TactileAcousticEngine();


