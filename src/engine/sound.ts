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
}

export const acousticEngine = new TactileAcousticEngine();

