// Abj Boyz map — real 3D (Three.js). Everything placed here uses plain
// world meters: X = east/west, Z = north/south (the ground plane), Y = up.
// The camera's own fixed orientation (45° yaw, ~26.565° elevation) does the
// "isometric" skewing for us.
//
// Road network: a simplified model of Abuja's Central Area (the ceremonial
// boulevard district between the Three Arms Zone and the CBD) — three
// parallel dual-carriageway avenues (Independence Avenue, Constitution
// Avenue, Shehu Shagari Way) joined by cross streets, with a roundabout at
// the ceremonial end. Real road names and realistic proportions (lane
// widths, carriageway counts, roundabout scale); not a GPS-traced overlay.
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

// ---- Road building blocks ----
const ROAD_GROUP = new THREE.Group();
scene.add(ROAD_GROUP);

// One asphalt/line color for every road piece, straight or curved.
const ROAD_ASPHALT = 0x55585d;
const ROAD_LINE = 0xf0f0ec;

// Real-world highway specs (meters), same ones used for Nigerian federal
// roads: a 3.5m lane, each ceremonial avenue carrying 2 lanes per direction
// either side of a planted median, ordinary cross streets 2 lanes total.
const LANE_W = 3.5;
const AVENUE_CARRIAGE_W = LANE_W * 2; // 2 lanes one way
const AVENUE_MEDIAN_W = 6; // planted median between the two carriageways
const CROSS_STREET_W = LANE_W * 2; // 1 lane each way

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

// A single straight carriageway running along X, centered at the origin of
// the returned group — asphalt slab + dashed center line + solid edge lines.
function buildStraightRoad(length, width) {
  const group = new THREE.Group();

  const asphalt = mesh(new THREE.BoxGeometry(length, 0.6, width), ROAD_ASPHALT);
  asphalt.position.y = 0.3;
  group.add(asphalt);

  const dashLen = 3, dashGap = 3;
  for (let x = -length / 2 + dashLen / 2; x < length / 2; x += dashLen + dashGap) {
    const dash = mesh(new THREE.BoxGeometry(dashLen, 0.1, 0.3), ROAD_LINE, { cast: false });
    dash.position.set(x, 0.65, 0);
    group.add(dash);
  }

  [width / 2 - 0.3, -(width / 2 - 0.3)].forEach((z) => {
    const edge = mesh(new THREE.BoxGeometry(length, 0.1, 0.3), ROAD_LINE, { cast: false });
    edge.position.set(0, 0.65, z);
    group.add(edge);
  });

  return group;
}

// A bent slab (annulus sector) between an inner and outer radius — the
// building block for curved roads and roundabout rings. Built by hand
// (not ExtrudeGeometry) so the facets stay flat and predictable.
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

// A full roundabout: ring carriageway + raised center island. (cx, cz) is
// the roundabout's center; outerRadius is the outer edge of the ring road.
function buildRoundabout(outerRadius, ringWidth) {
  const group = new THREE.Group();
  const innerRadius = outerRadius - ringWidth;

  // doubleSide: the bent annulus-sector's winding isn't reliably
  // front-facing across a full 360° sweep, so without it backface culling
  // drops random facets and the ground shows through in patches.
  const ring = mesh(curvedSlabGeometry(innerRadius, outerRadius, 0, Math.PI * 2, 0.6, 64), ROAD_ASPHALT, { cast: false, doubleSide: true });
  ring.position.y = 0.3;
  group.add(ring);

  // Dashed lane-divider circle (2 lanes on the ring -> one dividing line).
  const midR = (innerRadius + outerRadius) / 2;
  const dashLen = 3, dashGap = 3;
  const dashAngle = dashLen / midR, gapAngle = dashGap / midR;
  for (let a = 0; a < Math.PI * 2; a += dashAngle + gapAngle) {
    const a2 = Math.min(a + dashAngle, Math.PI * 2);
    const dash = mesh(curvedSlabGeometry(midR - 0.15, midR + 0.15, a, a2, 0.1, 4), ROAD_LINE, { cast: false, doubleSide: true });
    dash.position.y = 0.65;
    group.add(dash);
  }

  // Solid edge lines, inner and outer.
  [innerRadius + 0.45, outerRadius - 0.45].forEach((r) => {
    const edge = mesh(curvedSlabGeometry(r - 0.15, r + 0.15, 0, Math.PI * 2, 0.1, 64), ROAD_LINE, { cast: false, doubleSide: true });
    edge.position.y = 0.65;
    group.add(edge);
  });

  // Raised, planted center island with a plinth (stands in for a roundabout
  // monument — Abuja's ceremonial roundabouts are built around one).
  const island = mesh(new THREE.CylinderGeometry(innerRadius, innerRadius, 0.5, 48), 0x5a9c38);
  island.position.y = 0.25;
  group.add(island);
  const plinth = mesh(new THREE.CylinderGeometry(innerRadius * 0.28, innerRadius * 0.32, 2.2, 24), 0xbdb8ab);
  plinth.position.y = 0.5 + 1.1;
  group.add(plinth);

  return group;
}

