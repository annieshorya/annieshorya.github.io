import { ask, OPENERS } from './bot.js';
import { PITS } from './pits.js';
import { SKILLS, createLap } from './lap.js';
import { createSound } from './sound.js';

const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const still = matchMedia('(prefers-reduced-motion: reduce)');
const nav = $('#nav'), marker = $('.marker'), lit = $('.lit'), lane = $('.lane'), hero = $('.hero');
const links = $$('#nav a');

// Track positions (metres) of each stop, set as timeline markers in Blender.
const { stops: METRES, pits: CLIPS } = await fetch('assets/stops.json').then(r => r.json());
const LAP = await fetch('assets/lap.json').then(r => r.json());
const sound = createSound();
const stops = $$('.stop').map(el => ({
  el, board: $('.board', el), t: METRES[el.dataset.stop],
  side: { left: 1, right: -1 }[el.dataset.side] || 0,
}));

let vh = 1, bw = 1, drive = true, knots = [], navStops = [], maxScroll = 1, laneW = 1;

const root = document.documentElement;
const mode = () => { root.classList.toggle('drive', drive); root.classList.toggle('flow', !drive); };
function layout() {
  vh = innerHeight; bw = root.clientWidth;
  drive = innerWidth >= 900 && vh >= 640 && !still.matches;
  mode();
  if (drive && stops.some(s => s.board && s.board.scrollHeight > vh - 96)) {
    drive = false; mode();
  }
  maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);
  for (const s of stops) {
    s.top = s.el.getBoundingClientRect().top + scrollY; s.h = s.el.offsetHeight;
    const target = drive || !s.board ? s.el : s.board, r = target.getBoundingClientRect();
    s.at = clamp(r.top + scrollY + r.height / 2 - vh / 2, 0, maxScroll);
    if (s.board && !drive) s.board.style.cssText = '';
  }
  stops[0].at = 0; stops.at(-1).at = maxScroll;
  // Smooth scroll-to-track curve: slow beside each board, faster between them, never backwards.
  const slope = i => (stops[i + 1].t - stops[i].t) / Math.max(1, stops[i + 1].at - stops[i].at);
  knots = stops.map((s, i) => ({ x: s.at, y: s.t,
    d: .3 * Math.min(i ? slope(i - 1) : Infinity, i < stops.length - 1 ? slope(i) : Infinity) }));
  knots[0].d = slope(0);
  laneW = lane.clientWidth;
  // equal gaps between labels, whatever their widths
  const widths = links.map(a => a.offsetWidth), gap = (laneW - widths.reduce((s, w) => s + w, 0)) / (links.length - 1);
  let left = 0;
  navStops = links.map((a, i) => {
    const el = $(a.hash), first = stops.find(s => s.el === el || el.contains(s.el));
    const x = i === 0 ? 0 : i === links.length - 1 ? 1 : (left + widths[i] / 2) / laneW;
    left += widths[i] + gap;
    a.parentElement.style.left = x * 100 + '%';
    return { a, x, at: first.at, first };
  });
}

function metresAt(y) {
  let i = 0; while (i < knots.length - 2 && y > knots[i + 1].x) i++;
  const a = knots[i], b = knots[i + 1], h = Math.max(1, b.x - a.x), u = clamp((y - a.x) / h);
  const u2 = u * u, u3 = u2 * u;
  return (2*u3 - 3*u2 + 1) * a.y + (u3 - 2*u2 + u) * h * a.d + (3*u2 - 2*u3) * b.y + (u3 - u2) * h * b.d;
}
const laneAt = y => {
  let i = 0; while (i < navStops.length - 2 && y > navStops[i + 1].at) i++;
  const a = navStops[i], b = navStops[i + 1];
  return a.x + (b.x - a.x) * clamp((y - a.at) / Math.max(1, b.at - a.at));
};
const scrollAtLane = x => {
  let i = 0; while (i < navStops.length - 2 && x > navStops[i + 1].x) i++;
  const a = navStops[i], b = navStops[i + 1];
  return a.at + (b.at - a.at) * clamp((x - a.x) / (b.x - a.x));
};

