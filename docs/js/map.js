// Abj Boyz map — a hand-composed isometric scene, not real-world map data.
// Every road, building and tree placement below was chosen deliberately for
// how it reads visually, the way a level designer would lay out a scene —
// not derived from OpenStreetMap, which produced chaotic, incoherent results.
//
// Render is on-demand (redraw triggered by pan/zoom/data changes), not a
// perpetual loop — that was real, measurable waste before.

const PX_PER_METER = 2.4;

// The classic "2:1" isometric/dimetric angle (arctan(0.5) ≈ 26.565°) used by
// nearly every mobile city-builder — flatter than true 30° isometric, which
// is what made the earlier version read as a slightly different "angle"
// than the reference.
const ISO_ANGLE = Math.atan(0.5);
function metersToIso(x, y) {
  return {
    isoX: (x - y) * Math.cos(ISO_ANGLE),
    isoY: (x + y) * Math.sin(ISO_ANGLE),
  };
}

const ROOF_COLORS = ['#5B8FD4', '#D4574F', '#E8C14B', '#C9A876', '#8FA695', '#A567C6'];
function colorForId(id) { return ROOF_COLORS[id % ROOF_COLORS.length]; }
function darken(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.floor(((n >> 16) & 255) * amount));
  const g = Math.max(0, Math.floor(((n >> 8) & 255) * amount));
  const b = Math.max(0, Math.floor((n & 255) * amount));
  return `rgb(${r},${g},${b})`;
}

// ---- Real Abuja map image, laid flat as a textured ground plane ----
// Baked into the repo as a local asset (docs/assets/abuja-map.jpg) instead
// of fetched from a third-party host at runtime — no external dependency,
// nothing that can go down or rate-limit us.
//
// This file was built by screenshotting OpenStreetMap.org directly (9 tiles
// in a 3x3 grid, each a precise lat/lng step apart so they tile with zero
// overlap/gap) and stitching them into one image — same recipe works for
// any other area/zoom, it's just a matter of re-running it.
// Centered on the Three Arms Zone / CBD, zoom 17, 3x3 grid of 700px tiles.
const MAP_CENTER_LAT = 9.0579;
const MAP_CENTER_LNG = 7.4951;
const MAP_ZOOM = 17;
const MAP_TILE_PX = 700;   // each captured tile, before stitching
const MAP_GRID = 3;        // 3x3 tiles
const MAP_IMAGE_SIZE = MAP_TILE_PX * MAP_GRID; // 2100px, the stitched image

// Converts the capture's pixel size into real-world meters at this
// zoom/latitude (standard Web Mercator meters-per-pixel formula), so the
// image can be drawn at the correct scale in our meter coordinate system.
const metersPerPixel = (156543.03392 * Math.cos((MAP_CENTER_LAT * Math.PI) / 180)) / Math.pow(2, MAP_ZOOM);
const mapWorldSizeMeters = MAP_IMAGE_SIZE * metersPerPixel;

const mapImage = new Image();
let mapImageLoaded = false;
mapImage.onload = () => { mapImageLoaded = true; requestRender(); };
mapImage.onerror = () => { console.error('Abuja map image failed to load — showing grid fallback'); };
mapImage.src = 'assets/abuja-map.jpg';

// Draws the map image as a flat, textured plane skewed into the isometric
// view — this works because our iso projection is a pure affine transform,
// so the canvas's native transform matrix can do the skewing in one call
// instead of warping pixels manually.
function drawMapPlane() {
  const w = container.clientWidth, h = container.clientHeight;
  const s = PX_PER_METER * view.scale;
  const cosA = Math.cos(ISO_ANGLE), sinA = Math.sin(ISO_ANGLE);
  ctx.save();
  ctx.translate(w / 2 + view.offsetX, h / 2 + view.offsetY);
  ctx.transform(s * cosA, s * sinA, -s * cosA, s * sinA, 0, 0);
  const half = mapWorldSizeMeters / 2;
  ctx.drawImage(mapImage, -half, -half, mapWorldSizeMeters, mapWorldSizeMeters);
  ctx.restore();
}

// ---- Canvas + view state ----
const container = document.getElementById('scene-container');
const canvas = document.createElement('canvas');
canvas.style.width = '100%';
canvas.style.height = '100%';
canvas.style.touchAction = 'none';
container.appendChild(canvas);
const ctx = canvas.getContext('2d');

