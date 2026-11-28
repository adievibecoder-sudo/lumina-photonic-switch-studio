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
}

export const acousticEngine = new TactileAcousticEngine();
