// Plays the Blender scene. Car and camera motion are baked in assets/track.glb, one key per metre,
// and sampled at any fraction of a metre, so there are no video frames to skip.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const U = { uTime: { value: 0 }, uCar: { value: 0 }, uSpeed: { value: 0 } };
const VERT = /* glsl */`
  attribute vec4 tint; varying vec2 vUv; varying vec3 vTint, vView, vWorld;
  void main(){ vUv = vec2(uv.x, 1.-uv.y); /* glTF flips V */ vTint = tint.rgb; vec4 w = modelMatrix * vec4(position,1.); vWorld = w.xyz;
    vec4 v = viewMatrix * w; vView = v.xyz; gl_Position = projectionMatrix * v; }`;
const HEAD = /* glsl */`
  uniform float uTime, uCar, uSpeed; varying vec2 vUv; varying vec3 vTint, vView, vWorld;
  float fog(float k){ return exp(-length(vView)*k); }
  float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  // lights brighten as the car reaches them, and a surge runs down the track ahead of it
  float charge(float s){ float d = s - uCar;
    float surge = smoothstep(.93, 1., fract(d/150. - uTime*.16)) ;
    return .85 + .5*exp(-abs(d-10.)/16.) + surge*.55; }`;
const mat = (frag, extra = {}) => new THREE.ShaderMaterial({
  uniforms: { ...U, ...extra.uniforms }, vertexShader: VERT, fragmentShader: HEAD + frag,
  side: THREE.DoubleSide, transparent: !!extra.transparent, depthWrite: true });

const MOSAIC = /* glsl */`
  // small glossy tiles; detail fades out before it can shimmer in the distance
  vec4 mosaic(vec2 m, vec2 size){
    vec2 q = m/size; q.x += .5*mod(floor(q.y),2.);
    vec2 id = floor(q), f = fract(q); vec2 w = fwidth(m)/size; float near = 1.-smoothstep(.25,.9,max(w.x,w.y));
    float r = hash(id), gap = smoothstep(0.,.08,f.x)*smoothstep(0.,.12,f.y);
    float tw = .75+.25*sin(uTime*1.3+r*40.);
    float glint = pow(r, 14.)*tw*gap;
    vec2 bigq = m/(size*5.); float big = pow(hash(floor(bigq)),3.);
    return vec4(mix(.065, glint, near), mix(.5, r, near), mix(1., gap, near), big);
  }`;

const FRAG = {
  glow: `void main(){ float g = vUv.y*charge(vUv.x);
    vec3 c = vTint*g*.68 + vec3(.9,.8,1.)*smoothstep(1.,2.1,g)*.42*max(max(vTint.r,vTint.g),vTint.b);
    gl_FragColor = vec4(c*fog(.0125), 1.); }`,
  flow: `void main(){ float p = fract(vUv.x/26. - uTime*.5 + hash(vec2(vUv.y,3.1)));
    float g = vUv.y*(.16 + 2.2*pow(p,12.));
    gl_FragColor = vec4((vTint*g*1.9 + vec3(.4)*pow(p,30.)*vUv.y)*fog(.014), 1.); }`,
  tiles: MOSAIC + `void main(){ vec4 t = mosaic(vUv, vec2(.44,.16));
    float wash = .5+.5*sin(vUv.x*.24); vec3 hue = mix(vTint, vTint.bgr*vec3(.7,.5,1.), wash*.35);
    gl_FragColor = vec4(hue*(.012 + .62*t.x + .03*t.w*t.z)*fog(.016), 1.); }`,
  road: MOSAIC + `void main(){ vec4 t = mosaic(vUv, vec2(.5,.19));
    float f = fog(.013); float edge = smoothstep(40.,7.,abs(vUv.y-7.));
    vec3 c = mix(vec3(.75,.08,.62), vec3(.12,.2,1.), .5+.5*sin(vUv.x*.19))*(t.x*.3 + .008*t.w)*f;
    float a = mix(.88, .42, t.y*t.z)+.12*t.w; a = mix(1., a, edge);
    gl_FragColor = vec4(c + vec3(.006,.003,.012), clamp(a,0.,1.)); }`,
  solid: `void main(){ gl_FragColor = vec4(vTint*.35*fog(.012), 1.); }`,
  screen: `void main(){ vec2 q = vUv; float line = .5+.5*sin(q.y*190.); float sweep = smoothstep(.06,0.,abs(fract(q.y - uTime*.12)-.5));
    vec3 c = mix(vec3(.10,.16,.62), vec3(.55,.06,.42), q.x); gl_FragColor = vec4(c*(.10+.05*line+.22*sweep)*fog(.008), 1.); }`,
  item: `void main(){ gl_FragColor = vec4(vTint*vUv.y*1.15*fog(.007), 1.); }`,
  carbody: `void main(){ vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld))); vec3 v = normalize(cameraPosition - vWorld);
    if(dot(n,v)<0.) n=-n; vec3 r = reflect(-v,n); float fr = pow(1.-max(dot(n,v),0.),2.5);
    float band = smoothstep(.75,1.,sin(r.z*5.+r.x*5.+uCar*.55)); float up = smoothstep(.15,.9,r.y);
    vec3 c = vTint*.22 + fr*mix(vec3(.1,.22,1.),vec3(1.,.12,.7),smoothstep(-.6,.6,n.x+n.z*.4))*.16 + up*band*vec3(.3,.2,.6)*.12;
    gl_FragColor = vec4(c,1.); }`,
  carglow: `void main(){ gl_FragColor = vec4(vTint*vec3(1.,.5,.8)*vUv.y*.75, 1.); }`,
};

