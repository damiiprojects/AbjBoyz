// Abj Boyz map — real 3D now (Three.js), not a hand-rolled 2D canvas
// isometric projection. Everything placed here uses plain world meters:
// X = east/west, Z = north/south (the ground plane), Y = up. The camera's
// own fixed orientation (45° yaw, ~26.565° elevation) does the "isometric"
// skewing for us — nothing here needs to fake it with 2D math anymore.
import * as THREE from './vendor/three.module.js';

const PX_PER_METER = 2.4; // world meters -> screen pixels at zoom/scale 1
const ISO_ELEVATION = Math.atan(0.5); // same 2:1 dimetric angle as the old 2D version

const ROOF_COLORS = [0x5B8FD4, 0xD4574F, 0xE8C14B, 0xC9A876, 0x8FA695, 0xA567C6];
function colorForId(id) { return ROOF_COLORS[id % ROOF_COLORS.length]; }

// ---- Real Abuja map image, laid flat as a textured ground plane ----
// Baked into the repo as a local asset (docs/assets/abuja-map.jpg) — no
// external dependency, nothing that can go down or rate-limit us.
const MAP_CENTER_LAT = 9.0579;
const MAP_CENTER_LNG = 7.4951;
const MAP_ZOOM = 17;
const MAP_TILE_PX = 700;
const MAP_GRID = 3;
const MAP_IMAGE_SIZE = MAP_TILE_PX * MAP_GRID;

const metersPerPixel = (156543.03392 * Math.cos((MAP_CENTER_LAT * Math.PI) / 180)) / Math.pow(2, MAP_ZOOM);
const mapWorldSizeMeters = MAP_IMAGE_SIZE * metersPerPixel;

// Ground-plane pixel <-> world-meters conversion. The ground plane is a
// PlaneGeometry rotated -90° about X with the map jpg as its texture.
// Three.js textures sample with flipY=true by default, so a plane's local
// +Y edge (which the rotateX sends to world -Z) shows the TOP of the image
// (image row 0), and local -Y (-> world +Z) shows the BOTTOM of the image.
// In other words: increasing image row (going down the jpg) means
// INCREASING world Z — the opposite of the naive "image row = north-up"
// assumption. Always use this helper when porting a landmark's pixel
// position off the baked map texture — don't hand-roll the sign.
function pixelToWorld(px, py) {
  const half = MAP_IMAGE_SIZE / 2;
  return { x: (px - half) * metersPerPixel, z: (py - half) * metersPerPixel };
}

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
// Classic 45°-yaw, 26.565°-elevation "2:1" camera direction.
const camDir = new THREE.Vector3(
  Math.cos(ISO_ELEVATION) * Math.cos(Math.PI / 4),
  Math.sin(ISO_ELEVATION),
  Math.cos(ISO_ELEVATION) * Math.sin(Math.PI / 4)
).normalize();
const CAMERA_DISTANCE = 1000;

const view = { targetX: 0, targetZ: 0, scale: 1 };

function updateCamera() {
  const w = container.clientWidth, h = container.clientHeight;
  const halfW = (w / (2 * PX_PER_METER)) / view.scale;
  const halfH = (h / (2 * PX_PER_METER)) / view.scale;
  camera.left = -halfW;
  camera.right = halfW;
  camera.top = halfH;
  camera.bottom = -halfH;
  camera.position.set(
    view.targetX + camDir.x * CAMERA_DISTANCE,
    camDir.y * CAMERA_DISTANCE,
    view.targetZ + camDir.z * CAMERA_DISTANCE
  );
  camera.lookAt(view.targetX, 0, view.targetZ);
  camera.updateProjectionMatrix();
}

// ---- Lighting (this is what a flat 2D canvas gradient can never give us —
// real shading/highlights on domes, cylinders and every real surface) ----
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

// ---- Ground: the baked Abuja map image, flat on the XZ plane ----
const textureLoader = new THREE.TextureLoader();
let mapImageLoaded = false;
let groundMesh = null;
textureLoader.load('assets/abuja-map.jpg', (tex) => {
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(mapWorldSizeMeters, mapWorldSizeMeters);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
  groundMesh = new THREE.Mesh(geo, mat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);
  mapImageLoaded = true;
  requestRender();
}, undefined, () => console.error('Abuja map image failed to load'));

