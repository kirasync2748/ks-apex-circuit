export class RaceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Engine Synthesis
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOscPrimary: OscillatorNode | null = null;
  private engineOscSub: OscillatorNode | null = null;
  private engineGearWhine: OscillatorNode | null = null;
  private gearWhineGain: GainNode | null = null;
  private distortionNode: WaveShaperNode | null = null;

  // Effects
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private boostGain: GainNode | null = null;
  private turboWhineOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  // Stadium Gallery Crowd Cheering
  private crowdGain: GainNode | null = null;

  // Curb Rumble
  private curbRumbleOsc: OscillatorNode | null = null;
  private curbGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private started = false;
  private prevWasBoosting = false;
  private prevThrottle = 0;
  private prevRpm = 1100;
  private lastPopTime = 0;
  private wasInGallery = false;

  unlock() {
    if (this.started) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.48;
      this.masterGain.connect(this.ctx.destination);

      // Create distortion curve for aggressive engine grit
      this.distortionNode = this.ctx.createWaveShaper();
      this.distortionNode.curve = this.makeDistortionCurve(18);
      this.distortionNode.oversample = '2x';

      // Engine harmonic filter
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 340;
      this.engineFilter.Q.value = 2.8;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      // Primary combustion oscillator (sawtooth)
      this.engineOscPrimary = this.ctx.createOscillator();
      this.engineOscPrimary.type = 'sawtooth';
      this.engineOscPrimary.frequency.value = 65;

      // Sub-harmonic displacement rumble (one octave lower square)
      this.engineOscSub = this.ctx.createOscillator();
      this.engineOscSub.type = 'triangle';
      this.engineOscSub.frequency.value = 32.5;

      // Straight-cut racing gear whine
      this.engineGearWhine = this.ctx.createOscillator();
      this.engineGearWhine.type = 'sine';
      this.engineGearWhine.frequency.value = 320;
      this.gearWhineGain = this.ctx.createGain();
      this.gearWhineGain.gain.value = 0;

      this.engineOscPrimary.connect(this.distortionNode);
      this.engineOscSub.connect(this.distortionNode);
      this.distortionNode.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineGearWhine.connect(this.gearWhineGain);
      this.gearWhineGain.connect(this.masterGain);

      this.engineOscPrimary.start();
      this.engineOscSub.start();
      this.engineGearWhine.start();

      // Shared Noise Buffer (for tire screech, turbo spool, blowoff, and stadium crowd murmur)
      const bufferSize = this.ctx.sampleRate * 2.0;
      this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Tire screech source & resonant filter
      const screechSrc = this.ctx.createBufferSource();
      screechSrc.buffer = this.noiseBuffer;
      screechSrc.loop = true;
      this.screechFilter = this.ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1480;
      this.screechFilter.Q.value = 3.6;
      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSrc.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      screechSrc.start();

      // Nitro & Turbo spool roar
      const boostSrc = this.ctx.createBufferSource();
      boostSrc.buffer = this.noiseBuffer;
      boostSrc.loop = true;
      const boostFilter = this.ctx.createBiquadFilter();
      boostFilter.type = 'highpass';
      boostFilter.frequency.value = 1100;
      this.boostGain = this.ctx.createGain();
      this.boostGain.gain.value = 0;
      boostSrc.connect(boostFilter);
      boostFilter.connect(this.boostGain);
      this.boostGain.connect(this.masterGain);
      boostSrc.start();

      // High-pitched turbo whistle
      this.turboWhineOsc = this.ctx.createOscillator();
      this.turboWhineOsc.type = 'sine';
      this.turboWhineOsc.frequency.value = 2400;
      this.turboGain = this.ctx.createGain();
      this.turboGain.gain.value = 0;
      this.turboWhineOsc.connect(this.turboGain);
      this.turboGain.connect(this.masterGain);
      this.turboWhineOsc.start();

      // Stadium Gallery Crowd Cheering (silent unless car is on gallery side)
      const crowdSrc = this.ctx.createBufferSource();
      crowdSrc.buffer = this.noiseBuffer;
      crowdSrc.loop = true;
      const crowdFilter = this.ctx.createBiquadFilter();
      crowdFilter.type = 'bandpass';
      crowdFilter.frequency.value = 820;
      crowdFilter.Q.value = 1.6;
      this.crowdGain = this.ctx.createGain();
      this.crowdGain.gain.value = 0;
      crowdSrc.connect(crowdFilter);
      crowdFilter.connect(this.crowdGain);
      this.crowdGain.connect(this.masterGain);
      crowdSrc.start();

      // Curb rumble oscillator
      this.curbRumbleOsc = this.ctx.createOscillator();
      this.curbRumbleOsc.type = 'triangle';
      this.curbRumbleOsc.frequency.value = 48;
      this.curbGain = this.ctx.createGain();
      this.curbGain.gain.value = 0;
      this.curbRumbleOsc.connect(this.curbGain);
      this.curbGain.connect(this.masterGain);
      this.curbRumbleOsc.start();

      this.started = true;
    } catch {
      // Ignore if audio context cannot be started
    }
  }

  private makeDistortionCurve(amount = 20): Float32Array<ArrayBuffer> {
    const k = amount;
    const n = 44100;
    const curve = new Float32Array(n);
    const deg = Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.48, this.ctx.currentTime, 0.03);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  silenceLoops() {
    if (!this.ctx || !this.started) return;
    const t = this.ctx.currentTime;
    this.engineGain?.gain.setTargetAtTime(0, t, 0.04);
    this.gearWhineGain?.gain.setTargetAtTime(0, t, 0.04);
    this.screechGain?.gain.setTargetAtTime(0, t, 0.04);
    this.boostGain?.gain.setTargetAtTime(0, t, 0.04);
    this.turboGain?.gain.setTargetAtTime(0, t, 0.04);
    this.curbGain?.gain.setTargetAtTime(0, t, 0.04);
    this.crowdGain?.gain.setTargetAtTime(0, t, 0.04);
  }

  updateVehicleAudio(
    rpm: number,
    speed: number,
    driftSlip: number,
    isBoosting: boolean,
    onCurb: boolean,
    nearGrandstandDist: number = 999,
    throttleInput = 1.0,
    isCelebrating = false
  ) {
    if (!this.ctx || !this.started || this.muted) return;
    const t = this.ctx.currentTime;
    const absSpeed = Math.abs(speed);

    // Multi-cylinder engine pitch & filter tracking
    const baseFreq = 48 + (rpm / 8500) * 155;
    this.engineOscPrimary?.frequency.setTargetAtTime(baseFreq, t, 0.04);
    this.engineOscSub?.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.04);
    this.engineFilter?.frequency.setTargetAtTime(260 + (rpm / 8500) * 1850, t, 0.05);

    const baseEngineVol =
      0.08 + Math.min(1, absSpeed / 52) * 0.16 + (throttleInput > 0.1 ? 0.04 : 0);
    this.engineGain?.gain.setTargetAtTime(baseEngineVol, t, 0.05);

    // Racing transmission gear whine
    const whineFreq = 280 + absSpeed * 18;
    this.engineGearWhine?.frequency.setTargetAtTime(whineFreq, t, 0.05);
    const whineVol = Math.min(0.045, (absSpeed / 60) * 0.045);
    this.gearWhineGain?.gain.setTargetAtTime(whineVol, t, 0.05);

    // Tire screech with dynamic slip frequency shift
    const screechVol = driftSlip > 0.16 && absSpeed > 9 ? Math.min(0.24, driftSlip * 0.22) : 0;
    this.screechGain?.gain.setTargetAtTime(screechVol, t, 0.04);
    if (this.screechFilter) {
      this.screechFilter.frequency.setTargetAtTime(1250 + driftSlip * 600, t, 0.04);
    }

    // Nitro / Boost rush
    this.boostGain?.gain.setTargetAtTime(isBoosting ? 0.16 : 0, t, 0.04);

    // Turbo spool whistle
    const turboVol = isBoosting ? 0.08 : throttleInput > 0.6 && absSpeed > 15 ? 0.035 : 0;
    this.turboGain?.gain.setTargetAtTime(turboVol, t, 0.05);
    if (this.turboWhineOsc) {
      this.turboWhineOsc.frequency.setTargetAtTime(2200 + (rpm / 8500) * 1800, t, 0.06);
    }

    // Turbo Blow-Off Valve (BOV) release when lifting after boost
    if (this.prevWasBoosting && !isBoosting) {
      this.playTurboBlowoff();
    }
    this.prevWasBoosting = isBoosting;

    // Exhaust crackle/pop on high RPM overrun
    const now = performance.now();
    if (
      this.prevRpm > 5600 &&
      throttleInput < 0.15 &&
      this.prevThrottle > 0.6 &&
      now - this.lastPopTime > 320
    ) {
      this.playExhaustPop();
      this.lastPopTime = now;
    }
    this.prevThrottle = throttleInput;
    this.prevRpm = rpm;

    // Curb rumble
    if (onCurb && absSpeed > 8) {
      this.curbGain?.gain.setTargetAtTime(0.08, t, 0.03);
      this.curbRumbleOsc?.frequency.setTargetAtTime(38 + (absSpeed / 50) * 30, t, 0.03);
    } else {
      this.curbGain?.gain.setTargetAtTime(0, t, 0.04);
    }

    // Gallery-Side-Only Crowd Cheering & Shouting (completely silent elsewhere)
    const inGalleryZone = nearGrandstandDist < 36 || isCelebrating;
    if (inGalleryZone) {
      const prox = isCelebrating ? 1 : 1 - Math.min(1, nearGrandstandDist / 36);
      const crowdVol = 0.08 + prox * 0.24;
      this.crowdGain?.gain.setTargetAtTime(crowdVol, t, 0.08);
      if (!this.wasInGallery && nearGrandstandDist < 34) {
        this.playCrowdCheerBurst(false);
      }
    } else {
      this.crowdGain?.gain.setTargetAtTime(0, t, 0.1);
    }
    this.wasInGallery = inGalleryZone;
  }

  playTurboBlowoff() {
    if (!this.ctx || !this.masterGain || this.muted || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3200, t);
    filter.frequency.exponentialRampToValueAtTime(1100, t + 0.28);
    filter.Q.value = 4.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.34);
  }

  playExhaustPop() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    // Rapid dual crackle
    const count = 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) {
      const popTime = t + i * 0.06;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(180 + Math.random() * 120, popTime);
      osc.frequency.exponentialRampToValueAtTime(45, popTime + 0.07);
      gain.gain.setValueAtTime(0.16, popTime);
      gain.gain.exponentialRampToValueAtTime(0.001, popTime + 0.08);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(popTime);
      osc.stop(popTime + 0.09);
    }
  }

  playGearShiftClick() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(80, t + 0.05);
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  playTone(freq: number, duration: number, type: OscillatorType = 'sine', gainVal = 0.18) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration);
  }

  playCountdownBeep(isGo: boolean) {
    this.playTone(isGo ? 880 : 440, isGo ? 0.38 : 0.18, 'triangle', isGo ? 0.26 : 0.16);
  }

  playLapChime() {
    this.playTone(587.33, 0.14, 'triangle', 0.18);
    setTimeout(() => this.playTone(880, 0.28, 'triangle', 0.22), 110);
  }

  playCrowdCheerBurst(stayLoud = false) {
    if (!this.ctx || !this.crowdGain || this.muted) return;
    const t = this.ctx.currentTime;
    this.crowdGain.gain.cancelScheduledValues(t);
    this.crowdGain.gain.setValueAtTime(0.32, t);
    if (!stayLoud) {
      this.crowdGain.gain.exponentialRampToValueAtTime(0.06, t + 1.4);
    }
  }

  playVictoryFanfare(isWin: boolean) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const notes = isWin
      ? [523.25, 659.25, 783.99, 1046.5] // C5 E5 G5 C6 celebratory fanfare
      : [440, 554.37, 659.25, 880]; // A major podium chord
    notes.forEach((freq, idx) => {
      const delayMs = idx * 110;
      const dur = idx === notes.length - 1 ? 0.65 : 0.22;
      setTimeout(() => {
        this.playTone(freq, dur, 'triangle', 0.22);
      }, delayMs);
    });
    this.playCrowdCheerBurst(true);
  }

  playImpact(intensity = 1) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(32, t + 0.15);
    g.gain.setValueAtTime(Math.min(0.3, 0.14 * intensity), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  dispose() {
    this.silenceLoops();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
