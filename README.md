# Manifold Acoustics

A real-time non-Euclidean physical-modeling synthesizer built with zero runtime dependencies. Play impossible instruments governed by discrete differential geometry and live wave-equation physics right in the browser:

- **Hyperbolic Drum** — Constant Gaussian curvature $K$ polar drumhead ($S_K(\rho) = \sinh(\sqrt{-K}\rho)/\sqrt{-K}$ for $K < 0$, $\rho$ for $K = 0$, $\sin(\sqrt{K}\rho)/\sqrt{K}$ for $K > 0$). Matches analytical Bessel zeros at $K = 0$ and bends into alien overtone series as curvature shifts.
- **Klein Bottle** — Closed non-orientable surface with orientation-reversing gluing along one seam (`(i, Nv) -> ((Nu - i) % Nu, 0)`). No boundary, pure global resonances.
- **Möbius Ribbon** — Single-sided half-twist strip with free Neumann edges (`(Nu, j) -> (0, Nv - 1 - j)`), producing shimmering beating overtone pairs.
- **Non-Newtonian Strings** — Six bridge-coupled strings with Kirchhoff strain-energy pitch glide and velocity-dependent shear-thickening damping.

## Dual-Engine DSP Architecture

1. **Symplectic Störmer–Verlet Mesh Wave Solver (`AudioWorkletProcessor`)**
   - Integrates the discrete Laplace–Beltrami wave equation directly on the manifold's compressed sparse row (CSR) mesh.
   - Automatic Gershgorin sub-stepping guarantees numerical stability for arbitrary curvature, pitch, and nonlinearity.
   - Supports **Strike** (Gaussian mallet impulse), **Bow** (continuous stick-slip friction), **Damp** (localized damping finger), and direct **Eigenmode Excitation**.
   - Streams displaced vertex states back to the main thread (~36 Hz) for real-time 3D wave visuals.

2. **8-Voice Polyphonic Modal Resonator Bank**
   - Exact Householder tridiagonalization + implicit QL iteration with Wilkinson shifts solves the normalized Laplacian $H = M^{-1/2} L M^{-1/2}$ whenever geometry changes.
   - Drives 8 polyphonic voices of complex-phasor damped resonators tuned to the manifold's exact frequency ratios $f_k / f_1$.
   - Built-in **Web MIDI & MPE** support (Note On/Off, pitch bend, channel pressure, CC74 slide mapped to live curvature).

3. **4-Delay Hadamard FDN Stereo Reverb**
   - Compact low-pass damped feedback delay network for warm spatial bloom.

## Controls & Shortcuts

- **Click / drag surface:** Strike, bow, or damp directly at the picked vertex on the 3D manifold.
- **Shift-drag / right-drag / Orbit tool:** Rotate camera; scroll wheel to zoom.
- **3D / Flat toggle:** Smoothly morph between 3D immersion and flat intrinsic (Poincaré-like) projection.
- **Eigenmode Spectrum:** Hover any spectral bar to preview its Chladni standing-wave shape on the manifold; click to excite that pure mode.
- **Keyboard:** Play polyphonic chords with computer keys `A` through `'` (`C3`–`F4`) or connect a Web MIDI / MPE controller.

## Development & Physics Verification

```bash
npm install
npm test       # Runs analytical Bessel, curvature shift, topology, and 48k-sample stability tests
npm run dev    # Starts Vite dev server on http://localhost:5173
npm run build  # Type-checks and builds self-contained dist/index.html
```

## License

MIT
