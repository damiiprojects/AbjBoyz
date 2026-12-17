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

// A "curved cuboid" — a flat ring-sector (annulus segment) extruded to a
// thickness, i.e. a box bent smoothly along an arc instead of chained
// straight boxes meeting at angles. Built by hand (no ExtrudeGeometry) as a
// loft between an inner and outer arc, so it's still just a bent box.
function curvedCuboidGeometry(innerRadius, outerRadius, startAngle, endAngle, height, segments) {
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
    const outN = [Math.cos(midT), 0, Math.sin(midT)];
    quad(outerBot[i], outerTop[i], outerTop[i + 1], outerBot[i + 1], outN);
    const inN = [-Math.cos(midT), 0, -Math.sin(midT)];
    quad(innerBot[i + 1], innerTop[i + 1], innerTop[i], innerBot[i], inN);
  }
  if (Math.abs(endAngle - startAngle) < Math.PI * 2 - 1e-4) {
    const n0 = [Math.sin(startAngle), 0, -Math.cos(startAngle)];
    quad(innerBot[0], innerTop[0], outerTop[0], outerBot[0], n0);
    const n1 = [-Math.sin(endAngle), 0, Math.cos(endAngle)];
    quad(outerBot[n], outerTop[n], innerTop[n], innerBot[n], n1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

// ---- Building-block kit -----------------------------------------------
// Every future model is assembled ONLY from these 7 primitives, plus the
// curved cuboid above for bent road pieces — no other freeform/custom
// shapes. Each factory returns a THREE.Mesh already shadow-configured;
// position/rotate/scale it after creation.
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
  curvedCuboid(innerRadius, outerRadius, startAngle, endAngle, height, color, opts) {
    const segments = (opts && opts.segments) || 32;
    return BLOCKS._mesh(curvedCuboidGeometry(innerRadius, outerRadius, startAngle, endAngle, height, segments), color, opts);
  },
  _mesh(geo, color, opts) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: (opts && opts.roughness) ?? 0.6, metalness: (opts && opts.metalness) ?? 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  },
};

// ---- Districts: "Pinnacle Hills" + a second town down the highway ------
// Reimagined districts only (per Dami's call) — not a 1:1 Abuja trace.
// Loosely in the spirit of Maitama's grand roundabout-and-boulevard layout,
// but built as if money ran the country: an oversized central roundabout,
// dual-carriageway boulevards with planted medians radiating out of it, a
// smooth ring road tying every spoke together, and residential cul-de-sacs
// branching off the ring, each capped with a proper turnaround circle.
// Scaled up so the roads clearly dwarf the player marker, and every curve —
// roundabout, ring, turnarounds — is one continuous curved-cuboid piece
// (a box bent along an arc), not chained straight boxes meeting at angles.
// Built entirely from BLOCKS primitives — no other freeform geometry.
const districtGroup = new THREE.Group();
districtGroup.name = 'districts';
scene.add(districtGroup);

const ASPHALT = 0x34373c;
const LINE_WHITE = 0xf0f0ec;
const GRASS = 0x3f8f3f;
const GOLD = 0xd4af52;
const POLE_POST = 0x8a8d90;
const POLE_HEAD = 0x2b2b2b;

// Cross-section proportions are real highway-design numbers (3.5m Nigerian
// lane width, real median/curb/line-paint widths), all lifted by the same
// WORLD_SCALE so the ratios between lane/median/curb/marking stay exactly
// real-world while the whole road still reads bigger than the player
// marker. Only the overall layout (roundabout size, block spacing) is
// separately exaggerated for the "if money ran the country" premise.
const WORLD_SCALE = 3;
const LANE_W = 3.5 * WORLD_SCALE;
const CARRIAGE_W = LANE_W * 3; // 3 lanes per direction on the boulevards
const MEDIAN_W = 4.5 * WORLD_SCALE; // planted median — real ones run 3-6m
const CULDESAC_LEN = 240, CULDESAC_TURN_R = 40;

