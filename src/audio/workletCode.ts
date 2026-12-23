/**
 * Self-contained AudioWorkletProcessor code loaded via Blob / data URL so it works
 * identically under Vite dev server, GitHub Pages, and single-file builds.
 *
 * Dual-engine DSP:
 *  1. Symplectic Störmer-Verlet wave solver directly on the discrete manifold CSR mesh
 *     with zero-net-momentum strikes (no DC pinning on Klein/Möbius), DC drift removal,
 *     multi-vertex stereo pickups (all 6 strings audible), Kirchhoff nonlinear pitch glide,
 *     shear-thickening damping, stick-slip bowing, and localized damping.
 *  2. 8-voice polyphonic modal resonator bank driven by exact solved eigenmode ratios.
 *  3. Compact 4-delay Hadamard FDN stereo acoustic reverb.
 */
export const WORKLET_PROCESSOR_CODE = `
class ManifoldProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    // --- Mesh Wave Solver state ---
    this.N = 0;
    this.rowPtr = new Int32Array(0);
    this.colIdx = new Int32Array(0);
    this.weights = new Float32Array(0);
    this.invAreas = new Float32Array(0);
    this.areas = new Float32Array(0);
    this.fixed = new Uint8Array(0);
    this.pos = new Float32Array(0);
    this.u = new Float32Array(0);
    this.v = new Float32Array(0);
    this.accel = new Float32Array(0);
    this.lambda1 = 1.0;
    this.lambdaBound = 100.0;
    this.pickupIdxL = new Int32Array(0);
    this.pickupWtL = new Float32Array(0);
    this.pickupIdxR = new Int32Array(0);
    this.pickupWtR = new Float32Array(0);
    this.hasDcMode = false;

    // --- Synthesis parameters ---
    this.basePitchHz = 124.0;
    this.hardness = 0.56;
    this.damping = 0.22;
    this.nonlinearity = 0.24;
    this.reverbMix = 0.42;
    this.pickupSpread = 0.88;
    this.volume = 0.82;

    // Live interactive gestures
    this.bowActive = false;
    this.bowVertex = 0;
    this.bowPressure = 0.5;
    this.bowVelocity = 0.8;
    this.bowPhase = 0;
    this.dampActive = false;
    this.dampVertex = 0;
    this.dampStrength = 0.85;

    // DC blockers for L/R mesh pickups
    this.dcX1L = 0; this.dcY1L = 0;
    this.dcX1R = 0; this.dcY1R = 0;

    // --- 8-Voice Polyphonic Modal Resonator Bank ---
    this.maxModes = 20;
    this.modeRatios = new Float32Array(this.maxModes);
    this.modeWeights = new Float32Array(this.maxModes);
    this.modeCount = 0;
    this.maxVoices = 8;
    this.voices = [];
    for (let i = 0; i < this.maxVoices; i++) {
      this.voices.push({
        active: false,
        midi: -1,
        freq: 220,
        bendRatio: 1.0,
        pressure: 0,
        slide: 0.5,
        age: 0,
        releaseMul: 1.0,
        zr: new Float32Array(this.maxModes),
        zi: new Float32Array(this.maxModes),
        ar: new Float32Array(this.maxModes),
        ai: new Float32Array(this.maxModes),
        panL: 0.707,
        panR: 0.707,
      });
    }

    // --- Compact 4-delay Hadamard FDN Reverb ---
    const dLens = [1103, 1489, 1933, 2417];
    this.fdnBufs = dLens.map(n => new Float32Array(Math.floor(n * (sampleRate / 48000)) + 16));
    this.fdnIdx = [0, 0, 0, 0];
    this.fdnLp = [0, 0, 0, 0];

    // Visual frame throttling (~36 Hz)
    this.samplesSinceVisual = 0;
    this.visualInterval = Math.max(512, Math.floor(sampleRate / 36));
    this.globalPitchBend = 1.0;

    this.port.onmessage = (ev) => this.handleMessage(ev.data);
  }

  handleMessage(msg) {
    if (!msg || !msg.type) return;
    switch (msg.type) {
      case 'loadManifold': {
        this.N = msg.vertexCount;
        this.rowPtr = new Int32Array(msg.rowPtr);
        this.colIdx = new Int32Array(msg.colIdx);
        this.weights = new Float32Array(msg.weights);
        this.invAreas = new Float32Array(msg.invAreas);
        this.areas = new Float32Array(this.N);
        for (let i = 0; i < this.N; i++) {
          this.areas[i] = 1.0 / Math.max(1e-7, this.invAreas[i]);
        }
        this.fixed = new Uint8Array(msg.fixed);
        this.pos = new Float32Array(msg.positions);
        this.u = new Float32Array(this.N);
        this.v = new Float32Array(this.N);
        this.accel = new Float32Array(this.N);
        this.lambda1 = Math.max(1e-5, msg.lambda1 || 1.0);
        this.lambdaBound = Math.max(1e-4, msg.lambdaBound || 100.0);
        this.pickupIdxL = new Int32Array(msg.pickupIdxL || [0]);
        this.pickupWtL = new Float32Array(msg.pickupWtL || [1]);
        this.pickupIdxR = new Int32Array(msg.pickupIdxR || [Math.min(1, this.N - 1)]);
        this.pickupWtR = new Float32Array(msg.pickupWtR || [1]);
        this.hasDcMode = !!msg.hasDcMode;

        const ratios = msg.modeRatios || [];
        this.modeCount = Math.min(this.maxModes, ratios.length);
        for (let m = 0; m < this.modeCount; m++) {
          this.modeRatios[m] = ratios[m];
          this.modeWeights[m] = 1.0 / Math.pow(m + 1, 0.55);
        }
        for (let vi = 0; vi < this.maxVoices; vi++) {
          const voice = this.voices[vi];
          if (voice.active) this.updateVoiceCoeffs(voice);
        }
        break;
      }
      case 'params': {
        const p = msg.params;
        if (p.basePitchHz !== undefined) this.basePitchHz = p.basePitchHz;
        if (p.hardness !== undefined) this.hardness = p.hardness;
        if (p.damping !== undefined) this.damping = p.damping;
        if (p.nonlinearity !== undefined) this.nonlinearity = p.nonlinearity;
        if (p.reverb !== undefined) this.reverbMix = p.reverb;
        if (p.pickupSpread !== undefined) this.pickupSpread = p.pickupSpread;
        if (p.volume !== undefined) this.volume = p.volume;
        break;
      }
      case 'strike': {
        this.applyStrike(msg.vertexIdx, msg.velocity || 0.85, msg.hardness !== undefined ? msg.hardness : this.hardness);
        break;
      }
      case 'exciteMode': {
        const shape = msg.shape;
        const amp = msg.amplitude || 0.8;
        if (shape && shape.length === this.N) {
          for (let i = 0; i < this.N; i++) {
            if (!this.fixed[i]) {
              this.u[i] += shape[i] * amp * 0.18;
              this.v[i] += shape[i] * amp * 190.0;
            }
          }
        }
        break;
      }
      case 'bow': {
        this.bowActive = !!msg.active;
        if (msg.vertexIdx !== undefined) this.bowVertex = msg.vertexIdx;
        if (msg.pressure !== undefined) this.bowPressure = msg.pressure;
        if (msg.velocity !== undefined) this.bowVelocity = msg.velocity;
        break;
      }
      case 'damp': {
        this.dampActive = !!msg.active;
        if (msg.vertexIdx !== undefined) this.dampVertex = msg.vertexIdx;
        if (msg.strength !== undefined) this.dampStrength = msg.strength;
        break;
      }
      case 'noteOn': {
        this.triggerNote(msg.midi, msg.velocity || 0.8, msg.strikePos || 0.35);
        break;
      }
      case 'noteOff': {
        this.releaseNote(msg.midi);
        break;
      }
      case 'pitchBend': {
        this.globalPitchBend = Math.pow(2, (msg.semitones || 0) / 12);
        for (let i = 0; i < this.maxVoices; i++) {
          if (this.voices[i].active) this.updateVoiceCoeffs(this.voices[i]);
        }
        break;
      }
      case 'pressure': {
        const val = msg.value || 0;
        for (let i = 0; i < this.maxVoices; i++) {
          if (this.voices[i].active) this.voices[i].pressure = val;
        }
        break;
      }
    }
  }

  applyStrike(targetIdx, velocity, hardness) {
    if (this.N === 0) return;
    const idx = Math.max(0, Math.min(this.N - 1, targetIdx | 0));
    const tx = this.pos[idx * 3];
    const ty = this.pos[idx * 3 + 1];
    const tz = this.pos[idx * 3 + 2];

    const sigma = 0.09 + (1.0 - hardness) * 0.38;
    const inv2s2 = 1.0 / (2.0 * sigma * sigma);
    const velScale = (220.0 + hardness * 620.0) * velocity;

    const kernel = new Float32Array(this.N);
    let weightedSum = 0;
    let areaSum = 0;

    for (let i = 0; i < this.N; i++) {
      if (this.fixed[i]) continue;
      const dx = this.pos[i * 3] - tx;
      const dy = this.pos[i * 3 + 1] - ty;
      const dz = this.pos[i * 3 + 2] - tz;
      const g = Math.exp(-(dx * dx + dy * dy + dz * dz) * inv2s2);
      if (g > 0.005) kernel[i] = g;
      const a = this.areas[i];
      weightedSum += kernel[i] * a;
      areaSum += a;
    }

    // Zero-net-momentum strike on free/closed manifolds prevents pinning to the clamp wall!
    const mean = this.hasDcMode && areaSum > 0 ? weightedSum / areaSum : 0;

    for (let i = 0; i < this.N; i++) {
      if (this.fixed[i]) continue;
      const dv = (kernel[i] - mean) * velScale;
      if (dv !== 0) this.v[i] += dv;
    }
  }

  triggerNote(midi, velocity, strikePos) {
    if (this.modeCount === 0) return;
    let v = this.voices.find(vc => !vc.active);
    if (!v) {
      v = this.voices.reduce((oldest, cur) => (cur.age > oldest.age ? cur : oldest), this.voices[0]);
    }
    v.active = true;
    v.midi = midi;
    v.freq = 440.0 * Math.pow(2, (midi - 69) / 12);
    v.bendRatio = 1.0;
    v.pressure = 0;
    v.slide = strikePos;
    v.age = 0;
    v.releaseMul = 1.0;
    const pan = Math.max(-0.7, Math.min(0.7, (midi - 57) / 16));
    v.panL = Math.cos((pan + 1) * Math.PI * 0.25);
    v.panR = Math.sin((pan + 1) * Math.PI * 0.25);

    const brightness = 0.35 + this.hardness * 0.65;
    for (let m = 0; m < this.maxModes; m++) {
      if (m < this.modeCount) {
        const spatial = Math.abs(Math.sin((m + 1) * Math.PI * (0.12 + strikePos * 0.72)));
        const rolloff = Math.pow(m + 1, -(1.32 - brightness * 0.82));
        v.zr[m] = velocity * (0.3 + 0.7 * spatial) * rolloff * 0.45;
        v.zi[m] = 0;
      } else {
        v.zr[m] = 0;
        v.zi[m] = 0;
      }
    }
    this.updateVoiceCoeffs(v);

    if (this.N > 0) {
      const targetVertex = Math.abs(midi * 17 + 5) % this.N;
      this.applyStrike(targetVertex, velocity * 0.24, this.hardness);
    }
  }

  releaseNote(midi) {
    for (let i = 0; i < this.maxVoices; i++) {
      const v = this.voices[i];
      if (v.active && v.midi === midi) {
        v.releaseMul = 2.8;
        this.updateVoiceCoeffs(v);
      }
    }
  }

  updateVoiceCoeffs(voice) {
    const dt = 1.0 / sampleRate;
    const nyquist = sampleRate * 0.44;
    const baseDecay = 0.42 + this.damping * 5.0;
    const nlDetune = this.nonlinearity * 0.008;

    for (let m = 0; m < this.modeCount; m++) {
      const ratio = this.modeRatios[m];
      const f = voice.freq * voice.bendRatio * this.globalPitchBend * ratio * (1 + nlDetune * m * 0.15);
      if (f >= nyquist || f < 16) {
        voice.ar[m] = 0;
        voice.ai[m] = 0;
        continue;
      }
      const modeDecay = baseDecay * voice.releaseMul * (1.0 + 0.42 * ratio);
      const r = Math.exp(-modeDecay * dt);
      const w = 2.0 * Math.PI * f * dt;
      voice.ar[m] = r * Math.cos(w);
      voice.ai[m] = r * Math.sin(w);
    }
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1] || output[0];
    const blockLen = outL.length;
    const dt = 1.0 / sampleRate;

    const omega1 = 2.0 * Math.PI * this.basePitchHz;
    const c2Base = (omega1 * omega1) / this.lambda1;
    const maxC2 = c2Base * (1.0 + this.nonlinearity * 1.15);
    const stability = Math.sqrt(Math.max(1e-8, maxC2 * this.lambdaBound)) * dt;
    const substeps = this.N > 0 ? Math.max(1, Math.min(8, Math.ceil(stability / 1.12))) : 1;
    const h = dt / substeps;

    const linearDamp = 0.45 + this.damping * 6.5;
    const shearK = this.nonlinearity * 1.65;
    const spread = this.pickupSpread;
    const wet = this.reverbMix;
    const dry = 1.0 - wet * 0.32;
    const masterGain = this.volume * 0.92;

    const pIdxL = this.pickupIdxL;
    const pWtL = this.pickupWtL;
    const pIdxR = this.pickupIdxR;
    const pWtR = this.pickupWtR;

    for (let s = 0; s < blockLen; s++) {
      let meshL = 0;
      let meshR = 0;

      if (this.N > 0) {
        for (let sub = 0; sub < substeps; sub++) {
          let strain = 0;
          for (let i = 0; i < this.N; i++) {
            if (this.fixed[i]) {
              this.accel[i] = 0;
              continue;
            }
            const ui = this.u[i];
            let sum = 0;
            const start = this.rowPtr[i];
            const end = this.rowPtr[i + 1];
            for (let p = start; p < end; p++) {
              const diff = this.u[this.colIdx[p]] - ui;
              sum += this.weights[p] * diff;
              if (this.nonlinearity > 0.01) {
                strain += this.weights[p] * diff * diff;
              }
            }
            this.accel[i] = sum * this.invAreas[i];
          }

          const kirchhoff =
            this.nonlinearity > 0.01
              ? 1.0 + Math.min(1.0, this.nonlinearity * 0.35 * strain * 0.08)
              : 1.0;
          const effC2 = c2Base * kirchhoff;

          let bowForce = 0;
          if (this.bowActive) {
            this.bowPhase += 2.0 * Math.PI * this.basePitchHz * h;
            const targetV = (this.bowVelocity * 38.0) * Math.sin(this.bowPhase * 0.17 + 1.0);
            const dv = this.v[this.bowVertex] - targetV;
            const stick = Math.exp(-dv * dv * 0.004);
            bowForce = -this.bowPressure * 820.0 * dv * (0.14 + 0.86 * stick) * 0.032;
            if (!Number.isFinite(bowForce)) bowForce = 0;
          }

          for (let i = 0; i < this.N; i++) {
            if (this.fixed[i]) {
              this.u[i] = 0;
              this.v[i] = 0;
              continue;
            }
            const vi = this.v[i];
            let localDamp = linearDamp;
            if (shearK > 0.01) {
              localDamp += shearK * Math.min(55, Math.abs(vi) * 0.1);
            }
            if (this.dampActive && i === this.dampVertex) {
              localDamp += 120.0 * this.dampStrength;
            }
            const decay = 1.0 / (1.0 + localDamp * h);
            let fExt = 0;
            if (this.bowActive && i === this.bowVertex) fExt = bowForce;
            const vn = (vi + (effC2 * this.accel[i] + fExt) * h) * decay;
            const un = this.u[i] + vn * h;
            this.u[i] = Number.isFinite(un) ? (un > 3.5 ? 3.5 : un < -3.5 ? -3.5 : un) : 0;
            this.v[i] = Number.isFinite(vn) ? (vn > 4000 ? 4000 : vn < -4000 ? -4000 : vn) : 0;
          }
        }

        // Gentle DC drift removal for closed/free manifolds
        if (this.hasDcMode) {
          let sumU = 0;
          let sumV = 0;
          for (let i = 0; i < this.N; i++) {
            sumU += this.u[i];
            sumV += this.v[i];
          }
          const meanU = sumU / this.N;
          const meanV = sumV / this.N;
          for (let i = 0; i < this.N; i++) {
            this.u[i] -= meanU * 0.12;
            this.v[i] -= meanV * 0.08;
          }
        }

        let rawL = 0;
        for (let k = 0; k < pIdxL.length; k++) rawL += this.u[pIdxL[k]] * pWtL[k];
        let rawR = 0;
        for (let k = 0; k < pIdxR.length; k++) rawR += this.u[pIdxR[k]] * pWtR[k];
        rawL *= 1.65;
        rawR *= 1.65;

        const dcL = rawL - this.dcX1L + 0.996 * this.dcY1L;
        this.dcX1L = rawL; this.dcY1L = dcL;
        const dcR = rawR - this.dcX1R + 0.996 * this.dcY1R;
        this.dcX1R = rawR; this.dcY1R = dcR;

        const mid = 0.5 * (dcL + dcR);
        meshL = mid + (dcL - mid) * spread;
        meshR = mid + (dcR - mid) * spread;
      }

      let modL = 0;
      let modR = 0;
      for (let vi = 0; vi < this.maxVoices; vi++) {
        const vc = this.voices[vi];
        if (!vc.active) continue;
        vc.age++;
        let sum = 0;
        let energy = 0;
        for (let m = 0; m < this.modeCount; m++) {
          const zr = vc.zr[m];
          const zi = vc.zi[m];
          const ar = vc.ar[m];
          const ai = vc.ai[m];
          const nr = ar * zr - ai * zi;
          const ni = ar * zi + ai * zr;
          vc.zr[m] = nr;
          vc.zi[m] = ni;
          sum += nr;
          energy += nr * nr + ni * ni;
        }
        modL += sum * vc.panL;
        modR += sum * vc.panR;
        if (energy < 1e-9 && vc.age > 2400) {
          vc.active = false;
        }
      }

      const inL = meshL + modL;
      const inR = meshR + modR;

      const bufs = this.fdnBufs;
      const idxs = this.fdnIdx;
      const lps = this.fdnLp;
      const d0 = bufs[0][idxs[0]];
      const d1 = bufs[1][idxs[1]];
      const d2 = bufs[2][idxs[2]];
      const d3 = bufs[3][idxs[3]];

      const s0 = d0 + d1 + d2 + d3;
      const s1 = d0 - d1 + d2 - d3;
      const s2 = d0 + d1 - d2 - d3;
      const s3 = d0 - d1 - d2 + d3;

      const fb = 0.38;
      const dampC = 0.58;
      const vals = [
        (s0 * fb + inL) * 0.5,
        (s1 * fb + inR) * 0.5,
        (s2 * fb + inL) * 0.5,
        (s3 * fb + inR) * 0.5,
      ];
      for (let k = 0; k < 4; k++) {
        lps[k] = lps[k] * dampC + vals[k] * (1.0 - dampC);
        bufs[k][idxs[k]] = lps[k];
        idxs[k] = (idxs[k] + 1) % bufs[k].length;
      }

      const revL = (d0 + d2) * 0.5;
      const revR = (d1 + d3) * 0.5;

      outL[s] = Math.tanh((inL * dry + revL * wet) * masterGain);
      outR[s] = Math.tanh((inR * dry + revR * wet) * masterGain);
    }

    this.samplesSinceVisual += blockLen;
    if (this.N > 0 && this.samplesSinceVisual >= this.visualInterval) {
      this.samplesSinceVisual = 0;
      const snap = new Float32Array(this.u);
      this.port.postMessage({ type: 'displacement', u: snap }, [snap.buffer]);
    }

    return true;
  }
}

registerProcessor('manifold-processor', ManifoldProcessor);
`;
