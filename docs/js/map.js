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

// ---- Landmarks (built once into a group; filled in per-landmark below) ----
const landmarksGroup = new THREE.Group();
scene.add(landmarksGroup);

// ---- Building-block kit -----------------------------------------------
// Every future model is assembled ONLY from these 7 primitives — no
// freeform/custom ExtrudeGeometry shapes. Each factory returns a THREE.Mesh
// already shadow-configured; position/rotate/scale it after creation.
const BLOCKS = {
  cube(size, color, opts) {
    return BLOCKS._mesh(new THREE.BoxGeometry(size, size, size), color, opts);
  },
  cuboid(w, h, d, color, opts) {
    return BLOCKS._mesh(new THREE.BoxGeometry(w, h, d), color, opts);
  },
  sphere(radius, color, opts) {
    return BLOCKS._mesh(new THREE.SphereGeometry(radius, 24, 16), color, opts);
  },
  cylinder(radiusTop, radiusBottom, height, color, opts) {
    return BLOCKS._mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 24), color, opts);
  },
  prism(radius, height, color, opts) {
    // A triangular prism is just a 3-sided "cylinder".
    return BLOCKS._mesh(new THREE.CylinderGeometry(radius, radius, height, 3), color, opts);
  },
  cone(radius, height, color, opts) {
    return BLOCKS._mesh(new THREE.ConeGeometry(radius, height, 24), color, opts);
  },
  torus(radius, tubeRadius, color, opts) {
    return BLOCKS._mesh(new THREE.TorusGeometry(radius, tubeRadius, 16, 32), color, opts);
  },
  _mesh(geo, color, opts) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: (opts && opts.roughness) ?? 0.6, metalness: (opts && opts.metalness) ?? 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  },
};

// ---- District: "Pinnacle Hills" ---------------------------------------
// One reimagined district only (per Dami's call) — not a 1:1 Abuja trace.
// Loosely in the spirit of Maitama's grand roundabout-and-boulevard layout,
// but built as if money ran the country: an oversized central roundabout,
// six dual-carriageway boulevards with planted medians radiating out of it,
// a smooth ring road connecting every spoke (so nothing dead-ends into the
// roundabout itself), and six residential cul-de-sacs branching off the
// ring, each capped with a proper turnaround circle. Every curve is a
// densely sampled arc (12° steps or finer) so turns stay gentle — no sharp
// kinks, no stray disconnected fragments. Built entirely from BLOCKS
// primitives (cuboid slabs/lines, cylinder discs/posts) — no custom
// ExtrudeGeometry.
const districtGroup = new THREE.Group();
districtGroup.name = 'pinnacle-hills-district';
scene.add(districtGroup);

// Centered away from the player's spawn point so the spawn marker doesn't
// sit inside the central island; pan/drag south-west to find it.
const DISTRICT_CX = 0, DISTRICT_CZ = -220;

const ASPHALT = 0x34373c;
const LINE_WHITE = 0xf0f0ec;
const GRASS = 0x3f8f3f;
const GOLD = 0xd4af52;
const POLE_POST = 0x8a8d90;
const POLE_HEAD = 0x2b2b2b;

const ROAD_SURFACE_Y = 0.15, ROAD_HEIGHT = 0.3;
const LINE_HEIGHT = 0.06, LINE_WIDTH = 0.35;
const LINE_Y = ROAD_SURFACE_Y + ROAD_HEIGHT / 2 + LINE_HEIGHT / 2;
const MEDIAN_Y = ROAD_SURFACE_Y + 0.03, MEDIAN_HEIGHT = 0.36;

function sampleArc(cx, cz, radius, startAngle, endAngle, count) {
  const pts = [];
  for (let i = 0; i <= count; i++) {
    const t = startAngle + (endAngle - startAngle) * (i / count);
    pts.push([cx + Math.cos(t) * radius, cz + Math.sin(t) * radius]);
  }
  return pts;
}

function offsetPolyline(points, dist) {
  return points.map((p, i) => {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next[0] - prev[0], dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len;
    return [p[0] + nx * dist, p[1] + nz * dist];
  });
}

function flatSlabGeometry(ax, az, bx, bz, width, thickness, yCenter) {
  const dx = bx - ax, dz = bz - az;
  const length = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx);
  const geo = new THREE.BoxGeometry(length, thickness, width);
  geo.rotateY(-angle);
  geo.translate((ax + bx) / 2, yCenter, (az + bz) / 2);
  return geo;
}

function addSlabChain(points, width, thickness, yCenter, color) {
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    if (Math.hypot(bx - ax, bz - az) < 0.01) continue;
    districtGroup.add(BLOCKS._mesh(flatSlabGeometry(ax, az, bx, bz, width, thickness, yCenter), color));
  }
}

