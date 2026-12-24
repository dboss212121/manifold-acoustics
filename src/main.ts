import './styles/index.css';
import { AI_SONGS, AiSongPlayer, formatSongTime, resolveStrikeTarget } from './audio/aiSongs';
import { AudioEngine } from './audio/audioEngine';
import { solveEigenmodes } from './math/eigensolver';
import { buildManifold } from './math/manifolds';
import type { EigenSpectrum, ManifoldId, ManifoldMesh, SynthParams } from './math/types';
import { ManifoldCanvas, type InteractionTool, type ProjectionMode } from './render/manifoldCanvas';
import { GuideModal } from './ui/guideModal';
import { MicroKeyboard } from './ui/keyboard';
import { PRESETS } from './ui/presets';
import { SpectrumBar } from './ui/spectrumBar';

const MANIFOLD_META: Record<ManifoldId, { short: string; blurb: string }> = {
  'hyperbolic-drum': {
    short: 'Hyperbolic Drum',
    blurb: 'Constant Gaussian curvature K drumhead. K = 0 matches Bessel zeros; K < 0 flares into saddle overtones.',
  },
  'klein-bottle': {
    short: 'Klein Bottle',
    blurb: 'Closed non-orientable surface with orientation-reversing gluing. Zero boundary, pure global resonances.',
  },
  'mobius-ribbon': {
    short: 'Möbius Ribbon',
    blurb: 'Single-sided half-twist strip with free edges. Waves loop back inverted, yielding beating overtone pairs.',
  },
  'non-newtonian-strings': {
    short: 'Fluid Strings',
    blurb: 'Six bridge-coupled strings with Kirchhoff pitch glide and shear-thickening non-Newtonian damping.',
  },
  tesseract: {
    short: '4D Tesseract',
    blurb: '32 resonant struts meeting at 16 four-way 4D corners. K bends W-axis tension to split hyper-degenerate modes.',
  },
  wormhole: {
    short: 'Quantum Wormhole',
    blurb: 'Ellis–Morris–Thorne hourglass linking two universes. L/R pickups sit on opposite sheets; K pinches the throat.',
  },
  sierpinski: {
    short: 'Sierpiński Gasket',
    blurb: 'Level-4 fractal triangle (81 tiles, open voids) producing clustered, self-similar Strichartz overtone bands.',
  },
};

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true"></div>
        <h1>Manifold Acoustics</h1>
      </div>

      <nav class="manifold-tabs" role="tablist" aria-label="Manifold topology">
        <button type="button" class="manifold-tab active" data-manifold="hyperbolic-drum" id="tab-hyperbolic-drum">Drum</button>
        <button type="button" class="manifold-tab" data-manifold="klein-bottle" id="tab-klein-bottle">Klein</button>
        <button type="button" class="manifold-tab" data-manifold="mobius-ribbon" id="tab-mobius-ribbon">Möbius</button>
        <button type="button" class="manifold-tab" data-manifold="non-newtonian-strings" id="tab-non-newtonian-strings">Strings</button>
        <button type="button" class="manifold-tab" data-manifold="tesseract" id="tab-tesseract">Tesseract</button>
        <button type="button" class="manifold-tab" data-manifold="wormhole" id="tab-wormhole">Wormhole</button>
        <button type="button" class="manifold-tab" data-manifold="sierpinski" id="tab-sierpinski">Fractal</button>
      </nav>

      <div class="topbar-right">
        <select class="preset-select" id="preset-select" aria-label="Instrument presets">
          ${PRESETS.map((p) => `<option value="${p.id}">${p.name}</option>`).join('')}
        </select>
        <button type="button" class="guide-btn" id="btn-guide" aria-label="Open about and how to use guide">Guide</button>
        <span class="midi-badge" id="midi-badge">MIDI off</span>
        <button type="button" class="audio-btn" id="audio-toggle">
          <span class="audio-dot"></span>
          <span id="audio-label">Start Audio</span>
          <span class="signal-meter" id="signal-meter" aria-hidden="true">
            <span class="meter-bar" id="meter-b1"></span>
            <span class="meter-bar" id="meter-b2"></span>
            <span class="meter-bar" id="meter-b3"></span>
          </span>
        </button>
      </div>
    </header>

    <main class="workspace">
      <section class="stage" aria-label="Interactive manifold surface">
        <canvas id="manifold-canvas"></canvas>

        <div class="stage-toolbar">
          <div class="tool-group" role="group" aria-label="Interaction mode">
            <button type="button" class="tool-btn active" data-tool="strike" id="tool-strike">Strike</button>
            <button type="button" class="tool-btn" data-tool="bow" id="tool-bow">Bow</button>
            <button type="button" class="tool-btn" data-tool="damp" id="tool-damp">Damp</button>
            <button type="button" class="tool-btn" data-tool="orbit" id="tool-orbit">Orbit</button>
          </div>
          <div class="tool-group" role="group" aria-label="Projection mode">
            <button type="button" class="tool-btn active" data-proj="3d" id="proj-3d">3D</button>
            <button type="button" class="tool-btn" data-proj="flat" id="proj-flat">Flat</button>
          </div>
        </div>

        <div class="stage-readout">
          <span>K <strong id="hud-k">-3.20</strong></span>
          <span>f₁ <strong id="hud-f1">124 Hz</strong></span>
          <span>DOFs <strong id="hud-dof">141</strong></span>
        </div>

        <div class="stage-hint">Tap surface to strike · Shift-drag to orbit · Scroll to zoom</div>

        <button type="button" class="ai-song-pill" id="btn-ai-song" aria-label="Play AI composition for this shape">
          <span class="ai-pill-icon" id="ai-pill-icon" aria-hidden="true">&#9654;</span>
          <span class="ai-pill-text" id="ai-pill-text">AI Tune: Saddle &amp; Timpani</span>
          <span class="ai-pill-progress" id="ai-pill-progress" aria-hidden="true"></span>
        </button>
      </section>

      <aside class="control-rail" aria-label="Synthesis parameters">
        <div class="control-section">
          <div class="section-heading">Geometry</div>
          <div class="param-row">
            <div class="param-label-line">
              <label class="param-name" for="ctrl-curvature">Gaussian Curvature K</label>
              <span class="param-value" id="val-curvature">-3.20</span>
            </div>
            <input type="range" class="fader" id="ctrl-curvature" min="-4.8" max="2.0" step="0.05" value="-3.2" />
            <div class="snap-row">
              <button type="button" class="snap-btn" data-k="-3.0" id="snap-hyp">-3.0 Hyp</button>
              <button type="button" class="snap-btn" data-k="0.0" id="snap-euc">0.0 Flat</button>
              <button type="button" class="snap-btn" data-k="1.35" id="snap-sph">+1.35 Sph</button>
            </div>
          </div>
          <div class="param-row">
            <div class="param-label-line">
              <label class="param-name" for="ctrl-warp">Topology Warp</label>
              <span class="param-value" id="val-warp">0.00</span>
            </div>
            <input type="range" class="fader" id="ctrl-warp" min="-0.45" max="0.45" step="0.01" value="0" />
          </div>
          <p class="manifold-blurb" id="manifold-blurb"></p>
        </div>

        <div class="control-section">
          <div class="section-heading">Material &amp; Excitation</div>
          <div class="param-row">
            <div class="param-label-line">
              <label class="param-name" for="ctrl-pitch">Base Pitch (f₁)</label>
              <span class="param-value" id="val-pitch">124 Hz</span>
            </div>
            <input type="range" class="fader" id="ctrl-pitch" min="55" max="330" step="1" value="124" />
          </div>
          <div class="param-row">
            <div class="param-label-line">
              <label class="param-name" for="ctrl-hardness">Mallet Hardness</label>
              <span class="param-value" id="val-hardness">56%</span>
            </div>
            <input type="range" class="fader" id="ctrl-hardness" min="0.05" max="1" step="0.01" value="0.56" />
          </div>
          <div class="param-row">
            <div class="param-label-line">
              <label class="param-name" for="ctrl-damping">Sustain / Damping</label>
              <span class="param-value" id="val-damping">22%</span>
            </div>
            <input type="range" class="fader" id="ctrl-damping" min="0.02" max="0.95" step="0.01" value="0.22" />
          </div>
          <div class="param-row">
            <div class="param-label-line">
              <label class="param-name" for="ctrl-nonlinear">Fluid Nonlinearity</label>
              <span class="param-value" id="val-nonlinear">24%</span>
            </div>
            <input type="range" class="fader" id="ctrl-nonlinear" min="0" max="1" step="0.01" value="0.24" />
          </div>
        </div>

        <div class="control-section">
          <div class="section-heading">Acoustic Space</div>
          <div class="param-row">
            <div class="param-label-line">
              <label class="param-name" for="ctrl-reverb">Hall Reverb</label>
              <span class="param-value" id="val-reverb">42%</span>
            </div>
            <input type="range" class="fader" id="ctrl-reverb" min="0" max="0.9" step="0.01" value="0.42" />
          </div>
          <div class="param-row">
            <div class="param-label-line">
              <label class="param-name" for="ctrl-spread">Pickup Spread</label>
              <span class="param-value" id="val-spread">88%</span>
            </div>
            <input type="range" class="fader" id="ctrl-spread" min="0" max="1" step="0.01" value="0.88" />
          </div>
          <div class="param-row">
            <div class="param-label-line">
              <label class="param-name" for="ctrl-volume">Output Gain</label>
              <span class="param-value" id="val-volume">82%</span>
            </div>
            <input type="range" class="fader" id="ctrl-volume" min="0" max="1" step="0.01" value="0.82" />
          </div>
          <div class="action-pair">
            <button type="button" class="strike-action-btn" id="btn-strike-center">Strike Center</button>
            <button type="button" class="strike-action-btn ai-rail-btn" id="btn-ai-song-rail">&#9654; AI Tune</button>
          </div>
        </div>
      </aside>
    </main>

    <footer class="bottom-dock">
      <div class="spectrum-dock" id="spectrum-dock"></div>
      <div class="keyboard-dock">
        <div class="keyboard-header">
          <span class="label-mono">MODAL KEYBOARD</span>
          <span class="spectrum-hint">keys A–' · 8-voice polyphonic</span>
        </div>
        <div id="keyboard-mount" style="flex:1;min-height:0;display:flex;"></div>
      </div>
    </footer>
  </div>
