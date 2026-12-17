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

// ---- Procedural road network ----
// Nothing below places a street by its coordinates. Major roads start from
// a few seed points and grow outward step by step (slight random turn each
// step, occasional ~90° fork into another major road); every so often along
// its length a major road spawns a minor side-street branch, and each of
// those can itself branch a couple more times, shrinking and getting less
// likely to continue each generation, same shape as an L-system. Every new
// segment is checked against every segment already placed and trimmed back
// to the first one it actually crosses, so what comes out the other end is
// one connected graph, not a pile of overlapping lines. The RNG is seeded
// (cityRng, defined above), so this is irregular but identical every load.

// A major arterial is a true dual carriageway (two one-way strips either
// side of a median), same as the named avenues; a minor road is the plain
// single-strip local street.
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

// Standard segment/segment intersection test, returning the crossing point
// and how far along a-b it falls (t in 0..1), or null if they don't cross
// within their interiors (a small margin excludes touching endpoints, which
// are joins, not crossings).
function segmentIntersection(ax, az, bx, bz, cx, cz, dx, dz) {
  const rX = bx - ax, rZ = bz - az;
  const sX = dx - cx, sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((cx - ax) * sZ - (cz - az) * sX) / denom;
  const u = ((cx - ax) * rZ - (cz - az) * rX) / denom;
  if (t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98) {
    return { t, x: ax + t * rX, z: az + t * rZ };
  }
  return null;
}

