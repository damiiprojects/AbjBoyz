// Abj Boyz map — real 3D (Three.js). Everything placed here uses plain
// world meters: X = east/west, Z = north/south (the ground plane), Y = up.
// The camera's own fixed orientation (45° yaw, ~26.565° elevation) does the
// "isometric" skewing for us.
//
// Per Dami's call on 2026-12-17: no more recreating real-world Abuja
// (no map image, no traced roads). The world is a flat green plain —
// everything from here on gets built fresh with the BLOCKS kit.
import * as THREE from './vendor/three.module.js';

const PX_PER_METER = 2.4; // world meters -> screen pixels at zoom/scale 1
const ISO_ELEVATION = Math.atan(0.5); // 2:1 dimetric angle

// ---- Renderer / scene / camera ----
const container = document.getElementById('scene-container');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x7ED321);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 4000);
const camDir = new THREE.Vector3(
  Math.cos(ISO_ELEVATION) * Math.cos(Math.PI / 4),
  Math.sin(ISO_ELEVATION),
  Math.cos(ISO_ELEVATION) * Math.sin(Math.PI / 4)
).normalize();
const CAMERA_DISTANCE = 1000;

const view = { targetX: 0, targetZ: 0, scale: 1 };
let topDownDebug = false; // debug-only: true bird's-eye view, for review screenshots

function updateCamera() {
  const w = container.clientWidth, h = container.clientHeight;
  const halfW = (w / (2 * PX_PER_METER)) / view.scale;
  const halfH = (h / (2 * PX_PER_METER)) / view.scale;
  camera.left = -halfW;
  camera.right = halfW;
  camera.top = halfH;
  camera.bottom = -halfH;
  if (topDownDebug) {
    camera.up.set(0, 0, -1);
    camera.position.set(view.targetX, CAMERA_DISTANCE, view.targetZ);
  } else {
    camera.up.set(0, 1, 0);
    camera.position.set(
      view.targetX + camDir.x * CAMERA_DISTANCE,
      camDir.y * CAMERA_DISTANCE,
      view.targetZ + camDir.z * CAMERA_DISTANCE
    );
  }
  camera.lookAt(view.targetX, 0, view.targetZ);
  camera.updateProjectionMatrix();
}

// ---- Lighting ----
scene.add(new THREE.AmbientLight(0xffffff, 0.8));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.1);
sun.position.set(-300, 420, 220);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -1400;
sun.shadow.camera.right = 1400;
sun.shadow.camera.top = 1400;
sun.shadow.camera.bottom = -1400;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 2000;
sun.shadow.bias = -0.0005;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xbfe3ff, 0x6b8f3a, 0.35));

// ---- Ground: a flat green plain. No texture, no baked map. ----
const groundMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(4000, 4000),
  new THREE.MeshStandardMaterial({ color: 0x6fbf3d, roughness: 0.95 })
);
groundMesh.rotation.x = -Math.PI / 2;
groundMesh.receiveShadow = true;
scene.add(groundMesh);

// ---- Player marker (always world-fixed at 0,0 — camera pans around it) ----
const playerGroup = new THREE.Group();
const playerRing = new THREE.Mesh(
  new THREE.RingGeometry(5.5, 8, 24),
  new THREE.MeshBasicMaterial({ color: 0x4FC3F7, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
);
playerRing.rotation.x = -Math.PI / 2;
playerRing.position.y = 0.15;
const playerDot = new THREE.Mesh(
  new THREE.SphereGeometry(3.2, 16, 12),
  new THREE.MeshStandardMaterial({ color: 0x2196F3, emissive: 0x0b3a5c, emissiveIntensity: 0.3 })
);
playerDot.position.y = 3.2;
playerDot.castShadow = true;
playerGroup.add(playerRing, playerDot);
scene.add(playerGroup);

// ---- Remote players: small marker meshes + HTML labels projected to screen ----
const remoteMarkers = new Map(); // id -> { group, labelEl }
const labelLayer = document.createElement('div');
labelLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;overflow:hidden;';
container.appendChild(labelLayer);

function makeRemoteMarker() {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(4, 6, 20),
    new THREE.MeshBasicMaterial({ color: 0xD4AF52, transparent: true, opacity: 0.3, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.12;
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xD4AF52 })
  );
  dot.position.y = 2.2;
  group.add(ring, dot);
  return group;
}

function syncRemotePlayers() {
  const live = window.abjRemotePlayers || {};
  const liveIds = new Set(Object.keys(live));
  for (const id of [...remoteMarkers.keys()]) {
    if (!liveIds.has(id)) {
      const m = remoteMarkers.get(id);
      scene.remove(m.group);
      m.labelEl.remove();
      remoteMarkers.delete(id);
    }
  }
  for (const id of liveIds) {
    const meta = live[id];
    let m = remoteMarkers.get(id);
    if (!m) {
      const group = makeRemoteMarker();
      scene.add(group);
      const labelEl = document.createElement('div');
      labelEl.style.cssText = 'position:absolute;transform:translate(-50%,-140%);color:#F3EAD3;font:10px system-ui,sans-serif;text-shadow:0 1px 2px rgba(0,0,0,0.6);white-space:nowrap;';
      labelLayer.appendChild(labelEl);
      m = { group, labelEl };
      remoteMarkers.set(id, m);
    }
    m.group.position.set(meta.dx || 0, 0, meta.dy || 0);
    m.labelEl.textContent = meta.label || '';
  }
}

function updateRemoteLabels() {
  const w = container.clientWidth, h = container.clientHeight;
  const v = new THREE.Vector3();
  for (const m of remoteMarkers.values()) {
    v.copy(m.group.position);
    v.y = 2.2;
    v.project(camera);
    const x = (v.x * 0.5 + 0.5) * w;
    const y = (-v.y * 0.5 + 0.5) * h;
    m.labelEl.style.left = `${x}px`;
    m.labelEl.style.top = `${y}px`;
    m.labelEl.style.display = v.z > 1 ? 'none' : 'block';
  }
}

// ---- Landmarks (empty for now — nothing built on the plain yet) ----
const landmarksGroup = new THREE.Group();
scene.add(landmarksGroup);

// ---- Road building block, step 1: a single straight road ----
// Same approach as the shapes: one simple test piece near spawn, built only
// from cuboids, before we chain/curve/combine anything.
const ROAD_GROUP = new THREE.Group();
scene.add(ROAD_GROUP);

// One asphalt color for every road piece, straight or curved — always use
// this, never a one-off shade per piece.
const ROAD_ASPHALT = 0x55585d;
const ROAD_LINE = 0xf0f0ec;

function mesh(geo, color, opts) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: (opts && opts.roughness) ?? 0.8,
    side: (opts && opts.doubleSide) ? THREE.DoubleSide : THREE.FrontSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = (opts && opts.cast) ?? true;
  m.receiveShadow = false;
  return m;
}

