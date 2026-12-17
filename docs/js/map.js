// Abj Boyz map — real 3D (Three.js). Everything placed here uses plain
// world meters: X = east/west, Z = north/south (the ground plane), Y = up.
// The camera's own fixed orientation (45° yaw, ~26.565° elevation) does the
// "isometric" skewing for us.
//
// Road network: traced from real OpenStreetMap data for Abuja's Central
// Business District (data/abuja-central-roads.json — fetched from the live
// OSM API, not generated), so street positions, names and junctions match
// the real place rather than an approximation of it.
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

// ---- Real road data ----
// data/abuja-central-roads.json holds every OpenStreetMap "highway" way
// inside a bounding box over Abuja's Central Business District, fetched
// live from api.openstreetmap.org and converted from lat/lon to local
// meters around the box's center (see the fetch/convert script this was
// generated with; origin in the file is that center point). Each entry is
// one OSM way: a name (often blank — most service roads have none), a
// class ('major': motorway/trunk/primary/secondary — the named avenues;
// 'minor': tertiary/residential/unclassified/service and the *_link
// ramps), and its ordered point chain in meters. Real roads are already
// split at their real junctions by OSM itself, so turning each way into a
// chain of straight segments between consecutive points reproduces the
// real street graph directly — no growth, no randomness, nothing invented.

const ROAD_WIDTH = { major: 14, minor: 6 };

// An ordinary street: asphalt only, no lane markings — kept plain (unlike
// the named avenues/arterials) since there are hundreds of these and
// markings on all of them would be clutter with no payoff at this zoom.
function buildLocalStreet(length, width) {
  return mesh(new THREE.BoxGeometry(length, 0.5, width), ROAD_ASPHALT, { cast: false });
}
function placeLocalStreet(x1, z1, x2, z2, width) {
  const length = Math.hypot(x2 - x1, z2 - z1);
  if (length < 2) return;
  const angle = Math.atan2(z2 - z1, x2 - x1);
  const road = buildLocalStreet(length, width);
  road.position.set((x1 + x2) / 2, 0.08, (z1 + z2) / 2);
  road.rotation.y = -angle;
  ROAD_GROUP.add(road);
}

function buildMajorRoad(length, width) {
  return buildStraightRoad(length, width); // dashed center + solid edge lines
}
function placeMajorRoad(x1, z1, x2, z2, width) {
  const length = Math.hypot(x2 - x1, z2 - z1);
  if (length < 2) return;
  const angle = Math.atan2(z2 - z1, x2 - x1);
  const road = buildMajorRoad(length, width);
  road.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
  road.rotation.y = -angle;
  ROAD_GROUP.add(road);
}

