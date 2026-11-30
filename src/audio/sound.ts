import { clamp } from '../world/noise';
import { SurfaceType, ZoneId } from '../world/terrain';

// Pentatonic / Lydian frequencies in D major / B minor for warm coastal piano cues
const PIANO_SCALE = [
  293.66, // D4
  329.63, // E4
  369.99, // F#4
  440.0,  // A4
  493.88, // B4
  554.37, // C#5
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0,  // A5
];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;
  private lastPianoCueTime = 0;

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.72;
    this.masterGain.connect(this.ctx.destination);

    // Create 4-second seamless pink-ish noise buffer for surf, wind, and footsteps
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 4;
    this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
      b6 = white * 0.115926;
    }

    this.startAmbientBeds();
    this.initialized = true;
  }

  private startAmbientBeds(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    // 1. Ocean surf loop (lowpass modulated by slow LFO swell)
    const surfSrc = this.ctx.createBufferSource();
    surfSrc.buffer = this.noiseBuffer;
    surfSrc.loop = true;

    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 340;
    surfFilter.Q.value = 0.7;

    const surfLfo = this.ctx.createOscillator();
    surfLfo.frequency.value = 0.13;
    const surfLfoGain = this.ctx.createGain();
    surfLfoGain.gain.value = 180;
    surfLfo.connect(surfLfoGain).connect(surfFilter.frequency);
    surfLfo.start();

    this.surfGain = this.ctx.createGain();
    this.surfGain.gain.value = 0.24;
    surfSrc.connect(surfFilter).connect(this.surfGain).connect(this.masterGain);
    surfSrc.start();

    // 2. Pine wind loop (bandpass breeze)
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 680;
    windFilter.Q.value = 1.4;

    const windLfo = this.ctx.createOscillator();
    windLfo.frequency.value = 0.09;
    const windLfoGain = this.ctx.createGain();
    windLfoGain.gain.value = 210;
    windLfo.connect(windLfoGain).connect(windFilter.frequency);
    windLfo.start();

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.12;
    windSrc.connect(windFilter).connect(this.windGain).connect(this.masterGain);
    windSrc.start();
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.72, this.ctx.currentTime, 0.08);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateAmbient(zone: ZoneId, elevationAboveTide: number): void {
    if (!this.ctx || !this.surfGain || !this.windGain) return;
    const now = this.ctx.currentTime;

    // Ocean surf louder near coast & low elevation; hushed inside the cozy Fox Den
    const coastFactor = clamp(1 - elevationAboveTide / 18, 0.2, 1.0);
    const denMuffle = zone === 'den' ? 0.32 : 1.0;
    const targetSurf = (zone === 'cove' || zone === 'arch' ? 0.32 : 0.2) * coastFactor * denMuffle;

    // Pine wind louder in canopy & high coastal bluffs; quiet inside the Fox Den
    const targetWind =
      zone === 'den' ? 0.045 : zone === 'canopy' ? 0.26 : zone === 'overlook' ? 0.3 : 0.11;

    this.surfGain.gain.setTargetAtTime(targetSurf, now, 0.6);
    this.windGain.gain.setTargetAtTime(targetWind, now, 0.6);
  }

  public playFootstep(surface: SurfaceType, sprinting: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.85 + Math.random() * 0.32;

    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    const vol = sprinting ? 0.18 : 0.11;

    if (surface === 'water') {
      filter.type = 'bandpass';
      filter.frequency.value = 1150 + Math.random() * 400;
      filter.Q.value = 1.2;
      gain.gain.setValueAtTime(vol * 1.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else if (surface === 'gravel' || surface === 'sand') {
      filter.type = 'highpass';
      filter.frequency.value = 900 + Math.random() * 450;
      gain.gain.setValueAtTime(vol * 0.95, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    } else if (surface === 'rock') {
      filter.type = 'bandpass';
      filter.frequency.value = 520 + Math.random() * 180;
      filter.Q.value = 2.2;
      gain.gain.setValueAtTime(vol * 1.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    } else {
      // Soft damp moss or grass
      filter.type = 'lowpass';
      filter.frequency.value = 420 + Math.random() * 160;
      gain.gain.setValueAtTime(vol * 0.85, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    }

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now, Math.random() * 2.5, 0.2);
  }

  public playJump(isPounce: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isPounce ? 240 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(isPounce ? 460 : 320, now + 0.12);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playYip(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const pitchJitter = 0.94 + Math.random() * 0.14;

    // Expressive harmonic fox yip (quick upward chirp + crisp formant decay)
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sine';

    osc1.frequency.setValueAtTime(520 * pitchJitter, now);
    osc1.frequency.exponentialRampToValueAtTime(1060 * pitchJitter, now + 0.055);
    osc1.frequency.exponentialRampToValueAtTime(740 * pitchJitter, now + 0.17);

    osc2.frequency.setValueAtTime(1040 * pitchJitter, now);
    osc2.frequency.exponentialRampToValueAtTime(1920 * pitchJitter, now + 0.05);
    osc2.frequency.exponentialRampToValueAtTime(1320 * pitchJitter, now + 0.16);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1250 * pitchJitter;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.22);
    osc2.stop(now + 0.22);
  }

  public playNpcFoxYip(isBaby: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const baseScale = isBaby ? 1.52 + Math.random() * 0.18 : 0.86 + Math.random() * 0.16;

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sine';

    osc1.frequency.setValueAtTime(520 * baseScale, now);
    osc1.frequency.exponentialRampToValueAtTime(1120 * baseScale, now + (isBaby ? 0.045 : 0.06));
    osc1.frequency.exponentialRampToValueAtTime(760 * baseScale, now + (isBaby ? 0.13 : 0.19));

    osc2.frequency.setValueAtTime(1040 * baseScale, now);
    osc2.frequency.exponentialRampToValueAtTime(1980 * baseScale, now + (isBaby ? 0.04 : 0.055));
    osc2.frequency.exponentialRampToValueAtTime(1340 * baseScale, now + (isBaby ? 0.12 : 0.18));

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1350 * baseScale;
    filter.Q.value = 1.5;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isBaby ? 0.16 : 0.18, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isBaby ? 0.16 : 0.22));

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.24);
    osc2.stop(now + 0.24);
  }

  public playLeafRustle(bigPounce: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const bursts = bigPounce ? 4 : 2;
    for (let i = 0; i < bursts; i++) {
      const start = now + i * 0.055;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = 1.2 + Math.random() * 0.45;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1800 + Math.random() * 900;
      filter.Q.value = 0.9;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(bigPounce ? 0.16 : 0.11, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);

      src.connect(filter).connect(gain).connect(this.masterGain);
      src.start(start, Math.random() * 2, 0.22);
    }
  }

  public playCoatShake(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      const start = now + i * 0.09;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = 1.0 + Math.random() * 0.3;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1400 + (i % 2) * 450;
      filter.Q.value = 1.1;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);

      src.connect(filter).connect(gain).connect(this.masterGain);
      src.start(start, Math.random() * 2, 0.14);
    }
  }

  public playDig(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const start = now + i * 0.115;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = 0.8 + Math.random() * 0.25;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 650 + Math.random() * 280;
      filter.Q.value = 1.0;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.15, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);

      src.connect(filter).connect(gain).connect(this.masterGain);
      src.start(start, Math.random() * 2, 0.14);
    }
  }

  public playTreasureSparkle(placedInDen: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = placedInDen ? [587.33, 739.99, 880.0, 1174.66] : [659.25, 880.0, 1108.73];
    notes.forEach((freq, i) => {
      this.playPianoNote(freq, now + i * 0.09, 0.09, 1.5);
    });
  }

  public playChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [880, 1318.5, 1760];
    notes.forEach((freq, i) => {
      this.playPianoNote(freq, now + i * 0.07, 0.075, 1.4);
    });
  }

  public playShrineAwaken(awakenedCount: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Warm ascending coastal piano arpeggio + bell shimmer
    const chords: number[][] = [
      [293.66, 369.99, 440.0, 587.33, 739.99], // D major 9 feel
      [246.94, 329.63, 440.0, 554.37, 659.25], // Bm11 feel
      [293.66, 440.0, 493.88, 587.33, 880.0],  // Warm open fifths
      [293.66, 369.99, 440.0, 554.37, 587.33, 739.99, 880.0], // Finale golden bloom
    ];
    const chord = chords[Math.min(awakenedCount - 1, chords.length - 1)] || chords[0];
    chord.forEach((freq, i) => {
      this.playPianoNote(freq, now + i * 0.16, 0.13, 2.8);
    });
  }

  public playDiscoveryCue(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPianoCueTime < 5.5) return;
    this.lastPianoCueTime = now;

    // Sparse 3-note warm solo piano motif
    const startIdx = Math.floor(Math.random() * 5);
    const motif = [
      PIANO_SCALE[startIdx],
      PIANO_SCALE[startIdx + 2],
      PIANO_SCALE[startIdx + 4],
    ];
    motif.forEach((freq, i) => {
      this.playPianoNote(freq, now + i * 0.34, 0.095, 2.4);
    });
  }

  private playPianoNote(freq: number, startTime: number, volume: number, duration: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    osc.type = 'sine';
    overtone.type = 'triangle';
    osc.frequency.value = freq;
    overtone.frequency.value = freq * 2;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 4.2, startTime);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.4, startTime + duration * 0.8);

    const overGain = this.ctx.createGain();
    overGain.gain.value = 0.22;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    osc.connect(filter);
    overtone.connect(overGain).connect(filter);
    filter.connect(env).connect(this.masterGain);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + duration + 0.05);
    overtone.stop(startTime + duration + 0.05);
  }
}
