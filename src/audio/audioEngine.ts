import { buildCSR } from '../math/manifolds';
import type { EigenSpectrum, ManifoldMesh, SynthParams } from '../math/types';
import { WORKLET_PROCESSOR_CODE } from './workletCode';

export type DisplacementListener = (u: Float32Array) => void;
export type MidiStatusListener = (status: { supported: boolean; connected: boolean; deviceName: string }) => void;
export type MidiCCListener = (kind: 'slide' | 'pressure' | 'pitchBend', value: number) => void;
export type MidiNoteListener = (midi: number, velocity: number, on: boolean) => void;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private initialized = false;
  private pendingManifold: { mesh: ManifoldMesh; spectrum: EigenSpectrum } | null = null;
  private pendingParams: Partial<SynthParams> | null = null;
  private displacementCb: DisplacementListener | null = null;
  private midiStatusCb: MidiStatusListener | null = null;
  private midiCCCb: MidiCCListener | null = null;
  private midiNoteCb: MidiNoteListener | null = null;
  private fallbackOscGains: Map<number, { osc: OscillatorNode; gain: GainNode }> = new Map();
  private usingWorklet = false;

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

  async ensureRunning(): Promise<boolean> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }

    if (!this.initialized) {
      this.initialized = true;
      try {
        if (this.ctx.audioWorklet) {
          const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
          const url = URL.createObjectURL(blob);
          await this.ctx.audioWorklet.addModule(url);
          URL.revokeObjectURL(url);

          this.workletNode = new AudioWorkletNode(this.ctx, 'manifold-processor', {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          this.workletNode.port.onmessage = (ev) => {
            if (ev.data?.type === 'displacement' && this.displacementCb) {
              this.displacementCb(ev.data.u);
            }
          };
          this.workletNode.connect(this.ctx.destination);
          this.usingWorklet = true;

          if (this.pendingParams) {
            this.workletNode.port.postMessage({ type: 'params', params: this.pendingParams });
          }
          if (this.pendingManifold) {
            this.sendManifold(this.pendingManifold.mesh, this.pendingManifold.spectrum);
          }
        }
      } catch (err) {
        console.warn('AudioWorklet unavailable, falling back to basic Web Audio modal synthesis:', err);
        this.usingWorklet = false;
      }

      this.initMidi();
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx.state === 'running';
  }

  async suspend(): Promise<void> {
    if (this.ctx && this.ctx.state === 'running') {
      await this.ctx.suspend();
    }
  }

  private sendManifold(mesh: ManifoldMesh, spectrum: EigenSpectrum): void {
    if (!this.workletNode) return;
    const csr = buildCSR(mesh);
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
      pickups: mesh.pickups,
      hasDcMode: mesh.hasDcMode,
      modeRatios,
    });
  }

  loadManifold(mesh: ManifoldMesh, spectrum: EigenSpectrum): void {
    this.pendingManifold = { mesh, spectrum };
    if (this.workletNode && this.usingWorklet) {
      this.sendManifold(mesh, spectrum);
    }
  }

  updateParams(params: Partial<SynthParams>): void {
    this.pendingParams = { ...this.pendingParams, ...params };
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'params', params });
    }
  }

  strike(vertexIdx: number, velocity = 0.85, hardness?: number): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'strike', vertexIdx, velocity, hardness });
    }
  }

  exciteMode(shape: Float32Array, amplitude = 0.8): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'exciteMode', shape, amplitude });
    }
  }

  setBow(active: boolean, vertexIdx = 0, pressure = 0.55, velocity = 0.85): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'bow', active, vertexIdx, pressure, velocity });
    }
  }

  setDamp(active: boolean, vertexIdx = 0, strength = 0.9): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'damp', active, vertexIdx, strength });
    }
  }

  noteOn(midi: number, velocity = 0.8, strikePos = 0.35): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'noteOn', midi, velocity, strikePos });
    } else if (this.ctx) {
      // Minimal fallback oscillator
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
      gain.gain.value = 0.14 * velocity;
      osc.connect(gain).connect(this.ctx.destination);
      osc.start();
      this.fallbackOscGains.set(midi, { osc, gain });
    }
  }

  noteOff(midi: number): void {
    if (this.workletNode && this.usingWorklet) {
      this.workletNode.port.postMessage({ type: 'noteOff', midi });
    } else {
      const entry = this.fallbackOscGains.get(midi);
      if (entry && this.ctx) {
        entry.gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.15);
        entry.osc.stop(this.ctx.currentTime + 0.18);
        this.fallbackOscGains.delete(midi);
      }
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
      // Channel Pressure (aftertouch)
      const norm = d1 / 127;
      this.workletNode?.port.postMessage({ type: 'pressure', value: norm });
      this.midiCCCb?.('pressure', norm);
    } else if (status === 0xb0 && d1 === 74) {
      // MPE Slide (CC74)
      this.midiCCCb?.('slide', d2 / 127);
    } else if (status === 0xe0) {
      // Pitch bend (±2 semitones)
      const raw = (d2 << 7) | d1;
      const semitones = ((raw - 8192) / 8192) * 2.0;
      this.workletNode?.port.postMessage({ type: 'pitchBend', semitones });
      this.midiCCCb?.('pitchBend', semitones);
    }
  }
}
