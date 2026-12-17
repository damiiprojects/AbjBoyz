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
// ---- Named landmarks: hand-drawn low-poly art for real Abuja buildings ----
// Each one is redrawn from scratch in our own low-poly style, grounded in
// real reference facts looked up beforehand (dome color, story count,
// tower count, etc) rather than a copy or trace of any photo.
// cx/cy are estimated meters from MAP_CENTER, read off where each name is
// labeled in the captured map screenshots — not survey-grade, but close
// enough for a stylized scene; easy to nudge if they look off in-game.
const LANDMARKS = [
  { type: 'mosque', cx: -587, cy: 256, label: "Abuja National Mosque" },
  { type: 'colonnade', cx: 1150, cy: 394, label: "Supreme Court" },
  { type: 'plaza', cx: 50, cy: 1132, label: "Eagle Square" },
  { type: 'officeBlock', cx: 1150, cy: -534, label: "Police HQ" },
  { type: 'brutalistTower', cx: -1050, cy: 500, label: "Sheraton Abuja" },
  { type: 'towerCluster3', cx: -1071, cy: -1077, label: "Millennium Tower" },
  { type: 'glassTowers4', cx: -880, cy: -1160, label: "NNPC Towers" },
];

// Ground shadow, the same soft dark ellipse trick drawTree already uses —
// it's what makes a shape read as sitting ON the ground instead of floating.
function drawGroundShadow(cx, cy, radiusMeters) {
  const iso = metersToIso(cx, cy);
  const s = screenOf(iso.isoX, iso.isoY, 0.1);
  const r = radiusMeters * PX_PER_METER * view.scale;
  ctx.beginPath();
  ctx.ellipse(s.x, s.y, r, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fill();
}

// Paints a grid of bright little window squares across one wall quad —
// this (plus saturated color and a firm outline) is what makes a box read
// as a building rather than a plain block, matching the game's own
// toy-bright low-poly style.
function drawWindowGrid(aBase, cBase, aTop, cTop, cols, rows, color) {
  const lerp = (p0, p1, t) => ({ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t });
  const marginX = 0.16, marginY = 0.2, padU = 0.62, padV = 0.58;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u0 = marginX + (c / cols) * (1 - 2 * marginX);
      const u1 = u0 + ((1 - 2 * marginX) / cols) * padU;
      const v0 = marginY + (r / rows) * (1 - 2 * marginY);
      const v1 = v0 + ((1 - 2 * marginY) / rows) * padV;
      const bot0 = lerp(aBase, cBase, u0), bot1 = lerp(aBase, cBase, u1);
      const top0 = lerp(aTop, cTop, u0), top1 = lerp(aTop, cTop, u1);
      const p00 = lerp(bot0, top0, v0), p10 = lerp(bot1, top1, v0);
      const p11 = lerp(bot1, top1, v1), p01 = lerp(bot0, top0, v1);
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y); ctx.lineTo(p10.x, p10.y); ctx.lineTo(p11.x, p11.y); ctx.lineTo(p01.x, p01.y);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
}

