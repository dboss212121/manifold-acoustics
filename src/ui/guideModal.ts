export class GuideModal {
  private overlay: HTMLDivElement;
  private onClose?: () => void;

  constructor(onClose?: () => void) {
    this.onClose = onClose;

    const overlay = document.createElement('div');
    overlay.className = 'guide-overlay';
    overlay.id = 'guide-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'guide-title');
    overlay.hidden = true;

    overlay.innerHTML = `
      <div class="guide-dialog">
        <header class="guide-header">
          <div>
            <span class="guide-kicker">ABOUT &amp; FIELD MANUAL</span>
            <h2 id="guide-title">Playing Impossible Geometry</h2>
          </div>
          <button type="button" class="guide-close" id="guide-close" aria-label="Close guide">&times;</button>
        </header>

        <div class="guide-body">
          <section class="guide-section">
            <h3>30-Second Quick Start</h3>
            <div class="guide-steps">
              <div class="guide-step">
                <span class="step-num">1</span>
                <div>
                  <strong>Tap or click the 3D surface.</strong> Strike near the center for deep, warm fundamentals—or closer to the rim for bright, metallic overtones. Watch the copper <code>L</code> and teal <code>R</code> dots: those are your stereo microphones.
                </div>
              </div>
              <div class="guide-step">
                <span class="step-num">2</span>
                <div>
                  <strong>Switch playing tools (top-left of canvas).</strong>
                  <code>Strike</code> acts like a mallet or pluck; <code>Bow</code> lets you hold and drag for singing-bowl sustain; <code>Damp</code> mutes a spot to isolate harmonics; <code>Orbit</code> rotates the 3D view (or Shift-drag / right-drag anytime).
                </div>
              </div>
              <div class="guide-step">
                <span class="step-num">3</span>
                <div>
                  <strong>Explore the bottom spectrum &amp; keyboard.</strong>
                  Hover any vertical bar in the <em>Eigenmode Spectrum</em> to watch that pure standing wave vibrate—click it to sound that exact overtone alone. Play polyphonic chords using the <em>Modal Keyboard</em> (keys <code>A</code>–<code>'</code>) or plug in a USB / MPE MIDI controller (<code>CC74</code> slide bends curvature live).
                </div>
              </div>
            </div>

            <div class="guide-phone-tip">
              <strong>On a phone or tablet?</strong> Turn off your device's physical Silent / Ring switch, raise your <em>media</em> volume, and tap the instrument or <strong>Start Audio</strong>. When sound is flowing, the three small meter bars inside the <strong>Audio Live</strong> button pulse with the signal.
            </div>
          </section>

          <section class="guide-section">
            <h3>The 7 Impossible Instruments</h3>
            <div class="guide-grid">
              <article class="guide-card">
                <h4>Hyperbolic Drum</h4>
                <p>A drumhead stretched over curved space. At <code>K = 0.00</code> it behaves like a real flat timpani (matching textbook Bessel overtones); slide negative into hyperbolic saddle territory (<code>K &lt; 0</code>) for dark, flared gong partials, or positive (<code>K &gt; 0</code>) into a bright spherical bell.</p>
              </article>
              <article class="guide-card">
                <h4>Klein Bottle</h4>
                <p>A closed, inside-out vessel with no rim or boundary. Waves travel through an orientation-reversing seam and come back flipped, creating hollow, singing glass resonances that cannot exist in ordinary 3D rooms.</p>
              </article>
              <article class="guide-card">
                <h4>Möbius Ribbon</h4>
                <p>A single-sided strip with a half-twist loop. Because vibrations travel around twice before meeting their original orientation, modes naturally split into shimmering, beating bronze pairs.</p>
              </article>
              <article class="guide-card">
                <h4>Fluid Strings</h4>
                <p>Six bridge-coupled strings submerged in a shear-thickening non-Newtonian fluid (like cornstarch &amp; water). Loud plucks stiffen pitch and thicken resistance dynamically; <em>Curvature K</em> stretches or compresses the tuning intervals across all six strings.</p>
              </article>
              <article class="guide-card">
                <h4>4D Tesseract</h4>
                <p>A 4-dimensional hypercube built from 32 resonant struts meeting at 16 four-way corners. At <code>K = 0</code> perfect 4D symmetry locks overtones into glassy bell chords; bending <code>K</code> alters 4th-dimension (<em>W</em>) tension to split them into microtonal shimmer while the cube turns inside-out.</p>
              </article>
              <article class="guide-card">
                <h4>Quantum Wormhole</h4>
                <p>An Ellis–Morris–Thorne hourglass linking two separate universes across a curved throat. The copper <code>L</code> and teal <code>R</code> microphones sit on opposite sheets so sound literally tunnels from one ear to the other, while negative <code>K</code> pinches the throat into tight doublet resonances.</p>
              </article>
              <article class="guide-card">
                <h4>Sierpiński Gasket</h4>
                <p>A level-4 fractal triangle with 81 solid brass facets and self-similar open voids. Waves scatter through the recursive bottlenecks to produce clustered Strichartz overtone bands found nowhere in ordinary drums or plates.</p>
              </article>
            </div>
          </section>

          <section class="guide-section">
            <h3>Every Button &amp; Slider Explained</h3>
            <div class="ref-groups">
              <div class="ref-group">
                <h4>Top Bar &amp; AI Song</h4>
                <dl class="ref-list">
                  <div>
                    <dt>Instrument Tabs</dt>
                    <dd>Switch between <code>Drum</code>, <code>Klein</code>, <code>Möbius</code>, <code>Strings</code>, <code>Tesseract</code>, <code>Wormhole</code>, and <code>Fractal</code>. Each loads a matching preset and stops any running AI tune.</dd>
                  </div>
                  <div>
                    <dt>Preset Dropdown</dt>
                    <dd>Jump directly to 9 curated sounds (e.g., <em>Euclidean Timpani</em>, <em>Hypercube Glass Bell</em>, <em>Einstein–Rosen Choir</em>) with pre-tuned geometry and material sliders.</dd>
                  </div>
                  <div>
                    <dt>Guide</dt>
                    <dd>Opens this field manual anytime. Close with <code>&times;</code>, <code>Escape</code>, or clicking outside.</dd>
                  </div>
                  <div>
                    <dt>MIDI Badge</dt>
                    <dd>Shows USB/Bluetooth MIDI status. Supports notes, pitch bend, aftertouch pressure, and MPE slide (<code>CC74</code> bends <em>Curvature K</em> live).</dd>
                  </div>
                  <div>
                    <dt>Start Audio / Audio Live</dt>
                    <dd>Unlocks or pauses the audio engine. The 3 tiny meter bars inside pulse whenever real sound is leaving the synth.</dd>
                  </div>
                  <div>
                    <dt>AI Tune Pill</dt>
                    <dd>Plays a bespoke 1–1.5 min algorithmic tune composed specifically for the active shape—combining live strikes, melodies, eigenmode swells, and geometry morphs in real time.</dd>
                  </div>
                </dl>
              </div>

              <div class="ref-group">
                <h4>Canvas Tools &amp; Live Readout</h4>
                <dl class="ref-list">
                  <div>
                    <dt>Strike</dt>
                    <dd>Default mallet/pluck tool. Tap or drag quickly across the surface to hit vertices with velocity scaled to your movement.</dd>
                  </div>
                  <div>
                    <dt>Bow</dt>
                    <dd>Hold and drag on the surface for continuous stick-slip friction—turns any geometry into a haunting singing bowl or bowed glass.</dd>
                  </div>
                  <div>
                    <dt>Damp</dt>
                    <dd>Hold a finger/cursor on one spot to mute it heavily, isolating higher harmonic overtones everywhere else.</dd>
                  </div>
                  <div>
                    <dt>Orbit</dt>
                    <dd>Drag to rotate the 3D camera without making sound (you can also Shift-drag or right-drag anytime, and scroll to zoom).</dd>
                  </div>
                  <div>
                    <dt>3D / Flat</dt>
                    <dd>Morphs between the 3D curved immersion and a flat top-down intrinsic map (great for seeing Poincaré hyperbolic spacing or the Tesseract octagon).</dd>
                  </div>
                  <div>
                    <dt>HUD (K · f₁ · DOFs)</dt>
                    <dd>Shows current curvature <code>K</code>, fundamental pitch <code>f₁</code> in Hz, and active vibrating mesh points (degrees of freedom).</dd>
                  </div>
                </dl>
              </div>

              <div class="ref-group">
                <h4>Geometry Controls</h4>
                <dl class="ref-list">
                  <div>
                    <dt>Gaussian Curvature K</dt>
                    <dd>The star knob—changes the rules of space: bends the <strong>Drum</strong> from saddle gong (<code>&lt;0</code>) through flat timpani (<code>0</code>) to spherical bell (<code>&gt;0</code>); tightens/flares the <strong>Klein</strong> neck &amp; <strong>Möbius</strong> rim; stretches <strong>Strings</strong> tuning; breaks 4D <em>W</em>-axis symmetry on <strong>Tesseract</strong>; pinches/widens the <strong>Wormhole</strong> throat; and shifts radial fractal conductance on <strong>Sierpiński</strong>.</dd>
                  </div>
                  <div>
                    <dt>-3.0 Hyp / 0.0 Flat / +1.35 Sph</dt>
                    <dd>Instant snap buttons to hear negative hyperbolic, flat Euclidean (real-world Bessel reference), and positive spherical curvature side by side.</dd>
                  </div>
                  <div>
                    <dt>Topology Warp</dt>
                    <dd>Adds directional asymmetry: ovalizes the drum &amp; radial/ring tension, shifts Klein aspect ratio, widens Möbius ribbon, raises string bridge coupling, turns the Tesseract inside-out in 4D, imbalances Wormhole upper/lower sheets, or adds 3-lobe twist to the Fractal.</dd>
                  </div>
                </dl>
              </div>

              <div class="ref-group">
                <h4>Material &amp; Acoustic Space</h4>
                <dl class="ref-list">
                  <div>
                    <dt>Base Pitch (f₁)</dt>
                    <dd>Tunes the lowest fundamental resonance (<code>55–330 Hz</code>). Lower values sound cavernous and gong-like; higher values ring crisp and bell-like (great on phone speakers).</dd>
                  </div>
                  <div>
                    <dt>Mallet Hardness</dt>
                    <dd>Sets the sharpness of each strike. Low = wide, soft felt mallet (warm bass). High = narrow, hard metal/glass striker (bright, sparkling overtones).</dd>
                  </div>
                  <div>
                    <dt>Sustain / Damping</dt>
                    <dd>Controls how fast vibrations die out. Low = long singing cathedral decay. High = short, tight, percussive thud.</dd>
                  </div>
                  <div>
                    <dt>Fluid Nonlinearity</dt>
                    <dd>Adds real large-amplitude physics: loud hits momentarily glide pitch upward (Kirchhoff tension stiffening) and trigger shear-thickening resistance like cornstarch &amp; water.</dd>
                  </div>
                  <div>
                    <dt>Hall Reverb</dt>
                    <dd>Blends in the stereo 4-delay Hadamard concert-hall reverb for lush spatial tail and depth.</dd>
                  </div>
                  <div>
                    <dt>Pickup Spread</dt>
                    <dd>Width between the copper <code>L</code> and teal <code>R</code> microphones. <code>0%</code> = centered mono; <code>100%</code> = dramatic wide stereo (especially wild on Wormhole).</dd>
                  </div>
                  <div>
                    <dt>Output Gain</dt>
                    <dd>Master volume feeding the built-in safety limiter so loud chords stay warm without harsh clipping.</dd>
                  </div>
                  <div>
                    <dt>Strike Center</dt>
                    <dd>Triggers an immediate mallet hit on the manifold's sweet spot (4-way corner on Tesseract, Upper sheet on Wormhole, center on Drum).</dd>
                  </div>
                </dl>
              </div>

              <div class="ref-group ref-group-wide">
                <h4>Bottom Dock Instruments</h4>
                <dl class="ref-list ref-list-two">
                  <div>
                    <dt>Eigenmode Spectrum</dt>
                    <dd>Shows every exact overtone ratio (<code>f_k / f₁</code>) solved from the shape's geometry. Dotted teal ticks mark textbook references (Bessel zeros for drums, integers for strings). Hover any bar to see its Chladni standing-wave shape live on the 3D surface; click it to ring that pure overtone alone.</dd>
                  </div>
                  <div>
                    <dt>Modal Keyboard</dt>
                    <dd>8-voice polyphonic keyboard (<code>C3–F4</code>) whose voices are sculpted from the active shape's exact overtone fingerprint. Tap keys, press computer keys <code>A</code> through <code>'</code>, or connect MIDI. Playing highlights keys and ripples the 3D mesh.</dd>
                  </div>
                </dl>
              </div>
            </div>
          </section>

          <section class="guide-section">
            <h3>Under the Hood</h3>
            <p class="guide-prose">
              There are zero audio samples or standard oscillator patches here. Every time you bend <strong>Gaussian Curvature K</strong> or <strong>Topology Warp</strong>, Manifold Acoustics rebuilds the discrete Laplace–Beltrami operator on the mesh and solves its exact eigenvalues and mode shapes in real time (~49 ms) using Householder tridiagonalization and implicit QL iteration. Audio runs through a dual engine: a symplectic Störmer–Verlet wave solver on the 3D surface plus an 8-voice polyphonic modal resonator bank—with automatic native Web Audio modal synthesis fallback on restricted mobile browsers—into a gentle safety limiter and stereo reverb.
            </p>
            <div class="guide-footer-links">
              <a href="https://github.com/dboss212121/manifold-acoustics" target="_blank" rel="noopener noreferrer">Source &amp; Physics Tests on GitHub &nearr;</a>
              <button type="button" class="guide-cta" id="guide-start-btn">Start Playing</button>
            </div>
          </section>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    this.overlay = overlay;

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) this.close();
    });
    overlay.querySelector('#guide-close')?.addEventListener('click', () => this.close());
    overlay.querySelector('#guide-start-btn')?.addEventListener('click', () => this.close());

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.overlay.hidden) {
        this.close();
      }
    });
  }

  open(): void {
    this.overlay.hidden = false;
    const body = this.overlay.querySelector('.guide-body') as HTMLElement | null;
    if (body) body.scrollTop = 0;
    (this.overlay.querySelector('#guide-close') as HTMLButtonElement | null)?.focus();
  }

  close(): void {
    if (this.overlay.hidden) return;
    this.overlay.hidden = true;
    this.onClose?.();
  }

  isOpen(): boolean {
    return !this.overlay.hidden;
  }
}