// Shortest distance from point (px,pz) to the segment (x1,z1)-(x2,z2) —
// used below to tell whether two road pieces actually touch, including a
// side street correctly meeting the *middle* of a main road, not just
// endpoint-to-endpoint.
function pointSegmentDistance(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-9) return Math.hypot(px - x1, pz - z1);
  let t = ((px - x1) * dx + (pz - z1) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

// Groups segment endpoints that land within `radius` of each other — real
// OSM junctions share the exact same node, so these cluster at distance 0.
// A through-road that OSM splits into several ways still only contributes
// 2 collinear endpoints to its junction, so an ordinary T/Y junction (one
// through-road + one branch) clusters at 3. Only a genuine multi-arm
// confluence — 5 or more endpoints meeting at one point — gets a
// roundabout; smaller clusters stay plain crossings.
function clusterEndpoints(segs, radius) {
  const points = [];
  segs.forEach((s, i) => { points.push({ x: s.x1, z: s.z1, i, end: 1 }); points.push({ x: s.x2, z: s.z2, i, end: 2 }); });
  const used = new Array(points.length).fill(false);
  const clusters = [];
  for (let a = 0; a < points.length; a++) {
    if (used[a]) continue;
    const group = [points[a]];
    used[a] = true;
    for (let b = a + 1; b < points.length; b++) {
      if (used[b]) continue;
      if (Math.hypot(points[b].x - points[a].x, points[b].z - points[a].z) < radius) { group.push(points[b]); used[b] = true; }
    }
    clusters.push(group);
  }
  return clusters;
}

// Drops (a) any segment too short to leave visible asphalt once drawn —
// it would have no road texture on screen at all — and (b) every segment
// that isn't part of the one network everything else belongs to, treating
// each roundabout as uniting every road trimmed back to its rim.
function pruneToMainConnectedNetwork(rawSegments, roundabouts) {
  const segs = rawSegments.filter((s) => Math.hypot(s.x2 - s.x1, s.z2 - s.z1) >= (s.cls === 'major' ? 4 : 3));
  const n = segs.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
  function union(a, b) { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; }

  const TOUCH_DIST = 1.5;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = segs[i], b = segs[j];
      const d = Math.min(
        pointSegmentDistance(a.x1, a.z1, b.x1, b.z1, b.x2, b.z2),
        pointSegmentDistance(a.x2, a.z2, b.x1, b.z1, b.x2, b.z2),
        pointSegmentDistance(b.x1, b.z1, a.x1, a.z1, a.x2, a.z2),
        pointSegmentDistance(b.x2, b.z2, a.x1, a.z1, a.x2, a.z2),
      );
      if (d < TOUCH_DIST) union(i, j);
    }
  }
  roundabouts.forEach((r) => {
    let first = -1;
    for (let i = 0; i < n; i++) {
      const s = segs[i];
      const touches = Math.hypot(s.x1 - r.cx, s.z1 - r.cz) < r.radius + 10 || Math.hypot(s.x2 - r.cx, s.z2 - r.cz) < r.radius + 10;
      if (touches) { if (first === -1) first = i; else union(first, i); }
    }
  });

  const sizeByRoot = new Map();
  for (let i = 0; i < n; i++) { const r = find(i); sizeByRoot.set(r, (sizeByRoot.get(r) || 0) + 1); }
  let bestRoot = -1, bestSize = -1;
  for (const [root, size] of sizeByRoot) { if (size > bestSize) { bestSize = size; bestRoot = root; } }

  const keptSegments = segs.filter((_, i) => find(i) === bestRoot);
  const keptRoundabouts = roundabouts.filter((r) => keptSegments.some((s) =>
    Math.hypot(s.x1 - r.cx, s.z1 - r.cz) < r.radius + 10 || Math.hypot(s.x2 - r.cx, s.z2 - r.cz) < r.radius + 10));
  return { segments: keptSegments, roundabouts: keptRoundabouts };
}

// Our bounding box cut every OSM way off wherever it crossed the fetch
// box's edge, which leaves short, ragged dead-end fragments that don't
// lead anywhere — a street that just stops mid-air. Iteratively strips
// any short (<40m) dead-end chain, so a stub keeps getting eaten back
// until what's left is either long enough to be a real street or it's
// gone; a dead end that's actually a roundabout spoke is left alone.
function pruneShortDeadEnds(segments, roundabouts) {
  const MAX_STUB = 40;
  const key = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2);
  const nearRoundabout = (x, z) => roundabouts.some((r) => Math.hypot(x - r.cx, z - r.cz) < r.radius + 6);
  let segs = segments;
  let changed = true;
  while (changed) {
    changed = false;
    const deg = new Map();
    segs.forEach((s) => {
      const k1 = key(s.x1, s.z1), k2 = key(s.x2, s.z2);
      deg.set(k1, (deg.get(k1) || 0) + 1);
      deg.set(k2, (deg.get(k2) || 0) + 1);
    });
    segs = segs.filter((s) => {
      const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
      if (len >= MAX_STUB) return true;
      const leafAt1 = deg.get(key(s.x1, s.z1)) === 1 && !nearRoundabout(s.x1, s.z1);
      const leafAt2 = deg.get(key(s.x2, s.z2)) === 1 && !nearRoundabout(s.x2, s.z2);
      if (leafAt1 || leafAt2) { changed = true; return false; }
      return true;
    });
  }
  return segs;
}

