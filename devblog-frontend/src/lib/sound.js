// Tiny Web Audio notification chimes — no audio files needed.
// Tones are synthesized with oscillators so they work everywhere.
let ctx = null;

const getCtx = () => {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
};

const tone = (audioCtx, freq, start, duration, type = 'sine', gainVal = 0.18) => {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainVal, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.05);
};

// kind: 'dm' | 'channel' | 'post' | 'social' | 'join'
export const playChime = (kind = 'social') => {
  try {
    const audioCtx = getCtx();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;

    switch (kind) {
      case 'dm':
        // soft two-note rising chime (phone-style message)
        tone(audioCtx, 783.99, now, 0.35, 'sine', 0.16);
        tone(audioCtx, 1318.5, now + 0.16, 0.5, 'sine', 0.14);
        break;
      case 'channel':
        // single warm "ding" for group messages
        tone(audioCtx, 987.77, now, 0.45, 'triangle', 0.16);
        tone(audioCtx, 1480, now + 0.08, 0.5, 'sine', 0.08);
        break;
      case 'post':
        // bright upbeat triad — new content
        tone(audioCtx, 659.25, now, 0.16, 'triangle', 0.14);
        tone(audioCtx, 830.61, now + 0.12, 0.16, 'triangle', 0.14);
        tone(audioCtx, 1046.5, now + 0.24, 0.35, 'triangle', 0.14);
        break;
      case 'join':
        // soft descending "whoosh" for new members
        tone(audioCtx, 698.46, now, 0.2, 'sine', 0.12);
        tone(audioCtx, 523.25, now + 0.18, 0.35, 'sine', 0.12);
        break;
      case 'social':
      default:
        // subtle single blip (likes, comments, replies, follows)
        tone(audioCtx, 880, now, 0.25, 'sine', 0.12);
        break;
    }
  } catch (err) {
    // Audio synthesis is best-effort; never break the app over a chime.
    console.debug('Chime skipped:', err && err.message);
  }
};

export default playChime;