// Extrudes one rectangular mass (shared by most of the landmarks below).
// Vibrant, chunky-outlined, with an optional window grid per wall face —
// this is the shared "look" (bright saturated color + firm dark edges +
// bright windows) rather than the flat, muted boxes from the first pass.
function isoBox(cx, cy, w, h, rotDeg, baseZ, height, wallColor, roofColor, opts) {
  opts = opts || {};
  const rot = (rotDeg * Math.PI) / 180;
  const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]];
  const pts = corners.map(([dx, dy]) => {
    const x = cx + dx * Math.cos(rot) - dy * Math.sin(rot);
    const y = cy + dx * Math.sin(rot) + dy * Math.cos(rot);
    return metersToIso(x, y);
  });
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], c = pts[i + 1];
    const aBase = screenOf(a.isoX, a.isoY, baseZ), cBase = screenOf(c.isoX, c.isoY, baseZ);
    const aTop = screenOf(a.isoX, a.isoY, baseZ + height), cTop = screenOf(c.isoX, c.isoY, baseZ + height);
    ctx.beginPath();
    ctx.moveTo(aBase.x, aBase.y); ctx.lineTo(cBase.x, cBase.y); ctx.lineTo(cTop.x, cTop.y); ctx.lineTo(aTop.x, aTop.y);
    ctx.closePath();
    ctx.fillStyle = wallColor;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,20,20,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (opts.windowColor && (cBase.x - aBase.x) ** 2 + (cBase.y - aBase.y) ** 2 > 100) {
      drawWindowGrid(aBase, cBase, aTop, cTop, opts.windowCols || 4, opts.windowRows || 3, opts.windowColor);
    }
  }
  ctx.beginPath();
  pts.forEach((p, i) => {
    const s = screenOf(p.isoX, p.isoY, baseZ + height);
    if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
  ctx.fillStyle = roofColor;
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,20,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  return pts;
}

// Abuja National Mosque — gold dome, 4 minarets, white hall (confirmed via
// search). Sized to actually fill its real footprint on the map, and
// re-skinned in our own bright, saturated palette instead of a literal
// grey/beige photo-realistic one.
function drawMosque(cx, cy) {
  drawGroundShadow(cx, cy, 58);
  isoBox(cx, cy, 100, 100, 0, 0, 24, '#F6ECCB', '#FFFBEF', { windowColor: '#6FB7E8', windowCols: 6, windowRows: 2 });
  const minaretOffsets = [[-42, -42], [42, -42], [42, 42], [-42, 42]];
  for (const [dx, dy] of minaretOffsets) {
    isoBox(cx + dx, cy + dy, 7, 7, 0, 0, 62, '#FFFBEF', '#FFD23F');
  }
  const domeIso = metersToIso(cx, cy);
  const domeBase = screenOf(domeIso.isoX, domeIso.isoY, 24);
  const r = 30 * PX_PER_METER * view.scale;
  const grad = ctx.createRadialGradient(domeBase.x - r * 0.3, domeBase.y - r * 0.7, r * 0.1, domeBase.x, domeBase.y - r * 0.4, r);
  grad.addColorStop(0, '#FFE69A');
  grad.addColorStop(1, '#D9A318');
  ctx.beginPath();
  ctx.ellipse(domeBase.x, domeBase.y - r * 0.4, r, r * 0.72, 0, Math.PI, 0, true);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,20,0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// Supreme Court — dignified columned government block, in a bright civic
// blue-and-cream palette with a bold white colonnade across the front.
function drawColonnade(cx, cy) {
  drawGroundShadow(cx, cy, 64);
  isoBox(cx, cy, 110, 66, 20, 0, 36, '#F2E4BE', '#4F86E0', { windowColor: '#BFD9F2', windowCols: 6, windowRows: 3 });
  const rot = (20 * Math.PI) / 180;
  for (let i = -4; i <= 4; i++) {
    const dx = i * 7, dy = -33;
    const x = cx + dx * Math.cos(rot) - dy * Math.sin(rot);
    const y = cy + dx * Math.sin(rot) + dy * Math.cos(rot);
    isoBox(x, y, 3.2, 3.2, 20, 0, 34, '#FFFFFF', '#FFFFFF');
  }
}

// Eagle Square — open paved plaza (not a building): a big bright paved
// square, gold eagle-wing statue, and a covered grandstand along one edge.
function drawPlaza(cx, cy) {
  const corners = [[-70, -44], [70, -44], [70, 44], [-70, 44], [-70, -44]];
  const pts = corners.map(([dx, dy]) => metersToIso(cx + dx, cy + dy));
  ctx.beginPath();
  pts.forEach((p, i) => { const s = screenOf(p.isoX, p.isoY, 0.2); if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y); });
  ctx.closePath();
  ctx.fillStyle = '#E8D2A0';
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,20,0.3)';
  ctx.lineWidth = 2;
  ctx.stroke();
  isoBox(cx, cy + 30, 100, 16, 0, 0, 14, '#FFFFFF', '#4FA83D');
  isoBox(cx, cy - 18, 6, 6, 0, 0.2, 16, '#D9BA6A', '#D9BA6A');
  const statueIso = metersToIso(cx, cy - 18);
  const base = screenOf(statueIso.isoX, statueIso.isoY, 16.2);
  const wing = 24 * PX_PER_METER * view.scale;
  ctx.beginPath();
  ctx.moveTo(base.x, base.y - wing * 0.9);
  ctx.lineTo(base.x - wing, base.y + wing * 0.25);
  ctx.lineTo(base.x, base.y - wing * 0.1);
  ctx.lineTo(base.x + wing, base.y + wing * 0.25);
  ctx.closePath();
  ctx.fillStyle = '#FFCC33';
  ctx.strokeStyle = 'rgba(20,20,20,0.4)';
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
}

