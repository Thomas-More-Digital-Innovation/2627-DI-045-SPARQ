// The sounds of a phone call, made in the browser (no audio files): the ringing tone while the
// call connects, and a short tone when you hang up. Quiet, and only after a click (browsers allow
// sound only then).

let context: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    context ??= new AudioContext();
    void context.resume();
    return context;
  } catch {
    return null; // no sound: the call works without it
  }
}

/** One tone of 425 Hz (the European ringing tone) from `start` for `length` seconds. */
function tone(ctx: AudioContext, start: number, length: number, frequency = 425) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.06, start + 0.02); // no click at the start and end
  gain.gain.setValueAtTime(0.06, start + length - 0.02);
  gain.gain.linearRampToValueAtTime(0, start + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + length);
  return osc;
}

/** Ringing: 1 second of tone, 4 seconds of silence, until the returned function is called. */
export function ring(): () => void {
  const ctx = audio();
  if (!ctx) return () => {};
  const tones: OscillatorNode[] = [];
  const next = () => tones.push(tone(ctx, ctx.currentTime + 0.05, 1));
  next();
  const timer = window.setInterval(next, 5000);
  return () => {
    window.clearInterval(timer);
    for (const osc of tones) {
      try { osc.stop(); } catch { /* already stopped */ }
    }
  };
}

/** Hung up: three short tones. */
export function hangUpTone() {
  const ctx = audio();
  if (!ctx) return;
  for (let i = 0; i < 3; i++) tone(ctx, ctx.currentTime + i * 0.25, 0.15, 480);
}