const ROAD_SURFACE_Y = 0.3, ROAD_HEIGHT = 0.6;
const LINE_HEIGHT = 0.1, LINE_WIDTH = 0.15 * WORLD_SCALE; // real lane paint ~15cm
const LINE_Y = ROAD_SURFACE_Y + ROAD_HEIGHT / 2 + LINE_HEIGHT / 2;
const MEDIAN_Y = ROAD_SURFACE_Y + 0.1, MEDIAN_HEIGHT = 0.8;
const CURB_W = 1.8 * WORLD_SCALE, CURB_HEIGHT = 0.15 * WORLD_SCALE, CURB_COLOR = 0xb7b3a8;
const CURB_Y = ROAD_SURFACE_Y + ROAD_HEIGHT / 2 + CURB_HEIGHT / 2;
// Real broken-centerline rhythm (MUTCD-style ~1:2 paint-to-gap), scaled up.
const DASH_LEN = 3 * WORLD_SCALE, DASH_GAP = 6 * WORLD_SCALE;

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

function addSlabChain(points, width, thickness, yCenter, color, opts) {
  const { cast = true } = opts || {};
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    if (Math.hypot(bx - ax, bz - az) < 0.01) continue;
    const mesh = BLOCKS._mesh(flatSlabGeometry(ax, az, bx, bz, width, thickness, yCenter), color);
    // Flat road surfaces at this scale: avoid self-shadow acne. Thin paint
    // markings don't need to cast a shadow at all (they'd just fleck the
    // asphalt next to them with tiny slivers of shadow).
    mesh.receiveShadow = false;
    mesh.castShadow = cast;
    districtGroup.add(mesh);
  }
}

// A broken (dashed) center line along a straight segment — real roads don't
// paint a solid stripe down the middle of a two-way lane.
function addDashedStraightLine(ax, az, bx, bz, color) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  const ux = dx / len, uz = dz / len;
  for (let d = 0; d < len; d += DASH_LEN + DASH_GAP) {
    const d2 = Math.min(d + DASH_LEN, len);
    addSlabChain([[ax + ux * d, az + uz * d], [ax + ux * d2, az + uz * d2]], LINE_WIDTH, LINE_HEIGHT, LINE_Y, color, { cast: false });
  }
}

// Straight road (used for spokes and cul-de-sac stubs — genuinely straight,
// so a chained box is already perfectly smooth; no curve needed). Built with
// real proportions: solid edge lines, a broken center line, and curbs
// marking a real edge between asphalt and grass.
function addStraightRoad(points, width, opts) {
  const { withCenterLine = true, withBorders = true, withCurbs = true } = opts || {};
  addSlabChain(points, width, ROAD_HEIGHT, ROAD_SURFACE_Y, ASPHALT);
  if (withCenterLine) {
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, az] = points[i], [bx, bz] = points[i + 1];
      addDashedStraightLine(ax, az, bx, bz, LINE_WHITE);
    }
  }
  if (withBorders) {
    const inset = width / 2 - LINE_WIDTH / 2 - 0.3;
    addSlabChain(offsetPolyline(points, inset), LINE_WIDTH, LINE_HEIGHT, LINE_Y, LINE_WHITE, { cast: false });
    addSlabChain(offsetPolyline(points, -inset), LINE_WIDTH, LINE_HEIGHT, LINE_Y, LINE_WHITE, { cast: false });
  }
  if (withCurbs) {
    const curbInset = width / 2 + CURB_W / 2;
    addSlabChain(offsetPolyline(points, curbInset), CURB_W, CURB_HEIGHT, CURB_Y, CURB_COLOR, { cast: false });
    addSlabChain(offsetPolyline(points, -curbInset), CURB_W, CURB_HEIGHT, CURB_Y, CURB_COLOR, { cast: false });
  }
}