// Turns each OSM way's point chain into individual straight segments
// between consecutive points — this *is* the real street graph; nothing
// here invents a path, it just breaks each polyline into drawable pieces.
function waysToSegments(ways) {
  const segments = [];
  ways.forEach((way) => {
    for (let i = 0; i < way.pts.length - 1; i++) {
      const [x1, z1] = way.pts[i], [x2, z2] = way.pts[i + 1];
      if (Math.hypot(x2 - x1, z2 - z1) < 0.5) continue; // duplicate/near-duplicate node
      segments.push({ x1, z1, x2, z2, cls: way.cls });
    }
  });
  return segments;
}

// ---- Bridges ----
// Two roads that cross without sharing a mapped OSM node aren't a real
// at-grade junction — either the data just doesn't record one, or (as
// with Abuja's real elevated interchanges) they genuinely don't meet at
// ground level. Either way, drawing them as two flat strips overlapping
// is wrong on screen, so any such crossing gets a real grade separation:
// one road rises onto a short flat deck on piers, clears the other, and
// comes back down, the same shape as a real overpass.
const BRIDGE_HEIGHT = 5;
const BRIDGE_RAMP = 18;
const BRIDGE_HALF_SPAN = 12;
const BRIDGE_DECK_COLOR = 0xbdb8ab;

// Where two infinite lines through segments a and b cross, as fractions
// (t along a, u along b) of each segment's own length — null if parallel
// or if the crossing isn't strictly inside both (i.e. it's an endpoint
// meeting, which is a real junction, not a crossing).
function segmentCrossing(a, b) {
  const d = (a.x1 - a.x2) * (b.z1 - b.z2) - (a.z1 - a.z2) * (b.x1 - b.x2);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((a.x1 - b.x1) * (b.z1 - b.z2) - (a.z1 - b.z1) * (b.x1 - b.x2)) / d;
  const u = ((a.x1 - b.x1) * (a.z1 - a.z2) - (a.z1 - b.z1) * (a.x1 - a.x2)) / d;
  if (t <= 0.03 || t >= 0.97 || u <= 0.03 || u >= 0.97) return null;
  return { x: a.x1 + t * (a.x2 - a.x1), z: a.z1 + t * (a.z2 - a.z1), t, u };
}

// Finds every true interior crossing in the network and decides, for
// each, which segment gets lifted onto a bridge: major beats minor, and
// between two of the same class the longer (more likely "through") road
// wins. Returns a Map from segment index -> list of {start, end} spans
// (in meters along that segment) that need to clear something.
function findBridgeSpans(segments, roundabouts) {
  const lens = segments.map((s) => Math.hypot(s.x2 - s.x1, s.z2 - s.z1));
  const spans = new Map();
  for (let i = 0; i < segments.length; i++) {
    const a = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const b = segments[j];
      if (Math.max(a.x1, a.x2) < Math.min(b.x1, b.x2) - 2 || Math.min(a.x1, a.x2) > Math.max(b.x1, b.x2) + 2) continue;
      if (Math.max(a.z1, a.z2) < Math.min(b.z1, b.z2) - 2 || Math.min(a.z1, a.z2) > Math.max(b.z1, b.z2) + 2) continue;
      const hit = segmentCrossing(a, b);
      if (!hit) continue;
      if (roundabouts.some((r) => Math.hypot(hit.x - r.cx, hit.z - r.cz) < r.radius + 5)) continue;
      let overIdx;
      if (a.cls !== b.cls) overIdx = a.cls === 'major' ? i : j;
      else overIdx = lens[i] >= lens[j] ? i : j;
      const t = overIdx === i ? hit.t * lens[i] : hit.u * lens[j];
      if (!spans.has(overIdx)) spans.set(overIdx, []);
      spans.get(overIdx).push({ start: t - BRIDGE_HALF_SPAN, end: t + BRIDGE_HALF_SPAN });
    }
  }
  return spans;
}