// Fallback ground grid shown until the map texture loads.
const gridFallback = new THREE.GridHelper(2800, 140, 0x4a9a2a, 0x6bbf3d);
scene.add(gridFallback);
textureLoader.manager.onLoad = () => {};

// ---- Player marker (always world-fixed at 0,0 — camera pans around it,
// same UX as the old 2D version) ----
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

// ---- Landmarks (built once into a group; filled in per-landmark below) ----
const landmarksGroup = new THREE.Group();
scene.add(landmarksGroup);

// Small canvas-texture helpers — cheap, and because they still sit on real
// geometry under real lighting they read as part of the material, not a
// painted-on flat decal the way the old 2D version's details did.
function makeStripeTexture(stripes, colorA, colorB) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const cctx = c.getContext('2d');
  const stepW = c.width / stripes;
  for (let i = 0; i < stripes; i++) {
    cctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    cctx.fillRect(i * stepW, 0, stepW, c.height);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function makeCheckerTexture(cols, rows, colorA, colorB) {
  const cell = 32;
  const c = document.createElement('canvas');
  c.width = cols * cell; c.height = rows * cell;
  const cctx = c.getContext('2d');
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      cctx.fillStyle = (r + col) % 2 === 0 ? colorA : colorB;
      cctx.fillRect(col * cell, r * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function stdMat(color, opts) {
  return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.85, metalness: 0 }, opts || {}));
}

// A rectangular footprint with real zig-zag pleats extruded up — genuine
// 3D folds (the real mosque facade's accordion look) that actually
// self-shadow under the sun light, not a painted stripe pattern.
function buildFlutedHall(w, d, height, teethPerSide, foldDepth, color) {
  const shape = new THREE.Shape();
  const hw = w / 2, hd = d / 2;
  const addZigzagEdge = (x0, y0, x1, y1) => {
    const n = teethPerSide;
    const dx = (x1 - x0) / n, dy = (y1 - y0) / n;
    const nx = -(y1 - y0), ny = (x1 - x0);
    const len = Math.hypot(nx, ny) || 1;
    const ux = nx / len, uy = ny / len;
    for (let i = 0; i < n; i++) {
      const midx = x0 + dx * (i + 0.5), midy = y0 + dy * (i + 0.5);
      shape.lineTo(x0 + dx * i, y0 + dy * i);
      shape.lineTo(midx + ux * foldDepth, midy + uy * foldDepth);
    }
    shape.lineTo(x1, y1);
  };
  shape.moveTo(-hw, -hd);
  addZigzagEdge(-hw, -hd, hw, -hd);
  addZigzagEdge(hw, -hd, hw, hd);
  addZigzagEdge(hw, hd, -hw, hd);
  addZigzagEdge(-hw, hd, -hw, -hd);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, stdMat(color, { flatShading: true }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// One slender minaret: tapered shaft, decorative accent band, a bulb drum
// near the top, a pointed spike finial — all real geometry.
function buildMinaret(totalHeight, shaftColor, accentColor) {
  const g = new THREE.Group();
  const shaftH = totalHeight * 0.8;
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.7, shaftH, 12),
    stdMat(shaftColor)
  );
  shaft.position.y = shaftH / 2;
  shaft.castShadow = true;
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(3.1, 3.1, 1.6, 12),
    stdMat(accentColor, { metalness: 0.3, roughness: 0.4 })
  );
  band.position.y = shaftH * 0.55;
  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(3.3, 2.9, 3, 12),
    stdMat(shaftColor)
  );
  drum.position.y = shaftH + 1.5;
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(3.3, totalHeight - shaftH - 3, 12),
    stdMat(accentColor, { metalness: 0.3, roughness: 0.4 })
  );
  cone.position.y = shaftH + 3 + (totalHeight - shaftH - 3) / 2;
  cone.castShadow = true;
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(1, 10, 8),
    stdMat(0xFFD966, { metalness: 0.3, roughness: 0.3 })
  );
  ball.position.y = totalHeight + 1.2;
  g.add(shaft, band, drum, cone, ball);
  return g;
}