let focusShift = 0, current = null, rolling = false;
function paint(y) {
  // Nav rides up from the start line and docks at the top.
  const dock = clamp(y / (vh * .55)), e = 1 - (1 - dock) ** 3;
  nav.style.transform = `translate3d(0,${(1 - e) * (vh - (innerWidth < 900 ? 150 : 92))}px,0)`;
  nav.style.setProperty('--docked', clamp(dock * 2 - 1));
  if (rolling !== dock > .5) $('#corner').classList.toggle('low', rolling = dock > .5);   // room beside the buttons once the nav has gone up
  const x = laneAt(y);
  marker.style.transform = `translate3d(${x * laneW}px,0,0)`;
  lit.style.transform = `scaleX(${x})`;
  const here = navStops.findLast(n => y >= n.first.top - vh * .5) || navStops[0];
  if (here.a !== current) {
    current?.removeAttribute('aria-current'); current = here.a; current.setAttribute('aria-current', 'location');
  }
  focusShift = 0;
  if (!drive) { hero.style.transform = ''; hero.style.opacity = ''; return; }

  const g = clamp(y / (vh * .75));
  hero.style.transform = `scale(${1 / (1 - .62 * g)})`; hero.style.opacity = clamp(1 - g * 1.7);
  for (const s of stops) {
    if (!s.board) continue;
    const last = s === stops.at(-1), u = last ? (y - maxScroll) / s.h : (y - s.at) / s.h;
    const near = clamp((-u - .22) / .28), past = last ? 0 : clamp((u - .24) / .26);
    const visible = near < 1 && past < 1, st = s.board.style;
    if (visible !== s.visible) { s.visible = visible; st.pointerEvents = visible ? '' : 'none'; if (!visible) st.opacity = 0; }
    if (!visible) continue;
    const presence = (1 - near) * (1 - past), ease = presence * presence * (3 - 2 * presence);
    focusShift += s.side * ease;
    // True perspective: size is 1 / distance, measured from the vanishing point.
    const scale = near ? 1 / (1 + 6 * near * near) : 1 / (1 - .55 * past * past);
    const r = s.box ||= { l: s.board.offsetLeft, t: s.board.offsetTop - s.board.offsetHeight / 2 };
    st.transformOrigin = `${bw / 2 + s.side * bw * .09 - r.l}px ${vh * .46 - r.t}px`;
    st.transform = `scale(${scale})`;
    st.opacity = near ? clamp((1 - near) * 1.6) : clamp(1 - past * 1.5);
  }
}

let scene = null, y = 0, speed = 0, last = performance.now();
function frame(now) {
  const raw = Math.max(0, now - last) / 1000, dt = Math.min(.05, raw); last = now;
  const want = clamp(scrollY, 0, maxScroll), before = y;
  y = still.matches ? want : y + (want - y) * (1 - Math.exp(-dt * 9.5));
  if (Math.abs(want - y) < .05) y = want;
  const m0 = metresAt(before), m = metresAt(y);
  speed += ((dt ? (m - m0) / dt : 0) - speed) * (1 - Math.exp(-dt * 5));
  if (y !== before || dirty) { dirty = false; paint(y); }
  let loud = speed;
  if (scene && racing) {
    const st = lap.step(dt); $('.clock', lapEl).textContent = st.time.toFixed(1) + ' s'; loud = st.v * 1.15;
    scene.render(0, 0, 0, dt, false, raw, null, st);
  } else if (scene) {
    // With reduced motion the view cuts between stops instead of driving.
    const pos = still.matches ? knots.reduce((a, b) => Math.abs(b.x - y) < Math.abs(a.x - y) ? b : a).y : m;
    const before = pit?.shown?.metres; if (pit) stepPit(dt);
    if (pit) loud = before && dt ? (pit.shown.metres - before) / dt * 1.6 : 0;
    scene.render(pos, speed, focusShift, dt, still.matches, raw, pit && pit.shown);
    if (pit) fitScreen();
  }
  sound.update(loud); sound.duck(!!pit && pit.phase === 'parked' && !!pit.p.slides[pit.slide].video);
  requestAnimationFrame(frame);
}
let dirty = true;
const relayout = () => { stops.forEach(s => { s.box = null; s.visible = undefined; }); layout(); dirty = true; };