function addRoad(points, width, opts) {
  const { withCenterLine = true, withBorders = true } = opts || {};
  addSlabChain(points, width, ROAD_HEIGHT, ROAD_SURFACE_Y, ASPHALT);
  if (withCenterLine) addSlabChain(points, LINE_WIDTH, LINE_HEIGHT, LINE_Y, LINE_WHITE);
  if (withBorders) {
    const inset = width / 2 - LINE_WIDTH / 2 - 0.15;
    addSlabChain(offsetPolyline(points, inset), LINE_WIDTH, LINE_HEIGHT, LINE_Y, LINE_WHITE);
    addSlabChain(offsetPolyline(points, -inset), LINE_WIDTH, LINE_HEIGHT, LINE_Y, LINE_WHITE);
  }
}

function addPole(x, z) {
  const post = BLOCKS.cylinder(0.18, 0.22, 9, POLE_POST);
  post.position.set(x, 4.5, z);
  districtGroup.add(post);
  const head = BLOCKS.cuboid(0.6, 0.4, 1.6, POLE_HEAD);
  head.position.set(x, 8.6, z);
  districtGroup.add(head);
}

function placePolesAlong(points, spacing) {
  let dist = 0, side = 1;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    dist += Math.hypot(bx - ax, bz - az);
    if (dist >= spacing) {
      dist = 0;
      side *= -1;
      const angle = Math.atan2(bz - az, bx - ax);
      const nx = -Math.sin(angle), nz = Math.cos(angle);
      addPole(bx + nx * 7 * side, bz + nz * 7 * side);
    }
  }
}

function buildDistrict(cx, cz) {
  const ROUNDABOUT_R = 22;
  const RING_R = 150;
  const SPOKES = 6;
  const CARRIAGE_W = 7, MEDIAN_W = 3;
  const CULDESAC_LEN = 60, CULDESAC_TURN_R = 10;

  // Central roundabout (a smooth closed loop, 12° steps — no sharp kinks).
  const roundaboutPts = sampleArc(cx, cz, ROUNDABOUT_R, 0, Math.PI * 2, 30).map(([x, z]) => [x, z]);
  addRoad(roundaboutPts, 14, { withCenterLine: false, withBorders: true });

  // Grassy island + a gold landmark pole at the heart of the roundabout.
  const island = BLOCKS.cylinder(8, 8, 0.4, GRASS);
  island.position.set(cx, 0.2, cz);
  districtGroup.add(island);
  const islandPole = BLOCKS.cylinder(0.4, 0.4, 14, GOLD, { metalness: 0.4, roughness: 0.3 });
  islandPole.position.set(cx, 7, cz);
  districtGroup.add(islandPole);

  // Six boulevard spokes — dual carriageway with a planted median — fanning
  // out from the roundabout to the ring road.
  for (let i = 0; i < SPOKES; i++) {
    const angle = (i / SPOKES) * Math.PI * 2;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const centerPts = [
      [cx + dx * ROUNDABOUT_R, cz + dz * ROUNDABOUT_R],
      [cx + dx * RING_R, cz + dz * RING_R],
    ];
    const halfGap = MEDIAN_W / 2 + CARRIAGE_W / 2;
    addRoad(offsetPolyline(centerPts, -halfGap), CARRIAGE_W, { withCenterLine: true, withBorders: true });
    addRoad(offsetPolyline(centerPts, halfGap), CARRIAGE_W, { withCenterLine: true, withBorders: true });
    addSlabChain(centerPts, MEDIAN_W, MEDIAN_HEIGHT, MEDIAN_Y, GRASS);
    placePolesAlong(centerPts, 45);
  }

  // Ring road — one continuous smooth loop tying every spoke together, so
  // nothing dead-ends at the roundabout.
  const ringPts = sampleArc(cx, cz, RING_R, 0, Math.PI * 2, 30);
  addRoad(ringPts, 10, { withCenterLine: true, withBorders: true });
  placePolesAlong(ringPts, 40);

  // Six residential cul-de-sacs branching off the ring, between spokes —
  // each ends in a real turnaround circle, not a stub.
  for (let i = 0; i < SPOKES; i++) {
    const angle = (i / SPOKES) * Math.PI * 2 + Math.PI / SPOKES;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const start = [cx + dx * RING_R, cz + dz * RING_R];
    const end = [cx + dx * (RING_R + CULDESAC_LEN), cz + dz * (RING_R + CULDESAC_LEN)];
    addRoad([start, end], 6, { withCenterLine: true, withBorders: true });
    const turnPts = sampleArc(end[0], end[1], CULDESAC_TURN_R, 0, Math.PI * 2, 12);
    addRoad(turnPts, 6, { withCenterLine: false, withBorders: true });
  }
}

buildDistrict(DISTRICT_CX, DISTRICT_CZ);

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