let view = { offsetX: 0, offsetY: 0, scale: 1 };
let data = { buildings: [], roads: [], water: [], parks: [] };
let trees = [];

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = container.clientWidth * dpr;
  canvas.height = container.clientHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  requestRender();
}
window.addEventListener('resize', resize);

function screenOf(isoX, isoY, extraYOffsetMeters = 0) {
  const w = container.clientWidth, h = container.clientHeight;
  return {
    x: w / 2 + (isoX * PX_PER_METER * view.scale) + view.offsetX,
    y: h / 2 + (isoY * PX_PER_METER * view.scale) - (extraYOffsetMeters * PX_PER_METER * view.scale) + view.offsetY,
  };
}

// ---- Hand-authored scene ----
let nextBuildingId = 1;
function rectBuilding(cx, cy, w, h, rotationDeg, levels) {
  const rot = (rotationDeg * Math.PI) / 180;
  const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]];
  const pts = corners.map(([dx, dy]) => {
    const x = cx + dx * Math.cos(rot) - dy * Math.sin(rot);
    const y = cy + dx * Math.sin(rot) + dy * Math.cos(rot);
    return metersToIso(x, y);
  });
  return { id: nextBuildingId++, pts, levels };
}
function roadFromPoints(points, type) {
  return { pts: points.map(([x, y]) => metersToIso(x, y)), type };
}
function waterFromPoints(points, closed) {
  return { pts: points.map(([x, y]) => metersToIso(x, y)), closed };
}

function buildScene() {
  // Intentionally empty — plain green ground only for now. Roads, buildings
  // and trees/grass get added back deliberately, one layer at a time.
  // The helpers below (rectBuilding, roadFromPoints, waterFromPoints,
  // scatterTrees) are already written and ready for when that starts.
}