async function loadTrack() {
  const buf = await (await fetch('assets/track.glb.gz')).arrayBuffer(), head = new Uint8Array(buf, 0, 2);
  const glb = head[0] === 0x1f && head[1] === 0x8b ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : buf;
  return new GLTFLoader().parseAsync(glb, '');
}
// A skill's name, floating above its token.
function label(text) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), font = '700 60px Anybody, "Arial Black", sans-serif';
  g.font = font; c.width = Math.ceil(g.measureText(text).width) + 48; c.height = 92;
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 14; g.strokeStyle = '#07040d'; g.strokeText(text, c.width / 2, 48);
  g.fillStyle = '#f3ecff'; g.fillText(text, c.width / 2, 48);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, transparent: true })); s.scale.set(c.width / 92 * .95, .95, 1); return s;
}

export async function createScene(canvas, lap, skills) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const gltf = await loadTrack();
  const world = gltf.scene, scene = new THREE.Scene(); scene.add(world);
  scene.background = new THREE.Color().setRGB(4 / 255, 2 / 255, 9 / 255);   // the night sky, in linear light

  const mats = Object.fromEntries(Object.entries(FRAG).map(([k, f]) => [k, mat(f, { transparent: k === 'road' })]));
  const lamps = [];
  const screens = {};
  world.traverse(o => {
    if (!o.isMesh) return;
    const name = o.material.name, g = o.geometry;
    g.setAttribute('tint', g.attributes.color); g.deleteAttribute('color');
    if (name.startsWith('lamp')) {
      const i = +name.slice(4);
      lamps[i] ||= mat('uniform float uOn; void main(){ gl_FragColor = vec4(mix(vec3(.05,.012,.012), vec3(2.6,.2,.05), uOn), 1.); }', { uniforms: { uOn: { value: 0 } } });
      o.material = lamps[i];
    } else if (name.startsWith('screen_')) { o.material = mats.screen; screens[name.slice(7)] = o; }
    else o.material = mats[name] || mats.solid;
  });
  const car = world.getObjectByName('car'), camNode = world.getObjectByName('cam');

  // Tokens and barriers for the playable lap, set out along the road and hidden until it starts.
  const place = (o, [s, x]) => { const [px, py, h] = lap.road(s); o.position.set(px + x * Math.cos(h), 0, -(py - x * Math.sin(h))); o.rotation.y = -h; };
  const stamp = name => { const m = world.getObjectByName(name); m.removeFromParent(); return m; };
  const token = stamp('token'), barrier = stamp('barrier'), items = new THREE.Group(), itemsBelow = new THREE.Group(); itemsBelow.scale.y = -1;
  const tokens = lap.data.tokens.map((at, i) => { const o = new THREE.Group(), spin = token.clone(), name = label(skills[i]); name.position.y = 2.85; o.add(spin, name); place(o, at);
    const below = new THREE.Group(), spin2 = token.clone(); below.add(spin2); place(below, at); items.add(o); itemsBelow.add(below); renderer.initTexture(name.material.map); return { o, below, spin, spin2, name, pop: 0 }; });
  lap.data.barriers.forEach(at => { const o = barrier.clone(), below = barrier.clone(); place(o, at); place(below, at); items.add(o); itemsBelow.add(below); });
  scene.add(items, itemsBelow);

  // The road is flat, so a flipped copy below it is an exact reflection.
  const mirror = world.clone(); mirror.scale.y = -1;
  mirror.traverse(o => { if (o.isMesh && o.material === mats.road) o.visible = false; });
  const mirrorCar = mirror.getObjectByName('car'); scene.add(mirror);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 8).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 u; void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec2 u; void main(){ float a=pow(max(0.,1.-length(u)),1.6); vec3 c=mix(vec3(.12,.25,1.),vec3(1.,.1,.55),smoothstep(.2,-.8,u.y)); gl_FragColor=vec4(c*a*.4,1.); }' }));
  pool.position.y = .035; pool.renderOrder = 2; car.add(pool);

  const mixer = new THREE.AnimationMixer(world), clip = gltf.animations[0];
  // one clip per object or one for all, depending on the exporter: play whatever is there
  gltf.animations.forEach(c => mixer.clipAction(c).play());
  const end = clip.duration - 1e-3;

  const camera = new THREE.PerspectiveCamera(47, 1, .1, 330);
  // Three steps: draw the scene once with smoothed edges, blur a small copy for the glow, then add the two on screen.
  // (The stock EffectComposer smooths the full-size picture several times over, which doubled the cost of a frame.)
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: false });
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .4, .45, .16), quad = new FullScreenQuad();
  const finish = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tScene: { value: target.texture }, tGlow: { value: bloom.renderTargetsHorizontal[0].texture } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D tScene, tGlow; varying vec2 u; void main(){ gl_FragColor = vec4(texture2D(tScene, u).rgb + texture2D(tGlow, u).rgb, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
  const pass = (material, to) => { quad.material = material; renderer.setRenderTarget(to); quad.render(renderer); };
  function draw() {
    renderer.autoClear = true; renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.autoClear = false;
    bloom.highPassUniforms.tDiffuse.value = target.texture; pass(bloom.materialHighPassFilter, bloom.renderTargetBright);
    let from = bloom.renderTargetBright;
    bloom.separableBlurMaterials.forEach((m, i) => {
      const u = m.uniforms, across = bloom.renderTargetsHorizontal[i], down = bloom.renderTargetsVertical[i];
      u.colorTexture.value = from.texture; u.direction.value.set(1, 0); pass(m, across);
      u.colorTexture.value = across.texture; u.direction.value.set(0, 1); pass(m, down); from = down;
    });
    const g = bloom.compositeMaterial.uniforms; g.bloomStrength.value = bloom.strength; g.bloomRadius.value = bloom.radius;
    pass(bloom.compositeMaterial, bloom.renderTargetsHorizontal[0]);
    pass(finish, null);
  }

  let ratio = Math.min(devicePixelRatio || 1, 1.25), w = 0, h = 0;
  const size = () => { w = canvas.clientWidth; h = canvas.clientHeight; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); target.setSize(canvas.width, canvas.height); const k = Math.min(1, 860 / canvas.height); bloom.setSize(canvas.width * k, canvas.height * k); };
  size(); addEventListener('resize', size);

  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mouse.x = e.clientX / innerWidth - .5; mouse.y = e.clientY / innerHeight - .5; } }, { passive: true });

  let calm = 1, shift = 0, fov = 0, clock = 0, lights = 0, slow = 0, count = 0, tried = null, settled = false;
  // Ease from wherever the car and camera are now into a different stretch of the timeline.
  const held = { left: 0, of: 1, cp: new THREE.Vector3, cq: new THREE.Quaternion, vp: new THREE.Vector3, vq: new THREE.Quaternion }, v = new THREE.Vector3, look = new THREE.Matrix4, eye = new THREE.Vector3, aim = new THREE.Vector3, UP = new THREE.Vector3(0, 1, 0), tilt = new THREE.Quaternion, Z = new THREE.Vector3(0, 0, 1);
  const onRoad = (out, s, x, y) => { const [px, py, h] = lap.road(s); return out.set(px + x * Math.cos(h), y, -(py - x * Math.sin(h))); };
  function drive(st, dt) {
    const h = lap.road(st.s)[2], yaw = Math.atan2(st.vx, Math.max(st.v, 22)) * 1.15;
    onRoad(car.position, st.s, st.x, 0);
    car.quaternion.setFromAxisAngle(UP, -h - yaw).multiply(tilt.setFromAxisAngle(Z, st.vx * .005));
    onRoad(eye, st.s - 10.5 - st.v * .02, st.x * .62, 2.9); onRoad(aim, st.s + 15, st.x * .45, 2.05);
    camNode.position.copy(eye); camNode.quaternion.setFromRotationMatrix(look.lookAt(eye, aim, UP)).multiply(tilt.setFromAxisAngle(Z, -st.vx * .003));
    if (st.shake) { camNode.position.x += Math.sin(clock * 61) * st.shake * .12; camNode.position.y += Math.sin(clock * 47) * st.shake * .1; }
    tokens.forEach((t, i) => {
      if (st.got.has(i)) t.pop = Math.min(1, t.pop + dt * 7);   // shrinks away before it reaches the camera
      const k = Math.max(.01, 1 - t.pop); t.spin.rotation.y = t.spin2.rotation.y = clock * 1.8 + i; t.o.scale.setScalar(k); t.o.position.y = t.pop * 1.2;
      t.o.visible = t.pop < 1; t.below.visible = !t.pop; t.name.material.opacity = 1 - t.pop;
    });
  }
  const api = {
    startLap(on) { items.visible = itemsBelow.visible = on; tokens.forEach(t => { t.pop = 0; }); lights = 0; lamps.forEach(m => m.uniforms.uOn.value = 0); held.left = 0; fov = 0; shift = 0; },
    blend(seconds) { held.left = held.of = seconds || 0; held.cp.copy(car.position); held.cq.copy(car.quaternion); held.vp.copy(camNode.position); held.vq.copy(camNode.quaternion); },
    screenRect(id) {
      const p = screens[id].geometry.attributes.position; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(screens[id].matrixWorld).project(camera); const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    },
    ratio: () => ratio, info: () => ({ ...renderer.info.render, ...renderer.info.memory }),
    render(metres, speed, side, dt, still, raw = dt, pit = null, race = null) {
      if (race) { still = false; side = 0; speed = race.v * .9; metres = race.s; }
      if (pit) { side = 0; speed = 0; }
      // If frames still arrive late, step the resolution down. If that doesn't help, the browser is
      // holding the rate back (battery saver, say), so put the resolution back and leave it.
      if (!still && !settled && document.visibilityState === 'visible' && raw < .25) {
        slow += raw; if (++count >= 45) {
          const mean = slow / count; slow = count = 0;
          if (tried && mean > tried.mean * .93) { ratio = tried.ratio; settled = true; size(); }
          else if (mean > .0185 && ratio > .7) { tried = { mean, ratio }; ratio = Math.max(.7, ratio * .84); size(); }
          else tried = null;
        }
      }
      if (!still) clock += dt;
      mixer.setTime(Math.min(end, Math.max(0, (pit ? pit.frame : metres) / 30)));
      if (pit) metres = pit.metres;
      if (race) drive(race, dt);
      if (held.left > 0) {
        held.left = Math.max(0, held.left - dt); const t = held.left / held.of, e = t * t * (3 - 2 * t);
        car.position.lerp(held.cp, e); car.quaternion.slerp(held.cq, e); camNode.position.lerp(held.vp, e); camNode.quaternion.slerp(held.vq, e);
      }
      U.uTime.value = clock; U.uCar.value = metres; U.uSpeed.value = speed;

      // Five lamps come on one by one; setting off puts them out.
      lights = race ? (race.phase === 'lights' ? race.lamps : 0) : metres > 1.5 ? 0 : still ? 5 : Math.min(5, lights + dt * 1.7);
      lamps.forEach((m, i) => { const u = m.uniforms.uOn; u.value += ((lights > i + .5 ? 1 : 0) - u.value) * (still ? 1 : 1 - Math.exp(-dt * 18)); });

      if (!still) car.position.y += Math.sin(clock * 9) * .004;
      mirrorCar.position.copy(car.position); mirrorCar.quaternion.copy(car.quaternion);

      const k = 1 - Math.exp(-dt * 4); calm += ((pit || race ? 0 : 1) - calm) * k;
      mouse.sx += (mouse.x - mouse.sx) * k; mouse.sy += (mouse.y - mouse.sy) * k;
      camera.position.copy(camNode.position); camera.quaternion.copy(camNode.quaternion);
      if (!still) { camera.translateX(mouse.sx * .9 * calm); camera.translateY(-mouse.sy * .45 * calm); camera.rotateY(mouse.sx * .035 * calm); }
      const aspect = w / h, wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(37.5)) / aspect) * 180 / Math.PI;
      const boost = still ? 0 : Math.min(1, Math.abs(speed) / 130) * 9;
      fov += (boost - fov) * k;
      camera.fov = Math.min(68, Math.max(46, wide)) + fov; camera.aspect = aspect;
      shift += (side - shift) * (still ? 1 : 1 - Math.exp(-dt * 7));
      camera.setViewOffset(w, h, -shift * w * .09, 0, w, h);
      bloom.strength = .4 + fov * .02;
      draw();
    },
  };
  // Draw every stretch of track once now, so no stretch has to be uploaded mid-scroll.
  const culled = []; scene.traverse(o => { if (o.isMesh && o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
  api.render(0, 0, 0, .016, false, 9);
  culled.forEach(o => o.frustumCulled = true);
  // Time a few busy frames now and choose a resolution this graphics chip can draw with room to spare.
  const gl = renderer.getContext(), px = new Uint8Array(4), took = [];
  for (let i = 0; i < 10; i++) { const t = performance.now(); api.render(420 + i, 40, 0, .016, false, 9); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i > 3) took.push(performance.now() - t); }
  const cost = took.sort((a, b) => a - b)[2];
  if (cost > 9) { ratio = Math.max(.75, ratio * Math.sqrt(9 / cost)); size(); }
  clock = lights = fov = 0; api.cost = cost;
  items.visible = itemsBelow.visible = false;
  return api;
}