const go = (to, behavior = still.matches ? 'auto' : 'smooth') => scrollTo({ top: to, behavior });
function goTo(id) {
  const el = document.getElementById(id), s = stops.find(s => s.el === el || el?.contains(s.el));
  if (s) go(drive || !s.board ? s.at : s.board.getBoundingClientRect().top + scrollY - 84);
}
addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]'); if (!a) return;
  e.preventDefault(); goTo(a.hash.slice(1)); history.replaceState(null, '', a.hash);
});
// Tabbing to something on a board that isn't here yet drives there.
$('main').addEventListener('focusin', e => {
  const s = stops.find(s => s.board?.contains(e.target));
  if (drive && s && Math.abs(scrollY - s.at) > s.h * .22) go(s.at);
});
// Drag along the lane to drive.
let dragging = false;
const drag = e => { const r = lane.getBoundingClientRect(); go(scrollAtLane((e.clientX - r.left) / r.width), 'auto'); };
lane.addEventListener('pointerdown', e => { dragging = true; lane.setPointerCapture(e.pointerId); drag(e); });
lane.addEventListener('pointermove', e => dragging && drag(e));
for (const t of ['pointerup', 'pointercancel']) lane.addEventListener(t, () => dragging = false);

// ---------------------------------------------------------------- pit stops
// CLIPS holds where each pull-in and drive-out sits on the Blender timeline, at 60 frames a second.
let pit = null;
const pitEl = $('#pit'), screenEl = $('.screen', pitEl), behind = [$('main'), nav, $('#ask'), $('#play')];

function pullOver(id) {
  if (pit || racing) return;
  const p = PITS[id], clip = CLIPS[p.stop];
  pit = { p, clip, stop: stops.find(s => s.el.dataset.stop === p.stop), slide: 0, frame: clip.from, phase: 'in', shown: null, wheel: 0 };
  if (!$('#bot').hidden) toggle(false);
  root.classList.add('pit'); behind.forEach(el => el.inert = true);
  $('#pit-title').textContent = p.title;
  $('.pit-links', pitEl).replaceChildren(...p.links.map(([t, href]) => { const a = document.createElement('a'); a.href = href; a.textContent = t; a.target = '_blank'; a.rel = 'noopener'; return a; }));
  screenEl.replaceChildren(); $('.caption', pitEl).textContent = '';
  pitEl.hidden = false; pitEl.classList.add('loose'); pitEl.focus({ preventScroll: true });
  if (scene) scene.blend(still.matches ? 0 : .7);
  if (!scene || still.matches) { pit.frame = clip.parked; pit.shown = shownAt(); parked(); }
}
const shownAt = () => ({ frame: pit.frame, metres: pit.phase === 'out' ? pit.clip.park + (pit.clip.rejoin - pit.clip.park) * clamp((pit.frame - pit.clip.out) / (pit.clip.end - pit.clip.out))
  : pit.stop.t + (pit.clip.park - pit.stop.t) * clamp((pit.frame - pit.clip.from) / (pit.clip.parked - pit.clip.from)) });