// Curved road — a roundabout, ring road, or turnaround circle — built as one
// continuous curved-cuboid annulus-sector per layer (slab/centerline/
// borders/curbs), so the whole arc is seamless rather than a chain of flat
// facets. Real roundabouts carry no center line at all (handled by the
// caller passing withCenterLine: false); a ring road's center line is
// broken the same way a straight road's is.
function addCurvedRoad(cx, cz, radius, width, opts) {
  const { withCenterLine = true, withBorders = true, withCurbs = true, startAngle = 0, endAngle = Math.PI * 2, segments = 96 } = opts || {};
  const halfW = width / 2;
  // Roundabouts/ring roads physically overlap the straight boulevards that
  // run into them (same as a real junction). Lifting the curved slab a
  // hair above the straight ones resolves that overlap instead of leaving
  // two coplanar surfaces to z-fight over every pixel.
  const Y_EPS = 0.05;
  const place = (mesh, y, cast) => {
    mesh.position.set(cx, y, cz);
    mesh.receiveShadow = false;
    mesh.castShadow = cast;
    districtGroup.add(mesh);
  };
  place(BLOCKS.curvedCuboid(radius - halfW, radius + halfW, startAngle, endAngle, ROAD_HEIGHT, ASPHALT, { segments }), ROAD_SURFACE_Y + Y_EPS, true);
  if (withCenterLine) {
    const aDash = DASH_LEN / radius, aGap = DASH_GAP / radius;
    for (let a = startAngle; a < endAngle - 1e-6; a += aDash + aGap) {
      const a2 = Math.min(a + aDash, endAngle);
      place(BLOCKS.curvedCuboid(radius - LINE_WIDTH / 2, radius + LINE_WIDTH / 2, a, a2, LINE_HEIGHT, LINE_WHITE, { segments: 4 }), LINE_Y + Y_EPS, false);
    }
  }
  if (withBorders) {
    const inset = halfW - LINE_WIDTH / 2 - 0.3;
    [radius - inset, radius + inset].forEach((r) => {
      place(BLOCKS.curvedCuboid(r - LINE_WIDTH / 2, r + LINE_WIDTH / 2, startAngle, endAngle, LINE_HEIGHT, LINE_WHITE, { segments }), LINE_Y + Y_EPS, false);
    });
  }
  if (withCurbs) {
    [radius - halfW - CURB_W / 2, radius + halfW + CURB_W / 2].forEach((r) => {
      place(BLOCKS.curvedCuboid(r - CURB_W / 2, r + CURB_W / 2, startAngle, endAngle, CURB_HEIGHT, CURB_COLOR, { segments }), CURB_Y, false);
    });
  }
}

function addPole(x, z) {
  const post = BLOCKS.cylinder(0.5, 0.6, 20, POLE_POST);
  post.position.set(x, 10, z);
  districtGroup.add(post);
  const head = BLOCKS.cuboid(2.2, 1.4, 5.5, POLE_HEAD);
  head.position.set(x, 21, z);
  districtGroup.add(head);
}

function placePolesAlong(points, spacing, offsetDist) {
  let dist = 0, side = 1;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    dist += Math.hypot(bx - ax, bz - az);
    if (dist >= spacing) {
      dist = 0;
      side *= -1;
      const angle = Math.atan2(bz - az, bx - ax);
      const nx = -Math.sin(angle), nz = Math.cos(angle);
      addPole(bx + nx * offsetDist * side, bz + nz * offsetDist * side);
    }
  }
}

// Builds one dual-carriageway boulevard (with planted median + lamp posts)
// between two points — shared by spokes and the inter-district highway.
function buildBoulevard(centerPts) {
  const halfGap = MEDIAN_W / 2 + CARRIAGE_W / 2;
  addStraightRoad(offsetPolyline(centerPts, -halfGap), CARRIAGE_W, { withCenterLine: true, withBorders: true });
  addStraightRoad(offsetPolyline(centerPts, halfGap), CARRIAGE_W, { withCenterLine: true, withBorders: true });
  addSlabChain(centerPts, MEDIAN_W, MEDIAN_HEIGHT, MEDIAN_Y, GRASS);
  placePolesAlong(centerPts, 160, 20);
}

function buildDistrict(cx, cz, opts) {
  const { spokes = 6, roundaboutR = 60, ringR = 600, withCulDeSacs = true, highwaySpokeIndex = -1 } = opts || {};

  // Central roundabout — one seamless curved loop, plus a grassy island and
  // a gold landmark pole at its heart. Inscribed diameter ~150m: grand, but
  // in the range real large multilane roundabouts actually reach, not an
  // arbitrary multiple of it.
  addCurvedRoad(cx, cz, roundaboutR, CARRIAGE_W, { withCenterLine: false, withBorders: true, segments: 64 });
  const islandR = 18; // real reference: Lagos's Falomo-class roundabouts run ~38m island diameter
  const island = BLOCKS.cylinder(islandR, islandR, 0.8, GRASS);
  island.position.set(cx, 0.4, cz);
  districtGroup.add(island);
  const islandPole = BLOCKS.cylinder(1.6, 1.6, 26, GOLD, { metalness: 0.4, roughness: 0.3 });
  islandPole.position.set(cx, 13, cz);
  districtGroup.add(islandPole);

  // Boulevard spokes fanning out from the roundabout to the ring road. One
  // spoke (highwaySpokeIndex) can instead be told to stop short, because its
  // boulevard continues on past the ring as the inter-district highway.
  for (let i = 0; i < spokes; i++) {
    const angle = (i / spokes) * Math.PI * 2;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const centerPts = [
      [cx + dx * roundaboutR, cz + dz * roundaboutR],
      [cx + dx * ringR, cz + dz * ringR],
    ];
    buildBoulevard(centerPts);
  }

  // Ring road — one continuous smooth loop tying every spoke together, so
  // nothing dead-ends at the roundabout. A real two-way arterial: 2 lanes.
  const RING_W = LANE_W * 2;
  addCurvedRoad(cx, cz, ringR, RING_W, { withCenterLine: true, withBorders: true, segments: 128 });

  // Residential cul-de-sacs branching off the ring, between spokes — each
  // ends in a real turnaround circle, not a stub. A real local street: 2
  // narrow lanes, no center line (too narrow to need one).
  const LOCAL_W = LANE_W * 1.6;
  if (withCulDeSacs) {
    for (let i = 0; i < spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2 + Math.PI / spokes;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const start = [cx + dx * ringR, cz + dz * ringR];
      const end = [cx + dx * (ringR + CULDESAC_LEN), cz + dz * (ringR + CULDESAC_LEN)];
      addStraightRoad([start, end], LOCAL_W, { withCenterLine: false, withBorders: true });
      addCurvedRoad(end[0], end[1], CULDESAC_TURN_R, LOCAL_W, { withCenterLine: false, withBorders: true, segments: 32 });
    }
  }

  return { cx, cz, roundaboutR, ringR, spokes };
}

