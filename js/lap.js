// A playable lap of the same track. The road line, token and barrier come from Blender; steering is live.
export const SKILLS = ['Python', 'SQL', 'Snowflake', 'Databricks', 'dbt', 'PostgreSQL', 'Power BI', 'scikit-learn', 'XGBoost', 'PyTorch',
  'NLP', 'LangChain', 'RAG', 'Penetration testing', 'OWASP Top 10', 'Nmap', 'Playwright', 'JMeter', 'React', 'GitHub Actions'];
const EDGE = 5.2, TOP = 52;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function createLap(data, on) {
  let st;
  const keys = new Set(); let aim = null;
  const reset = () => st = { phase: 'lights', wait: 0, lamps: 0, s: 0, x: 0, vx: 0, v: 0, time: 0, shake: 0, got: new Set(), hit: new Set(), after: 0 };
  reset();
  const road = s => {
    const f = clamp((s - data.from) / 2, 0, data.road.length - 1.001), i = Math.floor(f), t = f - i, a = data.road[i], b = data.road[i + 1];
    return a.map((v, k) => v + (b[k] - v) * t);
  };
  return {
    road, reset, get state() { return st; },
    key(code, down) {
      const k = { ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1 }[code]; if (!k) return false;
      down ? keys.add(k) : keys.delete(k); return true;
    },
    aim(v) { aim = v === null ? null : clamp(v * 1.35, -1, 1) * EDGE; },
    release() { keys.clear(); aim = null; },
    step(dt) {
      if (st.phase === 'lights') {
        st.wait += dt;
        const lamps = Math.min(5, Math.floor(st.wait / .6)); if (lamps > st.lamps) { st.lamps = lamps; on.lamp(false); }
        if (st.wait > 3.7) { st.phase = 'race'; on.lamp(true); on.go(); }
      }
      const racing = st.phase === 'race';
      if (racing) st.time += dt;
      const want = racing ? TOP : 0;
      st.v += (want - st.v) * (1 - Math.exp(-dt * (racing ? .95 : 1.6)));
      const was = st.s; st.s = Math.min(1550, st.s + st.v * dt);
      let steer = (keys.has(1) ? 1 : 0) - (keys.has(-1) ? 1 : 0);
      if (!steer && aim !== null) steer = clamp((aim - st.x) * .9, -1, 1);
      if (st.phase === 'lights') steer = 0;
      st.vx += (steer * 12.5 * Math.min(1, st.v / 18) - st.vx) * (1 - Math.exp(-dt * 8));
      st.x += st.vx * dt; if (Math.abs(st.x) > EDGE) { st.x = Math.sign(st.x) * EDGE; st.vx = 0; }
      st.shake = Math.max(0, st.shake - dt * 2.2);
      if (racing) {
        const passed = s => was < s && st.s >= s;
        data.tokens.forEach(([s, x], i) => { if (passed(s) && Math.abs(x - st.x) < 1.9) { st.got.add(i); on.collect(i, st.got.size); } });
        data.barriers.forEach(([s, x], i) => { if (passed(s) && Math.abs(x - st.x) < 2.3) { st.hit.add(i); st.v *= .4; st.shake = 1; on.hit(i); } });
        if (st.s >= data.finish) { st.phase = 'done'; on.finish(st); }
      } else if (st.phase === 'done' && st.after < 1.1 && (st.after += dt) >= 1.1) on.result(st);
      return st;
    },
  };
}