function stepPit(dt) {
  const c = pit.clip;
  if (pit.phase === 'in') { pit.frame = Math.min(c.parked, pit.frame + dt * 60 * (pit.leaving ? 2.5 : 1)); if (pit.frame === c.parked) parked(); }
  else if (pit.phase === 'out') { pit.frame += dt * 60; if (pit.frame >= c.end - 24) return rejoin(); }
  pit.shown = shownAt();
}
function parked() {
  pit.phase = 'parked';
  if (pit.leaving) return driveOff();
  showSlide(0); pitEl.classList.add('on'); fitScreen(); $(pit.p.slides.length > 1 ? '.next' : '.drive-off', pitEl).focus({ preventScroll: true });
}
function showSlide(i) {
  const n = pit.p.slides.length, s = pit.p.slides[pit.slide = (i + n) % n];
  let el;
  if (s.video) { el = Object.assign(document.createElement('video'), { src: s.video, poster: s.poster, controls: true, muted: true, playsInline: true }); el.play().catch(() => {}); }
  else if (s.img) { el = Object.assign(document.createElement('a'), { href: s.img, target: '_blank', title: 'Open full size' }); if (s.plot) el.className = 'plot'; el.append(Object.assign(new Image(), { src: s.img, alt: s.alt })); }
  if (el) screenEl.replaceChildren(el); else screenEl.innerHTML = s.html;
  screenEl.scrollTop = 0;
  $('.caption', pitEl).textContent = s.caption; $('.count', pitEl).textContent = `${pit.slide + 1} of ${n}`;
  const next = pit.p.slides[pit.slide + 1]; if (next?.img) new Image().src = next.img;
}
// Lay the page's screen exactly over the one modelled in the bay, when it's big enough to read.
function fitScreen() {
  if (!pit || pit.phase !== 'parked') return;
  const r = scene?.screenRect(pit.p.stop), barH = $('.pit-bar', pitEl).offsetHeight;
  const fits = r && r.w >= 540 && r.y >= 0 && r.y + r.h + barH + 20 <= vh, bar = $('.pit-bar', pitEl).style, sc = screenEl.style;
  pitEl.classList.toggle('loose', !fits);
  if (!fits) { sc.cssText = bar.cssText = ''; return; }
  const wide = Math.min(root.clientWidth - 48, r.w + 200);
  sc.left = r.x + 'px'; sc.width = r.w + 'px'; bar.left = (root.clientWidth - wide) / 2 + 'px'; bar.width = wide + 'px'; sc.top = r.y + 'px'; sc.height = r.h + 'px'; bar.top = r.y + r.h + 16 + 'px';
}
function driveOff() {
  if (!pit) return;
  if (pit.phase === 'in') { pit.leaving = true; return; }
  if (pit.phase === 'out') return;
  pitEl.classList.remove('on'); screenEl.replaceChildren();
  if (!scene || still.matches) return closePit(pit.stop, false);
  pit.phase = 'out'; pit.frame = pit.clip.out;
}
// Hand back to the scroll at the point where the car rejoins, then carry on to the next stop.
function rejoin() {
  const from = pit.clip.rejoin, next = stops[stops.indexOf(pit.stop) + 1];
  let lo = 0, hi = maxScroll; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; metresAt(mid) < from ? lo = mid : hi = mid; }
  closePit(next, true, lo);
}
function closePit(to, moved, at) {
  scene?.blend(still.matches ? 0 : .7);
  pit = null; pitEl.hidden = true; pitEl.classList.remove('on'); screenEl.style.cssText = $('.pit-bar', pitEl).style.cssText = '';
  root.classList.remove('pit'); behind.forEach(el => el.inert = false);
  // The page may have scrolled underneath while parked, so put it where the car is.
  y = clamp(moved ? at : to.at, 0, maxScroll); scrollTo({ top: y, behavior: 'instant' }); dirty = true;
  const target = $('.pit-in', to.el) || to.board; if (target === to.board) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  if (moved) goTo((to.el.id || to.el.parentElement.id));
}
for (const board of $$('.board:has(.pit-in)')) board.addEventListener('click', e => {
  const b = e.target.closest('.pit-in');
  if (b || (!e.target.closest('a') && !String(getSelection()))) pullOver($('.pit-in', board).dataset.pit);
});
$('.prev', pitEl).onclick = () => showSlide(pit.slide - 1); $('.next', pitEl).onclick = () => showSlide(pit.slide + 1);
$('.drive-off', pitEl).onclick = driveOff;
pitEl.addEventListener('keydown', e => {
  if (e.key === 'Escape') driveOff();
  else if (pit?.phase === 'parked' && e.target.tagName !== 'VIDEO' && /^Arrow(Left|Right)$/.test(e.key)) showSlide(pit.slide + (e.key === 'ArrowRight' ? 1 : -1));
});
// Scrolling on is another way to drive off.
pitEl.addEventListener('wheel', e => {
  if (pit?.phase !== 'parked' || (screenEl.contains(e.target) && screenEl.scrollHeight > screenEl.clientHeight + 1)) return;
  pit.wheel = Math.max(0, pit.wheel + e.deltaY); if (pit.wheel > 400) driveOff();
}, { passive: true });

