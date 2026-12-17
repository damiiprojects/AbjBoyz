// Abj Boyz map — real 3D (Three.js). Everything placed here uses plain
// world meters: X = east/west, Z = north/south (the ground plane), Y = up.
// The camera's own fixed orientation (45° yaw, ~26.565° elevation) does the
// "isometric" skewing for us.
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

// ASPHALT isn't exclusive to roads — OSM2World also uses it for parking
// lots, courtyards and other paved compounds, which show up as big blobby
// slabs rather than a narrow strip. Tell the two apart by shape: do a
// quick 2D (XZ) PCA over the mesh's own vertices and measure the minor
// axis — a real road stays narrow along it however long or curved it is,
// while a paved yard/lot is wide in both directions.
const MAX_ROAD_HALF_WIDTH = 10; // meters; generous for a dual carriageway + shoulders
function minorAxisHalfWidth(mesh) {
  const pos = mesh.geometry.getAttribute('position');
  if (!pos) return 0;
  mesh.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let sx = 0, sz = 0, n = pos.count;
  const xs = new Array(n), zs = new Array(n);
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    xs[i] = v.x; zs[i] = v.z;
    sx += v.x; sz += v.z;
  }
  const mx = sx / n, mz = sz / n;
  let sxx = 0, szz = 0, sxz = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dz = zs[i] - mz;
    sxx += dx * dx; szz += dz * dz; sxz += dx * dz;
  }
  sxx /= n; szz /= n; sxz /= n;
  const trace = sxx + szz;
  const det = sxx * szz - sxz * sxz;
  const disc = Math.sqrt(Math.max(0, (trace * trace) / 4 - det));
  const minEigen = Math.max(0, trace / 2 - disc);
  return 2 * Math.sqrt(minEigen); // ~characteristic half-width across the minor axis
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
      const roadMat = mats.some(isRoadMaterial);
      if (roadMat && minorAxisHalfWidth(obj) <= MAX_ROAD_HALF_WIDTH) {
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
