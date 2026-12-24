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