// Abuja National Mosque — the real distinguishing features as actual 3D
// geometry: a gold ribbed dome (real sphere, real metallic material —
// this is the thing a flat 2D canvas ellipse could never do), a drum,
// 4 corner accent domes, a finial, 4 tall minarets, pleated hall walls,
// and a tiled courtyard.
function buildMosque() {
  const g = new THREE.Group();

  // Courtyard
  const plazaTex = makeCheckerTexture(11, 7, '#E8A94F', '#F7DFAE');
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), stdMat(0xffffff, { map: plazaTex, roughness: 0.9 }));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(0, 0.05, 0);
  plaza.receiveShadow = true;
  g.add(plaza);

  // Hall — sized to the ACTUAL building footprint measured off the map
  // image itself (pixel-sampled: an ~84m x 84m square, not a guessed size).
  const hallH = 22;
  const hall = buildFlutedHall(84, 84, hallH, 16, 1.2, 0xE8D4A0);
  g.add(hall);
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(88, 1, 88), stdMat(0xD8C48A));
  roofCap.position.y = hallH + 0.5;
  roofCap.castShadow = true;
  roofCap.receiveShadow = true;
  g.add(roofCap);

  // Drum + dome
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(24, 25.5, 3.2, 24), stdMat(0x3A3226));
  drum.position.y = hallH + 2.6;
  drum.castShadow = true;
  g.add(drum);

  const domeTex = makeStripeTexture(16, '#E8B23A', '#FFD966');
  const domeR = 23;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(domeR, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: domeTex, metalness: 0.3, roughness: 0.35 })
  );
  dome.scale.y = 0.78;
  dome.position.y = hallH + 4.2;
  dome.castShadow = true;
  g.add(dome);

  const domeApexY = hallH + 4.2 + domeR * 0.78;
  const finialRod = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 5.5, 6), stdMat(0x8A7020));
  finialRod.position.y = domeApexY + 2.75;
  const finialBall = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), stdMat(0xFFD966, { metalness: 0.3, roughness: 0.3 }));
  finialBall.position.y = domeApexY + 5.5;
  g.add(finialRod, finialBall);

  // 4 small gold corner accent domes, right at the hall's real corners.
  for (const [dx, dz] of [[-38, -38], [38, -38], [38, 38], [-38, 38]]) {
    const cd = new THREE.Mesh(
      new THREE.SphereGeometry(4.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      stdMat(0xE8B23A, { metalness: 0.3, roughness: 0.4 })
    );
    cd.scale.y = 0.75;
    cd.position.set(dx, hallH + 0.5, dz);
    cd.castShadow = true;
    g.add(cd);
  }

  // 4 very tall, slender minarets at the hall's real corners — minaret
  // height isn't constrained by the footprint (they tower well above it
  // in the real building too), so they stay tall relative to the hall.
  for (const [dx, dz] of [[-40, -40], [40, -40], [40, 40], [-40, 40]]) {
    const m = buildMinaret(98, 0xFBF3E2, 0xFFD23F);
    m.position.set(dx, 0, dz);
    g.add(m);
  }

  return g;
}

// Pixel-measured center of the mosque's real footprint blob in
// abuja-map.jpg (connected-component centroid): (555.8, 836.9).
landmarksGroup.add((() => {
  const m = buildMosque();
  const { x, z } = pixelToWorld(555.8, 836.9);
  m.position.set(x, 0, z);
  return m;
})());

// ---- Render loop (on-demand, same pattern as the old 2D version) ----
let renderQueued = false;
function render() {
  if (groundMesh) gridFallback.visible = false;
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

function resize() {
  const w = container.clientWidth, h = container.clientHeight;
  renderer.setSize(w, h);
  requestRender();
}
window.addEventListener('resize', resize);

// ---- Pan + zoom (pointer events unify mouse and touch) — identical feel
// to the old version: drag pans the world, pinch/wheel zooms ----
let dragging = false, lastX = 0, lastY = 0;
const pointers = new Map();
let pinchStartDist = null, pinchStartScale = 1;
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

function panByScreenPixels(dxPx, dyPx) {
  // Convert a screen-pixel drag into a world-space move along the camera's
  // own right/up vectors projected onto the ground plane, so dragging
  // feels the same regardless of the camera's fixed tilt/yaw.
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
