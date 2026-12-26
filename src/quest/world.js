// Rooftop Run on the Quest (docs/plans/rooftop-vr.md): the same game as src/game/rooftop.js, drawn in true 3D with
// three.js so he is standing on the roof. This file only draws. The rules, every number and every drone's path come
// from src/rooftop and content/rooftop/rules.yaml, exactly as on the iPad. All art is made in code (STYLE.md).
//
// Game coordinates (src/rooftop): x across (+ right), y up, z ahead (+ away from him). three.js looks down -z, so a
// game point (x, y, z) is drawn at (x, y, -z).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lanternOf, separation, friendNumber, live, RB_ID } from '../rooftop';
import { earOf } from './controls';

const GOLD = 0xffd84d, GOLD_CORE = 0xfff4c2, HUNT = 0x3fe0ff, LOCK = 0xff3b6b, PINK = 0xff4fb8, ALLY = 0x5b8def, ALLY_LINE = 0x9cc1ff;
const NEON = [0xff4fb8, 0x3fe0ff, 0xa8ff3e, 0xb26bff, 0xff9a3c];
const FONT = '"Archivo", "Helvetica Neue", Arial, sans-serif';
/** Drones and friends are drawn a little larger than life so they read at a distance, as on the iPad. */
const DRONE_SCALE = 1.2, FRIEND_SCALE = 1.35;

/** A small seeded random source for the city's look (the game itself uses src/rooftop's seeded rounds). */
export function looks(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const at = (x, y, z, v = new THREE.Vector3()) => v.set(x, y, -z);

// ------------------------------------------------------------------ textures and materials made in code
function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glowCache = new Map();
/** A soft round light, drawn additively. */
function glowTexture(css) {
  if (!glowCache.has(css)) {
    glowCache.set(css, canvasTexture(64, 64, (x) => {
      const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, css); g.addColorStop(0.35, css.replace(/[\d.]+\)$/, '0.35)')); g.addColorStop(1, css.replace(/[\d.]+\)$/, '0)'));
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    }));
  }
  return glowCache.get(css);
}
const GLOW = { gold: 'rgba(255,216,77,1)', white: 'rgba(255,250,235,1)', hunt: 'rgba(63,224,255,1)', lock: 'rgba(255,59,107,1)', watch: 'rgba(255,154,60,1)', pink: 'rgba(255,79,184,1)', cover: 'rgba(63,107,255,1)' };
function glowSprite(kind, size, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(GLOW[kind]), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity }));
  s.scale.setScalar(size);
  return s;
}
const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, toneMapped: false, ...extra });
const additive = (color, opacity = 1) => basic(color, { transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });

/**
 * The city's buildings: one shader draws every facade (lit windows in neon and warm white, brighter as the streak
 * builds) from world position, so the whole skyline is a single draw call and needs no image files.
 */
function facadeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uGlow: { value: 0 },
      uBase: { value: new THREE.Color(0x100a1e) },
      uHaze: { value: new THREE.Color(0x2a0f45) },
      uNeon: { value: NEON.map((c) => new THREE.Color(c)) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld; varying vec3 vNormal; varying float vSeed;
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = m * instanceMatrix;
        #endif
        vec4 wp = m * vec4(position, 1.0);
        vWorld = wp.xyz;
        vNormal = normalize(mat3(m) * normal);
        vec4 o = m * vec4(0.0, 0.0, 0.0, 1.0);
        vSeed = fract(sin(dot(o.xz, vec2(12.9898, 78.233))) * 43758.5453);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uGlow; uniform vec3 uBase; uniform vec3 uHaze; uniform vec3 uNeon[5];
      varying vec3 vWorld; varying vec3 vNormal; varying float vSeed;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 n = normalize(vNormal);
        vec3 col = uBase * (abs(n.y) > 0.5 ? 1.4 : 1.0);
        if (abs(n.y) < 0.5) {
          float along = abs(n.x) > 0.5 ? vWorld.z : vWorld.x;
          vec2 cell = vec2(along / 2.2, vWorld.y / 3.0);
          vec2 id = floor(cell), f = fract(cell);
          float h = hash(id + vSeed * 91.7);
          bool win = f.x > 0.25 && f.x < 0.75 && f.y > 0.3 && f.y < 0.8;
          if (win && h < 0.38) {
            int k = int(floor(hash(id * 1.7 + 3.1) * 5.0));
            float a = (0.3 + 0.5 * hash(id + 7.0)) * (0.35 + 0.65 * uGlow);
            col = mix(col, uNeon[k], a);
          } else if (win && h < 0.52) {
            col = mix(col, vec3(1.0, 0.86, 0.67), 0.16);
          }
        }
        float d = length(vWorld.xz - cameraPosition.xz);
        col = mix(col, uHaze, smoothstep(70.0, 260.0, d) * 0.55);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

function skyDome() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x05030f) }, mid: { value: new THREE.Color(0x1a0b33) },
      horizon: { value: new THREE.Color(0x3b1458) }, below: { value: new THREE.Color(0x040209) }, haze: { value: new THREE.Color(PINK) },
    },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 below; uniform vec3 haze;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 c = h < 0.0 ? mix(horizon * 0.35, below, smoothstep(0.0, 0.25, -h))
               : h < 0.3 ? mix(horizon, mid, smoothstep(0.0, 0.3, h)) : mix(mid, top, smoothstep(0.3, 0.85, h));
        c += haze * 0.28 * exp(-pow((h - 0.015) / 0.05, 2.0));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), m);
  mesh.renderOrder = -10;
  return mesh;
}

/** A flat panel in the world, drawn with the 2D canvas API (score, prompts, the run report). */
function makePanel(w, h, ppm = 520) {
  const c = document.createElement('canvas'); c.width = Math.round(w * ppm); c.height = Math.round(h * ppm);
  const x = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), basic(0xffffff, { map: tex, transparent: true, depthWrite: false }));
  mesh.renderOrder = 20;
  let key = null;
  return {
    mesh,
    /** Redraw only when what it shows changes (`k` describes it). */
    draw(k, paint) { if (k === key) return; key = k; x.clearRect(0, 0, c.width, c.height); if (paint) paint(x, c.width, c.height); tex.needsUpdate = true; mesh.visible = !!paint; },
    reset() { key = null; },
  };
}
export function roundRect(x, l, t, w, h, r) { x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath(); }

