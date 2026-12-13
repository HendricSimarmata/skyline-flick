// Tiny WebAudio synth — no audio files, works fully offline.
let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(value: boolean) {
  muted = value;
}

export function isMuted() {
  return muted;
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, durationMs: number, type: OscillatorType, gainPeak: number, delayMs = 0, slideTo?: number) {
  if (muted) return;
  const ac = audio();
  if (!ac) return;
  const t0 = ac.currentTime + delayMs / 1000;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + durationMs / 1000);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationMs / 1000);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + durationMs / 1000 + 0.02);
}

export const sfx = {
  hit(combo: number) {
    // Pitch climbs with the combo so a streak *sounds* like a streak.
    const base = 520 + Math.min(combo, 20) * 28;
    tone(base, 110, 'sine', 0.22, 0, base * 1.5);
  },
  golden() {
    tone(880, 140, 'triangle', 0.25);
    tone(1318, 200, 'triangle', 0.25, 70);
    tone(1760, 260, 'sine', 0.2, 140);
  },
  decoy() {
    tone(220, 240, 'sawtooth', 0.16, 0, 110);
  },
  miss() {
    tone(180, 90, 'sine', 0.08, 0, 140);
  },
  count(final: boolean) {
    tone(final ? 1046 : 659, final ? 320 : 160, 'square', 0.12);
  },
  end() {
    tone(784, 180, 'triangle', 0.22);
    tone(988, 180, 'triangle', 0.22, 150);
    tone(1318, 380, 'triangle', 0.24, 300);
  },
};