// A plain street-grid town — no roundabout, no circular anything. Straight
// avenues one way, straight streets the other, crossing in ordinary
// four-way intersections, with a small square (not a circle) at the middle.
function buildGridTown(cx, cz, opts) {
  // 170m block spacing sits in the real suburban range (roughly 80-180m);
  // the street itself is a real 2-lane local collector width.
  const { spacing = 170, lines = 3, streetW = LANE_W * 2 } = opts || {};
  const half = Math.floor(lines / 2);
  const extent = spacing * (half + 1);

  for (let i = -half; i <= half; i++) {
    const x = cx + i * spacing;
    addStraightRoad([[x, cz - extent], [x, cz + extent]], streetW, { withCenterLine: true, withBorders: true });
    placePolesAlong([[x, cz - extent], [x, cz + extent]], 140, streetW / 2 + 6);
  }
  for (let i = -half; i <= half; i++) {
    const z = cz + i * spacing;
    addStraightRoad([[cx - extent, z], [cx + extent, z]], streetW, { withCenterLine: true, withBorders: true });
    placePolesAlong([[cx - extent, z], [cx + extent, z]], 140, streetW / 2 + 6);
  }

  // A small rectangular town square at the middle intersection, with a gold
  // flagpole — the town's landmark, without reaching for another circle.
  const squareSize = streetW * 3;
  const square = BLOCKS.cuboid(squareSize, 0.5, squareSize, GRASS);
  square.position.set(cx, 0.25, cz);
  square.receiveShadow = false;
  districtGroup.add(square);
  const flagpole = BLOCKS.cylinder(1.0, 1.0, 20, GOLD, { metalness: 0.4, roughness: 0.3 });
  flagpole.position.set(cx, 10, cz);
  districtGroup.add(flagpole);

  return { cx, cz, extent };
}

// Pinnacle Hills — the heart of the city. Centered off the player's spawn
// point so the spawn marker doesn't land inside the central island.
const CITY_CX = 0, CITY_CZ = -220;
const city = buildDistrict(CITY_CX, CITY_CZ, { spokes: 6, ringR: 600 });

// Pick one of the boulevards running out of the city (due east, spoke 0) and
// follow it out to a second town down the highway — a plain grid this time,
// not another roundabout-and-spokes layout.
const HIGHWAY_ANGLE = 0; // spoke 0's direction
const TOWN_CX = CITY_CX + Math.cos(HIGHWAY_ANGLE) * 2600;
const TOWN_CZ = CITY_CZ + Math.sin(HIGHWAY_ANGLE) * 2600;
const town = buildGridTown(TOWN_CX, TOWN_CZ, { lines: 3 });

// The connecting highway — same dual-carriageway boulevard style — runs
// straight from the city's roundabout edge, through (and past) its ring, all
// the way into the grid town's central street.
buildBoulevard([
  [city.cx + Math.cos(HIGHWAY_ANGLE) * city.roundaboutR, city.cz + Math.sin(HIGHWAY_ANGLE) * city.roundaboutR],
  [town.cx - town.extent, town.cz],
]);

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