const tagCache = new Map();
/** A friend's tag: his number, gold when his lantern is lit (shape and colour together, never colour alone). */
function tagTexture(label, mode) {
  const k = `${label}|${mode}`;
  if (!tagCache.has(k)) {
    // as wide as the text needs (aspect = width / height, for the sprite's scale)
    const probe = document.createElement('canvas').getContext('2d');
    probe.font = `800 58px ${FONT}`;
    const W = Math.max(96, Math.ceil(probe.measureText(label).width + 52));
    const tex = canvasTexture(W, 96, (x, w, h) => {
      x.font = `800 58px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      const tw = w - 8;
      // gold: open (a throw now is caught); orange with "!": closing (too late); blue with an X: covered
      const fill = mode === 'lit' ? '#FFD84D' : mode === 'ally' ? '#9CC1FF' : mode === 'closing' ? '#FF8A1E' : mode === 'cover' ? 'rgba(28,52,150,0.92)' : 'rgba(10,8,20,0.82)';
      x.fillStyle = fill; roundRect(x, (w - tw) / 2, 8, tw, h - 16, 18); x.fill();
      x.strokeStyle = mode === 'idle' ? 'rgba(255,255,255,0.4)' : mode === 'cover' ? '#7FA2FF' : fill; x.lineWidth = 4; x.stroke();
      x.fillStyle = mode === 'idle' || mode === 'cover' ? '#FFFFFF' : '#140E06'; x.fillText(label, w / 2, h / 2 + 3);
    });
    tex.userData.aspect = W / 96;
    tagCache.set(k, tex);
  }
  return tagCache.get(k);
}
/** Size a tag so it reads the same at any distance (`h` metres tall per metre away). */
function sizeTag(sprite, distance, h = 0.042) { const a = sprite.material.map?.userData.aspect ?? 1; sprite.scale.set(h * distance * a, h * distance, 1); }
/** Swap a sprite's picture; three.js only needs to rebuild the material when it gets its first one. */
function setMap(material, tex) {
  if (material.map === tex) return;
  const first = !material.map;
  material.map = tex;
  if (first) material.needsUpdate = true;
}
function tagSprite() {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  s.renderOrder = 15;
  return s;
}

// ------------------------------------------------------------------ the world
export function createWorld(renderer, G) {
  const R = G.r;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05030f);
  scene.add(new THREE.HemisphereLight(0x7a5cc8, 0x0a0614, 1.4));
  const moonLight = new THREE.DirectionalLight(0xffd6f0, 1.1);
  moonLight.position.set(40, 80, -60);
  scene.add(moonLight);

  // the player rig: his head (the camera) and hands live in it; it stands where the game says he is
  const rig = new THREE.Group();
  scene.add(rig);
  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 600);
  camera.position.set(0, R.courier.eye, 0);
  rig.add(camera);

  // ---------------- the sky, the moon, the stars and the city all around
  scene.add(skyDome());
  const rnd = looks(7);
  const stars = new Float32Array(260 * 3);
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2, e = 0.08 + rnd() * 1.3;
    stars.set([Math.cos(a) * Math.cos(e) * 420, Math.sin(e) * 420, Math.sin(a) * Math.cos(e) * 420], i * 3);
  }
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(stars, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.7, depthWrite: false })));
  const moon = new THREE.Group();
  moon.position.set(140, 170, -330);
  moon.add(new THREE.Mesh(new THREE.CircleGeometry(9, 32), basic(0xfbe9f7)));
  const halo = glowSprite('pink', 70, 0.35); moon.add(halo);
  moon.lookAt(0, 0, 0);
  scene.add(moon);

  const facade = facadeMaterial();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const CITY = 280;
  const city = new THREE.InstancedMesh(box, facade, CITY);
  const signs = new THREE.InstancedMesh(box, basic(0xffffff), 70);
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    const r2 = looks(31);
    let nSign = 0;
    for (let i = 0; i < CITY; i++) {
      const a = r2() * Math.PI * 2, dist = 55 + r2() * 170;
      const w = 8 + r2() * 16, d = 8 + r2() * 16, top = -14 + r2() * (24 + dist * 0.12), base = -90;
      p.set(Math.cos(a) * dist, (top + base) / 2, Math.sin(a) * dist);
      // keep the space just ahead of him (the friends' roofs) clear of tall towers
      if (p.z < 0 && Math.abs(p.x) < 45 && dist < 95) p.z -= 50;
      s.set(w, top - base, d);
      m.compose(p, q, s);
      city.setMatrixAt(i, m);
      if (nSign < 70 && r2() < 0.3) {
        // a neon sign on the face toward him
        const toX = Math.abs(p.x) > Math.abs(p.z);
        const face = toX ? new THREE.Vector3(p.x - Math.sign(p.x) * (w / 2 + 0.3), top - 3 - r2() * 8, p.z) : new THREE.Vector3(p.x, top - 3 - r2() * 8, p.z - Math.sign(p.z) * (d / 2 + 0.3));
        m.compose(face, q, toX ? s.set(0.4, 0.7, d * 0.7) : s.set(w * 0.7, 0.7, 0.4));
        signs.setMatrixAt(nSign, m);
        signs.setColorAt(nSign, col.set(NEON[Math.floor(r2() * 5)]));
        nSign++;
      }
    }
    signs.count = nSign;
  }
  scene.add(city, signs);
  // the street far below: a faint magenta glow, so the gaps between roofs feel deep
  const street = new THREE.Mesh(new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), additive(PINK, 0.12));
  street.material.map = glowTexture(GLOW.pink);
  street.position.y = -88;
  scene.add(street);

  // ---------------- roofs: his, and the next one he leaps to after a catch
  const tiles = canvasTexture(128, 128, (x) => {
    x.fillStyle = '#140E22'; x.fillRect(0, 0, 128, 128);
    x.strokeStyle = 'rgba(160,120,255,0.22)'; x.lineWidth = 3; x.strokeRect(0, 0, 128, 128);
    const r3 = looks(5);
    for (let i = 0; i < 120; i++) { x.fillStyle = `rgba(255,255,255,${r3() * 0.04})`; x.fillRect(r3() * 128, r3() * 128, 2, 2); }
  });
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
  const hw = R.roof.half_width, back = R.roof.back, D = -2 * back + R.roof.gap;
  function makeRoof() {
    const g = new THREE.Group();
    const len = -2 * back;
    const tex = tiles.clone(); tex.repeat.set(hw * 2, len); tex.needsUpdate = true;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, len).rotateX(-Math.PI / 2), basic(0xffffff, { map: tex }));
    g.add(floor);
    // the building under it, windows and all, down into the dark
    const body = new THREE.Mesh(box, facade); body.scale.set(hw * 2, 90, len); body.position.y = -45.01; g.add(body);
    // the parapet: a low wall with a neon strip along the front and the sides
    const wall = new THREE.MeshLambertMaterial({ color: 0x22163a });
    const h = 0.45, t = 0.14;
    const front = new THREE.Mesh(box, wall); front.scale.set(hw * 2, h, t); front.position.set(0, h / 2, back); g.add(front);
    for (const sx of [-hw, hw]) { const side = new THREE.Mesh(box, wall); side.scale.set(t, h, len); side.position.set(sx, h / 2, 0); g.add(side); }
    const neon = basic(PINK), glow = additive(PINK, 0.3);
    const strip = (sx, sz, w, d) => {
      const s = new THREE.Mesh(box, neon); s.scale.set(w, 0.04, d); s.position.set(sx, h + 0.02, sz); g.add(s);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), glow); gl.scale.set(w + 0.3, 1, d + 0.3); gl.position.set(sx, h + 0.05, sz); g.add(gl);
    };
    strip(0, back, hw * 2, 0.05);
    for (const sx of [-hw, hw]) strip(sx, 0, 0.05, len);
    // puddles that catch the neon (brighter with the streak)
    const puddles = [];
    for (const [px, pz, kind] of [[-2.6, -1.6, 'pink'], [2.2, 0.8, 'hunt'], [-0.4, 2.1, 'pink']]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.9).rotateX(-Math.PI / 2), additive(0xffffff, 0.2));
      p.material.map = glowTexture(GLOW[kind]); p.position.set(px, 0.01, -pz); g.add(p); puddles.push(p);
    }
    g.userData.puddles = puddles;
    return g;
  }
  const roof = makeRoof(), nextRoof = makeRoof();
  // his spot (body mode): a ring at his feet where every play starts, in his room (the rig), and a faint pocket around
  // it: the room he has to move in
  const spotRing = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.33, 48).rotateX(-Math.PI / 2), additive(HUNT, 0.75));
  const pocketRing = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.1, 64).rotateX(-Math.PI / 2), additive(HUNT, 0.18));
  spotRing.position.y = 0.015; pocketRing.position.y = 0.014;
  spotRing.visible = pocketRing.visible = false;
  rig.add(spotRing, pocketRing);
  // off his spot before the snap: a gold arrow in front of him, pointing back to it
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 0.32); arrowShape.lineTo(0.2, 0.08); arrowShape.lineTo(0.07, 0.08); arrowShape.lineTo(0.07, -0.25);
  arrowShape.lineTo(-0.07, -0.25); arrowShape.lineTo(-0.07, 0.08); arrowShape.lineTo(-0.2, 0.08); arrowShape.closePath();
  const spotArrow = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape).rotateX(-Math.PI / 2), additive(GOLD, 0.9));
  spotArrow.material.side = THREE.DoubleSide;
  spotArrow.visible = false;
  scene.add(spotArrow);
  nextRoof.position.z = -D;
  scene.add(roof, nextRoof);

  // ---------------- rain around his head
  const DROPS = 200, rain = new Float32Array(DROPS * 6), rainSeed = [];
  const r4 = looks(99);
  for (let i = 0; i < DROPS; i++) rainSeed.push([r4() * 20 - 10, r4() * 20 - 10, r4(), 0.6 + r4() * 0.8]);
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rain, 3));
  const rainLines = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xbec8ff, transparent: true, opacity: 0.28, depthWrite: false }));
  rainLines.frustumCulled = false;
  scene.add(rainLines);

  // ---------------- shared shapes
  const droneBody = mergeGeometries([
    new THREE.SphereGeometry(1, 16, 8).scale(0.275, 0.16, 0.22),
    new THREE.SphereGeometry(1, 12, 6).scale(0.19, 0.07, 0.15).translate(0, 0.06, 0),
    new THREE.BoxGeometry(1.0, 0.035, 0.035).translate(0, 0.1, 0.12),
    new THREE.BoxGeometry(1.0, 0.035, 0.035).translate(0, 0.1, -0.12),
  ]);
  const rotors = mergeGeometries([[-0.5, 0.12], [0.5, 0.12], [-0.5, -0.12], [0.5, -0.12]].map(([x, z]) => new THREE.CylinderGeometry(0.22, 0.22, 0.01, 18).translate(x, 0.11, z)));
  const droneMat = new THREE.MeshLambertMaterial({ color: 0x0e0b18, emissive: 0x1d1830 });
  const rotorMat = basic(0xc8dcff, { transparent: true, opacity: 0.18, depthWrite: false });
  const eyeGeo = new THREE.SphereGeometry(0.06, 10, 6);
  const ringThin = new THREE.RingGeometry(0.93, 1, 40), ringThick = new THREE.RingGeometry(0.82, 1, 40);
  const figureGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.06, 0.85, 8).translate(-0.1, 0.43, 0),
    new THREE.CylinderGeometry(0.07, 0.06, 0.85, 8).translate(0.1, 0.43, 0),
    new THREE.CapsuleGeometry(0.2, 0.42, 4, 10).translate(0, 1.15, 0),
    new THREE.SphereGeometry(0.16, 12, 8).translate(0, 1.66, 0),
  ]);
  const armGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 6).translate(0, 0.5, 0);
  const unitY = new THREE.Vector3(0, 1, 0);

  // ---------------- per-round things: friends and their buildings, drones, protectors, beams
  const roundGroup = new THREE.Group();
  scene.add(roundGroup);
  let friendViews = new Map(), droneViews = new Map(), protectorViews = [], rbView = null;

  function disposeRound() {
    roundGroup.traverse((o) => { if (o.userData.ownGeometry) o.geometry.dispose(); });
    roundGroup.clear();
    friendViews = new Map(); droneViews = new Map(); protectorViews = [];
  }

  function makeFriend(f, k, r5) {
    const v = { f, group: new THREE.Group() };
    const trim = NEON[(k + Math.floor(r5() * 5)) % 5];
    const half = 2.4 + r5() * 0.8, deep = 6 + r5() * 4;
    // his building: windows from the city shader, a neon trim along the roof edge facing him
    const b = new THREE.Mesh(box, facade); b.scale.set(half * 2, 90, deep); b.position.set(f.x, f.rise - 45, -(f.z + deep / 2));
    const edge = new THREE.Mesh(box, basic(trim)); edge.scale.set(half * 2, 0.06, 0.06); edge.position.set(f.x, f.rise + 0.03, -f.z);
    const edgeGlow = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 + 0.4, 0.3), additive(trim, 0.2)); edgeGlow.position.set(f.x, f.rise - 0.1, -f.z + 0.05);
    roundGroup.add(b, edge, edgeGlow);
    // the friend on the edge: a dark figure with a rim of light, lantern in hand
    const fig = new THREE.Group();
    fig.position.set(f.x, f.rise, -(f.z + 0.5));
    fig.scale.setScalar(FRIEND_SCALE);
    const body = new THREE.Mesh(figureGeo, basic(0x0a0716));
    const rim = new THREE.Mesh(figureGeo, additive(trim, 0.5)); rim.material.side = THREE.BackSide; rim.scale.setScalar(1.12); rim.position.y = -0.08;
    const arm = new THREE.Mesh(armGeo, basic(0x0a0716));
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 6), basic(GOLD_CORE));
    const lanternGlow = glowSprite('gold', 2.2);
    fig.add(rim, body, arm, lantern, lanternGlow);
    roundGroup.add(fig);
    // his watcher drone (tight on him; drifts off as his lantern lights)
    const watcher = new THREE.Group();
    const wb = new THREE.Mesh(droneBody, droneMat); wb.scale.setScalar(0.6);
    watcher.add(wb, glowSprite('watch', 0.7, 0.9));
    roundGroup.add(watcher);
    const tag = tagSprite(); roundGroup.add(tag);
    const aimRing = new THREE.Mesh(ringThin, additive(0xffffff, 0.9)); aimRing.visible = false; roundGroup.add(aimRing);
    Object.assign(v, { trim, fig, rim, arm, lantern, lanternGlow, watcher, tag, aimRing });
    return v;
  }

  function makeDrone() {
    const group = new THREE.Group();
    const inner = new THREE.Group(); inner.scale.setScalar(DRONE_SCALE); group.add(inner);
    inner.add(new THREE.Mesh(droneBody, droneMat), new THREE.Mesh(rotors, rotorMat));
    const eye = new THREE.Mesh(eyeGeo, basic(0xd8fbff)); eye.position.set(0, -0.02, 0.21); inner.add(eye);
    const eyeGlow = glowSprite('hunt', 0.45); eyeGlow.position.copy(eye.position); inner.add(eyeGlow);
    const ring = new THREE.Mesh(ringThin, additive(HUNT, 0.55)); ring.scale.setScalar(1.05); group.add(ring);
    const thick = new THREE.Mesh(ringThick, additive(LOCK, 0.95)); thick.scale.setScalar(1.05); group.add(thick);
    const label = tagSprite(); label.position.y = 1.2; group.add(label);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
    const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    trail.frustumCulled = false; trail.userData.ownGeometry = true;
    roundGroup.add(group, trail);
    return { group, inner, eye, eyeGlow, ring, thick, label, trail, pts: [] };
  }

  function makeProtector() {
    const g = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 24), basic(ALLY, { transparent: true, opacity: 0.35, depthWrite: false }));
    disc.userData.ownGeometry = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.012, 6, 32).rotateX(Math.PI / 2), basic(ALLY_LINE, { transparent: true, opacity: 0.9 }));
    ring.userData.ownGeometry = true;
    const emitter = glowSprite('hunt', 0.28, 0.85); emitter.position.y = 0.14;
    g.add(disc, ring, emitter);
    roundGroup.add(g);
    return g;
  }

  // beams, floor marks, the package: pooled, outside the round group
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0);
  const beams = Array.from({ length: 10 }, () => {
    const core = new THREE.Mesh(beamGeo, additive(HUNT, 0.9)), outer = new THREE.Mesh(beamGeo, additive(HUNT, 0.22));
    core.visible = outer.visible = false; scene.add(core, outer);
    return { core, outer };
  });
  const DASHES = 48;
  const dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), additive(LOCK, 0.85), DASHES);
  dashes.frustumCulled = false; dashes.count = 0; scene.add(dashes);
  const pkgGeo = mergeGeometries([new THREE.BoxGeometry(0.2, 0.2, 0.2)]);
  const pkgMat = new THREE.MeshLambertMaterial({ color: 0xe8b04a, emissive: 0x3a2508 });
  const bandMat = basic(0x7a4e12);
  function makePackage() {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(pkgGeo, pkgMat));
    const band = new THREE.Mesh(box, bandMat); band.scale.set(0.205, 0.035, 0.205); g.add(band);
    const glow = glowSprite('gold', 0.55, 0.35); g.add(glow);
    return g;
  }
  const flying = makePackage(); flying.visible = false; scene.add(flying);
  const pkgTrailGeo = new THREE.BufferGeometry();
  pkgTrailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(20 * 3), 3));
  pkgTrailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(20 * 3), 3));
  const pkgTrail = new THREE.Line(pkgTrailGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  pkgTrail.frustumCulled = false; scene.add(pkgTrail);
  let pkgPts = [];
  const snatcher = new THREE.Group(); snatcher.add(new THREE.Mesh(droneBody, droneMat), glowSprite('watch', 0.9)); snatcher.visible = false; scene.add(snatcher);

  // ---------------- his hands: gloves and jacket sleeves on the controllers, the package in his throwing hand
  const look = { jacket: new THREE.Color(0x2b3242), trail: new THREE.Color(0x3fe0ff) };
  const gloves = [];
  const held = makePackage(); held.visible = false; held.scale.setScalar(0.55);
  const lasers = [];
  function attachHands(grips, rays) {
    for (const grip of grips) {
      const g = new THREE.Group();
      const glove = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8).scale(0.05, 0.045, 0.07), new THREE.MeshLambertMaterial({ color: 0x16121f, emissive: 0x0c0a12 }));
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.3, 10).rotateX(Math.PI / 2).translate(0, -0.01, 0.2), new THREE.MeshLambertMaterial({ color: look.jacket }));
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 4).rotateX(Math.PI / 2).translate(0.058, 0.01, 0.2), basic(look.trail));
      g.add(glove, sleeve, stripe);
      grip.add(g);
      gloves.push({ sleeve, stripe });
    }
    for (const ray of rays) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }));
      line.scale.z = 3; line.visible = false; ray.add(line); lasers.push(line);
    }
  }
  function setLook(jacket, trail) {
    look.jacket.set(jacket); look.trail.set(trail);
    for (const g of gloves) { g.sleeve.material.color.copy(look.jacket); g.stripe.material.color.copy(look.trail); }
  }

  // ---------------- head-locked cues: a glow at the edge of his view for a drone he can't see, and full-view flashes
  // a soft glow bright at the outer edge of his view, fading to nothing toward the middle and at the top and bottom
  // (two textures, one per side: never a hard-edged panel)
  const edgeTexture = (outer) => canvasTexture(128, 128, (x, w, h) => {
    const gx = x.createLinearGradient(0, 0, w, 0), o = (u) => (outer === 'left' ? u : 1 - u);
    gx.addColorStop(o(0), 'rgba(255,255,255,0)');
    gx.addColorStop(o(0.15), 'rgba(255,255,255,1)');
    gx.addColorStop(o(1), 'rgba(255,255,255,0)');
    x.fillStyle = gx; x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = 'destination-in';
    const gy = x.createLinearGradient(0, 0, 0, h);
    gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.3, 'rgba(0,0,0,1)'); gy.addColorStop(0.7, 'rgba(0,0,0,1)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gy; x.fillRect(0, 0, w, h);
  });
  const edgeL = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.8), additive(LOCK, 0)), edgeR = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.8), additive(LOCK, 0));
  edgeL.material.map = edgeTexture('left'); edgeR.material.map = edgeTexture('right');
  edgeL.position.set(-0.4, 0, -0.5); edgeR.position.set(0.4, 0, -0.5);
  for (const e of [edgeL, edgeR]) { e.material.depthTest = false; e.renderOrder = 90; camera.add(e); }
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8), basic(0x000000, { side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
  flash.renderOrder = 100; camera.add(flash);

  // ---------------- panels in the world: the score bug, the call-outs, and the board (start and run report)
  const scorePanel = makePanel(1.5, 0.22), callPanel = makePanel(1.9, 0.5), boardPanel = makePanel(2.0, 1.5);
  scorePanel.mesh.position.set(0, 2.7, -3.4);
  callPanel.mesh.position.set(0, 2.25, -3.4);
  boardPanel.mesh.position.set(0, 1.45, -1.9);
  scene.add(scorePanel.mesh, callPanel.mesh, boardPanel.mesh);

  // the board's two buttons (start / run again, and leave VR): he points at one and pulls the trigger
  const buttons = { primary: makePanel(0.82, 0.2), secondary: makePanel(0.62, 0.2) };
  buttons.primary.mesh.position.set(-0.38, -0.58, 0.01);
  buttons.secondary.mesh.position.set(0.47, -0.58, 0.01);
  for (const [id, b] of Object.entries(buttons)) { b.mesh.renderOrder = 21; b.mesh.userData.button = id; b.mesh.visible = false; boardPanel.mesh.add(b.mesh); }
  /** Draw the buttons: labels (or null to hide them), and which one a controller points at. */
  function setButtons(labels, hover) {
    for (const [id, b] of Object.entries(buttons)) {
      const label = labels && labels[id];
      const on = hover === id, primary = id === 'primary';
      b.draw(label ? `${label}|${on}` : 'off', label ? (x, w, h) => {
        x.fillStyle = on ? (primary ? '#3FE0FF' : '#FFFFFF') : primary ? 'rgba(63,224,255,0.22)' : 'rgba(255,255,255,0.1)';
        roundRect(x, 6, 6, w - 12, h - 12, (h - 12) / 2); x.fill();
        x.strokeStyle = primary ? '#3FE0FF' : 'rgba(255,255,255,0.75)'; x.lineWidth = 6; x.stroke();
        x.fillStyle = on ? '#120A26' : '#FFFFFF';
        x.font = `800 ${h * 0.42}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(label, w / 2, h / 2 + 3);
      } : null);
    }
  }
  const buttonRay = new THREE.Raycaster();
  /** Which board button a ray points at ('primary', 'secondary' or null). */
  function buttonAt(origin, dir) {
    const live = Object.values(buttons).filter((b) => b.mesh.visible && boardPanel.mesh.visible).map((b) => b.mesh);
    if (!live.length) return null;
    buttonRay.set(origin, dir);
    const hit = buttonRay.intersectObjects(live, false)[0];
    return hit ? hit.object.userData.button : null;
  }

  // ------------------------------------------------------------------ a new play
  function newRound(run) {
    disposeRound();
    const round = run.round, r5 = looks(round.seed);
    round.friends.forEach((f, k) => friendViews.set(f.id, makeFriend(f, k, r5)));
    for (let i = 0; i < round.protectors.length + 1; i++) protectorViews.push(makeProtector());
    // the wingman breaking out: a see-through teammate with a lantern
    const g = new THREE.Group();
    const fig = new THREE.Mesh(figureGeo, basic(ALLY, { transparent: true, opacity: 0.5, depthWrite: false }));
    const lantern = glowSprite('gold', 1.4); lantern.position.y = 1.95;
    const tag = tagSprite(); tag.position.y = 2.45;
    g.add(fig, lantern, tag); g.visible = false; roundGroup.add(g);
    const aimRing = new THREE.Mesh(ringThin, additive(0xffffff, 0.9)); aimRing.visible = false; roundGroup.add(aimRing);
    rbView = { group: g, lantern, tag, aimRing };
    pkgPts = [];
  }

  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), head = new THREE.Vector3(), headDir = new THREE.Vector3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const sc = new THREE.Vector3();

  /** Where the drones and friends are this instant, for aiming (three.js world coordinates). */
  function rbAt(s) {
    const f = s.friends.find((x) => x.id === RB_ID); if (!f) return null;
    const u = Math.min(1, s.t / 1.2), rb = s.round.rb;
    return { f, x: rb.x + (f.x - rb.x) * u, z: rb.z + (f.z - rb.z) * u };
  }
  function friendTargets(run) {
    const s = run.sim, out = [];
    for (const f of s.friends) {
      if (f.id === RB_ID) { const p = rbAt(s); if (p && run.phase !== 'pre') out.push({ id: f.id, ...at(p.x, 1.5, p.z, tmp).clone() }); continue; }
      out.push({ id: f.id, ...at(f.x, f.rise + 1.4 * FRIEND_SCALE, f.z + 0.5, tmp).clone() });
    }
    return out;
  }
  const creepOf = (run, d, preT) => {
    if (run.phase !== 'pre' || !d.threat) return 0;
    const t = run.round.threats.find((x) => x.id === d.id);
    return t && t.tell ? Math.min(1, (run.clock - preT) / 1.2) : 0;
  };
  function threatTargets(run, preT) {
    return run.sim.drones.filter((d) => d.threat).map((d) => {
      const c = creepOf(run, d, preT);
      return { id: d.id, ...at(d.x, d.h - c * 0.35, d.z - c * 1.2, tmp).clone() };
    });
  }

  // ------------------------------------------------------------------ every frame
  /**
   * Draw the run as it stands. `ui`: { t, dt, preT, started, aimFriend, aimThreat, holdHand (Object3D or null),
   * flash: { color, opacity }, presenting }. Returns the drones he can't see, for the sound in that ear.
   */
  function update(run, ui) {
    const s = run.sim, t = ui.t, phase = run.phase;
    // body mode: the rig is his room, anchored at his spot (he walks inside it); otherwise it carries him
    const rp = ui.rig || s;
    rig.position.set(rp.x, 0, -rp.z);
    spotRing.visible = pocketRing.visible = !!ui.spot;
    spotArrow.visible = false;
    if (ui.spot) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 6);
      spotRing.material.color.set(ui.spot.warn ? GOLD : HUNT);
      spotRing.material.opacity = ui.spot.warn ? 0.6 + 0.4 * pulse : phase === 'pre' ? 0.75 : 0.35;
      if (ui.spot.warn) {
        // at his waist, 1.2 m ahead of where he looks (in view without looking down), pointing at his spot
        camera.updateWorldMatrix(true, false);
        const hp = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
        const fw = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld).setY(0);
        if (fw.lengthSq() < 1e-6) fw.set(0, 0, -1);
        fw.normalize();
        spotArrow.position.set(hp.x + fw.x * 1.2, 0.9, hp.z + fw.z * 1.2);
        const to = new THREE.Vector3(rig.position.x - spotArrow.position.x, 0, rig.position.z - spotArrow.position.z);
        // the arrow's tip is local -z after the flat rotation; turn it toward his spot
        spotArrow.rotation.set(0, Math.atan2(-to.x, -to.z), 0);
        spotArrow.material.opacity = 0.55 + 0.45 * pulse;
        spotArrow.visible = true;
      }
    }
    camera.updateWorldMatrix(true, false);
    head.setFromMatrixPosition(camera.matrixWorld);
    headDir.set(0, 0, -1).transformDirection(camera.matrixWorld);
    const headYaw = Math.atan2(headDir.x, -headDir.z);
    const glow = Math.min(1, run.streak / 6);
    facade.uniforms.uGlow.value = glow;
    for (const p of [...roof.userData.puddles, ...nextRoof.userData.puddles]) p.material.opacity = 0.14 + 0.25 * glow;
    nextRoof.visible = phase !== 'live';

    // rain falls around his head
    for (let i = 0; i < DROPS; i++) {
      const [rx, rz, ry, sp] = rainSeed[i];
      const y = 7 - ((ry + t * sp * 0.9) % 1) * 9;
      const x = head.x + rx, z = head.z + rz;
      rain.set([x, y, z, x - 0.02 * sp, y - 0.35 * sp, z], i * 6);
    }
    rainGeo.attributes.position.needsUpdate = true;

    // friends, their lanterns, tags and watchers
    for (const v of friendViews.values()) {
      const f = s.friends.find((x) => x.id === v.f.id) || v.f;
      // what his lantern says for a throw now, from where he stands (the engine's lanternOf): gold is always caught
      const lan = s.result || phase === 'pre' ? { state: 'covered', closing: 0 } : lanternOf(G, f, s.t, s);
      const lit = lan.state === 'open', closing = lan.state === 'closing';
      const wave = lit ? Math.sin(t * 9) * 0.12 : 0;
      // lantern up and waving when open, coming down as it closes, down by his side when covered
      const lx = f.drift * -0.42, ly = lit ? 2.05 + wave : closing ? 2.05 - 0.9 * lan.closing : 1.0;
      v.lantern.position.set(lx, ly, 0.12); v.lanternGlow.position.copy(v.lantern.position);
      v.lantern.material.color.set(lit ? GOLD_CORE : closing ? 0xff8a1e : 0x4d7cff);
      v.lanternGlow.material.map = glowTexture(lit ? GLOW.gold : closing ? GLOW.watch : GLOW.cover);
      v.lanternGlow.scale.setScalar(lit ? 2.4 * (1 + Math.sin(t * 8) * 0.08) : closing ? 1.6 * (0.85 + 0.15 * Math.sin(t * 24)) : 1.2);
      v.lanternGlow.material.opacity = lit ? 0.95 : closing ? 0.9 - 0.4 * lan.closing : 0.85;
      v.rim.material.color.set(lit ? GOLD : closing ? 0xff8a1e : v.trim); v.rim.material.opacity = lit || closing ? 0.8 : 0.45;
      // the arm, shoulder to lantern
      tmp.set(0, 1.42, 0.05); tmp2.copy(v.lantern.position).sub(tmp);
      v.arm.position.copy(tmp); v.arm.quaternion.setFromUnitVectors(unitY, tmp2.clone().normalize()); v.arm.scale.set(1, tmp2.length(), 1);
      // tag: his number in his lantern's colour, always (pointing at him shows as the white ring, never hides it)
      const aimed = ui.aimFriend === f.id && phase === 'live';
      const num = friendNumber(s.friends, f.id);
      setMap(v.tag.material, lit ? tagTexture(String(num || ''), 'lit') : closing ? tagTexture(`${num || ''} !`, 'closing') : tagTexture(`${num || ''} ✕`, 'cover'));
      at(f.x, f.rise + 2.85 * FRIEND_SCALE, f.z + 0.5, v.tag.position);
      const dist = v.tag.position.distanceTo(head);
      sizeTag(v.tag, dist);
      v.aimRing.visible = aimed;
      if (aimed) { at(f.x, f.rise + 1.2 * FRIEND_SCALE, f.z + 0.5, v.aimRing.position); v.aimRing.scale.setScalar(0.06 * dist); v.aimRing.lookAt(head); }
      // his watcher: tight on him, drifting off when the lantern lights, coming back as it closes
      const sep = separation(G, f, s.t) * (1 - 0.7 * lan.closing) + R.friends.watcher.tight * 0.7 * lan.closing;
      at(f.x + f.drift * sep, f.rise + 1.7 * FRIEND_SCALE + Math.sin(t * 3 + f.x) * 0.12, f.z + 0.2, v.watcher.position);
      v.watcher.lookAt(head);
    }

    // the wingman: a protector before the snap; breaking out (a friend on his roof) after it, when he runs
    const rbP = rbAt(s), runner = rbP && phase !== 'pre';
    if (rbView) {
      rbView.group.visible = !!runner;
      if (runner) {
        at(rbP.x, 0, rbP.z, rbView.group.position);
        const lan = s.result ? { state: 'covered' } : lanternOf(G, rbP.f, s.t, s);
        const lit = lan.state === 'open', closing = lan.state === 'closing';
        rbView.lantern.visible = true;
        rbView.lantern.material.map = glowTexture(lit ? GLOW.gold : closing ? GLOW.watch : GLOW.cover);
        rbView.lantern.scale.setScalar(lit ? 1.4 : closing ? 1.0 : 0.8);
        const aimed = ui.aimFriend === RB_ID;
        const num = friendNumber(s.friends, RB_ID);
        setMap(rbView.tag.material, lit ? tagTexture(`${num} Wingman`, 'lit') : closing ? tagTexture(`${num} Wingman !`, 'closing') : tagTexture(`${num} Wingman ✕`, 'cover'));
        sizeTag(rbView.tag, rbView.tag.getWorldPosition(tmp2).distanceTo(head), 0.03);
        rbView.group.lookAt(head.x, 0, head.z);
        rbView.aimRing.visible = aimed;
        if (aimed) { at(rbP.x, 1.1, rbP.z, rbView.aimRing.position); rbView.aimRing.lookAt(head); rbView.aimRing.scale.setScalar(0.7); }
      } else rbView.aimRing.visible = false;
    }

    // his protectors (see-through), and the wingman beside them before he breaks out
    const allies = [...s.round.protectors, s.round.rb];
    allies.forEach((p, i) => {
      const g = protectorViews[i]; if (!g) return;
      g.visible = !(p.rb && runner);
      const pa = s.protectorAt(p); // pushed back toward him as the pocket collapses
      at(pa.x, 0.45, pa.z, g.position);
    });

    // drones
    for (const d of s.drones) {
      let v = droneViews.get(d.id);
      if (!v) { v = makeDrone(); droneViews.set(d.id, v); }
      v.group.visible = v.trail.visible = !d.gone;
      if (d.gone) continue;
      const creep = creepOf(run, d, ui.preT);
      const strain = d.phase === 'held' && s.t >= d.freeT - R.protection.strain;
      const shake = d.phase === 'held' ? Math.sin(t * 31 + d.x * 7) * (strain ? 0.08 : 0.03) : 0;
      const y = d.h - creep * 0.35 + Math.sin(t * 6 + d.x) * 0.05;
      at(d.x + shake, y, d.z - creep * 1.2, v.group.position);
      v.group.lookAt(head);
      const locked = d.committed && !d.passed;
      v.eye.material.color.set(locked ? 0xffd1dc : 0xd8fbff);
      v.eyeGlow.material.map = glowTexture(locked ? GLOW.lock : GLOW.hunt);
      v.eyeGlow.scale.setScalar(locked ? 0.7 : 0.45);
      // the ring reads at a distance but never fills his view when the drone is close
      const distToHead = v.group.position.distanceTo(head), ringR = Math.min(1.0, 0.2 * distToHead);
      v.ring.scale.setScalar(ringR); v.thick.scale.setScalar(ringR);
      // rings: the wingman's pick before the snap; hunting (cyan) or locked on (red, thick) once free
      const pre = phase === 'pre', picked = pre && run.rb === d.id, aimed = pre && ui.aimThreat === d.id;
      const hunting = d.phase === 'free' && !d.passed;
      v.ring.visible = picked || aimed || (hunting && !locked);
      v.ring.material.color.set(picked ? ALLY_LINE : aimed ? 0xffffff : HUNT);
      v.ring.material.opacity = picked || aimed ? 0.9 : 0.55;
      v.thick.visible = hunting && locked;
      v.label.visible = picked;
      if (picked) { setMap(v.label.material, tagTexture('Wingman', 'ally')); sizeTag(v.label, distToHead, 0.03); }
      // light trail
      v.pts.push([v.group.position.x, v.group.position.y, v.group.position.z]); if (v.pts.length > 14) v.pts.shift();
      const pos = v.trail.geometry.attributes.position, col = v.trail.geometry.attributes.color, c = locked ? [1, 0.23, 0.42] : [0.25, 0.88, 1];
      for (let i = 0; i < 14; i++) {
        const p = v.pts[Math.max(0, v.pts.length - 14 + i)] || v.pts[0];
        pos.setXYZ(i, p[0], p[1], p[2]);
        const a = (i / 13) * 0.5 * (v.pts.length > 1 ? 1 : 0);
        col.setXYZ(i, c[0] * a, c[1] * a, c[2] * a);
      }
      pos.needsUpdate = col.needsUpdate = true;
    }

    // beams: each protector's beam on the drone he holds, flickering red as it is about to break
    let nb = 0;
    for (const d of s.drones) {
      if (d.gone || !d.blocker || (d.phase !== 'engage' && d.phase !== 'held') || nb >= beams.length) continue;
      const p = s.blockerAt(d.blocker), b = beams[nb++];
      at(p.x, 0.6, p.z, tmp); at(d.x, d.h, d.z, tmp2);
      const breaking = d.phase === 'held' && s.t >= d.freeT - R.protection.strain;
      const flick = breaking ? (Math.sin(t * 45) > 0 ? 1 : 0.25) : 0.75 + 0.25 * Math.sin(t * 9 + d.x);
      const dir = tmp2.clone().sub(tmp), len = dir.length();
      for (const [m, r, o] of [[b.core, 0.014, 0.9], [b.outer, 0.055, 0.22]]) {
        m.visible = true; m.position.copy(tmp); m.quaternion.setFromUnitVectors(unitY, dir.clone().normalize()); m.scale.set(r, len, r);
        m.material.color.set(breaking ? LOCK : HUNT); m.material.opacity = o * flick;
      }
    }
    for (let i = nb; i < beams.length; i++) beams[i].core.visible = beams[i].outer.visible = false;

    // the roof marks for a locked-on drone: its straight line (step off it), or an edge's depth (step up past it)
    let nd = 0;
    if (phase === 'live') for (const d of live(s)) {
      if (!d.committed) continue;
      if (d.edge) {
        for (let k = 0; k < 6 && nd < DASHES; k++) {
          at(s.x - 1.5 + k * 0.6, 0.02, d.z0, tmp);
          m4.compose(tmp, q.identity(), sc.set(0.4, 1, 0.12)); dashes.setMatrixAt(nd++, m4);
        }
      } else {
        const ang = Math.atan2(d.dx, d.dz);
        q.setFromAxisAngle(unitY, -ang + Math.PI);
        for (let k = 0; k <= 16 && nd < DASHES; k++) {
          at(d.x + d.dx * k * 0.6, 0.02, d.z + d.dz * k * 0.6, tmp);
          if (Math.abs(tmp.x) > hw || -tmp.z < back || -tmp.z > -back) continue;
          m4.compose(tmp, q, sc.set(0.05, 1, 0.34)); dashes.setMatrixAt(nd++, m4);
        }
      }
    }
    dashes.count = nd; dashes.instanceMatrix.needsUpdate = true;
    dashes.material.opacity = 0.85 * (0.55 + 0.45 * Math.sin(t * 18));

    // the package: in his throwing hand while he holds it, then flying to the friend with his trail colour
    const holding = phase === 'live' && s.holding;
    if (ui.holdHand && held.parent !== ui.holdHand) { ui.holdHand.add(held); held.position.set(0, 0.06, -0.06); }
    // still in his hand through the throwing motion
    held.visible = phase === 'live' && (holding || (s.toss && s.t < s.toss.release)) && !!ui.holdHand;
    const T = s.toss;
    flying.visible = false; snatcher.visible = false;
    if (T && s.t >= T.release && phase !== 'pre') {
      const f = s.friends.find((x) => x.id === T.target);
      if (f) {
        const u = Math.min(1, (s.t - T.release) / (T.arrive - T.release));
        const from = ui.handPos || at(s.x + (G.hand === 'left' ? -0.3 : 0.3), R.courier.eye - 0.5, s.z + 0.6, tmp2.clone());
        const fx = f.id === RB_ID && rbP ? rbP.x : f.x, fz = (f.id === RB_ID && rbP ? rbP.z : f.z) + 0.5, fy = (f.rise || 0) + 1.9;
        at(fx, fy, fz, tmp);
        flying.position.lerpVectors(from, tmp, u); flying.position.y += Math.sin(u * Math.PI) * 2.2;
        flying.visible = u < 1; flying.rotation.set(t * 7, t * 5, 0);
        pkgPts.push(flying.position.toArray()); if (pkgPts.length > 20) pkgPts.shift();
        if (T.kind === 'snatch' && u > 0.7) { snatcher.visible = true; snatcher.position.copy(flying.position); snatcher.position.y += 0.35; snatcher.lookAt(head); }
      }
    } else pkgPts = [];
    {
      const pos = pkgTrail.geometry.attributes.position, col = pkgTrail.geometry.attributes.color;
      for (let i = 0; i < 20; i++) {
        const p = pkgPts[Math.max(0, pkgPts.length - 20 + i)] || pkgPts[0] || [0, -100, 0];
        pos.setXYZ(i, p[0], p[1], p[2]);
        const a = (i / 19) * 0.85 * (pkgPts.length > 1 ? 1 : 0);
        col.setXYZ(i, look.trail.r * a, look.trail.g * a, look.trail.b * a);
      }
      pos.needsUpdate = col.needsUpdate = true;
    }

    // lasers: only while there is something to point at
    for (const l of lasers) l.visible = ui.presenting && (ui.board || (phase === 'live' ? holding : phase === 'pre' && ui.started));

    // drones he can't see: a glow building at that edge of his view (and their buzz in that ear, from the caller)
    let left = 0, right = 0, flickL = 1, flickR = 1;
    const unseen = [];
    if (phase === 'live') for (const d of live(s)) {
      const e = earOf({ x: head.x, z: -head.z, yaw: headYaw }, d);
      if (e.off < (55 * Math.PI) / 180) continue;
      const near = Math.max(0, 1 - Math.hypot(d.x - s.x, d.z - s.z) / 6);
      const fl = d.committed ? (Math.sin(t * 40) > 0 ? 1 : 0.35) : 0.55;
      if (e.side > 0) { right = Math.max(right, near); flickR = fl; } else { left = Math.max(left, near); flickL = fl; }
      unseen.push({ side: e.side, near });
    }
    const nearMiss = ui.nearMiss;
    edgeL.material.color.set(nearMiss && nearMiss.side < 0 ? 0xffffff : LOCK);
    edgeR.material.color.set(nearMiss && nearMiss.side > 0 ? 0xffffff : LOCK);
    edgeL.material.opacity = Math.max(0.5 * left * flickL, nearMiss && nearMiss.side < 0 ? nearMiss.a : 0);
    edgeR.material.opacity = Math.max(0.5 * right * flickR, nearMiss && nearMiss.side > 0 ? nearMiss.a : 0);

    flash.material.color.set(ui.flash.color); flash.material.opacity = ui.flash.opacity;
    flash.visible = ui.flash.opacity > 0.001;

    // panels turn to face him
    for (const p of [scorePanel, callPanel, boardPanel]) { p.mesh.lookAt(head.x, p.mesh.position.y, head.z); }
    return unseen;
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }

  return { scene, rig, camera, newRound, update, attachHands, setLook, friendTargets, threatTargets, resize, panels: { score: scorePanel, call: callPanel, board: boardPanel }, lasers, setButtons, buttonAt };
}