// ---------------------------------------------------------------- sound
$('#sound').onclick = e => { const on = sound.toggle(); e.currentTarget.textContent = 'Sound: ' + (on ? 'on' : 'off'); e.currentTarget.classList.toggle('on', on); };

// ---------------------------------------------------------------- playable lap
let racing = false, cutting = false;
const lapEl = $('#lap'), pick = $('.pick', lapEl), result = $('.lap-end', lapEl), how = $('.how', lapEl);
const flash = (text, bad) => { pick.textContent = text; pick.className = 'pick' + (bad ? ' bad' : ''); void pick.offsetWidth; pick.classList.add('show'); };
const lap = createLap(LAP, {
  lamp: go => sound.lamp(go), go() { how.style.opacity = 0; },
  collect(i, n) { $('.got', lapEl).textContent = n; flash(SKILLS[i]); sound.collect(n); },
  hit() { flash('Barrier!', true); sound.hit(); },
  finish() { lap.release(); },
  result(st) {
    const n = st.got.size; let best = null;
    try { best = JSON.parse(localStorage.getItem('best-lap')); if (!best || n > best.n || (n === best.n && st.time < best.t)) localStorage.setItem('best-lap', JSON.stringify({ n, t: st.time })); } catch {}
    $('h2', result).textContent = n === SKILLS.length ? 'Every skill collected' : `You collected ${n} of ${SKILLS.length} skills`;
    $('.line', result).textContent = `${st.time.toFixed(1)} seconds` + (st.hit.size ? `, ${st.hit.size} barrier${st.hit.size > 1 ? 's' : ''} hit.` : ', no barriers hit.') + (best ? ` Your best before this: ${best.n} skills in ${best.t.toFixed(1)} seconds.` : '');
    $('.skills-got', result).replaceChildren(...SKILLS.map((s, i) => Object.assign(document.createElement('li'), { textContent: s, className: st.got.has(i) ? 'yes' : '' })));
    result.hidden = false; $('h2', result).focus({ preventScroll: true });
  },
});
// Fade out, change what the track is doing, fade back in.
function cut(change) {
  if (cutting) return; cutting = true;
  const c = $('#track'); c.classList.add('cut'); setTimeout(() => { change(); cutting = false; c.classList.remove('cut'); }, 240);
}
function startLap() {
  if (!scene || pit || cutting) return;
  if (!bot.hidden) toggle(false);
  root.classList.add('lap'); behind.forEach(el => el.inert = true); result.hidden = true; lapEl.hidden = false; lapEl.focus({ preventScroll: true });
  $('.got', lapEl).textContent = 0; how.style.opacity = 1;
  how.textContent = matchMedia('(pointer: coarse)').matches ? 'Drag left and right to steer. Collect the skills, miss the barriers.' : 'Steer with the arrow keys, A and D, or drag. Collect the skills, miss the barriers.';
  cut(() => { lap.release(); lap.reset(); racing = true; scene.startLap(true); });
}
function endLap(to) {
  if (cutting) return;
  lapEl.hidden = true; root.classList.remove('lap'); behind.forEach(el => el.inert = false);
  cut(() => {
    racing = false; scene.startLap(false);
    if (to) { const s = stops.find(s => s.el.id === to || s.el.parentElement.id === to); y = s.at; scrollTo({ top: drive || !s.board ? s.at : s.board.getBoundingClientRect().top + scrollY - 84, behavior: 'instant' }); y = clamp(scrollY, 0, maxScroll); }
    dirty = true; $('#play').focus({ preventScroll: true });
  });
}
$('#play').onclick = $('.again', lapEl).onclick = startLap;
$('.quit', lapEl).onclick = () => endLap(); $('.to-projects', lapEl).onclick = () => endLap('projects'); $('.to-contact', lapEl).onclick = () => endLap('contact');
addEventListener('keydown', e => { if (lapEl.hidden) return; if (e.key === 'Escape') endLap(); else if (lap.key(e.code, true)) e.preventDefault(); });
addEventListener('keyup', e => lap.key(e.code, false)); addEventListener('blur', () => lap.release());
const aimAt = e => lap.aim(e.clientX / innerWidth * 2 - 1);
lapEl.addEventListener('pointerdown', e => { if (e.target.closest('button,.lap-end')) return; lapEl.setPointerCapture(e.pointerId); aimAt(e); });
lapEl.addEventListener('pointermove', e => { if (lapEl.hasPointerCapture(e.pointerId)) aimAt(e); });
for (const t of ['pointerup', 'pointercancel']) lapEl.addEventListener(t, () => lap.aim(null));