`;

// State
let currentManifold: ManifoldId = PRESETS[0].manifold;
let params: SynthParams = { ...PRESETS[0].params };
let currentMesh: ManifoldMesh | null = null;
let currentSpectrum: EigenSpectrum | null = null;
let rebuildTimer = 0;

const audio = new AudioEngine();
const guideModal = new GuideModal();
const audioBtn = document.getElementById('audio-toggle') as HTMLButtonElement;
const audioLabel = document.getElementById('audio-label') as HTMLElement;
const guideBtn = document.getElementById('btn-guide') as HTMLButtonElement;
const midiBadge = document.getElementById('midi-badge') as HTMLElement;
const hudK = document.getElementById('hud-k') as HTMLElement;
const hudF1 = document.getElementById('hud-f1') as HTMLElement;
const hudDof = document.getElementById('hud-dof') as HTMLElement;
const manifoldBlurb = document.getElementById('manifold-blurb') as HTMLElement;
const presetSelect = document.getElementById('preset-select') as HTMLSelectElement;
const meterBars = [
  document.getElementById('meter-b1') as HTMLElement,
  document.getElementById('meter-b2') as HTMLElement,
  document.getElementById('meter-b3') as HTMLElement,
];

function setAudioUiLive(live: boolean): void {
  audioBtn.classList.toggle('live', live);
  audioLabel.textContent = live ? 'Audio Live' : 'Start Audio';
}

/**
 * Synchronously unlocks Web Audio inside the gesture stack (essential for iOS Safari)
 * and kicks off AudioWorklet loading in the background without blocking first sound.
 */
function unlockAndStart(): void {
  audio.unlockSync();
  setAudioUiLive(audio.isRunning());
  void audio.ensureRunning().then((ok) => setAudioUiLive(ok));
}

// Smooth live signal meter loop
let meterSmoothed = 0;
function updateMeterLoop(): void {
  const level = audio.getOutputLevel();
  meterSmoothed = level > meterSmoothed ? level : meterSmoothed * 0.84;
  const h1 = 22 + Math.min(78, meterSmoothed * 120);
  const h2 = 22 + Math.min(78, meterSmoothed * 160);
  const h3 = 22 + Math.min(78, meterSmoothed * 100);
  meterBars[0].style.height = `${h1}%`;
  meterBars[1].style.height = `${h2}%`;
  meterBars[2].style.height = `${h3}%`;
  requestAnimationFrame(updateMeterLoop);
}
requestAnimationFrame(updateMeterLoop);

const canvas = new ManifoldCanvas(document.getElementById('manifold-canvas') as HTMLCanvasElement, {
  onStrike: (vertexIdx, velocity) => {
    unlockAndStart();
    audio.strike(vertexIdx, velocity, params.hardness);
  },
  onBow: (active, vertexIdx, velocity) => {
    if (active) unlockAndStart();
    audio.setBow(active, vertexIdx, 0.62, velocity);
  },
  onDamp: (active, vertexIdx) => {
    if (active) unlockAndStart();
    audio.setDamp(active, vertexIdx, 0.9);
  },
});

const spectrumBar = new SpectrumBar(document.getElementById('spectrum-dock') as HTMLElement, {
  onHoverMode: (mode) => {
    canvas.setPreviewMode(mode ? mode.shape : null);
  },
  onExciteMode: (mode) => {
    unlockAndStart();
    audio.exciteMode(mode.shape, 0.92, mode.index);
    canvas.setPreviewMode(mode.shape);
    setTimeout(() => {
      canvas.setPreviewMode(null);
    }, 900);
  },
});

const keyboard = new MicroKeyboard(document.getElementById('keyboard-mount') as HTMLElement, {
  onNoteOn: (midi, velocity) => {
    unlockAndStart();
    const strikePos = ((midi - 48) / 18) * 0.7 + 0.15;
    audio.noteOn(midi, velocity, strikePos);
    if (currentMesh) {
      canvas.triggerVisualRipple((midi * 17 + 5) % currentMesh.vertexCount);
    }
  },
  onNoteOff: (midi) => {
    audio.noteOff(midi);
  },
});

audio.onDisplacementFrame((u) => canvas.setDisplacement(u));
audio.onMidiStatus((st) => {
  if (st.connected) {
    midiBadge.classList.add('connected');
    midiBadge.textContent = st.deviceName.slice(0, 14);
  } else if (st.supported) {
    midiBadge.classList.remove('connected');
    midiBadge.textContent = 'MIDI ready';
  } else {
    midiBadge.classList.remove('connected');
    midiBadge.textContent = 'No MIDI';
  }
});
audio.onMidiNote((midi, _vel, on) => {
  keyboard.setNoteVisual(midi, on);
  if (on && currentMesh) {
    canvas.triggerVisualRipple((midi * 17 + 5) % currentMesh.vertexCount);
  }
});
audio.onMidiCC((kind, val) => {
  if (kind === 'slide') {
    const k = -3.8 + val * 5.2;
    params.curvature = k;
    syncSlidersFromParams();
    scheduleRebuild();
  }
});

function rebuildManifold(gentleExcite = false): void {
  const mesh = buildManifold(currentManifold, params.curvature, params.warp);
  const spectrum = solveEigenmodes(mesh, 32);
  currentMesh = mesh;
  currentSpectrum = spectrum;

  const freeCount = mesh.vertexCount - mesh.fixed.reduce((a, b) => a + b, 0);
  hudK.textContent = params.curvature.toFixed(2);
  hudF1.textContent = `${Math.round(params.basePitchHz)} Hz`;
  hudDof.textContent = String(freeCount);
  manifoldBlurb.textContent = MANIFOLD_META[currentManifold].blurb;

  canvas.setMesh(mesh);
  spectrumBar.update(spectrum, mesh.referenceRatios);
  audio.loadManifold(mesh, spectrum);
  audio.updateParams(params);

  if (gentleExcite && audio.isRunning()) {
    const center = mesh.id === 'hyperbolic-drum' ? 0 : Math.floor(mesh.vertexCount * 0.25);
    audio.strike(center, 0.78, params.hardness);
    canvas.triggerVisualRipple(center);
  }
}

function scheduleRebuild(): void {
  window.clearTimeout(rebuildTimer);
  rebuildTimer = window.setTimeout(() => rebuildManifold(false), 45);
}

// Slider bindings
const sliders = {
  curvature: document.getElementById('ctrl-curvature') as HTMLInputElement,
  warp: document.getElementById('ctrl-warp') as HTMLInputElement,
  pitch: document.getElementById('ctrl-pitch') as HTMLInputElement,
  hardness: document.getElementById('ctrl-hardness') as HTMLInputElement,
  damping: document.getElementById('ctrl-damping') as HTMLInputElement,
  nonlinear: document.getElementById('ctrl-nonlinear') as HTMLInputElement,
  reverb: document.getElementById('ctrl-reverb') as HTMLInputElement,
  spread: document.getElementById('ctrl-spread') as HTMLInputElement,
  volume: document.getElementById('ctrl-volume') as HTMLInputElement,
};

const vals = {
  curvature: document.getElementById('val-curvature') as HTMLElement,
  warp: document.getElementById('val-warp') as HTMLElement,
  pitch: document.getElementById('val-pitch') as HTMLElement,
  hardness: document.getElementById('val-hardness') as HTMLElement,
  damping: document.getElementById('val-damping') as HTMLElement,
  nonlinear: document.getElementById('val-nonlinear') as HTMLElement,
  reverb: document.getElementById('val-reverb') as HTMLElement,
  spread: document.getElementById('val-spread') as HTMLElement,
  volume: document.getElementById('val-volume') as HTMLElement,
};

function syncSlidersFromParams(): void {
  sliders.curvature.value = String(params.curvature);
  vals.curvature.textContent = params.curvature.toFixed(2);
  sliders.warp.value = String(params.warp);
  vals.warp.textContent = params.warp.toFixed(2);
  sliders.pitch.value = String(params.basePitchHz);
  vals.pitch.textContent = `${Math.round(params.basePitchHz)} Hz`;
  sliders.hardness.value = String(params.hardness);
  vals.hardness.textContent = `${Math.round(params.hardness * 100)}%`;
  sliders.damping.value = String(params.damping);
  vals.damping.textContent = `${Math.round(params.damping * 100)}%`;
  sliders.nonlinear.value = String(params.nonlinearity);
  vals.nonlinear.textContent = `${Math.round(params.nonlinearity * 100)}%`;
  sliders.reverb.value = String(params.reverb);
  vals.reverb.textContent = `${Math.round(params.reverb * 100)}%`;
  sliders.spread.value = String(params.pickupSpread);
  vals.spread.textContent = `${Math.round(params.pickupSpread * 100)}%`;
  sliders.volume.value = String(params.volume);
  vals.volume.textContent = `${Math.round(params.volume * 100)}%`;
  hudK.textContent = params.curvature.toFixed(2);
  hudF1.textContent = `${Math.round(params.basePitchHz)} Hz`;
}

sliders.curvature.addEventListener('input', () => {
  params.curvature = parseFloat(sliders.curvature.value);
  vals.curvature.textContent = params.curvature.toFixed(2);
  hudK.textContent = params.curvature.toFixed(2);
  scheduleRebuild();
});

sliders.warp.addEventListener('input', () => {
  params.warp = parseFloat(sliders.warp.value);
  vals.warp.textContent = params.warp.toFixed(2);
  scheduleRebuild();
});

sliders.pitch.addEventListener('input', () => {
  params.basePitchHz = parseFloat(sliders.pitch.value);
  vals.pitch.textContent = `${Math.round(params.basePitchHz)} Hz`;
  hudF1.textContent = `${Math.round(params.basePitchHz)} Hz`;
  audio.updateParams({ basePitchHz: params.basePitchHz });
});

sliders.hardness.addEventListener('input', () => {
  params.hardness = parseFloat(sliders.hardness.value);
  vals.hardness.textContent = `${Math.round(params.hardness * 100)}%`;
  audio.updateParams({ hardness: params.hardness });
});

sliders.damping.addEventListener('input', () => {
  params.damping = parseFloat(sliders.damping.value);
  vals.damping.textContent = `${Math.round(params.damping * 100)}%`;
  audio.updateParams({ damping: params.damping });
});

sliders.nonlinear.addEventListener('input', () => {
  params.nonlinearity = parseFloat(sliders.nonlinear.value);
  vals.nonlinear.textContent = `${Math.round(params.nonlinearity * 100)}%`;
  audio.updateParams({ nonlinearity: params.nonlinearity });
});

sliders.reverb.addEventListener('input', () => {
  params.reverb = parseFloat(sliders.reverb.value);
  vals.reverb.textContent = `${Math.round(params.reverb * 100)}%`;
  audio.updateParams({ reverb: params.reverb });
});

sliders.spread.addEventListener('input', () => {
  params.pickupSpread = parseFloat(sliders.spread.value);
  vals.spread.textContent = `${Math.round(params.pickupSpread * 100)}%`;
  audio.updateParams({ pickupSpread: params.pickupSpread });
});

sliders.volume.addEventListener('input', () => {
  params.volume = parseFloat(sliders.volume.value);
  vals.volume.textContent = `${Math.round(params.volume * 100)}%`;
  audio.updateParams({ volume: params.volume });
});

// Snap curvature buttons
document.querySelectorAll('.snap-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const k = parseFloat((btn as HTMLElement).dataset.k || '0');
    params.curvature = k;
    syncSlidersFromParams();
    rebuildManifold(true);
  });
});

const aiPillBtn = document.getElementById('btn-ai-song') as HTMLButtonElement;
const aiPillIcon = document.getElementById('ai-pill-icon') as HTMLElement;
const aiPillText = document.getElementById('ai-pill-text') as HTMLElement;
const aiPillProgress = document.getElementById('ai-pill-progress') as HTMLElement;
const aiRailBtn = document.getElementById('btn-ai-song-rail') as HTMLButtonElement;

function updateAiSongPillIdle(): void {
  const song = AI_SONGS[currentManifold];
  aiPillBtn.classList.remove('playing');
  aiRailBtn.classList.remove('playing');
  aiPillIcon.innerHTML = '&#9654;';
  aiPillText.textContent = `AI Tune: ${song.title}`;
  aiPillProgress.style.width = '0%';
  aiRailBtn.innerHTML = '&#9654; AI Tune';
}

const aiPlayer = new AiSongPlayer({
  onStrike: (target, index, velocity, hardness) => {
    if (!currentMesh) return;
    const vIdx = resolveStrikeTarget(currentMesh, target, index);
    audio.strike(vIdx, velocity, hardness ?? params.hardness);
    canvas.triggerVisualRipple(vIdx);
  },
  onNoteOn: (midi, velocity, strikePos) => {
    audio.noteOn(midi, velocity, strikePos);
    keyboard.setNoteVisual(midi, true);
    if (currentMesh) {
      canvas.triggerVisualRipple((midi * 17 + 5) % currentMesh.vertexCount);
    }
  },
  onNoteOff: (midi) => {
    audio.noteOff(midi);
    keyboard.setNoteVisual(midi, false);
  },
  onMode: (modeIndex, amplitude) => {
    if (!currentSpectrum) return;
    const mode = currentSpectrum.modes[modeIndex % currentSpectrum.modes.length];
    if (!mode) return;
    audio.exciteMode(mode.shape, amplitude, mode.index);
    canvas.setPreviewMode(mode.shape);
    window.setTimeout(() => {
      canvas.setPreviewMode(null);
    }, 680);
  },
  onParam: (patch, rebuild) => {
    params = { ...params, ...patch };
    syncSlidersFromParams();
    if (rebuild) {
      rebuildManifold(false);
    } else {
      audio.updateParams(patch);
    }
  },
  onProgress: (elapsed, duration, sectionLabel, playing) => {
    if (!playing) {
      updateAiSongPillIdle();
      return;
    }
    const song = AI_SONGS[currentManifold];
    aiPillBtn.classList.add('playing');
    aiRailBtn.classList.add('playing');
    aiPillIcon.innerHTML = '&#9632;';
    const sect = sectionLabel ? ` · ${sectionLabel}` : '';
    aiPillText.textContent = `${song.title} · ${formatSongTime(elapsed)} / ${formatSongTime(duration)}${sect}`;
    aiPillProgress.style.width = `${Math.min(100, (elapsed / Math.max(1, duration)) * 100)}%`;
    aiRailBtn.innerHTML = `&#9632; ${formatSongTime(elapsed)}`;
  },
  onEnded: () => {
    updateAiSongPillIdle();
  },
});

