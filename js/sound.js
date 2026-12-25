// Synth music with a quiet electric glide for the car, made in the browser with Web Audio.
// Nothing plays until the visitor turns it on.
const NOTE = n => 440 * 2 ** ((n - 69) / 12);
const CHORDS = [[45, 57, 60, 64, 69], [41, 57, 60, 65, 69], [48, 55, 60, 64, 67], [43, 55, 59, 62, 67]];   // Am F C G
const PATTERN = [1, 2, 3, 4, 3, 2, 4, 3], STEP = 60 / 104 / 4;

export function createSound() {
  let ctx, master, car, tone, hum, wind, windGain, air, music, filter, on = false, step = 0, nextAt = 0, pace = 0, ducked = false, seen = 0;

  function build() {
    ctx = new AudioContext();
    const squash = ctx.createDynamicsCompressor(); squash.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = 0; master.connect(squash);
    // the car: pure tones on the root of whichever chord is playing, so it sits inside the music. Kept well below it.
    car = ctx.createGain(); car.gain.value = 0; tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 200; tone.Q.value = .3;
    tone.connect(car).connect(master);
    hum = [[1, .6], [2, .3], [2.006, .3], [3, .1]].map(([ratio, level]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(); g.gain.value = level; o.frequency.value = NOTE(CHORDS[0][0]) * ratio; o.connect(g).connect(tone); o.start(); return { o, ratio };
    });
    const len = ctx.sampleRate * 2, noise = ctx.createBuffer(1, len, ctx.sampleRate), d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    wind = ctx.createBufferSource(); wind.buffer = noise; wind.loop = true;
    air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 300; air.Q.value = .3;
    windGain = ctx.createGain(); windGain.gain.value = 0; wind.connect(air).connect(windGain).connect(master); wind.start();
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
      const t = ctx.currentTime, dt = Math.min(.1, Math.max(.001, t - seen)), v = Math.min(1, Math.abs(speed) / 75); seen = t;
      pace += (v - pace) * (1 - Math.exp(-dt * (v > pace ? 3 : 1.8)));          // slow to swell, slower to fade
      const root = NOTE(CHORDS[Math.floor(step / 32) % 4][0]);
      hum.forEach(({ o, ratio }) => o.frequency.setTargetAtTime(root * ratio, t, .15));
      car.gain.setTargetAtTime(.005 + pace * .015, t, .2); tone.frequency.setTargetAtTime(160 + pace * 420, t, .2);
      windGain.gain.setTargetAtTime(pace * pace * .018, t, .25); air.frequency.setTargetAtTime(250 + pace * 450, t, .25);
      filter.frequency.setTargetAtTime(500 + pace * 3600, t, .15);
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
    hit() { if (on) { pluck(62, ctx.currentTime, .35, .22, master, 'sine'); } },
    lamp(go) { if (on) pluck(go ? 880 : 440, ctx.currentTime, go ? .5 : .16, .07, master, 'sine'); },
  };
}
