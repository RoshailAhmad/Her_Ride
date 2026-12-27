// The 3D stage: one car, one camera path, driven by how far the page has scrolled.
import {
  WebGLRenderer, Scene, PerspectiveCamera, PMREMGenerator, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PlaneGeometry, BoxGeometry,
  Color, Group, Vector3, NeutralToneMapping, SRGBColorSpace, CanvasTexture, DirectionalLight, PointLight, InstancedMesh, Object3D, Shape, ShapeGeometry,
  AdditiveBlending, DoubleSide, BackSide, CatmullRomCurve3, TubeGeometry, MathUtils, SphereGeometry, ExtrudeGeometry, Sprite, SpriteMaterial, DynamicDrawUsage,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const { lerp, clamp, degToRad } = MathUtils;
const smooth = (t) => t * t * (3 - 2 * t);

export const PAINTS = {
  rose: { label: 'Rose', a: '#f0457f', b: '#ffd3e0', seat: '#ffc2d4' },
  lipstick: { label: 'Lipstick', a: '#c3042f', b: '#3a0a1c', seat: '#e8a9b6' },
  lilac: { label: 'Lilac', a: '#a67be8', b: '#efe2ff', seat: '#d9c4ff' },
  pearl: { label: 'Pearl', a: '#fbe9ea', b: '#e2708f', seat: '#f0457f' },
};

// az: camera angle around the car (0 = front). Across the page it makes nearly two full turns.
// x/y: where the car sits on screen (fraction of the view); mx/my/md: the same for tall phone screens.
export const FRAMES = {
  hero:  { az: 38,  el: 7,  d: 7.5, at: [0, .5, 0],      x: 0,    y: -.1,  mx: .01,my: -.07, md: 1.95,  bg: '#ffd9e4', night: 0, steer: .34 },
  women: { az: 98,  el: 5,  d: 8.2, at: [0, .5, 0],      x: .12,  y: -.12, mx: 0,   my: .15,  md: 1.9,  bg: '#ffc4d3', night: 0 },
  plate: { az: 200, el: 12, d: 4.9, at: [0, .5, -1.5],   x: .20,  y: 0,    mx: 0,   my: .17,  md: 1.4,  bg: '#ffe3d6', night: 0 },
  fare:  { az: 296, el: 16, d: 7.6, at: [-.3, .5, .1],   x: -.215,y: -.02, mx: 0,   my: .30,  md: 1.6,  bg: '#ffbccd', night: 0, door: 1 },
  night: { az: 330, el: 5,  d: 7.4, at: [0, .5, .4],     x: .19,  y: -.06, mx: 0,   my: .16,  md: 1.8,  bg: '#2a0720', night: 1, drive: 1 },
  track: { az: 520, el: 38, d: 16,  at: [.3, 0, 4.2],    x: -.17, y: -.05, mx: 0,   my: .13,  md: 1.4,  bg: '#430d33', night: .72, route: 1, drive: .35 },
  yours: { az: 680, el: 8,  d: 7.6, at: [0, .5, 0],      x: 0,    y: -.07, mx: 0,   my: .02,  md: 1.95,  bg: '#ffcfdd', night: 0, steer: -.34 },
};
const NUM = ['az', 'el', 'd', 'x', 'y', 'mx', 'my', 'md', 'night', 'door', 'drive', 'route', 'steer'];
const blend = (a, b, t) => {
  const o = { at: a.at.map((v, i) => lerp(v, b.at[i], t)) };
  for (const k of NUM) o[k] = lerp(a[k] ?? 0, b[k] ?? 0, t);
  return o;
};

function studio(renderer) { // big soft lights, so the paint has something beautiful to reflect
  const s = new Scene();
  s.add(new Mesh(new SphereGeometry(30, 32, 16), new MeshBasicMaterial({ color: new Color('#e9a9bd').multiplyScalar(.42), side: BackSide })));
  const box = (w, h, x, y, z, c, i) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(i), side: DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  box(7, 16, 0, 11, 0, '#ffffff', 5.5);
  box(14, 2.2, -13, 5, 3, '#fff3f0', 7);
  box(14, 2.2, 13, 5, -3, '#ffe9f1', 7);
  box(9, 3, 3, 4, 14, '#ffffff', 4);
  box(9, 3, -3, 4, -14, '#ffd9cf', 4);
  const floor = new Mesh(new PlaneGeometry(60, 60), new MeshBasicMaterial({ color: new Color('#c96f8d').multiplyScalar(.5) }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.5; s.add(floor);
  const g = new PMREMGenerator(renderer), rt = g.fromScene(s, .025);
  g.dispose();
  return rt.texture;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

export async function createStage(canvas, { still = false, onProgress, frame = FRAMES.hero } = {}) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NeutralToneMapping; renderer.setClearColor(0, 0);
  const scene = new Scene(), cam = new PerspectiveCamera(28, 1, .1, 80);
  scene.environment = studio(renderer);

  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('models/car.glb', (e) => onProgress?.(e.total ? e.loaded / e.total : 0));
  const car = new Group(); car.add(gltf.scene); scene.add(car);

  // ---- materials ----
  const mats = {};
  gltf.scene.traverse((o) => { if (o.isMesh) mats[o.material.name] = o.material; });
  const glass = new MeshPhysicalMaterial({ color: '#2b0a1c', roughness: .03, metalness: 0, transparent: true, opacity: .42, envMapIntensity: 1.5, side: DoubleSide, depthWrite: false });
  const paint = (m, rough) => Object.assign(m, { metalness: .32, roughness: rough, clearcoat: 1, clearcoatRoughness: .03, normalScale: m.normalScale.multiplyScalar(.25) });
  const p1 = paint(mats['Paint 1 Carmine'], .34), p2 = paint(mats['Paint 2 Carmine'], .38);
  const seat = mats['Interior 3 Carmine'];
  mats.Rim1.color.set('#f6d9df'); Object.assign(mats.Rim1, { metalness: .9, roughness: .22 });
  mats.Brake.color.set('#f0457f');
  const lamp = mats.Headlight, tail = mats.Brakelight, sign = mats.Signallight;
  const glow0 = new Map([lamp, tail, sign].map((m) => [m, m.emissiveIntensity]));
  gltf.scene.traverse((o) => {
    if (o.isMesh && o.material.name === 'Glass') { o.material = glass; o.renderOrder = 2; }
  });
  const want = { a: new Color(PAINTS.rose.a), b: new Color(PAINTS.rose.b), s: new Color(PAINTS.rose.seat) };
  p1.color.copy(want.a); p2.color.copy(want.b); seat.color.copy(want.s);

  const get = (n) => gltf.scene.getObjectByName(n);
  const door = get('BodyDoorRColor1'), doorY = door.rotation.y;
  const wheels = ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'].map(get).filter(Boolean);
  const steered = wheels.slice(0, 2); for (const w of wheels) w.rotation.set(0, 0, 0);
  const spinners = wheels.flatMap((w) => w.children.filter((c) => !/BrakePad/.test(c.name)));

  // ---- lights ----
  const key = new DirectionalLight('#fff4f1', 1.5); key.position.set(4, 7, 5); scene.add(key);
  const rimA = new PointLight('#ff4f97', 0, 14, 1.6); rimA.position.set(-3.4, 1.6, -2.4); scene.add(rimA);
  const rimB = new PointLight('#b88bff', 0, 14, 1.6); rimB.position.set(3.4, 1.8, 1.4); scene.add(rimB);

  // ---- ground: soft contact shadow, night road, route ----
  const flat = (w, h, mat, y = .004) => { const m = new Mesh(new PlaneGeometry(w, h), mat); m.rotation.x = -Math.PI / 2; m.position.y = y; return m; };
  const shadowTex = canvasTex(256, 512, (x, w, h) => {
    x.filter = 'blur(22px)'; x.fillStyle = 'rgba(70,8,40,.4)'; x.beginPath(); x.roundRect(52, 60, w - 104, h - 120, 40); x.fill();
    x.filter = 'blur(9px)'; x.fillStyle = 'rgba(34,2,18,.82)'; x.beginPath(); x.roundRect(68, 82, w - 136, h - 164, 26); x.fill();
  });
  const shadow = flat(3.9, 6.6, new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, toneMapped: false })); car.add(shadow);

  const dashMat = new MeshBasicMaterial({ color: '#ff9cc0', transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const N = 26, dashes = new InstancedMesh(new BoxGeometry(.05, .006, 1.7), dashMat, N); dashes.instanceMatrix.setUsage(DynamicDrawUsage); dashes.frustumCulled = false; scene.add(dashes);
  const dashAt = Array.from({ length: N }, (_, i) => ({ x: [-2.2, 2.2][i % 2], z: (i / N) * 44 - 22 }));

  const curve = new CatmullRomCurve3([[0, -14], [0, -6], [0, -2], [0, 2], [0, 4], [1.5, 5.6], [1.7, 7.4], [.2, 8.8], [-.2, 10]].map(([x, z]) => new Vector3(x, .02, z)));
  const routeMat = new MeshBasicMaterial({ color: '#ff5f9d', transparent: true, opacity: 0, toneMapped: false, depthWrite: false });
  const route = new Mesh(new TubeGeometry(curve, 160, .07, 6), routeMat); route.scale.y = .1; scene.add(route);
  const haloMat = routeMat.clone(); haloMat.blending = AdditiveBlending;
  const halo = new Mesh(new TubeGeometry(curve, 160, .26, 6), haloMat); halo.scale.y = .02; scene.add(halo);

  const glowTex = canvasTex(128, 128, (x) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,238,232,1)'); g.addColorStop(.12, 'rgba(255,205,215,.6)'); g.addColorStop(.4, 'rgba(255,150,190,.13)'); g.addColorStop(1, 'rgba(255,120,180,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); });
  const lightMat = { map: glowTex, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false };
  const flareMat = new SpriteMaterial(lightMat), poolMat = new MeshBasicMaterial(lightMat);
  for (const x of [-1, 1]) {
    const f = new Sprite(flareMat); f.position.set(.62 * x, .67, 2.34); f.scale.set(1.5, .8, 1); car.add(f);
    const pool = flat(3.4, 8, poolMat, .006); pool.position.set(.7 * x, .006, 5.4); car.add(pool);
  }
  // A heart marks the destination.
  const hs = new Shape(); hs.moveTo(0, -.9); hs.bezierCurveTo(-1.5, .1, -1, 1.15, 0, .5); hs.bezierCurveTo(1, 1.15, 1.5, .1, 0, -.9);
  const heartMat = new MeshPhysicalMaterial({ color: '#ff4f8f', emissive: '#ff2f7a', emissiveIntensity: .55, roughness: .25, clearcoat: 1, transparent: true });
  const heart = new Mesh(new ExtrudeGeometry(hs, { depth: .22, bevelEnabled: true, bevelSize: .14, bevelThickness: .14, bevelSegments: 5, curveSegments: 20 }), heartMat); heart.geometry.center(); scene.add(heart);

  // ---- rose petals ----
  const ps = new Shape(); ps.moveTo(0, -.5); ps.bezierCurveTo(.55, -.25, .5, .4, .1, .5); ps.quadraticCurveTo(0, .4, -.1, .5); ps.bezierCurveTo(-.5, .4, -.55, -.25, 0, -.5);
  const pg = new ShapeGeometry(ps, 6); { const p = pg.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getX(i) ** 2 * .9 - p.getY(i) ** 2 * .3); pg.computeVertexNormals(); }
  const P = 84, petals = new InstancedMesh(pg, new MeshPhysicalMaterial({ color: '#ffffff', roughness: .55, side: DoubleSide, envMapIntensity: .9 }), P); petals.frustumCulled = false; scene.add(petals);
  const rnd = ((s) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(20261227);
  const tones = ['#ff7fa8', '#f0457f', '#ffb3c9', '#d81b5e'];
  const petal = Array.from({ length: P }, (_, i) => { petals.setColorAt(i, new Color(tones[i % 4])); return { x: rnd() * 13 - 6.5, y: rnd() * 5, z: rnd() * 14 - 7, s: .09 + rnd() * .1, r: rnd() * 6.3, v: .18 + rnd() * .25, w: .5 + rnd() }; });

  const o3 = new Object3D(), look = new Vector3(), dir = new Vector3();
  let state = blend(frame, frame, 0), goal = state, t = 0, drag = 0, dragGoal = 0, spin = 0, tall = false;

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    tall = w / h < .85; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  }
  function apply(dt) {
    const s = state, night = s.night;
    const wide = clamp(1.6 / cam.aspect, 1, 1.45);
    const d = s.d * (tall ? s.md * clamp(.56 / cam.aspect, .8, 1.25) : wide), az = degToRad(s.az + drag), el = degToRad(s.el);
    look.set(...s.at); dir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    cam.position.copy(look).addScaledVector(dir, d); cam.lookAt(look);
    const w = canvas.clientWidth, h = canvas.clientHeight, x = tall ? s.mx : s.x, y = tall ? s.my : s.y;
    cam.setViewOffset(w, h, -x * w, y * h, w, h);

    for (const w of steered) w.rotation.y = s.steer;
    door.rotation.y = doorY + s.door * .95;
    spin += dt * 9 * s.drive; for (const m of spinners) m.rotation.x = spin;
    car.position.y = s.drive * Math.sin(t * 13) * .0025;

    scene.environmentIntensity = lerp(1.05, .16, night); key.intensity = lerp(1.5, .12, night);
    rimA.intensity = night * 34; rimB.intensity = night * 26;
    lamp.emissiveIntensity = glow0.get(lamp) * lerp(.35, 2.2, night); tail.emissiveIntensity = glow0.get(tail) * lerp(.5, 1.6, night); sign.emissiveIntensity = glow0.get(sign) * .5;
    flareMat.opacity = night * night * (1 - s.route); poolMat.opacity = night * .5 * (1 - s.route);
    heart.visible = s.route > .01; heart.position.set(-.2, 1.25 + Math.sin(t * 1.8) * .1, 10); heart.rotation.y = az + Math.sin(t) * .35; heart.scale.setScalar(.85 * smooth(s.route)); heartMat.opacity = s.route;
    shadow.material.opacity = lerp(1, .8, night);
    routeMat.opacity = s.route; haloMat.opacity = s.route * (.3 + Math.sin(t * 2.4) * .06); route.visible = halo.visible = s.route > .01;

    dashMat.opacity = s.drive * (1 - s.route) * .5; dashes.visible = dashMat.opacity > .01;
    if (dashes.visible) dashAt.forEach((q, i) => {
      q.z -= dt * 17 * s.drive; if (q.z < -22) q.z += 44;
      o3.position.set(q.x, .004, q.z); o3.rotation.set(0, 0, 0); o3.scale.set(1, 1, 1); o3.updateMatrix(); dashes.setMatrixAt(i, o3.matrix);
    });
    dashes.instanceMatrix.needsUpdate = true;
    petal.forEach((q, i) => {
      q.y -= q.v * dt; q.z -= dt * (s.drive * 7 + .12); q.x += Math.sin(t * q.w + q.r) * dt * .22;
      if (q.y < -.1) q.y += 5; if (q.z < -7) q.z += 14;
      o3.position.set(q.x, q.y, q.z); o3.rotation.set(t * q.w + q.r, q.r + t * .4, t * .3 * q.w); o3.scale.setScalar(q.s * smooth(clamp(q.y * 3, 0, 1))); o3.updateMatrix(); petals.setMatrixAt(i, o3.matrix);
    });
    petals.instanceMatrix.needsUpdate = true;
    const k = still ? 1 : 1 - Math.exp(-dt * 6); p1.color.lerp(want.a, k); p2.color.lerp(want.b, k); seat.color.lerp(want.s, k);
    renderer.render(scene, cam);
  }

  // ---- loop, with a resolution that adapts to the device ----
  let dpr = Math.min(devicePixelRatio || 1, 2), slow = 0, last = 0, raf = 0, running = false;
  renderer.setPixelRatio(dpr); resize();
  function tick(now) {
    if (!running) return;
    const raw = (now - last) / 1000, dt = Math.min(raw, .05); last = now; t += dt;
    if (raw < .2) { slow = raw > .026 ? slow + 1 : Math.max(0, slow - .5); if (slow > 40 && dpr > .75) { dpr = Math.max(.75, dpr * .8); slow = 0; renderer.setPixelRatio(dpr); resize(); } }
    state = blend(state, goal, 1 - Math.exp(-dt * 5.5));
    drag += (dragGoal - drag) * (1 - Math.exp(-dt * 7));
    apply(dt); raf = requestAnimationFrame(tick);
  }
  const once = () => { state = goal; apply(0); };
  new ResizeObserver(() => { resize(); if (!running) once(); }).observe(canvas);

  return {
    to(a, b, k) { goal = blend(a, b, k); if (!running) once(); },
    play() { if (running || still) return; running = true; last = performance.now(); raf = requestAnimationFrame(tick); },
    pause() { running = false; cancelAnimationFrame(raf); },
    drag(v) { dragGoal = v; },
    paint(name) { const p = PAINTS[name]; want.a.set(p.a); want.b.set(p.b); want.s.set(p.seat); if (!running) { p1.color.copy(want.a); p2.color.copy(want.b); seat.color.copy(want.s); once(); } },
    snap(dt = 0) { state = goal; t += dt; apply(dt); },
  };
}