function buildStraightRoad(length, width) {
  const group = new THREE.Group();

  // Asphalt slab.
  const asphalt = mesh(new THREE.BoxGeometry(length, 0.6, width), ROAD_ASPHALT);
  asphalt.position.y = 0.3;
  group.add(asphalt);

  // Dashed white center line.
  const dashLen = 3, dashGap = 3;
  for (let x = -length / 2 + dashLen / 2; x < length / 2; x += dashLen + dashGap) {
    const dash = mesh(new THREE.BoxGeometry(dashLen, 0.1, 0.3), ROAD_LINE, { cast: false });
    dash.position.set(x, 0.65, 0);
    group.add(dash);
  }

  // Solid edge lines.
  [width / 2 - 0.3, -(width / 2 - 0.3)].forEach((z) => {
    const edge = mesh(new THREE.BoxGeometry(length, 0.1, 0.3), ROAD_LINE, { cast: false });
    edge.position.set(0, 0.65, z);
    group.add(edge);
  });

  return group;
}

const testRoad = buildStraightRoad(120, 10);
testRoad.position.set(0, 0, -60);
ROAD_GROUP.add(testRoad);

// ---- Road building block, step 2: curved roads (left + right) ----
// A curved road is a bent box — a ring-sector (annulus segment) lofted
// between an inner and outer arc — not chained straight boxes meeting at
// angles (that gives sharp "V" kinks at every joint). Built by hand, no
// ExtrudeGeometry.
function curvedSlabGeometry(innerRadius, outerRadius, startAngle, endAngle, height, segments) {
  const positions = [], normals = [], indices = [];
  const halfH = height / 2;
  const n = Math.max(1, segments);
  const outerTop = [], outerBot = [], innerTop = [], innerBot = [];
  for (let i = 0; i <= n; i++) {
    const t = startAngle + (endAngle - startAngle) * (i / n);
    const c = Math.cos(t), s = Math.sin(t);
    outerTop.push([outerRadius * c, halfH, outerRadius * s]);
    outerBot.push([outerRadius * c, -halfH, outerRadius * s]);
    innerTop.push([innerRadius * c, halfH, innerRadius * s]);
    innerBot.push([innerRadius * c, -halfH, innerRadius * s]);
  }
  function quad(p0, p1, p2, p3, nrm) {
    const base = positions.length / 3;
    [p0, p1, p2, p3].forEach((p) => { positions.push(p[0], p[1], p[2]); normals.push(nrm[0], nrm[1], nrm[2]); });
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  for (let i = 0; i < n; i++) {
    quad(innerTop[i], outerTop[i], outerTop[i + 1], innerTop[i + 1], [0, 1, 0]);
    quad(innerBot[i + 1], outerBot[i + 1], outerBot[i], innerBot[i], [0, -1, 0]);
    const midT = startAngle + (endAngle - startAngle) * ((i + 0.5) / n);
    quad(outerBot[i], outerTop[i], outerTop[i + 1], outerBot[i + 1], [Math.cos(midT), 0, Math.sin(midT)]);
    quad(innerBot[i + 1], innerTop[i + 1], innerTop[i], innerBot[i], [-Math.cos(midT), 0, -Math.sin(midT)]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

// Builds a quarter-circle curved road of the given width and turn radius.
// direction: 1 curves to the right as you travel along +x, -1 curves left.
function buildCurvedRoad(radius, width, direction) {
  const group = new THREE.Group();
  const halfW = width / 2;
  const startAngle = direction > 0 ? Math.PI / 2 : Math.PI / 2;
  const sweep = Math.PI / 2; // quarter circle
  const a0 = Math.PI / 2;
  const a1 = direction > 0 ? a0 - sweep : a0 + sweep;
  const lo = Math.min(a0, a1), hi = Math.max(a0, a1);

  // doubleSide: the bent annulus-sector geometry's winding isn't consistently
  // front-facing to the camera across its whole sweep, so without this,
  // backface culling drops random facets and the green ground shows through
  // in patches (which is what was making the curves look darker/blotchy
  // than the straight road, even though the color value was identical).
  const asphalt = mesh(curvedSlabGeometry(radius - halfW, radius + halfW, lo, hi, 0.6, 32), ROAD_ASPHALT, { cast: false, doubleSide: true });
  asphalt.position.y = 0.3;
  group.add(asphalt);

  // Dashed center line along the arc.
  const dashLen = 3, dashGap = 3;
  const dashAngle = dashLen / radius, gapAngle = dashGap / radius;
  for (let a = lo; a < hi - 1e-6; a += dashAngle + gapAngle) {
    const a2 = Math.min(a + dashAngle, hi);
    const dash = mesh(curvedSlabGeometry(radius - 0.15, radius + 0.15, a, a2, 0.1, 4), ROAD_LINE, { cast: false, doubleSide: true });
    dash.position.y = 0.65;
    group.add(dash);
  }

  // Solid edge lines on both sides of the arc.
  [radius - halfW + 0.3, radius + halfW - 0.3].forEach((r) => {
    const edge = mesh(curvedSlabGeometry(r - 0.15, r + 0.15, lo, hi, 0.1, 32), ROAD_LINE, { cast: false, doubleSide: true });
    edge.position.y = 0.65;
    group.add(edge);
  });

  return group;
}

// One curving right, one curving left — placed side by side near spawn.
const curveRight = buildCurvedRoad(40, 10, 1);
curveRight.position.set(60, 0, -60);
ROAD_GROUP.add(curveRight);

const curveLeft = buildCurvedRoad(40, 10, -1);
curveLeft.position.set(-60, 0, -60);
ROAD_GROUP.add(curveLeft);

// ---- Render loop (on-demand) ----
let renderQueued = false;
function render() {
  updateCamera();
  syncRemotePlayers();
  renderer.render(scene, camera);
  updateRemoteLabels();
}
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { render(); renderQueued = false; });
}
window.abjRequestRender = requestRender;
window.abjSetView = (x, z, scale) => { view.targetX = x; view.targetZ = z; if (scale) view.scale = scale; requestRender(); };
window.abjSetTopDown = (on) => { topDownDebug = !!on; requestRender(); };

function resize() {
  const w = container.clientWidth, h = container.clientHeight;
  renderer.setSize(w, h);
  requestRender();
}
window.addEventListener('resize', resize);

// ---- Pan + zoom (pointer events unify mouse and touch) ----
let dragging = false, lastX = 0, lastY = 0;
const pointers = new Map();
let pinchStartDist = null, pinchStartScale = 1;
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

function panByScreenPixels(dxPx, dyPx) {
  const worldPerPixel = 1 / (PX_PER_METER * view.scale);
  const right = new THREE.Vector3(Math.sin(Math.PI / 4), 0, -Math.cos(Math.PI / 4));
  const forwardGround = new THREE.Vector3(-Math.cos(Math.PI / 4), 0, -Math.sin(Math.PI / 4));
  view.targetX += (-dxPx * right.x + dyPx * forwardGround.x) * worldPerPixel;
  view.targetZ += (-dxPx * right.z + dyPx * forwardGround.z) * worldPerPixel;
}

canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  } else if (pointers.size === 2) {
    dragging = false;
    const pts = [...pointers.values()];
    pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    pinchStartScale = view.scale;
  }
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 2) {
    const pts = [...pointers.values()];
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (pinchStartDist) view.scale = Math.max(0.4, Math.min(4, pinchStartScale * (dist / pinchStartDist)));
    requestRender();
  } else if (dragging) {
    panByScreenPixels(e.clientX - lastX, e.clientY - lastY);
    lastX = e.clientX;
    lastY = e.clientY;
    requestRender();
  }
});
function endPointer(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchStartDist = null;
  if (pointers.size === 0) dragging = false;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.08 : 0.93;
  view.scale = Math.max(0.4, Math.min(4, view.scale * factor));
  requestRender();
}, { passive: false });

resize();
requestRender();
