// Abj Boyz map — real 3D (Three.js). Everything placed here uses plain
// world meters: X = east/west, Z = north/south (the ground plane), Y = up.
// The camera is attached to the player: fixed elevation (~26.565°, the
// "isometric" tilt), but the yaw orbits freely 360° around them on drag/
// swipe, and zoom is clamped so it can't pull back past ZOOM_MIN.
//
// City model: real OpenStreetMap data for Abuja's Central Area, converted
// to a textured 3D model (roads, junctions, buildings, terrain) by
// OSM2World (https://osm2world.org) — an independent, mature OSM-to-3D
// converter — rather than hand-built geometry.
import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';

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
const CAMERA_DISTANCE = 1000;

// The camera is always attached to the player: it orbits freely (360°)
// around them at a fixed elevation, and can't be zoomed out past ZOOM_MIN —
// zooming in further (up to ZOOM_MAX) is still fine.
const ZOOM_MIN = 0.85;
const ZOOM_MAX = 2.6;
// presence.js (if it ran first) leaves a per-player spawn offset here so
// multiple players don't all start on top of each other.
const spawn = window.abjSpawnPosition || { x: 0, z: 0 };
const player = { x: spawn.x, z: spawn.z };
let camYaw = Math.PI / 4; // starting angle matches the old fixed isometric look
const view = { scale: 1.2 };
let topDownDebug = false; // debug-only: true bird's-eye view, for review screenshots

function currentCamDir() {
  return new THREE.Vector3(
    Math.cos(ISO_ELEVATION) * Math.cos(camYaw),
    Math.sin(ISO_ELEVATION),
    Math.cos(ISO_ELEVATION) * Math.sin(camYaw)
  ).normalize();
}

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
    camera.position.set(player.x, CAMERA_DISTANCE, player.z);
  } else {
    camera.up.set(0, 1, 0);
    const dir = currentCamDir();
    camera.position.set(
      player.x + dir.x * CAMERA_DISTANCE,
      dir.y * CAMERA_DISTANCE,
      player.z + dir.z * CAMERA_DISTANCE
    );
  }
  camera.lookAt(player.x, 0, player.z);
  camera.updateProjectionMatrix();
}

// ---- Lighting ----
scene.add(new THREE.AmbientLight(0xffffff, 0.8));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.1);
sun.position.set(-300, 420, 220);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -2800;
sun.shadow.camera.right = 2800;
sun.shadow.camera.top = 2800;
sun.shadow.camera.bottom = -2800;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 3200;
sun.shadow.bias = -0.0005;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xbfe3ff, 0x6b8f3a, 0.35));

// ---- Ground: a flat green plain. No texture, no baked map. ----
const groundMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(7000, 7000),
  new THREE.MeshStandardMaterial({ color: 0x6fbf3d, roughness: 0.95 })
);
groundMesh.rotation.x = -Math.PI / 2;
groundMesh.position.y = -3; // below the city model's own terrain mesh, to avoid z-fighting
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
playerGroup.position.set(player.x, 0, player.z);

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

// ---- City model: real OSM data for Abuja's Central Area, converted to 3D
// by OSM2World (roads, junctions, buildings, terrain, water, vegetation —
// all generated from the actual map data, not hand-placed). ----
const CITY_GROUP = new THREE.Group();
scene.add(CITY_GROUP);

// OSM2World emits its own local coordinate frame, not centered on our
// world origin — recenter it so the model's own footprint sits around
// (0, 0), matching the ground plane and the player's spawn point.
const CITY_RECENTER = { x: -44.15, z: -56.75 };

// Everything OSM2World generates besides the road surface itself (houses,
// farmland, trees, grass, water, terrain...) is stripped out below — we
// only want the paved road network sitting on our own flat green floor.
function isRoadMaterial(mat) {
  if (!mat || !mat.name) return false;
  const n = mat.name.toUpperCase();
  return n.includes('ASPHALT') || n.includes('ROAD_MARKING') || n.includes('ROAD MARKING');
}

new GLTFLoader().load(
  'data/abuja.glb',
  (gltf) => {
    const model = gltf.scene;
    model.position.set(CITY_RECENTER.x, 0, CITY_RECENTER.z);

    const toRemove = [];
    model.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      if (mats.some(isRoadMaterial)) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      } else {
        toRemove.push(obj);
      }
    });
    toRemove.forEach((obj) => obj.parent && obj.parent.remove(obj));

    CITY_GROUP.add(model);
    requestRender();
  },
  undefined,
  (err) => console.error('Failed to load city model:', err),
);

// ---- Landmarks (empty for now — nothing built on the plain yet) ----
const landmarksGroup = new THREE.Group();
scene.add(landmarksGroup);

// ---- Render loop (continuous — movement needs a frame every tick) ----
function render() {
  updateCamera();
  syncRemotePlayers();
  renderer.render(scene, camera);
  updateRemoteLabels();
}
// Kept for presence.js, which calls this after remote players change; the
// loop below already redraws every frame, so there's nothing more to do.
function requestRender() {}
window.abjRequestRender = requestRender;
window.abjSetTopDown = (on) => { topDownDebug = !!on; };
// Debug-only (review screenshots): jump the player/camera to a spot and
// zoom level. In top-down debug mode the normal play zoom limits don't
// apply, so a reviewer can still pull back for a wide shot.
window.abjSetView = (x, z, scale) => {
  player.x = x;
  player.z = z;
  if (scale) view.scale = topDownDebug ? scale : Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, scale));
};

function resize() {
  const w = container.clientWidth, h = container.clientHeight;
  renderer.setSize(w, h);
}
window.addEventListener('resize', resize);