// Grows the network in two phases so it comes out as one tied-together
// mesh instead of independent arms with empty gaps between them:
//  1. Radial spokes grow outward from a single central point (the central
//     roundabout — real roads expand out from a hub, they don't start
//     scattered across the map).
//  2. Ring roads are grown at increasing radii *around* that same center,
//     explicitly crossing every spoke they reach — same thing Abuja itself
//     does with Ring Road 1 / Ring Road 2 tying its radial avenues
//     together. Without this, a purely radial tree is still "connected"
//     in the graph-theory sense (everything traces back to the center)
//     but reads as isolated spokes, because nothing ties adjacent spokes
//     to *each other*.
// Every segment, spoke or ring, goes through the same trim-to-first-hit
// check against everything already placed, so ring roads actually break
// and connect at the spokes they cross rather than floating over them.
function growRoadNetwork() {
  const segments = []; // { x1, z1, x2, z2, cls: 'major'|'minor', deadEnd }
  const MAX_SEGMENTS = 480;
  const queue = [];

  // Lays (x1,z1) for `length` at `angle`, trimming it back to the first
  // already-placed segment it crosses. Returns null if what's left is too
  // short to bother with.
  function placeAndTrim(x1, z1, angle, length, cls) {
    let x2 = x1 + Math.cos(angle) * length;
    let z2 = z1 + Math.sin(angle) * length;
    let hit = false;
    for (const s of segments) {
      const crossing = segmentIntersection(x1, z1, x2, z2, s.x1, s.z1, s.x2, s.z2);
      if (crossing) {
        const trimmedLen = Math.hypot(crossing.x - x1, crossing.z - z1);
        if (trimmedLen < length) { length = trimmedLen; x2 = crossing.x; z2 = crossing.z; hit = true; }
      }
    }
    if (length < 10) return null;
    return { x1, z1, x2, z2, angle, length, cls, hit };
  }

  // Minor side streets peel off either side of a just-placed major segment
  // at intervals along it, queued for the same drain loop to grow further.
  function spawnMinorBranches(placed, angle) {
    for (let d = rand(16, 26); d < placed.length - 10; d += rand(22, 36)) {
      const bx = placed.x1 + Math.cos(angle) * d, bz = placed.z1 + Math.sin(angle) * d;
      [Math.PI / 2, -Math.PI / 2].forEach((turn) => {
        if (cityRng() < 0.6) queue.push({ x: bx, z: bz, angle: angle + turn + rand(-0.12, 0.12), length: rand(28, 65), cls: 'minor', depth: 0 });
      });
    }
  }

  // Grows the major network only: continues/forks 'major' queue entries,
  // does NOT spawn minor branches — those wait until every major road has
  // its final, post-roundabout-trim geometry, so a minor street is never
  // anchored to a point a later trim pulls out from under it.
  function drainMajors(limit) {
    let guard = 0;
    while (queue.length && segments.length < limit && guard++ < 8000) {
      const seg = queue.shift();
      const placed = placeAndTrim(seg.x, seg.z, seg.angle, seg.length, seg.cls);
      if (!placed) continue;
      placed.deadEnd = false;
      segments.push(placed);
      if (!placed.hit && cityRng() < 0.85 && seg.depth < 10) {
        queue.push({ x: placed.x2, z: placed.z2, angle: seg.angle + rand(-0.18, 0.18), length: rand(110, 200) * Math.pow(0.9, seg.depth), cls: 'major', depth: seg.depth + 1 });
      }
      if (!placed.hit && cityRng() < 0.22 && seg.depth < 10) {
        const turn = cityRng() < 0.5 ? Math.PI / 2 : -Math.PI / 2;
        queue.push({ x: placed.x2, z: placed.z2, angle: seg.angle + turn + rand(-0.2, 0.2), length: rand(90, 170), cls: 'major', depth: seg.depth + 1 });
      }
    }
  }

  // Drains 'minor' queue entries only (run after every major is finalized).
  function drainMinors(limit) {
    let guard = 0;
    while (queue.length && segments.length < limit && guard++ < 8000) {
      const seg = queue.shift();
      const placed = placeAndTrim(seg.x, seg.z, seg.angle, seg.length, seg.cls);
      if (!placed) continue;
      segments.push(placed);
      // Minor roads shrink and get less likely to continue each
      // generation; one that stops without hitting anything is a real
      // dead end and gets a cul-de-sac bulb when it's drawn.
      let continued = false;
      if (!placed.hit && cityRng() < 0.55 && seg.depth < 3) {
        queue.push({ x: placed.x2, z: placed.z2, angle: seg.angle + rand(-0.3, 0.3), length: placed.length * rand(0.6, 0.9), cls: 'minor', depth: seg.depth + 1 });
        continued = true;
      }
      if (!placed.hit && cityRng() < 0.3 && seg.depth < 2) {
        const turn = cityRng() < 0.5 ? Math.PI / 2 : -Math.PI / 2;
        queue.push({ x: placed.x2, z: placed.z2, angle: seg.angle + turn + rand(-0.2, 0.2), length: rand(24, 50), cls: 'minor', depth: seg.depth + 1 });
        continued = true;
      }
      placed.deadEnd = !placed.hit && !continued;
    }
  }

  // ---- Phase 1: radial spokes out of the one central point ----
  const SPOKE_COUNT = 8;
  for (let i = 0; i < SPOKE_COUNT; i++) {
    const angle = (i / SPOKE_COUNT) * Math.PI * 2 + rand(-0.1, 0.1); // mostly even, slightly organic
    queue.push({ x: 0, z: 0, angle, length: rand(150, 240), cls: 'major', depth: 0 });
  }
  drainMajors(280);

  // ---- Phase 2: ring roads around that same center, tying every spoke
  // they reach into one mesh instead of leaving them as separate arms ----
  const RING_RADII = [150, 300, 450];
  RING_RADII.forEach((radius) => {
    const vertexCount = 10 + Math.round(radius / 60);
    const startAngle = rand(0, (Math.PI * 2) / vertexCount);
    let prevX = null, prevZ = null;
    for (let i = 0; i <= vertexCount; i++) {
      const a = startAngle + (i / vertexCount) * Math.PI * 2;
      const rr = radius + rand(-18, 18); // organic wobble, not a perfect circle
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      if (prevX !== null) {
        const angle = Math.atan2(z - prevZ, x - prevX);
        const length = Math.hypot(x - prevX, z - prevZ);
        const placed = placeAndTrim(prevX, prevZ, angle, length, 'major');
        if (placed) { placed.deadEnd = false; segments.push(placed); }
      }
      prevX = x; prevZ = z;
    }
  });

  // ---- Roundabouts: cluster major-road endpoints that land within a few
  // meters of each other (the network's real junctions); 3+ roads meeting
  // gets a roundabout, with those roads pulled back to its rim. This
  // mutates the major segments' endpoints, which is exactly why minor
  // streets haven't been spawned yet — they'll anchor to the result of
  // this, not to geometry that's about to move. ----
  const majorSegs = segments.filter((s) => s.cls === 'major');
  const roundabouts = [];
  clusterEndpoints(majorSegs, 10).filter((g) => g.length >= 3).forEach((group) => {
    const cx = group.reduce((s, p) => s + p.x, 0) / group.length;
    const cz = group.reduce((s, p) => s + p.z, 0) / group.length;
    const radius = Math.min(42, 15 + 3 * group.length);
    group.forEach((p) => {
      const s = majorSegs[p.i];
      const farX = p.end === 1 ? s.x2 : s.x1, farZ = p.end === 1 ? s.z2 : s.z1;
      const dx = farX - cx, dz = farZ - cz;
      const dist = Math.hypot(dx, dz) || 1;
      // -4 (not +N): the road's end needs to land *inside* the ring's
      // outer edge so the asphalt overlaps it, not past it — the previous
      // "+6" put a 6m strip of bare grass between every road and every
      // roundabout it was supposed to join.
      const nx = cx + (dx / dist) * (radius - 4), nz = cz + (dz / dist) * (radius - 4);
      if (p.end === 1) { s.x1 = nx; s.z1 = nz; } else { s.x2 = nx; s.z2 = nz; }
    });
    roundabouts.push({ cx, cz, radius });
  });
  // Endpoints just moved — refresh each segment's length to match before
  // anything (minor-branch spacing, rendering) relies on it again.
  majorSegs.forEach((s) => { s.length = Math.hypot(s.x2 - s.x1, s.z2 - s.z1); });

  // ---- Phase 3: minor side streets, spawned off the now-final majors ----
  majorSegs.filter((s) => s.length >= 8).forEach((s) => spawnMinorBranches(s, s.angle));
  drainMinors(MAX_SEGMENTS);

  return { segments, roundabouts };
}