// Places a (possibly tilted) road piece between two 3D points — same
// idea as placeMajorRoad/placeLocalStreet, but the piece can rise or
// fall, which is all a ramp or a bridge deck actually is.
function placeRoadSpan3D(x1, z1, y1, x2, z2, y2, width, builder) {
  const dx = x2 - x1, dz = z2 - z1, dy = y2 - y1;
  const horiz = Math.hypot(dx, dz);
  const slopeLen = Math.hypot(horiz, dy);
  if (slopeLen < 0.3) return;
  const yaw = Math.atan2(dz, dx);
  const pitch = Math.atan2(dy, horiz);
  const inner = new THREE.Group();
  inner.add(builder(slopeLen, width));
  inner.rotation.z = pitch;
  const outer = new THREE.Group();
  outer.add(inner);
  outer.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
  outer.rotation.y = -yaw;
  ROAD_GROUP.add(outer);
}

// Concrete piers under a flat elevated deck span, evenly spaced.
function addBridgePiers(x1, z1, x2, z2, height) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const count = Math.max(1, Math.round(len / 16));
  for (let k = 0; k <= count; k++) {
    const t = count === 0 ? 0.5 : k / count;
    const pier = mesh(new THREE.CylinderGeometry(1.1, 1.3, height, 10), BRIDGE_DECK_COLOR);
    pier.position.set(x1 + (x2 - x1) * t, height / 2, z1 + (z2 - z1) * t);
    ROAD_GROUP.add(pier);
  }
}

// Renders one network segment, routing it up over a bridge deck (ramp,
// flat span, ramp back down) wherever it needs to clear another road,
// and flat as usual everywhere else. The segment's own two endpoints
// always stay at ground level, so this never breaks its join with
// whatever it's connected to.
function placeSegmentWithBridges(s, len, rawSpans, width) {
  if (!rawSpans || !rawSpans.length) {
    if (s.cls === 'major') placeMajorRoad(s.x1, s.z1, s.x2, s.z2, width);
    else placeLocalStreet(s.x1, s.z1, s.x2, s.z2, width);
    return;
  }
  const sorted = rawSpans.map((sp) => ({ start: Math.max(0, sp.start), end: Math.min(len, sp.end) }))
    .filter((sp) => sp.end > sp.start)
    .sort((a, b) => a.start - b.start);
  const merged = [];
  sorted.forEach((sp) => {
    const last = merged[merged.length - 1];
    if (last && sp.start - last.end < BRIDGE_RAMP * 1.2) last.end = Math.max(last.end, sp.end);
    else merged.push({ ...sp });
  });

  const pts = [{ t: 0, h: 0 }];
  merged.forEach((sp) => {
    pts.push({ t: Math.max(0, sp.start - BRIDGE_RAMP), h: 0 });
    pts.push({ t: sp.start, h: BRIDGE_HEIGHT });
    pts.push({ t: sp.end, h: BRIDGE_HEIGHT });
    pts.push({ t: Math.min(len, sp.end + BRIDGE_RAMP), h: 0 });
  });
  pts.push({ t: len, h: 0 });
  pts.sort((a, b) => a.t - b.t);
  const cleaned = [];
  pts.forEach((p) => {
    const t = Math.max(0, Math.min(len, p.t));
    const last = cleaned[cleaned.length - 1];
    if (last && t - last.t < 0.4) last.h = p.h; else cleaned.push({ t, h: p.h });
  });

  const ux = (s.x2 - s.x1) / len, uz = (s.z2 - s.z1) / len;
  const builderFn = s.cls === 'major' ? buildMajorRoad : buildLocalStreet;
  for (let k = 0; k < cleaned.length - 1; k++) {
    const a = cleaned[k], b = cleaned[k + 1];
    if (b.t - a.t < 0.4) continue;
    const ax = s.x1 + ux * a.t, az = s.z1 + uz * a.t;
    const bx = s.x1 + ux * b.t, bz = s.z1 + uz * b.t;
    placeRoadSpan3D(ax, az, a.h, bx, bz, b.h, width, builderFn);
    if (a.h >= BRIDGE_HEIGHT - 0.01 && b.h >= BRIDGE_HEIGHT - 0.01) addBridgePiers(ax, az, bx, bz, a.h);
  }
}