// ---- Camera orbit (drag/swipe) + zoom (wheel/pinch) ----
const ORBIT_SPEED = 0.006; // radians per pixel dragged
let orbiting = false, lastX = 0, lastY = 0;
const pointers = new Map();
let pinchStartDist = null, pinchStartScale = 1;
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

function clampZoom(s) {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, s));
}

canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    orbiting = true;
    lastX = e.clientX;
    lastY = e.clientY;
  } else if (pointers.size === 2) {
    orbiting = false;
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
    if (pinchStartDist) view.scale = clampZoom(pinchStartScale * (dist / pinchStartDist));
  } else if (orbiting) {
    camYaw += (e.clientX - lastX) * ORBIT_SPEED;
    lastX = e.clientX;
    lastY = e.clientY;
  }
});
function endPointer(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchStartDist = null;
  if (pointers.size === 0) orbiting = false;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.08 : 0.93;
  view.scale = clampZoom(view.scale * factor);
}, { passive: false });

// ---- Movement: WASD/arrows on desktop, an on-screen joystick on touch ----
// Both feed the same right/forward input, relative to the camera's current
// orbit angle (so "forward" always means "away from the camera").
const MOVE_SPEED = 9; // m/s, roughly a brisk walking pace

const heldKeys = new Set();
const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (!MOVE_KEYS.has(k)) return;
  heldKeys.add(k);
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  heldKeys.delete(e.key.toLowerCase());
});

const joystickState = { active: false, x: 0, y: 0 }; // x: right, y: forward, each in [-1, 1]

function buildJoystick() {
  const base = document.createElement('div');
  base.id = 'joystick-base';
  base.style.cssText = 'position:fixed;left:28px;bottom:max(28px,env(safe-area-inset-bottom));'
    + 'width:112px;height:112px;border-radius:50%;background:rgba(18,42,30,0.55);'
    + 'border:2px solid rgba(243,234,211,0.35);touch-action:none;z-index:20;';
  const knob = document.createElement('div');
  knob.id = 'joystick-knob';
  knob.style.cssText = 'position:absolute;left:50%;top:50%;width:48px;height:48px;'
    + 'margin-left:-24px;margin-top:-24px;border-radius:50%;background:rgba(212,175,82,0.85);'
    + 'box-shadow:0 2px 6px rgba(0,0,0,0.4);';
  base.appendChild(knob);
  document.body.appendChild(base);

  const RADIUS = 56 - 12;
  let activeId = null;

  function updateFromEvent(e) {
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const rawX = e.clientX - cx, rawY = e.clientY - cy;
    const dist = Math.hypot(rawX, rawY);
    const clamped = Math.min(dist, RADIUS);
    const ang = Math.atan2(rawY, rawX);
    const kx = Math.cos(ang) * clamped, ky = Math.sin(ang) * clamped;
    knob.style.transform = `translate(${kx}px, ${ky}px)`;
    joystickState.active = true;
    joystickState.x = kx / RADIUS;
    joystickState.y = -ky / RADIUS; // screen-up (negative y) is forward
  }
  function endJoystick(e) {
    if (e.pointerId !== activeId) return;
    activeId = null;
    joystickState.active = false;
    joystickState.x = 0;
    joystickState.y = 0;
    knob.style.transform = 'translate(0, 0)';
  }
  base.addEventListener('pointerdown', (e) => {
    activeId = e.pointerId;
    base.setPointerCapture(e.pointerId);
    updateFromEvent(e);
  });
  base.addEventListener('pointermove', (e) => {
    if (e.pointerId !== activeId) return;
    updateFromEvent(e);
  });
  base.addEventListener('pointerup', endJoystick);
  base.addEventListener('pointercancel', endJoystick);
}

const isTouchDevice = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
if (isTouchDevice) buildJoystick();
window.abjForceJoystick = () => { if (!document.getElementById('joystick-base')) buildJoystick(); };

function movementInput() {
  let right = 0, forward = 0;
  if (heldKeys.has('w') || heldKeys.has('arrowup')) forward += 1;
  if (heldKeys.has('s') || heldKeys.has('arrowdown')) forward -= 1;
  if (heldKeys.has('d') || heldKeys.has('arrowright')) right += 1;
  if (heldKeys.has('a') || heldKeys.has('arrowleft')) right -= 1;
  if (joystickState.active) { right += joystickState.x; forward += joystickState.y; }
  const len = Math.hypot(right, forward);
  if (len > 1) { right /= len; forward /= len; }
  return { right, forward };
}

let lastPresenceSend = 0;
function updatePlayer(dt) {
  const { right, forward } = movementInput();
  if (right === 0 && forward === 0) return;
  // Same camera-relative basis as the old screen-space pan, but driven by
  // the orbit angle instead of a fixed 45°.
  const rightX = Math.sin(camYaw), rightZ = -Math.cos(camYaw);
  const fwdX = -Math.cos(camYaw), fwdZ = -Math.sin(camYaw);
  player.x += (rightX * right + fwdX * forward) * MOVE_SPEED * dt;
  player.z += (rightZ * right + fwdZ * forward) * MOVE_SPEED * dt;
  playerGroup.position.set(player.x, 0, player.z);

  const now = performance.now();
  if (window.abjUpdateMyPosition && now - lastPresenceSend > 150) {
    lastPresenceSend = now;
    window.abjUpdateMyPosition(player.x, player.z);
  }
}

resize();
let lastFrameT = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - lastFrameT) / 1000);
  lastFrameT = t;
  updatePlayer(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