// Lays a straight carriageway between two points in the XZ plane (used for
// the cross streets, which run at right angles to the avenues).
function placeStraightRoad(x1, z1, x2, z2, width) {
  const length = Math.hypot(x2 - x1, z2 - z1);
  const angle = Math.atan2(z2 - z1, x2 - x1);
  const road = buildStraightRoad(length, width);
  road.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
  road.rotation.y = -angle;
  ROAD_GROUP.add(road);
  return road;
}

// ---- Deterministic "organic" jitter ----
// A real grown city's side streets are never a clean rectangular grid —
// they come in at their own angle per neighborhood, with dead ends and
// cul-de-sacs. Math.random() would reshuffle the whole city on every page
// load, so this is seeded: same layout every time, still irregular.
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const cityRng = mulberry32(0xA6111217);
function rand(min, max) { return min + cityRng() * (max - min); }

const LOCAL_STREET_W = LANE_W * 1.6; // ordinary neighborhood street, 1 lane either way

// A neighborhood street: asphalt only, no lane markings — kept deliberately
// plain (unlike the named avenues/arterials) since a dense organic grid
// needs hundreds of these, and markings on all of them would be clutter
// with no payoff at this zoom.
function buildLocalStreet(length, width) {
  return mesh(new THREE.BoxGeometry(length, 0.5, width), ROAD_ASPHALT, { cast: false });
}
function placeLocalStreet(x1, z1, x2, z2, width) {
  const length = Math.hypot(x2 - x1, z2 - z1);
  if (length < 5) return;
  const angle = Math.atan2(z2 - z1, x2 - x1);
  const road = buildLocalStreet(length, width);
  road.position.set((x1 + x2) / 2, 0.08, (z1 + z2) / 2);
  road.rotation.y = -angle;
  ROAD_GROUP.add(road);
}
// The paved turning circle at the end of a dead-end street.
function placeCulDeSacBulb(x, z, radius) {
  const bulb = mesh(new THREE.CylinderGeometry(radius, radius, 0.5, 16), ROAD_ASPHALT, { cast: false });
  bulb.position.set(x, 0.08, z);
  ROAD_GROUP.add(bulb);
}

// Fills a rotated rectangle (half-extents halfU x halfV around cx,cz,
// rotated rotationDeg) with an irregular local-street grid: parallel lines
// along two perpendicular local axes, randomly spaced, a fraction of them
// cut short into dead ends (with a cul-de-sac bulb) instead of spanning
// edge to edge — this is what breaks up the "stamped-out grid" look.
function buildDistrictGrid(cx, cz, halfU, halfV, rotationDeg, opts) {
  const r = rotationDeg * Math.PI / 180;
  const ux = Math.cos(r), uz = Math.sin(r);
  const vx = -Math.sin(r), vz = Math.cos(r);
  const toWorld = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
  const spacingMin = (opts && opts.spacingMin) || 26;
  const spacingMax = (opts && opts.spacingMax) || 42;
  const deadEndChance = (opts && opts.deadEndChance) ?? 0.3;

  for (let v = -halfV + rand(10, spacingMax); v < halfV - 8; v += rand(spacingMin, spacingMax)) {
    let u0 = -halfU, u1 = halfU;
    const endsAtEdge0 = cityRng() >= deadEndChance, endsAtEdge1 = cityRng() >= deadEndChance;
    if (!endsAtEdge0) u0 = rand(-halfU * 0.2, halfU * 0.5);
    if (!endsAtEdge1) u1 = rand(Math.max(u0 + halfU * 0.3, u0 + 20), halfU);
    const [x0, z0] = toWorld(u0, v), [x1, z1] = toWorld(u1, v);
    placeLocalStreet(x0, z0, x1, z1, LOCAL_STREET_W);
    if (!endsAtEdge0) placeCulDeSacBulb(x0, z0, LOCAL_STREET_W * 0.85);
    if (!endsAtEdge1) placeCulDeSacBulb(x1, z1, LOCAL_STREET_W * 0.85);
  }
  for (let u = -halfU + rand(10, spacingMax); u < halfU - 8; u += rand(spacingMin, spacingMax)) {
    let v0 = -halfV, v1 = halfV;
    const endsAtEdge0 = cityRng() >= deadEndChance, endsAtEdge1 = cityRng() >= deadEndChance;
    if (!endsAtEdge0) v0 = rand(-halfV * 0.2, halfV * 0.5);
    if (!endsAtEdge1) v1 = rand(Math.max(v0 + halfV * 0.3, v0 + 20), halfV);
    const [x0, z0] = toWorld(u, v0), [x1, z1] = toWorld(u, v1);
    placeLocalStreet(x0, z0, x1, z1, LOCAL_STREET_W);
    if (!endsAtEdge0) placeCulDeSacBulb(x0, z0, LOCAL_STREET_W * 0.85);
    if (!endsAtEdge1) placeCulDeSacBulb(x1, z1, LOCAL_STREET_W * 0.85);
  }
}

