/**
 * Procedural sound effects — no audio assets needed (placeholder art rule).
 * A single AudioContext is created lazily on the first user gesture.
 */
let ctx: AudioContext | null = null;

export function ensureAudio(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function noiseBuffer(c: AudioContext, seconds: number): AudioBuffer {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function envGain(c: AudioContext, peak: number, decay: number): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(peak, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + decay);
  g.connect(c.destination);
  return g;
}

function blip(freq: number, dur: number, peak = 0.2, type: OscillatorType = "square") {
  try {
    const c = ensureAudio();
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.connect(envGain(c, peak, dur));
    o.start();
    o.stop(c.currentTime + dur);
  } catch {
    /* audio unavailable */
  }
}

export const sfx = {
  /** live round: noise burst through a lowpass + a body thump */
  bang() {
    try {
      const c = ensureAudio();
      const src = c.createBufferSource();
      src.buffer = noiseBuffer(c, 0.4);
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(4000, c.currentTime);
      lp.frequency.exponentialRampToValueAtTime(200, c.currentTime + 0.35);
      src.connect(lp);
      lp.connect(envGain(c, 0.8, 0.4));
      src.start();

      const o = c.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(150, c.currentTime);
      o.frequency.exponentialRampToValueAtTime(40, c.currentTime + 0.25);
      o.connect(envGain(c, 0.6, 0.3));
      o.start();
      o.stop(c.currentTime + 0.3);
    } catch {
      /* audio unavailable */
    }
  },
  /** blank: dry hammer click */
  click() {
    blip(2200, 0.04, 0.25);
    setTimeout(() => blip(1400, 0.03, 0.15), 40);
  },
  reload() {
    blip(700, 0.05, 0.12);
    setTimeout(() => blip(900, 0.05, 0.12), 110);
    setTimeout(() => blip(1100, 0.06, 0.12), 220);
  },
  spin() {
    try {
      const c = ensureAudio();
      // decelerating ratchet ticks
      let t = 0;
      for (let i = 0; i < 16; i++) {
        t += 0.04 + i * 0.012;
        const o = c.createOscillator();
        o.type = "square";
        o.frequency.value = 1800;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, c.currentTime + t);
        g.gain.linearRampToValueAtTime(0.12, c.currentTime + t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t + 0.03);
        g.connect(c.destination);
        o.connect(g);
        o.start(c.currentTime + t);
        o.stop(c.currentTime + t + 0.04);
      }
    } catch {
      /* audio unavailable */
    }
  },
  yourTurn() {
    blip(880, 0.08, 0.15, "sine");
    setTimeout(() => blip(1320, 0.1, 0.15, "sine"), 90);
  },
  eliminated() {
    blip(220, 0.3, 0.25, "sawtooth");
    setTimeout(() => blip(110, 0.4, 0.25, "sawtooth"), 150);
  },
  victory() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => blip(f, 0.18, 0.18, "sine"), i * 140));
  },
};
