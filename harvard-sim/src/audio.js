// A tiny synthesised soundscape: no audio files, just Web Audio. Starts on the first click.
export function createAudio(state) {
  let ctx = null, master = null, wind = null, windGain = null, ambT = 0;
  const audio = { ready: false, night: false, season: 'autumn' };

  const noiseBuffer = () => {
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.03 * w) / 1.03; d[i] = last * 3.2; }
    return b;
  };
  audio.start = () => {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = state.muted ? 0 : 0.7; master.connect(ctx.destination);
      wind = ctx.createBufferSource(); wind.buffer = noiseBuffer(); wind.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
      windGain = ctx.createGain(); windGain.gain.value = 0.16;
      wind.connect(f); f.connect(windGain); windGain.connect(master); wind.start();
      audio.ready = true;
    } catch { ctx = null; }
  };
  audio.setMuted = (m) => { if (master) master.gain.setTargetAtTime(m ? 0 : 0.7, ctx.currentTime, 0.05); };

  const tone = (freq, dur, type = 'sine', vol = 0.2, when = 0, slide = 0) => {
    if (!ctx) return;
    const t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  };
  const thud = (vol = 0.12, freq = 900, dur = 0.07) => {
    if (!ctx) return;
    const t = ctx.currentTime, s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    s.buffer = wind.buffer; s.playbackRate.value = 2 + Math.random();
    f.type = 'bandpass'; f.frequency.value = freq * (0.8 + Math.random() * 0.4);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  };

  audio.step = (run) => thud(run ? 0.16 : 0.1, audio.season === 'winter' ? 2400 : 700, 0.06);
  audio.jump = () => tone(260, 0.14, 'triangle', 0.08, 0, 1.6);
  audio.land = () => thud(0.25, 300, 0.12);
  audio.chime = () => { [659, 880, 1319].forEach((f, i) => tone(f, 0.9, 'sine', 0.13, i * 0.11)); };
  audio.quest = () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.5, 'triangle', 0.12, i * 0.09)); };
  audio.bell = () => { [220, 440, 554, 659].forEach((f, i) => tone(f, 3.2 - i * 0.4, 'sine', 0.1 / (i + 1))); };
  audio.ding = () => tone(988, 0.35, 'sine', 0.12);
  audio.gobble = () => { for (let i = 0; i < 6; i++) tone(520 - i * 28, 0.07, 'sawtooth', 0.05, i * 0.06, 0.8); };
  audio.meow = () => tone(620, 0.42, 'triangle', 0.1, 0, 1.5);
  audio.splash = () => { thud(0.4, 500, 0.5); thud(0.25, 1500, 0.35); };
  audio.hit = (combo = 1) => { thud(0.34, 420, 0.1); tone(170 + Math.min(12, combo) * 26, 0.11, 'square', 0.07, 0, 0.7); };
  audio.whoosh = () => thud(0.12, 1900, 0.22);
  audio.zip = () => { tone(260, 0.3, 'sawtooth', 0.045, 0, 4.5); thud(0.16, 2600, 0.3); };
  audio.hurt = () => { tone(150, 0.26, 'sawtooth', 0.12, 0, 0.55); thud(0.3, 250, 0.16); };
  audio.tell = () => tone(1480, 0.09, 'square', 0.05);
  audio.sting = () => { [110, 130.8, 164.8, 220].forEach((f, i) => tone(f, 2.6, 'sawtooth', 0.045, i * 0.05)); tone(55, 3, 'sine', 0.16); };
  audio.bikeBell = () => { tone(2100, 0.5, 'sine', 0.09); tone(2640, 0.5, 'sine', 0.06, 0.09); };

  audio.update = (dt, speed) => {
    if (!ctx) return;
    windGain.gain.setTargetAtTime(0.12 + Math.min(0.22, speed * 0.014), ctx.currentTime, 0.3);
    ambT -= dt;
    if (ambT <= 0) {
      ambT = 2.5 + Math.random() * 6;
      if (audio.night) { for (let i = 0; i < 5; i++) tone(4200, 0.035, 'sine', 0.018, i * 0.07); }
      else if (audio.season !== 'winter') {
        const base = 2400 + Math.random() * 1400, n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) tone(base * (1 + (i % 2) * 0.12), 0.09, 'sine', 0.03, i * 0.13, 1.25);
      }
    }
  };
  return audio;
}