// ---- Major network: roundabout hubs + angled arterials ----
// Several roundabout junctions, joined by arterials that meet them (and
// each other) at whatever angle the straight line between them makes —
// not forced to a compass grid — with independent neighborhood grids
// filling the gaps between. This is the organic-growth layout, as opposed
// to the single stamped-out rectangular grid this replaces.
const HUB = {
  gateway:   { x: 430, z: -480, r: 34 }, // NE gateway roundabout
  east:      { x: 650, z: -60,  r: 24 },
  central:   { x: 60,  z: 20,   r: 44 }, // main hub — most arterials meet here
  west:      { x: -560, z: -40, r: 22 },
  southwest: { x: -260, z: 380, r: 28 },
};

// A major arterial is a true dual carriageway (two one-way strips either
// side of a median), same as the named avenues — this is what makes the
// primary routes through the city read as doubled lines, same as the
// reference layout, instead of one undifferentiated width for everything.
function placeDualCarriageway(x1, z1, x2, z2, laneWidth) {
  const dx = x2 - x1, dz = z2 - z1;
  const dist = Math.hypot(dx, dz);
  const ux = dx / dist, uz = dz / dist;
  const px = -uz, pz = ux; // unit perpendicular
  const offset = AVENUE_MEDIAN_W / 2 + laneWidth / 2;
  [offset, -offset].forEach((o) => {
    placeStraightRoad(x1 + px * o, z1 + pz * o, x2 + px * o, z2 + pz * o, laneWidth);
  });
}

function connectHubs(a, b, width, dual) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  const ux = dx / dist, uz = dz / dist;
  // Trim each end back from the roundabout center to its rim (+ a small
  // gap) so the carriageway meets the ring tangent to it, same as before.
  const x0 = a.x + ux * (a.r + 6), z0 = a.z + uz * (a.r + 6);
  const x1 = b.x - ux * (b.r + 6), z1 = b.z - uz * (b.r + 6);
  if (dual) placeDualCarriageway(x0, z0, x1, z1, width);
  else placeStraightRoad(x0, z0, x1, z1, width);
}

Object.values(HUB).forEach((h) => {
  const ring = buildRoundabout(h.r, CROSS_STREET_W + 2);
  ring.position.set(h.x, 0, h.z);
  ROAD_GROUP.add(ring);
});

connectHubs(HUB.gateway, HUB.central, AVENUE_CARRIAGE_W, true);
connectHubs(HUB.gateway, HUB.east, CROSS_STREET_W, false);
connectHubs(HUB.central, HUB.east, CROSS_STREET_W, false);
connectHubs(HUB.central, HUB.west, AVENUE_CARRIAGE_W, true);
connectHubs(HUB.central, HUB.southwest, CROSS_STREET_W, false);
connectHubs(HUB.west, HUB.southwest, CROSS_STREET_W, false);

// One long arterial cutting diagonally across the whole network, entering
// off the north edge and exiting past the southwest hub — the kind of
// through-road a grown city has regardless of the local grid underneath it.
placeDualCarriageway(260, -700, -420, 620, AVENUE_CARRIAGE_W);

// Neighborhood grids between the hubs, each at its own rotation so blocks
// never line up across a hub-to-hub gap — named loosely after their
// position, same as a resident would describe them, not as formal zones.
buildDistrictGrid(230, -260, 170, 150, -18, { spacingMin: 24, spacingMax: 40 });   // between gateway & central
buildDistrictGrid(380, 130, 160, 150, 24, { spacingMin: 26, spacingMax: 42 });     // between central & east
buildDistrictGrid(-220, -170, 190, 170, 14, { spacingMin: 24, spacingMax: 38 });   // between central & west
buildDistrictGrid(-140, 230, 170, 150, -26, { spacingMin: 22, spacingMax: 36 });   // between west & southwest
buildDistrictGrid(150, 320, 170, 150, 8, { spacingMin: 24, spacingMax: 40 });      // south of central
buildDistrictGrid(640, -320, 110, 130, 32, { spacingMin: 20, spacingMax: 34 });    // far east pocket

window.abjHubs = HUB;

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