async function loadRealRoadNetwork() {
  const res = await fetch('data/abuja-central-roads.json');
  const data = await res.json();
  const rawSegments = waysToSegments(data.ways);

  // Roundabouts only at real multi-arm confluences (see clusterEndpoints'
  // comment); an ordinary T/Y junction stays a plain crossing.
  const majorOnly = rawSegments.filter((s) => s.cls === 'major');
  let clusters = clusterEndpoints(majorOnly, 6).filter((g) => g.length >= 5);
  const clusterCenter = (g) => ({
    cx: g.reduce((s, p) => s + p.x, 0) / g.length,
    cz: g.reduce((s, p) => s + p.z, 0) / g.length,
  });

  // A single real interchange can produce several nearby node clusters
  // (e.g. a short slip road between two close junctions), which would
  // otherwise draw as separate, overlapping roundabout rings. Merge any
  // clusters whose centers land within 70m into one.
  const MERGE_DIST = 70;
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < clusters.length; i++) {
      const ci = clusterCenter(clusters[i]);
      for (let j = i + 1; j < clusters.length; j++) {
        const cj = clusterCenter(clusters[j]);
        if (Math.hypot(ci.cx - cj.cx, ci.cz - cj.cz) < MERGE_DIST) {
          clusters[i] = clusters[i].concat(clusters[j]);
          clusters.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }

  const roundabouts = clusters.map((group) => {
    const { cx, cz } = clusterCenter(group);
    const radius = Math.min(48, 14 + 2 * group.length);
    return { cx, cz, radius };
  });

  // A real interchange is rarely just the handful of major-road endpoints
  // that defined its circle — minor roads and short connector links thread
  // through the same spot, and if left alone they'd plunge straight across
  // the ring into the island. So snap every segment, major or minor, that
  // dips inside a roundabout's circle back to its rim; a segment with both
  // ends inside one is a stub the roundabout has entirely swallowed, so it
  // gets dropped instead of drawn.
  const snappedSegments = [];
  rawSegments.forEach((raw) => {
    let seg = raw, swallowed = false;
    for (const r of roundabouts) {
      const d1 = Math.hypot(seg.x1 - r.cx, seg.z1 - r.cz);
      const d2 = Math.hypot(seg.x2 - r.cx, seg.z2 - r.cz);
      const in1 = d1 < r.radius, in2 = d2 < r.radius;
      if (in1 && in2) { swallowed = true; break; }
      if (in1) {
        const dx = seg.x1 - r.cx, dz = seg.z1 - r.cz, dist = Math.hypot(dx, dz) || 1;
        seg = { ...seg, x1: r.cx + (dx / dist) * (r.radius - 4), z1: r.cz + (dz / dist) * (r.radius - 4) };
      } else if (in2) {
        const dx = seg.x2 - r.cx, dz = seg.z2 - r.cz, dist = Math.hypot(dx, dz) || 1;
        seg = { ...seg, x2: r.cx + (dx / dist) * (r.radius - 4), z2: r.cz + (dz / dist) * (r.radius - 4) };
      }
    }
    if (!swallowed) snappedSegments.push(seg);
  });

  const pruned = pruneToMainConnectedNetwork(snappedSegments, roundabouts);
  const NETWORK = pruneShortDeadEnds(pruned.segments, pruned.roundabouts);
  const ROUNDABOUTS = pruned.roundabouts;

  ROUNDABOUTS.forEach(({ cx, cz, radius }) => {
    const ring = buildRoundabout(radius, ROAD_WIDTH.minor + 2);
    ring.position.set(cx, 0, cz);
    ROAD_GROUP.add(ring);
  });
  const bridgeSpans = findBridgeSpans(NETWORK, ROUNDABOUTS);
  NETWORK.forEach((s, i) => {
    const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
    const width = s.cls === 'major' ? ROAD_WIDTH.major : ROAD_WIDTH.minor;
    placeSegmentWithBridges(s, len, bridgeSpans.get(i), width);
  });

  window.abjRoadNetwork = NETWORK;
  window.abjRoundabouts = ROUNDABOUTS;
  requestRender();
}
loadRealRoadNetwork();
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
