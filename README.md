# Manifold Acoustics

**Live Interactive Synth:** https://dboss212121.github.io/manifold-acoustics/

A real-time non-Euclidean physical-modeling synthesizer built with zero runtime dependencies. Play impossible instruments governed by discrete differential geometry and live wave-equation physics right in the browser (desktop or mobile, plus USB/MPE MIDI):

- **Hyperbolic Drum** — Constant Gaussian curvature $K$ polar drumhead ($S_K(\rho) = \sinh(\sqrt{-K}\rho)/\sqrt{-K}$ for $K < 0$, $\rho$ for $K = 0$, $\sin(\sqrt{K}\rho)/\sqrt{K}$ for $K > 0$). Matches analytical Bessel zeros at $K = 0$ and bends into alien overtone series as curvature shifts.
- **Klein Bottle** — Closed non-orientable surface with orientation-reversing gluing along one seam (`(i, Nv) -> ((Nu - i) % Nu, 0)`). No boundary, pure global resonances.
- **Möbius Ribbon** — Single-sided half-twist strip with free Neumann edges (`(Nu, j) -> (0, Nv - 1 - j)`), producing shimmering beating overtone pairs.
- **Non-Newtonian Strings** — Six bridge-coupled strings with Kirchhoff strain-energy pitch glide and velocity-dependent shear-thickening damping.
- **4D Tesseract** — 4-dimensional hypercube (`144` vertices, `32` subdivided struts, `16` four-way corners) rotating live inside-out through the $W$-axis. Bending $K$ adjusts $W$-axis tension to split hyper-degenerate glass-bell modes into microtonal shimmer.
- **Quantum Wormhole** — Ellis–Morris–Thorne hourglass (`180` vertices, `160` quads) bridging two separate universes across a curved throat. Stereo `L`/`R` pickups sit on opposite sheets so sound tunnels across the throat into tight doublet resonances when pinched ($K < 0$).
- **Fractal Sierpiński Gasket** — Level-4 recursive triangle (`123` vertices, `243` edges, `81` facets, open self-similar voids) yielding clustered Strichartz overtone bands.

## Dual-Engine DSP Architecture

1. **Symplectic Störmer–Verlet Mesh Wave Solver (`AudioWorkletProcessor`)**
   - Integrates the discrete Laplace–Beltrami wave equation directly on the manifold's compressed sparse row (CSR) mesh.
   - Automatic Gershgorin sub-stepping guarantees numerical stability for arbitrary curvature, pitch, and nonlinearity.
   - Zero-net-momentum Gaussian strikes + DC drift removal keep closed/free manifolds (Klein bottle, Möbius ribbon) oscillating freely without pinning.
   - Balanced multi-vertex stereo pickups ensure nodal lines never silence a surface and all 6 strings sound loud and balanced across L/R.
   - Supports **Strike**, **Bow** (continuous stick-slip friction), **Damp** (localized damping finger), and direct **Eigenmode Excitation**.

2. **8-Voice Polyphonic Modal Resonator Bank + Native Web Audio Fallback**
   - Exact Householder tridiagonalization + implicit QL iteration with Wilkinson shifts solves the normalized Laplacian $H = M^{-1/2} L M^{-1/2}$ whenever geometry changes.
   - Drives 8 polyphonic voices of complex-phasor damped resonators tuned to the manifold's exact frequency ratios $f_k / f_1$.
   - Includes a synchronous mobile/iOS Web Audio unlock (`audioSession.type = 'playback'`), safety compressor/limiter, live 3-bar signal meter, and a lush native Web Audio modal fallback synthesizer (with procedural stereo convolver reverb) so audio works cleanly even on restricted mobile browsers or first tap.
   - Built-in **Web MIDI & MPE** support (Note On/Off, pitch bend, channel pressure, CC74 slide mapped to live curvature).

3. **4-Delay Hadamard FDN Stereo Reverb**
   - Compact low-pass damped feedback delay network for warm spatial bloom.

## Controls & Shortcuts

- **AI Tune button (bottom-right of canvas or right rail):** Plays a bespoke 1–1.5 minute composition crafted for the active shape—combining live strikes, melodies, eigenmode swells, and real-time geometry morphs:
  - *Saddle & Timpani* (Hyperbolic Drum, ~81s)
  - *Inside-Out Glass Waltz* (Klein Bottle, ~81s)
  - *Half-Twist Perpetual Motion* (Möbius Ribbon, ~75s)
  - *Oobleck Groove* (Fluid Strings, ~82s)
  - *Zeeman Cathedral* (4D Tesseract, ~85s)
  - *Binaural Crossing* (Quantum Wormhole, ~86s)
  - *Cantor Gamelan* (Fractal Sierpiński Gasket, ~77s)
- **Click / tap surface:** Strike, bow, or damp directly at the picked vertex on the 3D manifold.
- **Guide button:** Opens the built-in *About & Field Manual* with quick-start tips, a complete explanation of every button and slider, phone audio checklist, and plain-English descriptions of all 7 geometries.
- **Shift-drag / right-drag / Orbit tool:** Rotate camera; scroll wheel to zoom.
- **3D / Flat toggle:** Smoothly morph between 3D immersion and flat intrinsic (Poincaré-like) projection.
- **Eigenmode Spectrum:** Hover any spectral bar to preview its Chladni standing-wave shape on the manifold; click to excite that pure mode.
- **Keyboard:** Play polyphonic chords with computer keys `A` through `'` (`C3`–`F4`) or connect a Web MIDI / MPE controller.

> **Playing on a phone?** Turn off the physical Silent / Ring switch, raise your media volume, and tap the instrument or **Start Audio**. The three small meter bars inside **Audio Live** pulse whenever audio is flowing.

## Development & Physics Verification

```bash
npm install
npm test       # Runs analytical Bessel, curvature shift, topology, DC-pinning, pickup, and 48k-sample stability tests
npm run dev    # Starts Vite dev server on http://localhost:5173
npm run build  # Type-checks and builds self-contained dist/index.html
```

## License

MIT