function toggleAiSong(): void {
  if (aiPlayer.isPlaying()) {
    aiPlayer.stop(true);
    return;
  }
  unlockAndStart();
  aiPlayer.play(currentManifold);
}

aiPillBtn.addEventListener('click', toggleAiSong);
aiRailBtn.addEventListener('click', toggleAiSong);

// Manifold tabs
const tabs = document.querySelectorAll<HTMLButtonElement>('.manifold-tab');
function selectManifoldTab(id: ManifoldId): void {
  currentManifold = id;
  tabs.forEach((t) => t.classList.toggle('active', t.dataset.manifold === id));
}

tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const id = tab.dataset.manifold as ManifoldId;
    if (id === currentManifold) return;
    aiPlayer.stop(false);
    selectManifoldTab(id);
    const preset = PRESETS.find((p) => p.manifold === id);
    if (preset) {
      params = { ...preset.params };
      presetSelect.value = preset.id;
      syncSlidersFromParams();
    }
    updateAiSongPillIdle();
    rebuildManifold(true);
  });
});

// Presets dropdown
presetSelect.addEventListener('change', () => {
  const preset = PRESETS.find((p) => p.id === presetSelect.value);
  if (!preset) return;
  aiPlayer.stop(false);
  params = { ...preset.params };
  selectManifoldTab(preset.manifold);
  syncSlidersFromParams();
  updateAiSongPillIdle();
  rebuildManifold(true);
});