// ---------------------------------------------------------------- mail
$('#mail').addEventListener('submit', e => {
  e.preventDefault();
  const d = new FormData(e.target), name = d.get('name').trim();
  location.href = `mailto:annieshorya@gmail.com?subject=${encodeURIComponent('Hello from ' + name)}&body=${encodeURIComponent(d.get('message').trim() + '\n\n' + name)}`;
  $('.note', e.target).textContent = 'If nothing opened, email annieshorya@gmail.com directly.';
});

// ---------------------------------------------------------------- bot
const bot = $('#bot'), askBtn = $('#ask'), log = $('.log-chat'), chips = $('.chips'), input = $('input', bot);
function say(text, who, reply) {
  const p = document.createElement('div'); p.className = 'msg ' + who; p.textContent = text;
  if (reply?.go || reply?.link) p.append(document.createElement('br'));
  if (reply?.go) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Take me there'; b.onclick = () => { if (innerWidth < 900) toggle(false); goTo(reply.go); }; p.append(b); }
  if (reply?.link) { const a = document.createElement('a'); a.href = reply.link[1]; a.textContent = reply.link[0]; p.append(a); }
  log.append(p); log.scrollTop = log.scrollHeight;
}
function suggest(list) {
  chips.replaceChildren(...list.map(q => { const b = document.createElement('button'); b.type = 'button'; b.textContent = q; b.onclick = () => { send(q); input.focus(); }; return b; }));
}
function send(q) { say(q, 'you'); const r = ask(q); say(r.text, 'it', r); suggest(r.next); }
function toggle(open) {
  bot.hidden = !open; askBtn.hidden = open; askBtn.setAttribute('aria-expanded', open);
  if (open && !log.children.length) { say("Ask me about Annie's projects, skills, experience or study. My answers come from Annie's resume and project notes.", 'it'); suggest(OPENERS); }
  (open ? input : askBtn).focus({ preventScroll: true });
}
askBtn.onclick = () => toggle(true); $('.close', bot).onclick = () => toggle(false);
bot.addEventListener('keydown', e => e.key === 'Escape' && toggle(false));
$('form', bot).addEventListener('submit', e => { e.preventDefault(); const q = input.value.trim(); if (q) { input.value = ''; send(q); } });

// ---------------------------------------------------------------- go
layout(); y = clamp(scrollY, 0, maxScroll);
addEventListener('resize', relayout); still.addEventListener('change', relayout);
document.fonts.ready.then(relayout);
requestAnimationFrame(frame);
if (location.hash.length > 1) goTo(location.hash.slice(1));
Promise.all([import('./scene.js'), document.fonts.load('700 60px Anybody')]).then(([m]) => m).then(m => m.createScene($('#track'), { data: LAP, road: lap.road }, SKILLS)).then(s => { scene = s; $('#play').hidden = false; $('#track').classList.add('ready'); })
  .catch(err => console.warn('3D track unavailable, showing the page without it.', err));
