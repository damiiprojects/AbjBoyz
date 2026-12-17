// Abj Boyz map — real 3D now (Three.js), not a hand-rolled 2D canvas
// isometric projection. Everything placed here uses plain world meters:
// X = east/west, Z = north/south (the ground plane), Y = up. The camera's
// own fixed orientation (45° yaw, ~26.565° elevation) does the "isometric"
// skewing for us — nothing here needs to fake it with 2D math anymore.
import * as THREE from './vendor/three.module.js';
import * as BufferGeometryUtils from './vendor/BufferGeometryUtils.js';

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
  groundMesh.visible = mapPlaneVisible;
  scene.add(groundMesh);
  mapImageLoaded = true;
  requestRender();
}, undefined, () => console.error('Abuja map image failed to load'));

// Fallback ground grid shown until the map texture loads.
const gridFallback = new THREE.GridHelper(2800, 140, 0x4a9a2a, 0x6bbf3d);
scene.add(gridFallback);
textureLoader.manager.onLoad = () => {};

// ---- Map-plane visibility toggle — so whatever's being built can be
// inspected without the textured ground underneath it. Wired to a real
// button (#map-toggle-btn) as well as a window hook for debugging. ----
let mapPlaneVisible = true;
function setMapPlaneVisible(visible) {
  mapPlaneVisible = visible;
  if (groundMesh) groundMesh.visible = visible;
  gridFallback.visible = visible && !groundMesh;
  const btn = document.getElementById('map-toggle-btn');
  if (btn) btn.textContent = visible ? 'Hide Map' : 'Show Map';
  requestRender();
}
window.abjSetMapVisible = setMapPlaneVisible;
window.abjToggleMap = () => setMapPlaneVisible(!mapPlaneVisible);
document.getElementById('map-toggle-btn')?.addEventListener('click', () => setMapPlaneVisible(!mapPlaneVisible));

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

// ---- Building-block kit -----------------------------------------------
// Every future model (landmarks included) is assembled ONLY from these 7
// primitives — no freeform/custom ExtruteGeometry shapes. Each factory
// returns a THREE.Mesh already shadow-configured; position/rotate/scale it
// after creation, same as any mesh. Keep real-world proportions in mind:
// these take real meters, matching the meters-everywhere convention used
// for the map/roads/landmarks.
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

// ---- Roads layer, built ONLY from the BLOCKS kit (lego-style), not a
// freeform extruded shape. docs/assets/roads.json holds:
//   - segments: straight pieces of the real road centerline (traced from
//     the map texture via skeletonization — see the road-building Python
//     pipeline notes), each {a:[x,z], b:[x,z], width} in true world meters.
//   - poles: [x,z] positions for street-light poles along the road, spaced
//     ~45m apart, alternating sides.
// For each segment we build, from BLOCKS.cuboid alone:
//   - one wide flat cuboid: the black asphalt slab
//   - one slim cuboid down the centerline: the white dashed lane line
//   - two slim cuboids along the edges: the white border lines
// Each category (slabs / center-lines / borders) is merged into ONE mesh
// for the whole map (BufferGeometryUtils.mergeGeometries) so this doesn't
// cost hundreds of draw calls. Poles are a cylinder (post) + a small cuboid
// (lamp head) per pole, also merged per-part.
const roadsGroup = new THREE.Group();
scene.add(roadsGroup);
window.abjRoadsGroup = roadsGroup; // debug hook

const ROAD_SURFACE_Y = 0.15;
const ROAD_HEIGHT = 0.3;
const LINE_HEIGHT = 0.06; // sits just above the asphalt, no z-fighting
const LINE_WIDTH = 0.35;

function flatSegmentGeometry(ax, az, bx, bz, width, thickness, yCenter) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return null;
  const geo = new THREE.BoxGeometry(len, thickness, width);
  const angle = Math.atan2(dz, dx);
  // Box's local X is "length" — rotate about Y so it points along (dx,dz),
  // then move to the segment's midpoint.
  geo.rotateY(-angle);
  geo.translate((ax + bx) / 2, yCenter, (az + bz) / 2);
  return geo;
}

fetch('assets/roads.json')
  .then(r => r.json())
  .then(data => {
    const slabGeoms = [], centerGeoms = [], borderGeoms = [];
    for (const seg of data.segments) {
      const [ax, az] = seg.a, [bx, bz] = seg.b;
      const slab = flatSegmentGeometry(ax, az, bx, bz, seg.width, ROAD_HEIGHT, ROAD_SURFACE_Y);
      if (slab) slabGeoms.push(slab);
      const center = flatSegmentGeometry(ax, az, bx, bz, LINE_WIDTH, LINE_HEIGHT, ROAD_SURFACE_Y + ROAD_HEIGHT / 2 + LINE_HEIGHT / 2);
      if (center) centerGeoms.push(center);
      // Two border lines, offset to each edge of the slab width.
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len > 0.01) {
        const px = -dz / len, pz = dx / len; // unit perpendicular
        const off = seg.width / 2 - LINE_WIDTH / 2 - 0.15;
        for (const side of [-1, 1]) {
          const ox = px * off * side, oz = pz * off * side;
          const border = flatSegmentGeometry(ax + ox, az + oz, bx + ox, bz + oz, LINE_WIDTH, LINE_HEIGHT, ROAD_SURFACE_Y + ROAD_HEIGHT / 2 + LINE_HEIGHT / 2);
          if (border) borderGeoms.push(border);
        }
      }
    }
    if (slabGeoms.length) {
      const merged = BufferGeometryUtils.mergeGeometries(slabGeoms);
      const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0x33363a, roughness: 0.9 }));
      mesh.receiveShadow = true;
      roadsGroup.add(mesh);
    }
    if (centerGeoms.length) {
      const merged = BufferGeometryUtils.mergeGeometries(centerGeoms);
      const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.7 }));
      roadsGroup.add(mesh);
    }
    if (borderGeoms.length) {
      const merged = BufferGeometryUtils.mergeGeometries(borderGeoms);
      const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.7 }));
      roadsGroup.add(mesh);
    }

    // Poles: a grey post (cylinder) + a dark lamp head (cuboid) on top,
    // built from BLOCKS geometry but merged for performance.
    const POLE_HEIGHT = 9;
    const postGeoms = [], headGeoms = [];
    for (const [px, pz] of (data.poles || [])) {
      const post = new THREE.CylinderGeometry(0.18, 0.22, POLE_HEIGHT, 8);
      post.translate(px, POLE_HEIGHT / 2, pz);
      postGeoms.push(post);
      const head = new THREE.BoxGeometry(0.6, 0.4, 1.6);
      head.translate(px, POLE_HEIGHT + 0.2, pz);
      headGeoms.push(head);
    }
    if (postGeoms.length) {
      const merged = BufferGeometryUtils.mergeGeometries(postGeoms);
      const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.6, metalness: 0.3 }));
      mesh.castShadow = true;
      roadsGroup.add(mesh);
    }
    if (headGeoms.length) {
      const merged = BufferGeometryUtils.mergeGeometries(headGeoms);
      const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.5 }));
      mesh.castShadow = true;
      roadsGroup.add(mesh);
    }

    requestRender();
  })
  .catch(() => { /* roads layer is optional decoration; game still works without it */ });

// ---- Render loop (on-demand, same pattern as the old 2D version) ----
let renderQueued = false;
function render() {
  if (groundMesh && mapPlaneVisible) gridFallback.visible = false;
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
