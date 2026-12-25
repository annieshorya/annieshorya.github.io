// Engine and synth, made in the browser with Web Audio. Nothing plays until the visitor turns it on.
const NOTE = n => 440 * 2 ** ((n - 69) / 12);
const CHORDS = [[45, 57, 60, 64, 69], [41, 57, 60, 65, 69], [48, 55, 60, 64, 67], [43, 55, 59, 62, 67]];   // Am F C G
const PATTERN = [1, 2, 3, 4, 3, 2, 4, 3], STEP = 60 / 104 / 4;

export function createSound() {
  let ctx, master, engine, tone, oscs, wind, windGain, music, filter, on = false, step = 0, nextAt = 0, pace = 0, ducked = false;

  function build() {
    ctx = new AudioContext();
    const squash = ctx.createDynamicsCompressor(); squash.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = 0; master.connect(squash);
    // engine: two saws and a sub, opened up by a low-pass filter as speed rises
    tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 160; tone.Q.value = 3;
    engine = ctx.createGain(); engine.gain.value = .1; tone.connect(engine).connect(master);
    oscs = [['sawtooth', 1], ['sawtooth', 1.012], ['square', .5]].map(([type, ratio]) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = 42 * ratio; o.connect(tone); o.start(); return { o, ratio };
    });
    const len = ctx.sampleRate * 2, noise = ctx.createBuffer(1, len, ctx.sampleRate), d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    wind = ctx.createBufferSource(); wind.buffer = noise; wind.loop = true;
    const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 900; band.Q.value = .5;
    windGain = ctx.createGain(); windGain.gain.value = 0; wind.connect(band).connect(windGain).connect(master); wind.start();
    // synth: an arpeggio with a short echo
    filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 700; filter.Q.value = 5;
    music = ctx.createGain(); music.gain.value = .5; filter.connect(music).connect(master);
    const echo = ctx.createDelay(1), back = ctx.createGain(); echo.delayTime.value = STEP * 3; back.gain.value = .35;
    music.connect(echo); echo.connect(back); back.connect(echo); back.connect(master);
  }
  function pluck(freq, at, length, level, out = filter, type = 'sawtooth') {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + .008); g.gain.exponentialRampToValueAtTime(.0008, at + length);
    o.connect(g).connect(out); o.start(at); o.stop(at + length + .02);
  }
  const level = () => master.gain.setTargetAtTime(on ? (ducked ? .12 : .6) : 0, ctx.currentTime, .12);
  document.addEventListener('visibilitychange', () => { if (ctx && on) document.hidden ? ctx.suspend() : ctx.resume(); });

  return {
    get on() { return on; },
    toggle() {
      if (!ctx) build();
      on = !on; ctx.resume(); level(); nextAt = ctx.currentTime + .06;
      if (!on) setTimeout(() => { if (!on) ctx.suspend(); }, 700);
      return on;
    },
    duck(v) { if (v !== ducked) { ducked = v; if (ctx) level(); } },
    update(speed) {
      if (!on || ctx.state !== 'running') return;
      const t = ctx.currentTime, v = Math.min(1, Math.abs(speed) / 75); pace += (v - pace) * .12;
      // climbs through gears rather than one long whine
      const gear = Math.min(3.999, pace * 4), rev = pace < .02 ? 0 : .35 + .65 * (gear % 1);
      const f = 40 + pace * 48 + rev * 26;
      oscs.forEach(({ o, ratio }) => o.frequency.setTargetAtTime(f * ratio, t, .06));
      tone.frequency.setTargetAtTime(150 + pace * 1100, t, .08); engine.gain.setTargetAtTime(.09 + pace * .16, t, .08);
      windGain.gain.setTargetAtTime(pace * pace * .12, t, .1); filter.frequency.setTargetAtTime(500 + pace * 3600, t, .15);
      if (nextAt < t - .2) nextAt = t + .02;
      while (nextAt < t + .14) {
        const chord = CHORDS[Math.floor(step / 32) % 4], i = step % 8;
        if (step % 32 === 0) pluck(NOTE(chord[0]), nextAt, STEP * 28, .22);
        if (pace > .12 || step % 2 === 0) pluck(NOTE(chord[PATTERN[i]] + (pace > .55 && i % 4 === 3 ? 12 : 0)), nextAt, .22, .07 + pace * .1);
        if (pace > .3 && step % 4 === 0) pluck(NOTE(chord[0]), nextAt, .16, .26 * pace, filter, 'square');
        step++; nextAt += STEP;
      }
    },
    collect(n) { if (on) { const t = ctx.currentTime, b = 69 + [0, 3, 5, 7, 10][n % 5]; pluck(NOTE(b), t, .18, .2, master, 'triangle'); pluck(NOTE(b + 12), t + .07, .3, .2, master, 'triangle'); } },
    hit() { if (on) { pluck(70, ctx.currentTime, .4, .5, master, 'square'); } },
    lamp(go) { if (on) pluck(go ? 880 : 440, ctx.currentTime, go ? .5 : .16, .16, master, 'square'); },
  };
}
