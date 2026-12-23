import { buildCSR } from '../math/manifolds';
import type { EigenSpectrum, ManifoldMesh, SynthParams } from '../math/types';
import { buildStereoPickups } from '../math/verletSolver';
import { WORKLET_PROCESSOR_CODE } from './workletCode';

export type DisplacementListener = (u: Float32Array) => void;
export type MidiStatusListener = (status: { supported: boolean; connected: boolean; deviceName: string }) => void;
export type MidiCCListener = (kind: 'slide' | 'pressure' | 'pitchBend', value: number) => void;
export type MidiNoteListener = (midi: number, velocity: number, on: boolean) => void;
export type EngineMode = 'worklet' | 'modal-fallback' | 'off';

interface ActiveFallbackNote {
  stop: (releaseSec?: number) => void;
}

interface FallbackWaveImpulse {
  modeIndices: number[];
  amps: number[];
  freqs: number[];
  decays: number[];
  startTime: number;
}

function toBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBuf = new Float32Array(256);
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private workletNode: AudioWorkletNode | null = null;

  private workletLoading: Promise<void> | null = null;
  private usingWorklet = false;
  private midiInitialized = false;
  private unlockListenersBound = false;

  private pendingManifold: { mesh: ManifoldMesh; spectrum: EigenSpectrum } | null = null;
  private currentParams: SynthParams = {
    basePitchHz: 124,
    hardness: 0.56,
    damping: 0.22,
    nonlinearity: 0.24,
    reverb: 0.42,
    pickupSpread: 0.88,
    volume: 0.82,
    curvature: -3.2,
    warp: 0,
  };

  private displacementCb: DisplacementListener | null = null;
  private midiStatusCb: MidiStatusListener | null = null;
  private midiCCCb: MidiCCListener | null = null;
  private midiNoteCb: MidiNoteListener | null = null;

  private fallbackNotes: Map<number, ActiveFallbackNote> = new Map();
  private fallbackBow: { stop: () => void; setFreqs: (baseHz: number) => void } | null = null;
  private fallbackImpulses: FallbackWaveImpulse[] = [];
  private fallbackAnimRaf = 0;
  private fallbackU = new Float32Array(0);

  constructor() {
    this.bindGlobalUnlock();
  }

  private bindGlobalUnlock(): void {
    if (this.unlockListenersBound || typeof window === 'undefined') return;
    this.unlockListenersBound = true;
    const unlock = () => {
      this.unlockSync();
      if (this.ctx && this.ctx.state === 'running') {
        window.removeEventListener('touchstart', unlock, true);
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      }
    };
    window.addEventListener('touchstart', unlock, { capture: true, passive: true });
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
  }

  onDisplacementFrame(cb: DisplacementListener): void {
    this.displacementCb = cb;
  }

  onMidiStatus(cb: MidiStatusListener): void {
    this.midiStatusCb = cb;
  }

  onMidiCC(cb: MidiCCListener): void {
    this.midiCCCb = cb;
  }

  onMidiNote(cb: MidiNoteListener): void {
    this.midiNoteCb = cb;
  }

  isRunning(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  getEngineMode(): EngineMode {
    if (!this.isRunning()) return 'off';
    return this.usingWorklet ? 'worklet' : 'modal-fallback';
  }

  getOutputLevel(): number {
    if (!this.analyser || !this.isRunning()) return 0;
    this.analyser.getFloatTimeDomainData(this.analyserBuf);
    let sumSq = 0;
    for (let i = 0; i < this.analyserBuf.length; i++) {
      const s = this.analyserBuf[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / this.analyserBuf.length);
    return Math.min(1, rms * 3.8);
  }

  /**
   * Synchronously unlocks Web Audio inside a user gesture (critical for iOS/mobile Safari).
   * Must be called BEFORE any await!
   */
  unlockSync(): AudioContext | null {
    // Request iOS 17+ playback session so audio can play even with the mute switch on
    try {
      const nav = navigator as unknown as { audioSession?: { type: string } };
      if (nav.audioSession) {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // ignore if unsupported
    }

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.setupMasterBus(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    // Play a 1-sample silent buffer synchronously to unlock iOS hardware audio output
    try {
      const silent = this.ctx.createBuffer(1, 1, Math.min(22050, this.ctx.sampleRate));
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }

    return this.ctx;
  }

  private setupMasterBus(ctx: AudioContext): void {
    const masterGain = ctx.createGain();
    masterGain.gain.value = Math.max(0.05, this.currentParams.volume);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;

    masterGain.connect(compressor);
    compressor.connect(analyser);
    analyser.connect(ctx.destination);

    // Fallback native modal bus with procedural stereo convolver reverb
    const dryBus = ctx.createGain();
    dryBus.gain.value = 1.0 - this.currentParams.reverb * 0.28;
    dryBus.connect(masterGain);

    const wetBus = ctx.createGain();
    wetBus.gain.value = this.currentParams.reverb * 0.65;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.createImpulseResponse(ctx, 2.1, 2.8);
    wetBus.connect(convolver);
    convolver.connect(masterGain);

    this.masterGain = masterGain;
    this.analyser = analyser;
    this.dryBus = dryBus;
    this.wetBus = wetBus;
  }

  private createImpulseResponse(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay) * Math.min(1, i / 120);
        const white = (Math.random() * 2 - 1) * env;
        lp = lp * 0.42 + white * 0.58;
        data[i] = lp * 0.55;
      }
    }
    return buf;
  }

  private async loadWorkletOnce(): Promise<void> {
    if (!this.ctx || !this.masterGain || this.usingWorklet) return;
    if (!this.ctx.audioWorklet) return;

    const tryAdd = async (url: string): Promise<boolean> => {
      if (!this.ctx) return false;
      try {
        await this.ctx.audioWorklet.addModule(url);
        return true;
      } catch {
        return false;
      }
    };

    let loaded = false;
    try {
      const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      loaded = await tryAdd(blobUrl);
      URL.revokeObjectURL(blobUrl);
    } catch {
      loaded = false;
    }

    if (!loaded) {
      const dataUrl = `data:text/javascript;base64,${toBase64(WORKLET_PROCESSOR_CODE)}`;
      loaded = await tryAdd(dataUrl);
    }

    if (!loaded || !this.ctx || !this.masterGain) {
      this.usingWorklet = false;
      return;
    }

    try {
      const node = new AudioWorkletNode(this.ctx, 'manifold-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      node.port.onmessage = (ev) => {
        if (ev.data?.type === 'displacement' && this.displacementCb) {
          this.displacementCb(ev.data.u);
        }
      };
      node.connect(this.masterGain);
      this.workletNode = node;
      this.usingWorklet = true;

      // Sync latest params and manifold into worklet
      node.port.postMessage({ type: 'params', params: this.currentParams });
      if (this.pendingManifold) {
        this.sendManifold(this.pendingManifold.mesh, this.pendingManifold.spectrum);
      }
      // Stop fallback visual loop once worklet drives displacement directly
      if (this.fallbackAnimRaf) {
        cancelAnimationFrame(this.fallbackAnimRaf);
        this.fallbackAnimRaf = 0;
      }
    } catch (err) {
      console.warn('AudioWorkletNode creation failed, using native modal engine:', err);
      this.usingWorklet = false;
    }
  }

  async ensureRunning(): Promise<boolean> {
    const ctx = this.unlockSync();
    if (!ctx) return false;

    if (!this.midiInitialized) {
      this.midiInitialized = true;
      this.initMidi();
    }

    if (!this.usingWorklet && !this.workletLoading) {
      this.workletLoading = this.loadWorkletOnce().finally(() => {
        this.workletLoading = null;
      });
    }

    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
    } catch {
      // keep running state check below
    }

    return ctx.state === 'running';
  }

  async suspend(): Promise<void> {
    this.setBow(false);
    if (this.ctx && this.ctx.state === 'running') {
      await this.ctx.suspend();
    }
  }

  private sendManifold(mesh: ManifoldMesh, spectrum: EigenSpectrum): void {
    if (!this.workletNode) return;
    const csr = buildCSR(mesh);
    const pickups = buildStereoPickups(mesh);
    const modeRatios = spectrum.modes.slice(0, 20).map((m) => m.ratio);

    this.workletNode.port.postMessage({
      type: 'loadManifold',
      vertexCount: mesh.vertexCount,
      rowPtr: csr.rowPtr,
      colIdx: csr.colIdx,
      weights: csr.weights,
      invAreas: csr.invAreas,
      fixed: csr.fixed,
      positions: mesh.positions,
      lambda1: spectrum.fundamentalEigenvalue,
      lambdaBound: csr.lambdaBound,
      pickupIdxL: pickups.indicesL,
      pickupWtL: pickups.weightsL,
      pickupIdxR: pickups.indicesR,
      pickupWtR: pickups.weightsR,
      hasDcMode: mesh.hasDcMode,
      modeRatios,
    });
  }

  loadManifold(mesh: ManifoldMesh, spectrum: EigenSpectrum): void {
    this.pendingManifold = { mesh, spectrum };
    this.fallbackImpulses = [];
    if (this.fallbackU.length !== mesh.vertexCount) {
      this.fallbackU = new Float32Array(mesh.vertexCount);
    } else {
      this.fallbackU.fill(0);
    }
    if (this.workletNode && this.usingWorklet) {
      this.sendManifold(mesh, spectrum);
    }
  }

  updateParams(params: Partial<SynthParams>): void {
    this.currentParams = { ...this.currentParams, ...params };
    if (this.masterGain && this.ctx && params.volume !== undefined) {
      this.masterGain.gain.setTargetAtTime(Math.max(0.0, params.volume), this.ctx.currentTime, 0.015);
    }
    if (this.dryBus && this.wetBus && this.ctx && params.reverb !== undefined) {
      this.dryBus.gain.setTargetAtTime(1.0 - params.reverb * 0.28, this.ctx.currentTime, 0.02);
      this.wetBus.gain.setTargetAtTime(params.reverb * 0.65, this.ctx.currentTime, 0.02);
    }
    if (this.fallbackBow && params.basePitchHz !== undefined) {
      this.fallbackBow.setFreqs(params.basePitchHz);
    }
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'params', params });
    }
  }

  strike(vertexIdx: number, velocity = 0.85, hardness?: number): void {
    const hard = hardness !== undefined ? hardness : this.currentParams.hardness;
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'strike', vertexIdx, velocity, hardness: hard });
      return;
    }
    // Immediate native Web Audio modal fallback so first tap / mobile always sounds lush!
    this.triggerFallbackStrike(vertexIdx, velocity, hard);
  }

  exciteMode(shape: Float32Array, amplitude = 0.8, modeIndex = 0): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'exciteMode', shape, amplitude });
      return;
    }
    if (!this.ctx || !this.dryBus || !this.wetBus || !this.pendingManifold) return;
    const mode = this.pendingManifold.spectrum.modes[modeIndex];
    const ratio = mode ? mode.ratio : 1;
    const freq = Math.min(this.ctx.sampleRate * 0.42, this.currentParams.basePitchHz * ratio);
    const dur = 1.6 + (1 - this.currentParams.damping) * 2.4;
    this.playNativePartial(freq, amplitude * 0.32, dur, 0, 'sine');
    if (mode) {
      this.pushFallbackWave([modeIndex], [amplitude * 0.9], [freq], [2.2 / dur]);
    }
  }

  setBow(active: boolean, vertexIdx = 0, pressure = 0.55, velocity = 0.85): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'bow', active, vertexIdx, pressure, velocity });
      return;
    }
    if (!active) {
      this.fallbackBow?.stop();
      this.fallbackBow = null;
      return;
    }
    if (!this.ctx || !this.dryBus || !this.wetBus || !this.pendingManifold) return;
    if (this.fallbackBow) {
      this.fallbackBow.setFreqs(this.currentParams.basePitchHz);
      return;
    }
    const ctx = this.ctx;
    const modes = this.pendingManifold.spectrum.modes.slice(0, 6);
    const oscs: OscillatorNode[] = [];
    const env = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600 + this.currentParams.hardness * 2600;
    env.gain.setValueAtTime(0.001, ctx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.18 * pressure * velocity, ctx.currentTime + 0.14);
    env.connect(filter);
    filter.connect(this.dryBus);
    filter.connect(this.wetBus);

    for (let i = 0; i < modes.length; i++) {
      const m = modes[i];
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      const f = Math.min(ctx.sampleRate * 0.42, this.currentParams.basePitchHz * m.ratio);
      osc.frequency.value = f;
      const g = ctx.createGain();
      const shapeAmp = Math.max(0.25, Math.abs(m.shape[vertexIdx] ?? 0.5));
      g.gain.value = (shapeAmp / (i + 1.2)) * 0.32;
      osc.connect(g).connect(env);
      osc.start();
      oscs.push(osc);
    }

    this.fallbackBow = {
      setFreqs: (baseHz: number) => {
        for (let i = 0; i < oscs.length; i++) {
          oscs[i].frequency.setTargetAtTime(
            Math.min(ctx.sampleRate * 0.42, baseHz * modes[i].ratio),
            ctx.currentTime,
            0.03
          );
        }
      },
      stop: () => {
        const now = ctx.currentTime;
        env.gain.cancelScheduledValues(now);
        env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
        setTimeout(() => {
          for (const osc of oscs) {
            try { osc.stop(); } catch { /* ignore */ }
          }
          env.disconnect();
        }, 280);
      },
    };
  }

  setDamp(active: boolean, vertexIdx = 0, strength = 0.9): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'damp', active, vertexIdx, strength });
    }
  }

  noteOn(midi: number, velocity = 0.8, strikePos = 0.35): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'noteOn', midi, velocity, strikePos });
      return;
    }
    this.triggerFallbackNote(midi, velocity, strikePos);
  }

  noteOff(midi: number): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'noteOff', midi });
      return;
    }
    const entry = this.fallbackNotes.get(midi);
    if (entry) {
      entry.stop(0.28);
      this.fallbackNotes.delete(midi);
    }
  }

  private playNativePartial(
    freq: number,
    peakGain: number,
    durSec: number,
    pan: number,
    type: OscillatorType = 'sine'
  ): void {
    if (!this.ctx || !this.dryBus || !this.wetBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq * (1 + this.currentParams.nonlinearity * 0.015), now);
    if (this.currentParams.nonlinearity > 0.05) {
      osc.frequency.exponentialRampToValueAtTime(freq, now + 0.14);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durSec);

    if (this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
      osc.connect(gain).connect(panner);
      panner.connect(this.dryBus);
      panner.connect(this.wetBus);
    } else {
      osc.connect(gain);
      gain.connect(this.dryBus);
      gain.connect(this.wetBus);
    }

    osc.start(now);
    osc.stop(now + durSec + 0.03);
  }

  private triggerFallbackStrike(vertexIdx: number, velocity: number, hardness: number): void {
    if (!this.ctx || !this.dryBus || !this.wetBus || !this.pendingManifold) return;
    const modes = this.pendingManifold.spectrum.modes.slice(0, 14);
    const baseHz = this.currentParams.basePitchHz;
    const baseDur = 0.75 + (1 - this.currentParams.damping) * 2.6;
    const nyquist = this.ctx.sampleRate * 0.42;

    const animIndices: number[] = [];
    const animAmps: number[] = [];
    const animFreqs: number[] = [];
    const animDecays: number[] = [];

    for (let i = 0; i < modes.length; i++) {
      const m = modes[i];
      const f = baseHz * m.ratio;
      if (f >= nyquist || f < 20) continue;
      const spatial = Math.max(0.14, Math.abs(m.shape[vertexIdx] ?? 0.5));
      const brightness = Math.pow(i + 1, -(1.25 - hardness * 0.72));
      const amp = velocity * spatial * brightness * 0.24;
      const dur = baseDur / (1 + 0.34 * m.ratio);
      const pan = (i % 2 === 0 ? -1 : 1) * this.currentParams.pickupSpread * Math.min(0.65, 0.18 + i * 0.06);
      this.playNativePartial(f, amp, dur, pan, 'sine');

      if (i < 6) {
        animIndices.push(i);
        animAmps.push(amp * 3.1);
        animFreqs.push(Math.min(18, 4.5 + i * 1.9));
        animDecays.push(2.8 / Math.max(0.35, dur));
      }
    }

    // Subtle percussive mallet transient for tactile feel on phone speakers
    const bufLen = Math.floor(this.ctx.sampleRate * 0.018);
    const noise = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufLen, 2.2);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 500 + hardness * 2400;
    bp.Q.value = 1.6;
    const ng = this.ctx.createGain();
    ng.gain.value = velocity * (0.06 + hardness * 0.14);
    src.connect(bp).connect(ng).connect(this.dryBus);
    src.start();

    this.pushFallbackWave(animIndices, animAmps, animFreqs, animDecays);
  }

  private triggerFallbackNote(midi: number, velocity: number, strikePos: number): void {
    if (!this.ctx || !this.dryBus || !this.wetBus || !this.pendingManifold) return;
    const existing = this.fallbackNotes.get(midi);
    if (existing) existing.stop(0.08);

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const baseHz = 440 * Math.pow(2, (midi - 69) / 12);
    const modes = this.pendingManifold.spectrum.modes.slice(0, 12);
    const baseDur = 0.9 + (1 - this.currentParams.damping) * 2.8;
    const nyquist = ctx.sampleRate * 0.42;
    const pan = Math.max(-0.75, Math.min(0.75, (midi - 57) / 14));

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(1.0, now);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      voiceGain.connect(p);
      p.connect(this.dryBus);
      p.connect(this.wetBus);
    } else {
      voiceGain.connect(this.dryBus);
      voiceGain.connect(this.wetBus);
    }

    const oscs: OscillatorNode[] = [];
    for (let i = 0; i < modes.length; i++) {
      const m = modes[i];
      const f = baseHz * m.ratio;
      if (f >= nyquist || f < 20) continue;
      const spatial = Math.abs(Math.sin((i + 1) * Math.PI * (0.12 + strikePos * 0.72)));
      const rolloff = Math.pow(i + 1, -(1.32 - this.currentParams.hardness * 0.75));
      const amp = velocity * (0.28 + 0.72 * spatial) * rolloff * 0.2;
      const dur = baseDur / (1 + 0.36 * m.ratio);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(0.0001, now);
      mg.gain.linearRampToValueAtTime(Math.max(0.0002, amp), now + 0.006);
      mg.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(mg).connect(voiceGain);
      osc.start(now);
      osc.stop(now + dur + 0.05);
      oscs.push(osc);
    }

    this.fallbackNotes.set(midi, {
      stop: (releaseSec = 0.25) => {
        const t = ctx.currentTime;
        voiceGain.gain.cancelScheduledValues(t);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), t);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + releaseSec);
        setTimeout(() => {
          for (const o of oscs) {
            try { o.stop(); } catch { /* ignore */ }
          }
          voiceGain.disconnect();
        }, releaseSec * 1000 + 40);
      },
    });
  }

  private pushFallbackWave(modeIndices: number[], amps: number[], freqs: number[], decays: number[]): void {
    this.fallbackImpulses.push({
      modeIndices,
      amps,
      freqs,
      decays,
      startTime: performance.now() / 1000,
    });
    if (this.fallbackImpulses.length > 6) this.fallbackImpulses.shift();
    if (!this.fallbackAnimRaf && !this.usingWorklet) {
      const tick = () => {
        if (this.usingWorklet || !this.pendingManifold || !this.displacementCb) {
          this.fallbackAnimRaf = 0;
          return;
        }
        const now = performance.now() / 1000;
        const mesh = this.pendingManifold.mesh;
        const modes = this.pendingManifold.spectrum.modes;
        if (this.fallbackU.length !== mesh.vertexCount) {
          this.fallbackU = new Float32Array(mesh.vertexCount);
        } else {
          this.fallbackU.fill(0);
        }
        for (let k = this.fallbackImpulses.length - 1; k >= 0; k--) {
          const imp = this.fallbackImpulses[k];
          const dt = now - imp.startTime;
          if (dt > 2.6) {
            this.fallbackImpulses.splice(k, 1);
            continue;
          }
          for (let j = 0; j < imp.modeIndices.length; j++) {
            const mode = modes[imp.modeIndices[j]];
            if (!mode) continue;
            const env = imp.amps[j] * Math.exp(-imp.decays[j] * dt) * Math.sin(imp.freqs[j] * dt * 2.2);
            if (Math.abs(env) < 0.002) continue;
            for (let v = 0; v < mesh.vertexCount; v++) {
              this.fallbackU[v] += mode.shape[v] * env;
            }
          }
        }
        this.displacementCb(this.fallbackU);
        if (this.fallbackImpulses.length > 0) {
          this.fallbackAnimRaf = requestAnimationFrame(tick);
        } else {
          this.fallbackAnimRaf = 0;
        }
      };
      this.fallbackAnimRaf = requestAnimationFrame(tick);
    }
  }

  private async initMidi(): Promise<void> {
    if (!navigator.requestMIDIAccess) {
      this.midiStatusCb?.({ supported: false, connected: false, deviceName: '' });
      return;
    }
    try {
      const access = await navigator.requestMIDIAccess();
      const updateDevices = () => {
        const inputs = Array.from(access.inputs.values());
        if (inputs.length > 0) {
          const name = inputs[0].name || 'MIDI Device';
          this.midiStatusCb?.({ supported: true, connected: true, deviceName: name });
          for (const input of inputs) {
            input.onmidimessage = (e) => this.handleMidiMessage(e.data);
          }
        } else {
          this.midiStatusCb?.({ supported: true, connected: false, deviceName: '' });
        }
      };
      updateDevices();
      access.onstatechange = updateDevices;
    } catch {
      this.midiStatusCb?.({ supported: false, connected: false, deviceName: '' });
    }
  }

  private handleMidiMessage(data: Uint8Array | null): void {
    if (!data || data.length < 2) return;
    const status = data[0] & 0xf0;
    const d1 = data[1];
    const d2 = data.length > 2 ? data[2] : 0;

    if (status === 0x90 && d2 > 0) {
      const vel = d2 / 127;
      this.noteOn(d1, vel, 0.3 + vel * 0.4);
      this.midiNoteCb?.(d1, vel, true);
    } else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
      this.noteOff(d1);
      this.midiNoteCb?.(d1, 0, false);
    } else if (status === 0xd0) {
      const norm = d1 / 127;
      this.workletNode?.port.postMessage({ type: 'pressure', value: norm });
      this.midiCCCb?.('pressure', norm);
    } else if (status === 0xb0 && d1 === 74) {
      this.midiCCCb?.('slide', d2 / 127);
    } else if (status === 0xe0) {
      const raw = (d2 << 7) | d1;
      const semitones = ((raw - 8192) / 8192) * 2.0;
      this.workletNode?.port.postMessage({ type: 'pitchBend', semitones });
      this.midiCCCb?.('pitchBend', semitones);
    }
  }
}