// Louis Edet House (Police HQ) — 8-storey office block in police blue,
// bright lit-window grid.
function drawOfficeBlock(cx, cy) {
  drawGroundShadow(cx, cy, 48);
  isoBox(cx, cy, 70, 52, -10, 0, 58, '#4D7FD6', '#1F3A66', { windowColor: '#FFE9A8', windowCols: 6, windowRows: 7 });
}

// Sheraton Abuja — brutalist, stepped/sloped-wall ziggurat silhouette (12
// storeys; search confirms sloped walls, balconies, fortress-like mass),
// re-skinned in a warm sunset-orange palette instead of flat concrete grey.
function drawBrutalistTower(cx, cy) {
  drawGroundShadow(cx, cy, 62);
  isoBox(cx, cy, 104, 82, 15, 0, 30, '#D9873A', '#C06F2A', { windowColor: '#FFE3B0', windowCols: 7, windowRows: 3 });
  isoBox(cx, cy, 80, 62, 15, 30, 26, '#E29A4C', '#C97F34', { windowColor: '#FFE3B0', windowCols: 5, windowRows: 2 });
  isoBox(cx, cy, 56, 44, 15, 56, 22, '#ECAC5E', '#D08E3E', { windowColor: '#FFE3B0', windowCols: 4, windowRows: 2 });
}

// Millennium Tower — three tall slender cylindrical pillars clustered
// together (its confirmed "signature identity" feature). Approximated as
// thin low-poly prisms, each a different bright color for a festive,
// candy-cluster read rather than one dull concrete tone.
function drawTowerCluster3(cx, cy) {
  drawGroundShadow(cx, cy, 36);
  const towers = [
    { dx: 0, dy: 0, h: 128, wall: '#E8C14B', roof: '#FFD966' },
    { dx: -20, dy: 16, h: 98, wall: '#5B8FD4', roof: '#7FB0F0' },
    { dx: 18, dy: 18, h: 110, wall: '#A567C6', roof: '#C68FE0' },
  ];
  for (const t of towers) {
    isoBox(cx + t.dx, cy + t.dy, 16, 16, 0, 0, t.h, t.wall, t.roof, { windowColor: 'rgba(255,255,255,0.55)', windowCols: 2, windowRows: 8 });
  }
}

// NNPC Towers — four identical towers with dark tinted glass, re-skinned
// as bright blue-glass towers (vibrant, not flat industrial grey).
function drawGlassTowers4(cx, cy) {
  drawGroundShadow(cx, cy, 56);
  const offsets = [[-25, -25], [25, -25], [-25, 25], [25, 25]];
  for (const [dx, dy] of offsets) {
    isoBox(cx + dx, cy + dy, 32, 32, 0, 0, 90, '#4F86E0', '#28407A', { windowColor: '#1F2E66', windowCols: 4, windowRows: 8 });
  }
}

const LANDMARK_DRAWERS = {
  mosque: drawMosque,
  colonnade: drawColonnade,
  plaza: drawPlaza,
  officeBlock: drawOfficeBlock,
  brutalistTower: drawBrutalistTower,
  towerCluster3: drawTowerCluster3,
  glassTowers4: drawGlassTowers4,
};

function drawLandmarks() {
  // Depth-sort so nearer (larger isoY) landmarks draw last, over farther ones.
  const sorted = [...LANDMARKS].sort((a, b) => metersToIso(a.cx, a.cy).isoY - metersToIso(b.cx, b.cy).isoY);
  for (const lm of sorted) {
    const drawer = LANDMARK_DRAWERS[lm.type];
    if (drawer) drawer(lm.cx, lm.cy);
  }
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

  drawLandmarks();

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