// Groups segment endpoints that land within `radius` of each other — these
// are the network's junctions. A group of 3+ major-road endpoints is where
// a roundabout goes instead of a plain crossing.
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

// Drops (a) any segment too short to leave visible asphalt once drawn —
// it would have no road texture on screen at all — and (b) every segment
// that isn't part of the one network everything else belongs to, treating
// each roundabout as uniting every road trimmed back to its rim.
function pruneToMainConnectedNetwork(rawSegments, roundabouts) {
  const segs = rawSegments.filter((s) => Math.hypot(s.x2 - s.x1, s.z2 - s.z1) >= (s.cls === 'major' ? 8 : 5));
  const n = segs.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
  function union(a, b) { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; }

  const TOUCH_DIST = 2.5;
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

const grown = growRoadNetwork();
const { segments: NETWORK, roundabouts: ROUNDABOUTS } = pruneToMainConnectedNetwork(grown.segments, grown.roundabouts);
const majorSegs = NETWORK.filter((s) => s.cls === 'major');
const minorSegs = NETWORK.filter((s) => s.cls === 'minor');

ROUNDABOUTS.forEach(({ cx, cz, radius }) => {
  const ring = buildRoundabout(radius, CROSS_STREET_W + 2);
  ring.position.set(cx, 0, cz);
  ROAD_GROUP.add(ring);
});

majorSegs.forEach((s) => {
  placeDualCarriageway(s.x1, s.z1, s.x2, s.z2, AVENUE_CARRIAGE_W);
});
minorSegs.forEach((s) => {
  placeLocalStreet(s.x1, s.z1, s.x2, s.z2, LOCAL_STREET_W);
  if (s.deadEnd) placeCulDeSacBulb(s.x2, s.z2, LOCAL_STREET_W * 0.85);
});

window.abjRoadNetwork = NETWORK;
window.abjRoundabouts = ROUNDABOUTS;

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