// Tools & Projection toggles
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    canvas.setTool(btn.dataset.tool as InteractionTool);
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-proj]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-proj]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    canvas.setProjection(btn.dataset.proj as ProjectionMode);
  });
});

// Guide modal trigger
guideBtn.addEventListener('click', () => {
  guideModal.open();
});

function pickStrikeCenter(mesh: ManifoldMesh): number {
  if (mesh.id === 'hyperbolic-drum') return 0;
  if (mesh.id === 'tesseract') return 0; // 4-way hypercube corner for rich 4-way wave splitting & loud pickup
  if (mesh.id === 'wormhole') return mesh.pickups[0]; // Upper Universe sheet -> tunnels to Lower!
  if (mesh.id === 'sierpinski') {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < mesh.vertexCount; i++) {
      if (mesh.fixed[i]) continue;
      const d = Math.hypot(mesh.positions[i * 3], mesh.positions[i * 3 + 2]);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }
  const fallback = Math.floor(mesh.vertexCount * 0.28);
  return mesh.fixed[fallback] ? mesh.pickups[0] : fallback;
}

// Audio toggle button (synchronous unlock for mobile Safari)
audioBtn.addEventListener('click', () => {
  if (audio.isRunning()) {
    void audio.suspend().then(() => setAudioUiLive(false));
  } else {
    unlockAndStart();
    if (currentMesh) {
      const center = pickStrikeCenter(currentMesh);
      audio.strike(center, 0.88, params.hardness);
      canvas.triggerVisualRipple(center);
    }
  }
});

// Strike Center button
document.getElementById('btn-strike-center')!.addEventListener('click', () => {
  unlockAndStart();
  if (currentMesh) {
    const target = pickStrikeCenter(currentMesh);
    audio.strike(target, 0.94, params.hardness);
    canvas.triggerVisualRipple(target);
  }
});

// Debug inspection hook
(window as unknown as {
  __manifold?: {
    spectrum: () => EigenSpectrum | null;
    engineMode: () => string;
    outputLevel: () => number;
  };
}).__manifold = {
  spectrum: () => currentSpectrum,
  engineMode: () => audio.getEngineMode(),
  outputLevel: () => audio.getOutputLevel(),
};

// Initial boot
syncSlidersFromParams();
updateAiSongPillIdle();
rebuildManifold(false);