// ---- Procedural tree scattering, avoiding our own hand-placed geometry ----
function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].isoX, yi = poly[i].isoY, xj = poly[j].isoX, yj = poly[j].isoY;
    const intersect = ((yi > pt.isoY) !== (yj > pt.isoY)) &&
      (pt.isoX < (xj - xi) * (pt.isoY - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}
function distToSegment(pt, a, b) {
  const dx = b.isoX - a.isoX, dy = b.isoY - a.isoY;
  const lenSq = dx * dx + dy * dy || 1;
  let t = ((pt.isoX - a.isoX) * dx + (pt.isoY - a.isoY) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const px = a.isoX + t * dx, py = a.isoY + t * dy;
  return Math.hypot(pt.isoX - px, pt.isoY - py);
}
function nearAnyRoad(pt, bufferMeters) {
  for (const road of data.roads) {
    for (let i = 0; i < road.pts.length - 1; i++) {
      if (distToSegment(pt, road.pts[i], road.pts[i + 1]) < bufferMeters) return true;
    }
  }
  return false;
}
function scatterTrees() {
  const spacing = 16;
  const span = 300;
  for (let x = -span; x < span; x += spacing) {
    for (let y = -span; y < span; y += spacing) {
      if (Math.random() > 0.4) continue;
      const jitterX = x + (Math.random() - 0.5) * spacing;
      const jitterY = y + (Math.random() - 0.5) * spacing;
      const pt = metersToIso(jitterX, jitterY);
      if (nearAnyRoad(pt, 7)) continue;
      if (data.buildings.some(b => pointInPolygon(pt, b.pts))) continue;
      trees.push(pt);
    }
  }
}

// ---- Drawing ----
function drawPolyline(pts, strokeStyle, width, dashed) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = width;
  if (dashed) ctx.setLineDash([width * 0.6, width * 0.8]);
  ctx.beginPath();
  pts.forEach((p, i) => {
    const s = screenOf(p.isoX, p.isoY);
    if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
  });
  ctx.stroke();
  ctx.restore();
}
function drawBuilding(b) {
  const height = Math.max(6, Math.min((b.levels || 1) * 3.6, 24));
  const roof = colorForId(b.id);
  const wall = darken(roof, 0.55);
  for (let i = 0; i < b.pts.length - 1; i++) {
    const a = b.pts[i], c = b.pts[i + 1];
    const aBase = screenOf(a.isoX, a.isoY, 0);
    const cBase = screenOf(c.isoX, c.isoY, 0);
    const aTop = screenOf(a.isoX, a.isoY, height);
    const cTop = screenOf(c.isoX, c.isoY, height);
    ctx.beginPath();
    ctx.moveTo(aBase.x, aBase.y);
    ctx.lineTo(cBase.x, cBase.y);
    ctx.lineTo(cTop.x, cTop.y);
    ctx.lineTo(aTop.x, aTop.y);
    ctx.closePath();
    ctx.fillStyle = wall;
    ctx.fill();
  }
  ctx.beginPath();
  b.pts.forEach((p, i) => {
    const s = screenOf(p.isoX, p.isoY, height);
    if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
  ctx.fillStyle = roof;
  ctx.fill();
  ctx.strokeStyle = darken(roof, 0.75);
  ctx.lineWidth = 1;
  ctx.stroke();
}
function drawTree(pt) {
  const s = screenOf(pt.isoX, pt.isoY);
  const r = 5 * view.scale;
  ctx.beginPath();
  ctx.ellipse(s.x, s.y + r * 1.4, r * 0.5, r * 0.25, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.15)';
  ctx.fill();
  ctx.fillStyle = '#5A3A22';
  ctx.fillRect(s.x - r * 0.1, s.y, r * 0.2, r * 0.9);
  ctx.beginPath();
  ctx.arc(s.x, s.y - r * 0.3, r, 0, Math.PI * 2);
  ctx.fillStyle = '#4FA83D';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(s.x - r * 0.3, s.y - r * 0.5, r * 0.6, 0, Math.PI * 2);
  ctx.fillStyle = '#5FBF4D';
  ctx.fill();
}

const ROAD_WIDTH = { primary: 8, secondary: 6, residential: 4 };
function avgIsoY(pts) { return pts.reduce((s, p) => s + p.isoY, 0) / pts.length; }

// Ground grid — proves the isometric tilt visually (a flat color fill looks
// identical from any angle; a grid of lines receding into the distance is
// what actually shows the camera is angled), and doubles as a real tile base.
function drawGroundGrid() {
  const span = 400, spacing = 20;
  ctx.save();
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  for (let x = -span; x <= span; x += spacing) {
    const isoA = metersToIso(x, -span), isoB = metersToIso(x, span);
    const a = screenOf(isoA.isoX, isoA.isoY), b = screenOf(isoB.isoX, isoB.isoY);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  for (let y = -span; y <= span; y += spacing) {
    const isoA = metersToIso(-span, y), isoB = metersToIso(span, y);
    const a = screenOf(isoA.isoX, isoA.isoY), b = screenOf(isoB.isoX, isoB.isoY);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.restore();
}

function render() {
  const w = container.clientWidth, h = container.clientHeight;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#7ED321';
  ctx.fillRect(0, 0, w, h);
  if (mapImageLoaded) drawMapPlane(); else drawGroundGrid();

  for (const road of data.roads) {
    const width = (ROAD_WIDTH[road.type] || 4) * view.scale;
    drawPolyline(road.pts, '#3A3A3A', width + 2, false);
    drawPolyline(road.pts, '#5A5A5A', width, false);
    if (width > 5) drawPolyline(road.pts, '#E8E8E8', 1.2, true);
  }
  for (const wtr of data.water) {
    drawPolyline(wtr.pts, '#4FC3F7', 7 * view.scale, false);
  }
  for (const t of trees) drawTree(t);

  const sortedBuildings = [...data.buildings].sort((a, b) => avgIsoY(a.pts) - avgIsoY(b.pts));
  for (const b of sortedBuildings) drawBuilding(b);

  if (window.abjRemotePlayers) {
    for (const meta of Object.values(window.abjRemotePlayers)) {
      const iso = metersToIso(meta.dx || 0, meta.dy || 0);
      const s = screenOf(iso.isoX, iso.isoY);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 10, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(212,175,82,0.3)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#D4AF52';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (meta.label) {
        ctx.fillStyle = '#F3EAD3';
        ctx.font = '10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(meta.label, s.x, s.y - 12);
      }
    }
  }

  const center = screenOf(0, 0);
  ctx.beginPath();
  ctx.arc(center.x, center.y, 14, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(79,195,247,0.35)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(center.x, center.y, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#2196F3';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.stroke();
}

let renderQueued = false;
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { render(); renderQueued = false; });
}
window.abjRequestRender = requestRender;

// ---- Pan + zoom (pointer events unify mouse and touch) ----
let dragging = false, lastX = 0, lastY = 0;
const pointers = new Map();
let pinchStartDist = null, pinchStartScale = 1;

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
    view.offsetX += e.clientX - lastX;
    view.offsetY += e.clientY - lastY;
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
buildScene();
requestRender();
