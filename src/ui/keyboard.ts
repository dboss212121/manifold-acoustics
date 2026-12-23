export interface KeyboardCallbacks {
  onNoteOn: (midi: number, velocity: number) => void;
  onNoteOff: (midi: number) => void;
}

interface KeyDef {
  midi: number;
  label: string;
  keyChar: string;
  isSharp: boolean;
}

const KEYS: KeyDef[] = [
  { midi: 48, label: 'C3', keyChar: 'A', isSharp: false },
  { midi: 49, label: 'C#3', keyChar: 'W', isSharp: true },
  { midi: 50, label: 'D3', keyChar: 'S', isSharp: false },
  { midi: 51, label: 'D#3', keyChar: 'E', isSharp: true },
  { midi: 52, label: 'E3', keyChar: 'D', isSharp: false },
  { midi: 53, label: 'F3', keyChar: 'F', isSharp: false },
  { midi: 54, label: 'F#3', keyChar: 'T', isSharp: true },
  { midi: 55, label: 'G3', keyChar: 'G', isSharp: false },
  { midi: 56, label: 'G#3', keyChar: 'Y', isSharp: true },
  { midi: 57, label: 'A3', keyChar: 'H', isSharp: false },
  { midi: 58, label: 'A#3', keyChar: 'U', isSharp: true },
  { midi: 59, label: 'B3', keyChar: 'J', isSharp: false },
  { midi: 60, label: 'C4', keyChar: 'K', isSharp: false },
  { midi: 61, label: 'C#4', keyChar: 'O', isSharp: true },
  { midi: 62, label: 'D4', keyChar: 'L', isSharp: false },
  { midi: 63, label: 'D#4', keyChar: 'P', isSharp: true },
  { midi: 64, label: 'E4', keyChar: ';', isSharp: false },
  { midi: 65, label: 'F4', keyChar: "'", isSharp: false },
];

export class MicroKeyboard {
  private container: HTMLElement;
  private callbacks: KeyboardCallbacks;
  private keyEls = new Map<number, HTMLElement>();
  private heldKeys = new Set<string>();
  private keyByCode = new Map<string, KeyDef>();

  constructor(container: HTMLElement, callbacks: KeyboardCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    for (const k of KEYS) {
      this.keyByCode.set(k.keyChar.toLowerCase(), k);
    }

    const row = document.createElement('div');
    row.className = 'keyboard-keys';

    for (const k of KEYS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `key-${k.midi}`;
      btn.className = k.isSharp ? 'kb-key kb-sharp' : 'kb-key kb-white';
      btn.setAttribute('aria-label', `Play note ${k.label}`);
      btn.innerHTML = `<span class="kb-hint">${k.keyChar}</span>`;

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.press(k.midi, 0.85);
      });
      const release = () => this.release(k.midi);
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointerleave', release);
      btn.addEventListener('pointercancel', release);

      this.keyEls.set(k.midi, btn);
      row.appendChild(btn);
    }

    this.container.appendChild(row);

    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  setNoteVisual(midi: number, active: boolean): void {
    const el = this.keyEls.get(midi);
    if (el) el.classList.toggle('active', active);
  }

  private press(midi: number, velocity: number): void {
    this.setNoteVisual(midi, true);
    this.callbacks.onNoteOn(midi, velocity);
  }

  private release(midi: number): void {
    this.setNoteVisual(midi, false);
    this.callbacks.onNoteOff(midi);
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const ch = e.key.toLowerCase();
    const def = this.keyByCode.get(ch);
    if (!def || this.heldKeys.has(ch)) return;
    this.heldKeys.add(ch);
    this.press(def.midi, 0.82);
  }

  private onKeyUp(e: KeyboardEvent): void {
    const ch = e.key.toLowerCase();
    const def = this.keyByCode.get(ch);
    if (!def) return;
    this.heldKeys.delete(ch);
    this.release(def.midi);
  }
}
