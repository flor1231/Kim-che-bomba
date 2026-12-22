// Prozedurales Modell eines Café Racers (Vorlage: Continental GT 650).
// Alle Maße sind in Pixeln des Seitenfotos angegeben (V(px, py, z)); 1 px = 2,222 mm
// (Radstand 629 px = 1398 mm). Ausgabe in Metern: +X vorne, +Y oben, +Z rechte Fahrzeugseite.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const S = 0.0022222, GROUND = 690, MID = 565;
const V = (x, y, z = 0) => new THREE.Vector3(x - MID, GROUND - y, z);
const UP = new THREE.Vector3(0, 1, 0);

/* ---------- Geometrie-Helfer ---------- */
const pchip = pts => x => {           // glatte, überschwingfreie Interpolation
  const n = pts.length;
  if (x <= pts[0][0]) return pts[0][1];
  if (x >= pts[n - 1][0]) return pts[n - 1][1];
  const d = i => (pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]);
  const m = i => {
    if (i === 0) return d(0);
    if (i === n - 1) return d(n - 2);
    const a = d(i - 1), b = d(i);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  };
  let i = 0; while (x > pts[i + 1][0]) i++;
  const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, u = 1 - t;
  return pts[i][1] * (1 + 2 * t) * u * u + m(i) * h * t * u * u + pts[i + 1][1] * t * t * (3 - 2 * t) - m(i + 1) * h * t * t * u;
};
const orient = (g, dir, pos) => g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize())).translate(pos.x, pos.y, pos.z);
const rod = (a, b, r1, r2 = r1, seg = 20) => orient(new THREE.CylinderGeometry(r2, r1, a.distanceTo(b), seg), b.clone().sub(a), a.clone().add(b).multiplyScalar(.5));
const tube = (pts, r, seg = 60, rs = 12) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), seg, r, rs);
// Profil [[radius, höhe]…] um eine Achse ab pos gedreht; harte Kanten durch doppelte Punkte
const lathe = (prof, pos, dir, seg = 40) => orient(new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(...p)), seg), dir, pos);
const ball = (p, r) => new THREE.SphereGeometry(r, 20, 14).translate(p.x, p.y, p.z);
const box = (p, w, h, d, rz = 0, r = 2) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)).rotateZ(rz).translate(p.x, p.y, p.z);
const Z = new THREE.Vector3(0, 0, 1);

function loft(rings, caps = true) {     // Ringe gleicher Punktzahl zu einer Haut verbinden
  const M = rings[0].length, pos = [], uv = [], idx = [];
  rings.forEach((r, i) => r.forEach((p, j) => { pos.push(p.x, p.y, p.z); uv.push(i / (rings.length - 1), j / M); }));
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b = i * M + (j + 1) % M, c = a + M, d = b + M;
    idx.push(a, b, c, b, d, c);
  }
  if (caps) for (const [i, f] of [[0, 1], [rings.length - 1, 0]]) {
    const c = rings[i].reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(M), k = pos.length / 3;
    pos.push(c.x, c.y, c.z); uv.push(0, 0);
    rings[i].forEach(p => { pos.push(p.x, p.y, p.z); uv.push(0, 0); });
    for (let j = 0; j < M; j++) { const a = k + 1 + j, b = k + 1 + (j + 1) % M; f ? idx.push(k, b, a) : idx.push(k, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // Orientierung prüfen (Volumen muss positiv sein)
  let vol = 0; const a = new THREE.Vector3(), b = a.clone(), c = a.clone(), P = g.attributes.position;
  for (let i = 0; i < idx.length; i += 3) { a.fromBufferAttribute(P, idx[i]); b.fromBufferAttribute(P, idx[i + 1]); c.fromBufferAttribute(P, idx[i + 2]); vol += a.dot(b.cross(c)); }
  if (vol < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; g.setIndex(idx); }
  g.computeVertexNormals();
  return g;
}
const outline = (pts, n = 72, tension = .5) => new THREE.CatmullRomCurve3(pts.map(p => V(...p)), true, 'catmullrom', tension).getSpacedPoints(n).slice(0, n);
// gewölbter Deckel: Umriss wird je Stufe [skalierung, z] zur Mitte gezogen
function dome(o, steps) {
  const c = o.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(o.length);
  return loft(steps.map(([k, z]) => o.map(p => new THREE.Vector3(c.x + (p.x - c.x) * k, c.y + (p.y - c.y) * k, z))));
}
const slab = (o, z0, z1, b = 2) => dome(o, [[.985, z0], [1, z0 + b], [1, z0 + b], [1, z1 - b], [1, z1 - b], [.985, z1], [.985, z1]]);
const poly = (pts, r = 6) => {          // Vieleck mit gerundeten Ecken
  const P = pts.map(p => V(...p)), o = [];
  P.forEach((p, i) => {
    const a = P[(i + P.length - 1) % P.length], b = P[(i + 1) % P.length];
    const s = p.clone().add(a.clone().sub(p).setLength(r)), e = p.clone().add(b.clone().sub(p).setLength(r));
    for (let k = 0; k <= 6; k++) { const t = k / 6; o.push(s.clone().multiplyScalar((1 - t) ** 2).add(p.clone().multiplyScalar(2 * t * (1 - t))).add(e.clone().multiplyScalar(t * t))); }
  });
  return o;
};
const flipZ = g => {
  g = (g.index ? g.clone() : mergeVertices(g)).scale(1, 1, -1); const i = g.index;
  for (let k = 0; k < i.count; k += 3) { const a = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, a); }
  return g;
};

/* ---------- Texturen ---------- */
function canvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }
function treadNormal() {
  const W = 256, H = 512;
  const c = canvas(W, H, (g) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.filter = 'blur(1.5px)';
    g.strokeStyle = '#000'; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const ox of [-W, 0, W]) for (const s of [1, -1]) {
      const y = v => H / 2 + s * v, x = v => v + ox + (s < 0 ? W / 2 : 0);
      g.lineWidth = 11;
      g.beginPath(); g.moveTo(x(10), y(14)); g.lineTo(x(80), y(34)); g.lineTo(x(120), y(92)); g.lineTo(x(75), y(128)); g.stroke();
      g.beginPath(); g.moveTo(x(150), y(50)); g.lineTo(x(205), y(78)); g.lineTo(x(190), y(150)); g.stroke();
      g.lineWidth = 7;
      g.beginPath(); g.moveTo(x(20), y(75)); g.lineTo(x(45), y(160)); g.stroke();
      g.beginPath(); g.moveTo(x(125), y(130)); g.lineTo(x(145), y(170)); g.stroke();
    }
  });
  const src = c.getContext('2d').getImageData(0, 0, W, H).data, h = (x, y) => src[(((y + H) % H) * W + (x + W) % W) * 4] / 255;
  const out = canvas(W, H, g => {
    const im = g.createImageData(W, H), n = new THREE.Vector3();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      n.set((h(x - 1, y) - h(x + 1, y)) * 4, (h(x, y + 1) - h(x, y - 1)) * 4, 1).normalize();
      im.data.set([n.x * 127 + 128, n.y * 127 + 128, n.z * 127 + 128, 255], (y * W + x) * 4);
    }
    g.putImageData(im, 0, 0);
  });
  const t = new THREE.CanvasTexture(out); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function gaugeFace() {
  const t = new THREE.CanvasTexture(canvas(256, 256, g => {
    g.fillStyle = '#0c0d0f'; g.fillRect(0, 0, 256, 256); g.translate(128, 128);
    g.strokeStyle = g.fillStyle = '#eee'; g.font = '600 19px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i <= 40; i++) {
      const a = (135 + i * 270 / 40) * Math.PI / 180, big = i % 5 === 0; g.lineWidth = big ? 4 : 2;
      g.beginPath(); g.moveTo(Math.cos(a) * 112, Math.sin(a) * 112); g.lineTo(Math.cos(a) * (big ? 94 : 102), Math.sin(a) * (big ? 94 : 102)); g.stroke();
      if (big) g.fillText(String(i / 5 * 20), Math.cos(a) * 76, Math.sin(a) * 76);
    }
    g.strokeStyle = '#e0301e'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.lineTo(-62, 62); g.stroke();
    g.fillStyle = '#333'; g.beginPath(); g.arc(0, 0, 13, 0, 7); g.fill(); g.fillStyle = '#222b26'; g.fillRect(-32, 34, 64, 26);
  })); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------- Modell ---------- */
export function buildMotorcycle(font) {
  const std = (name, color, metalness, roughness, x = {}) => Object.assign(new (x.clearcoat ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({ color, metalness, roughness, ...x }), { name });
  const M = {
    paint: std('Lack', '#b3121a', .1, .32, { clearcoat: 1, clearcoatRoughness: .04 }),
    gloss: std('Schwarz_glanz', '#0b0b0d', .2, .28, { clearcoat: .8, clearcoatRoughness: .08 }),
    satin: std('Schwarz_matt', '#17181a', .45, .5),
    fins: std('Zylinder_schwarz', '#1b1c1e', .6, .42),
    chrome: std('Chrom', '#e4e5e7', 1, .09),
    polished: std('Alu_poliert', '#c9cacb', 1, .2),
    steel: std('Edelstahl', '#b3aea6', 1, .27),
    alu: std('Alu_gebuerstet', '#a2a4a6', 1, .4),
    gold: std('Gold', '#b98a2f', 1, .33),
    tyre: std('Reifen', '#141415', 0, .82, { normalMap: treadNormal() }),
    rubber: std('Gummi', '#121213', 0, .75),
    leather: std('Sitzleder', '#1a1a1c', 0, .62),
    lens: std('Scheinwerferglas', '#ffffff', 0, .04, { transparent: true, opacity: .24 }),
    amber: std('Blinker', '#ff7a00', 0, .2, { emissive: '#7a2c00', emissiveIntensity: .5 }),
    red: std('Ruecklicht', '#c80d12', 0, .16, { emissive: '#5a0003', emissiveIntensity: .6 }),
    logo: std('Logo_silber', '#eceae4', .35, .3),
    gauge: std('Instrumente', '#ffffff', 0, .4, { map: gaugeFace() }),
  };
  const root = new THREE.Group(); root.name = 'Motorrad';
  const parts = [];
  const part = (name, parent = root, pivot = new THREE.Vector3(), tilt = 0) => {
    const n = new THREE.Group(); n.name = name; n.userData.w = new THREE.Matrix4().makeRotationZ(tilt).setPosition(pivot);
    n.applyMatrix4((parent.userData.w ? parent.userData.w.clone().invert() : new THREE.Matrix4()).multiply(n.userData.w));
    parent.add(n); const p = { n, m: new Map() }; parts.push(p);
    p.add = (mat, ...gs) => { for (const g of gs) (p.m.get(mat) || p.m.set(mat, []).get(mat)).push(g); return p; };
    p.both = (mat, ...gs) => { for (const g of gs) p.add(mat, g, flipZ(g)); return p; };
    return p;
  };
  const shapes = (txt, size) => { const g = new THREE.ShapeGeometry(font.generateShapes(txt, size), 5); g.computeBoundingBox(); const b = g.boundingBox; return g.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, 0); };

  // Gabelachse: Achse (883,547), Neigung ~23,6°
  const axle = V(880, 547), up = V(766, 286).sub(axle).normalize(), at = (py, z = 0, off = 0) => {
    const t = (GROUND - py - axle.y) / up.y; return axle.clone().addScaledVector(up, t).add(new THREE.Vector3(up.y * off, -up.x * off, z));
  };
  const rake = Math.atan2(-up.x, up.y);
  const rearAxle = V(251, 547);
  const steer = part('Lenkung', root, at(300, 0, -18), rake);

  /* Räder */
  function wheel(name, parent, c, hw, discSide, discR) {
    const w = part(name, parent, c), L = (r, z) => [r, z];
    const ty = []; // Reifenquerschnitt
    for (let i = 0; i <= 28; i++) { const a = -Math.PI * .62 + i / 28 * Math.PI * 1.24; ty.push(L(118 + 25 * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** .85, hw * Math.sign(Math.sin(a)) * Math.min(1, Math.abs(Math.sin(a)) ** .85))); }
    ty.unshift(L(102, -hw * .72)); ty.push(L(102, hw * .72));
    const tg = lathe(ty, c, Z, 128), uv = tg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 14);
    w.add(M.tyre, tg);
    for (const s of [1, -1]) for (const r of [111, 125]) w.add(M.rubber, new THREE.TorusGeometry(r, .8, 6, 96).translate(c.x, c.y, s * hw * (r === 111 ? .93 : .97)));
    const rz = hw * .74;
    w.add(M.gloss, lathe([[104, -rz], [107, -rz - 1.5], [108, -rz], [106, -rz + 4], [97, -rz + 9], [95, 0], [97, rz - 9], [106, rz - 4], [108, rz], [107, rz + 1.5], [104, rz], [100, rz - 2], [97, rz - 5], [92, rz - 10], [90, 0], [92, 10 - rz], [97, 5 - rz], [100, 2 - rz], [104, -rz]].reverse(), c, Z, 96));
    // Nabe
    w.add(M.gloss, lathe([[0, -26], [17, -26], [30, -24], [34, -22], [34, -18], [22, -13], [20, 0], [22, 13], [34, 18], [34, 22], [30, 24], [17, 26], [0, 26]], c, Z, 40));
    w.add(M.alu, rod(c.clone().setZ(-30), c.clone().setZ(30), 9));
    // 36 gekreuzte Speichen + Nippel
    for (let i = 0; i < 36; i++) {
      const s = i % 2 ? 1 : -1, d = i % 4 < 2 ? 1 : -1, a = i / 36 * Math.PI * 2, b = a - d * .62, q = (r, t, z) => new THREE.Vector3(c.x + r * Math.cos(t), c.y + r * Math.sin(t), z);
      const p0 = q(31, b, s * 21), p1 = q(93, a, s * 4);
      w.add(M.chrome, rod(p0, p1, .95, .95, 6), rod(p1.clone().lerp(p0, .09), p1, 1.9, 1.9, 6));
    }
    // gelochte Bremsscheibe
    const sh = new THREE.Shape().absarc(0, 0, discR, 0, Math.PI * 2), inner = discR * .68;
    sh.holes.push(new THREE.Path().absarc(0, 0, inner, 0, Math.PI * 2, true));
    for (let k = 0; k < 3; k++) for (let i = 0; i < 24; i++) { const a = (i + k * .34) / 24 * Math.PI * 2, r = inner + (discR - inner) * (.24 + k * .27); sh.holes.push(new THREE.Path().absellipse(r * Math.cos(a), r * Math.sin(a), 1.5, 1.5, 0, Math.PI * 2, true)); }
    const dz = discSide * 31;
    w.add(M.polished, new THREE.ExtrudeGeometry(sh, { depth: 2.2, bevelEnabled: false, curveSegments: 14 }).translate(c.x, c.y, dz - 1.1));
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, e = new THREE.Vector3(Math.cos(a), Math.sin(a), 0); w.add(M.satin, rod(c.clone().addScaledVector(e, 14).setZ(dz), c.clone().addScaledVector(e, inner + 3).setZ(dz), 5, 3.2, 10)); }
    w.add(M.satin, rod(c.clone().setZ(dz - 3), c.clone().setZ(dz + 3), 20, 20, 32));
    return w;
  }
  wheel('Vorderrad', steer.n, axle, 22.5, -1, 72);
  wheel('Hinterrad', root, rearAxle, 29, 1, 54)
    .add(M.steel, new THREE.TorusGeometry(42, 2.4, 6, 60).translate(rearAxle.x, rearAxle.y, -39), rod(rearAxle.clone().setZ(-41), rearAxle.clone().setZ(-37), 40, 40, 42));

  /* Gabel */
  const fork = part('Gabel', steer.n), FZ = 43;
  const ln = (a, b) => at(a, FZ).distanceTo(at(b, FZ));
  fork.both(M.steel, rod(at(400, FZ), at(265, FZ), 9.3, 9.3, 28));
  fork.both(M.gloss, lathe([[0, -12], [9, -12], [12, -6], [12, 14], [10.5, 22], [11.5, 60], [13, 66], [13, ln(547, 418)], [10, ln(547, 418) + 3], [0, ln(547, 418) + 3]], axle.clone().setZ(FZ), up, 28));
  const gl = ln(424, 340), gp = []; for (let i = 0; i <= 88; i++) { const t = i / 88; gp.push([12.2 + 2.4 * (1 - t * .35) + 1.9 * Math.cos(t * Math.PI * 22), t * gl]); }
  fork.both(M.rubber, lathe(gp, at(424, FZ), up, 28));
  for (const py of [331, 268]) fork.add(M.satin, box(at(py, 0, -6), 34, 13, 74, rake, 5)).both(M.satin, rod(at(py + 6, FZ), at(py - 6, FZ), 14, 14, 28));
  fork.both(M.chrome, rod(at(262, FZ), at(256, FZ), 8, 7, 6)).add(M.chrome, rod(at(262, 0, -18), at(254, 0, -18), 10, 9, 6));
  fork.add(M.chrome, rod(axle.clone().setZ(-60), axle.clone().setZ(60), 5)).both(M.chrome, rod(axle.clone().setZ(56), axle.clone().setZ(61), 8, 8, 6));
  // Bremssattel vorne (links, golden)
  fork.add(M.gold, box(V(812, 508, -37), 24, 38, 22, -.3, 5), box(V(811, 497, -47), 15, 13, 8, -.3, 3), box(V(817, 517, -47), 15, 13, 8, -.3, 3)).add(M.gloss, box(V(838, 510, -47), 34, 12, 7, .1, 3));
  fork.add(M.rubber, tube([V(812, 492, -44), V(790, 470, -48), V(782, 425, -46), V(772, 350, -36), V(752, 300, -30), V(750, 262, -50)], 2.2));

  /* Vorderer Kotflügel */
  function fender(c, R, a0, a1, hw, n = 48) {
    const rings = [];
    for (let i = 0; i <= n; i++) {
      const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180, e = Math.min(1, Math.sin(Math.PI * Math.min(i, n - i) / n * 5 > Math.PI / 2 ? Math.PI / 2 : Math.PI * Math.min(i, n - i) / n * 5) * .35 + .65), r = [];
      const pt = (t, k) => { const z = hw * e * Math.sin(t), q = R + k - 15 * (1 - Math.cos(t)); return new THREE.Vector3(c.x + q * Math.cos(a), c.y + q * Math.sin(a), z); };
      for (let j = 0; j <= 16; j++) r.push(pt(-1.45 + 2.9 * j / 16, 1.2)); for (let j = 16; j >= 0; j--) r.push(pt(-1.45 + 2.9 * j / 16, -1.2));
      rings.push(r);
    }
    return loft(rings);
  }
  const ff = part('Kotfluegel_vorne', steer.n).add(M.gloss, fender(axle, 155, 156, 68, 30));
  ff.both(M.satin, rod(V(832, 412, 26), V(828, 424, 40), 4), rod(V(752, 474, 27), V(842, 470, 40), 2.6), rod(V(800, 422, 27), V(838, 444, 40), 2.6));

  /* Scheinwerfer */
  const lamp = part('Scheinwerfer', steer.n), hx = new THREE.Vector3(1, -.03, 0).normalize(), hc = V(800, 291);
  lamp.add(M.gloss, lathe([[0, -8], [14, -7], [27, 0], [36, 12], [40, 26], [41, 42], [41, 46]], hc, hx, 56));
  lamp.add(M.chrome, lathe([[41, 43], [43.5, 45], [44, 50], [42.5, 55], [39, 57], [37.5, 55], [38, 50]], hc, hx, 56), lathe([[38, 52], [30, 34], [18, 22], [0, 17]], hc, hx, 48).toNonIndexed());
  lamp.add(M.lens, lathe([[38, 54], [30, 58.5], [18, 61.5], [0, 63]], hc, hx, 48));
  lamp.add(M.polished, lathe([[8, 22], [8, 40], [6, 43], [0, 44]], hc, hx, 24), ball(hc.clone().addScaledVector(hx, 38), 7));
  for (let i = -6; i <= 6; i++) { const z = i * 5.2, h = Math.sqrt(37 ** 2 - z * z); lamp.add(M.lens, box(hc.clone().addScaledVector(hx, 54).setZ(z), 1, h * 1.7, 1, 0, .4)); }
  lamp.both(M.satin, tube([at(322, 50), V(795, 306, 48), V(818, 293, 43)], 4, 20), tube([at(280, 50), V(794, 283, 48), V(818, 291, 43)], 4, 20));
  lamp.both(M.chrome, rod(V(818, 292, 40), V(818, 292, 47), 6, 6, 6));
  // längliche Blinker wie auf dem Frontfoto
  const signal = (p, x, y, inner, dir) => {
    p.both(M.chrome, rod(V(x, y, inner), V(x, y, 76), 3.4), box(V(x - dir * 5, y, 89), 9, 17, 29, 0, 4));
    p.both(M.amber, box(V(x + dir * 4, y, 89), 15, 16, 28, 0, 6));
  };
  signal(lamp, 806, 301, 40, 1);

  /* Lenker, Instrumente, Spiegel */
  const bar = part('Lenker', steer.n);
  const g0 = V(742, 243, 86), g1 = V(700, 275, 163), gd = g1.clone().sub(g0);
  const onGrip = (t, dx = 0, dy = 0) => g0.clone().addScaledVector(gd, t).add(new THREE.Vector3(dx, dy, 0));
  bar.both(M.steel, tube([at(276, FZ), V(764, 246, 58), V(752, 239, 72), g0, onGrip(.3)], 5.2, 40, 16));
  bar.both(M.satin, rod(at(282, FZ), at(270, FZ), 14.5, 14.5, 28));
  const rib = []; for (let i = 0; i <= 60; i++) rib.push([7.6 + .5 * Math.cos(i * Math.PI / 1.5), i * 1.02]); rib.unshift([5, 0], [10, 0], [10, 3]); rib.push([5, 62]);
  bar.both(M.rubber, lathe(rib, onGrip(.33), gd, 24));
  bar.both(M.chrome, lathe([[0, 0], [7.5, 0], [8.5, 3], [8.5, 9], [6, 13], [0, 14]], onGrip(.985), gd, 24));
  const gAng = q => new THREE.Quaternion().setFromUnitVectors(Z, gd.clone().normalize());
  const sw = (t, w, h, d) => { const g = new RoundedBoxGeometry(w, h, d, 3, 3).applyQuaternion(gAng()), p = onGrip(t); return g.translate(p.x, p.y, p.z); };
  bar.both(M.satin, sw(.2, 20, 23, 19), sw(.02, 17, 19, 12));
  bar.add(M.red, rod(onGrip(.2, -8, 8), onGrip(.2, -11, 11), 3.4)); bar.add(M.amber, flipZ(rod(onGrip(.2, -8, 8), onGrip(.2, -11, 11), 3)));
  bar.both(M.polished, tube([onGrip(.05, 14, 4), onGrip(.25, 24, 2), onGrip(.6, 25, -2), onGrip(.98, 20, -3)], 2.9, 40, 10), ball(onGrip(.98, 20, -3), 4.6));
  bar.add(M.satin, box(V(761, 228, 84), 27, 21, 34, .15, 4)).add(M.gloss, box(V(760, 216, 84), 30, 5, 37, .15, 2)); // Bremsflüssigkeitsbehälter
  bar.both(M.satin, tube([V(752, 238, 82), V(748, 215, 96), V(738, 203, 118), V(712, 196, 138), V(703, 195, 148)], 2.7, 40, 10), ball(V(703, 195, 148), 6));
  const mAx = new THREE.Vector3(1, .12, -.1), mc = V(690, 194, 151);
  bar.both(M.gloss, lathe([[27, 0], [28.5, 2], [28, 6], [22, 11], [11, 14], [0, 15]], mc, mAx, 44));
  bar.both(M.chrome, lathe([[0, 1.4], [27, .8]], mc, mAx, 44).toNonIndexed());
  const gDir = new THREE.Vector3(-.62, .78, 0).normalize();
  for (const s of [1, -1]) {
    const c = V(809, 236, s * 25.5);
    bar.add(M.gloss, lathe([[0, -15], [17, -15], [22, -10], [24, 0], [24, 13], [23, 15], [21.5, 15], [21, 11]], c, gDir, 44));
    bar.add(M.chrome, lathe([[21.3, 14.6], [22.4, 16.2], [23.8, 14.6]], c, gDir, 44));
    const face = new THREE.CircleGeometry(21.4, 40).applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(.78, .62, 0).normalize(), gDir)); const p = c.clone().addScaledVector(gDir, 11.5);
    bar.add(M.gauge, face.translate(p.x, p.y, p.z)); bar.add(M.lens, lathe([[21.3, 14.4], [0, 15.4]], c, gDir, 40));
  }
  bar.add(M.satin, box(V(796, 254), 26, 9, 62, .4, 3), rod(at(262, 0, 4), V(802, 246), 7));
  bar.both(M.rubber, tube([onGrip(.15, 8, 0), V(778, 262, 62), V(784, 300, 34), V(750, 345, 24), V(700, 366, 20)], 2.1, 50, 8), tube([onGrip(.18, 10, -4), V(772, 282, 60), V(768, 330, 30), V(720, 362, 26)], 1.8, 50, 8));

  /* Tank */
  const tTop = pchip([[487, 351], [491, 332], [499, 313], [512, 295], [534, 277], [565, 265], [600, 259], [640, 257], [680, 260], [700, 266], [714, 277], [727, 296], [738, 322], [747, 351]]);
  const tW = pchip([[487, 36], [493, 46], [515, 55], [560, 64], [610, 76], [660, 82], [700, 80], [725, 70], [740, 55], [747, 42]]), TN = 2.7, TB = 353;
  const knee = (x, f) => 9 * Math.exp(-(((x - 548) / 40) ** 2)) * Math.exp(-(((f - .3) / .32) ** 2));
  const tankZ = (x, y) => { const f = Math.max(0, Math.min(1, (TB - y) / (TB - tTop(x)))); return tW(x) * (1 - f ** TN) ** (1 / TN) - knee(x, f); };
  const tr = [];
  for (let i = 0; i <= 80; i++) {
    const x = 487 + 260 * (1 - Math.cos(Math.PI * i / 80)) / 2, h = TB - tTop(x), w = tW(x), r = [];
    for (let j = 0; j < 72; j++) {
      const a = j / 72 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), n = s >= 0 ? TN : 5, yy = Math.sign(s) * Math.abs(s) ** (2 / n), zz = Math.sign(c) * Math.abs(c) ** (2 / n);
      const k = s > 0 ? knee(x, yy) * Math.abs(zz) : 0;
      r.push(V(x, TB - (s >= 0 ? h : 6) * yy, Math.sign(zz) * Math.max(0, Math.abs(zz) * w - k)));
    }
    tr.push(r);
  }
  const tank = part('Tank').add(M.paint, loft(tr));
  const lip = []; for (let i = 0; i <= 60; i++) { const x = 488.5 + 257 * (1 - Math.cos(Math.PI * i / 60)) / 2; lip.push(V(x, 354.5, tW(x) + .6)); }
  tank.both(M.gloss, tube(lip, 1.7, 100, 8));
  tank.add(M.chrome, lathe([[21, -3], [21, 1], [19, 3.5], [17, 4], [16.5, 7], [14, 9], [0, 10]], V(642, 257), new THREE.Vector3(-.01, 1, 0), 44));
  for (const s of [1, -1]) for (const [t, y, sz] of [['ROYAL', 312, 13], ['ENFIELD', 327, 13]]) {
    const g = shapes(t, sz), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const x = 655 + s * P.getX(i) * 1.02, py = y - P.getY(i); const q = V(x, py, s * (tankZ(x, py) + .7)); P.setXYZ(i, q.x, q.y, q.z); }
    g.computeVertexNormals(); tank.add(M.logo, g);
  }

  /* Heckhöcker + Sitz */
  function body(x0, x1, top, bot, wid, n, N = 60, groove) {
    const rings = [];
    for (let i = 0; i <= N; i++) {
      const x = x0 + (x1 - x0) * (1 - Math.cos(Math.PI * i / N)) / 2, t = top(x), b = bot(x), w = wid(x), r = [], m = b - (b - t) * .32;
      for (let j = 0; j < 56; j++) {
        const a = j / 56 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), yy = Math.sign(s) * Math.abs(s) ** (2 / n), zz = Math.sign(c) * Math.abs(c) ** (2 / n);
        r.push(V(x, m - (s >= 0 ? m - t - (groove ? groove(x) * Math.max(0, s) : 0) : b - m) * yy, zz * w));
      } rings.push(r);
    } return loft(rings);
  }
  part('Heckhoecker').add(M.paint, body(232, 384, pchip([[232, 337], [238, 324], [250, 311], [268, 297], [285, 287], [297, 284], [310, 291], [330, 309], [352, 328], [384, 343]]), () => 346, pchip([[232, 20], [240, 33], [262, 47], [300, 58], [345, 62], [384, 58]]), 2.5));
  const gx = [352, 371, 390, 409, 428, 447, 466];
  part('Sitz').add(M.leather, body(291, 489, pchip([[291, 281], [297, 277.5], [305, 280], [318, 293], [336, 309], [358, 319], [390, 322], [440, 323], [489, 322]]), pchip([[291, 285], [305, 291], [325, 309], [345, 328], [365, 342], [385, 349], [489, 351]]), pchip([[291, 44], [298, 53], [330, 61], [380, 64], [430, 60], [470, 53], [489, 48]]), 3, 150, x => gx.reduce((s, g) => s + 1.9 * Math.exp(-(((x - g) / 1.7) ** 2)), 0)));

  /* Rahmen */
  const fr = part('Rahmen');
  fr.add(M.satin, rod(at(332, 0, -18), at(268, 0, -18), 15, 15, 28), rod(V(756, 318), V(560, 352), 15, 13), rod(V(560, 352), V(520, 366), 13, 10));
  fr.both(M.satin,
    tube([V(745, 330, 10), V(650, 352, 34), V(540, 357, 46), V(420, 354, 50), V(300, 352, 46), V(200, 348, 34), V(160, 349, 22)], 6.6, 90, 14),
    tube([V(753, 322, 8), V(736, 380, 26), V(722, 440, 38), V(712, 490, 40)], 7.2, 50, 14),
    rod(V(366, 358, 50), V(452, 545, 48), 8.5), rod(V(525, 358, 46), V(462, 545, 48), 8.5),
    dome(poly([[436, 470], [484, 470], [490, 560], [470, 592], [440, 580], [424, 540]], 9), [[.96, 36], [1, 39], [1, 51], [.96, 54]]));
  fr.both(M.alu, rod(V(431, 464, 53), V(431, 464, 57), 6), rod(V(462, 520, 53), V(462, 520, 58), 8, 8, 6));
  fr.add(M.satin, rod(V(455, 545, -56), V(455, 545, 56), 8), rod(V(300, 352, -46), V(300, 352, 46), 5), rod(V(365, 356, -50), V(365, 356, 50), 5));
  // Ölkühler
  fr.add(M.satin, box(V(738, 412), 13, 66, 86, -.2, 3)); for (let i = 0; i < 12; i++) fr.add(M.fins, box(V(735.5 + i * .9 - 4 + 5, 440 - i * 5.1), 17, 1.6, 82, -.2, .7));
  // Seitendeckel mit Emblem
  const sp = part('Seitendeckel').both(M.gloss, dome(poly([[362, 369], [498, 369], [470, 432], [452, 452], [404, 452]], 9), [[.97, 40], [1, 44], [1, 52], [.975, 56], [.8, 58], [.79, 57], [.76, 57.5], [.4, 58.4], [.01, 58.6]]));
  sp.both(M.gold, new THREE.TorusGeometry(14, 1.5, 8, 40).translate(...V(431, 400, 58.8).toArray()), new THREE.TorusGeometry(9.5, .8, 8, 40).translate(...V(431, 400, 59).toArray()));
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; sp.both(M.gold, box(V(431 + 11.8 * Math.cos(a), 400 - 11.8 * Math.sin(a), 59), 1.8, 1.8, 1.4, a, .4)); }
  for (const s of [1, -1]) { const g = shapes('GT', 9); if (s < 0) g.rotateY(Math.PI); sp.add(M.gold, g.translate(...V(431, 400, s * 59.6).toArray())); }

  /* Heck */
  const tail = part('Heck');
  tail.add(M.satin, dome(poly([[245, 346], [240, 362], [178, 372], [146, 387], [134, 384], [150, 352], [168, 343]], 5), [[.97, -21], [1, -18], [1, 18], [.97, 21]]));
  tail.add(M.gloss, box(V(158, 338), 34, 11, 30, -.22, 4)).add(M.satin, box(V(136, 328), 15, 27, 42, -.08, 5)).add(M.red, box(V(127, 328), 17, 23, 38, -.08, 7));
  signal(tail, 148, 352, 14, -1);
  tail.add(M.satin, box(V(136, 366), 26, 8, 26, .6, 2));
  tail.add(M.alu, box(V(122, 378), 2, 36, 76, -.5, .9));
  tail.add(M.satin, fender(rearAxle, 156, 118, 14, 34));

  /* Schwinge, Federbeine, Kette, Bremse hinten */
  const sa = part('Schwinge', root, V(455, 545));
  sa.both(M.satin, rod(V(455, 545, 41), V(251, 547, 47), 11, 9), box(V(244, 547, 47), 38, 24, 9, 0, 4), rod(V(292, 545, 50), V(286, 500, 60), 7, 6)).add(M.satin, rod(V(390, 546, -40), V(390, 546, 40), 9));
  sa.both(M.chrome, rod(V(251, 547, 46), V(251, 547, 57), 9, 9, 6), rod(V(228, 547, 47), V(218, 547, 47), 3));
  sa.add(M.satin, box(V(292, 512, 31), 32, 24, 20, .8, 5)); // Bremssattel hinten
  sa.add(M.rubber, tube([V(300, 505, 36), V(340, 520, 46), V(400, 535, 50), V(430, 520, 50)], 2, 30, 8));
  sa.add(M.steel, rod(V(251, 505, -39), V(482, 519, -39), 3, 3, 8), rod(V(251, 589, -39), V(482, 553, -39), 3, 3, 8)).add(M.satin, box(V(360, 502, -40), 200, 5, 15, -.06, 2), rod(V(482, 536, -42), V(482, 536, -36), 18, 18, 20));
  const sh = part('Federbeine'), sA = V(332, 380, 62), sB = V(287, 496, 62), sd = sA.clone().sub(sB), sl = sd.length(), al = t => sB.clone().addScaledVector(sd, t);
  sh.both(M.alu, rod(al(.02), al(.4), 8.5), ball(sB, 9), rod(al(.2), al(.25), 17, 17, 28), rod(al(.8), al(.98), 15, 11, 28), ball(sA, 10));
  sh.both(M.chrome, rod(al(.3), al(.85), 5));
  const e1 = sd.clone().normalize().cross(Z).normalize(), hel = []; for (let i = 0; i <= 160; i++) { const t = i / 160, a = t * Math.PI * 2 * 8; hel.push(al(.25 + t * .56).addScaledVector(e1, 13.5 * Math.cos(a)).addScaledVector(Z, 13.5 * Math.sin(a))); }
  sh.both(M.polished, tube(hel, 2.5, 260, 8));
  const off = new THREE.Vector3(-31, -4, 3); // Ausgleichsbehälter
  sh.both(M.gold, lathe([[0, 0], [10, 0], [12, 3], [12, 46], [12, 46], [0, 46]], al(.43).add(off), sd, 28)).both(M.alu, lathe([[12.4, 46], [12.4, 57], [9, 61], [0, 61]], al(.43).add(off), sd, 28), rod(al(.92).add(new THREE.Vector3(-22, 2, 3)), al(.93), 7));
  sh.both(M.chrome, rod(sA.clone().setZ(68), sA.clone().setZ(76), 6, 6, 6), rod(sB.clone().setZ(66), sB.clone().setZ(75), 6, 6, 6));

  /* Motor */
  const en = part('Motor');
  const plate = (cy, hx, hz, h, x0 = 617) => { const s = new THREE.Shape(), r = 14; s.moveTo(-hx + r, -hz); s.lineTo(hx - r, -hz); s.quadraticCurveTo(hx, -hz, hx, -hz + r); s.lineTo(hx, hz - r); s.quadraticCurveTo(hx, hz, hx - r, hz); s.lineTo(-hx + r, hz); s.quadraticCurveTo(-hx, hz, -hx, hz - r); s.lineTo(-hx, -hz + r); s.quadraticCurveTo(-hx, -hz, -hx + r, -hz);
    const p = V(x0, cy); return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: .7, bevelThickness: .6, bevelSegments: 1, curveSegments: 5 }).rotateX(-Math.PI / 2).translate(p.x, p.y, p.z); };
  en.add(M.fins, plate(476, 43, 60, 100)); // Kern
  for (let i = 0; i < 9; i++) en.add(M.fins, plate(471 - i * 6.6, 53 + Math.min(i, 3), 71, 2));
  for (let i = 0; i < 4; i++) en.add(M.fins, plate(408 - i * 6.4, 58 - i * 2.5, 72 - i, 2.2));
  en.both(M.fins, box(V(612, 374, 35), 84, 24, 62, 0, 10), box(V(664, 414, 40), 26, 34, 36, 0, 8), box(V(570, 408, 36), 26, 32, 36, 0, 8));
  en.both(M.chrome, ...[[580, 366], [644, 366], [580, 381], [644, 381]].map(([x, y]) => rod(V(x, y, 64), V(x, y, 68.5), 4, 4, 6)), rod(V(617, 402, 70), V(617, 402, 82), 5, 4, 6));
  en.both(M.rubber, tube([V(617, 402, 80), V(606, 392, 86), V(588, 372, 74), V(575, 358, 40)], 3, 30, 10));
  en.add(M.alu, slab(poly([[474, 492], [520, 468], [668, 470], [676, 520], [660, 580], [610, 596], [500, 592], [466, 560]], 14), -58, 58, 4));
  const cov = outline([[481, 531], [492, 500], [520, 484], [565, 478], [612, 482], [646, 499], [659, 528], [648, 560], [618, 580], [570, 587], [520, 584], [492, 566]], 90);
  en.both(M.alu, dome(cov, [[1.04, 50], [1.04, 66], [1.04, 66], [1.02, 68], [1, 68]]));
  en.both(M.polished, dome(cov, [[1, 67], [1.0, 78], [.985, 83], [.95, 87.5], [.89, 90], [.8, 91.3], [.6, 92], [.3, 92.3], [.01, 92.3]]));
  for (let i = 0; i < 12; i++) { const p = cov[Math.round(i * 7.5) % 90].clone().sub(V(570, 532)).multiplyScalar(1.015).add(V(570, 532)); en.both(M.chrome, rod(p.clone().setZ(64), p.clone().setZ(72), 3.4, 3.4, 10)); }
  for (const s of [1, -1]) { const g = new THREE.ExtrudeGeometry(font.generateShapes('ROYAL ENFIELD', 8), { depth: 1, bevelEnabled: false, curveSegments: 4 }); g.computeBoundingBox(); g.translate(-g.boundingBox.max.x / 2, -4, 0); if (s < 0) g.rotateY(Math.PI); en.add(M.alu, g.translate(...V(566, 522, s * 91.8).toArray())); }
  en.both(M.polished, lathe([[0, 0], [11, 0], [11, 3], [9, 4.5], [0, 4.5]], V(566, 565, 87), Z, 28)).both(M.satin, box(V(505, 548, 88), 15, 3.5, 4, .75, 1.5));
  // Einspritzung / Airbox
  en.both(M.alu, rod(V(560, 406, 34), V(530, 398, 34), 15, 14), box(V(546, 398, 44), 27, 38, 26, 0, 5)).both(M.rubber, rod(V(532, 398, 34), V(496, 396, 32), 16, 19));
  en.both(M.chrome, ...[[538, 386], [554, 386], [538, 411], [554, 411]].map(([x, y]) => rod(V(x, y, 56), V(x, y, 59), 2.4, 2.4, 8)));
  en.add(M.satin, box(V(455, 415), 84, 76, 72, 0, 8), box(V(448, 478), 56, 66, 66, 0, 6), rod(V(662, 545, -10), V(696, 545, -10), 17, 17, 28)); // Airbox, Ölfilter
  en.both(M.rubber, tube([V(520, 440, 40), V(545, 455, 56), V(560, 470, 58), V(565, 480, 55)], 4, 24, 10));

  /* Auspuff */
  const ex = part('Auspuff');
  ex.both(M.steel, tube([V(668, 420, 42), V(690, 424, 48), V(708, 440, 58), V(713, 470, 66), V(705, 515, 70), V(684, 562, 70), V(655, 594, 70), V(615, 602, 71), V(540, 602, 74), V(470, 597, 80), V(425, 582, 88), V(385, 564, 96)], 11.6, 150, 22));
  ex.both(M.chrome, lathe([[12, -4], [17, -4], [18, 0], [17, 5], [12, 6]], V(677, 421, 44), new THREE.Vector3(1, -.1, .2), 28));
  const mA = V(398, 570, 93), mB = V(134, 470, 113), md = mB.clone().sub(mA), ml = md.length();
  ex.both(M.steel, lathe([[11.6, 0], [13.5, 2], [13.5, 14], [14, 15], [23, 72], [23, 72], [24, 73], [24, 78], [23.2, 79], [23.2, 79], [31, ml - 36], [31, ml - 36], [32, ml - 35], [32, ml - 31], [31, ml - 30], [31, ml - 30], [23, ml - 1], [21, ml], [19, ml - 2], [18, ml - 24]], mA, md, 48));
  ex.both(M.rubber, lathe([[18.6, ml - 22], [0, ml - 22]], mA, md.clone(), 32));
  ex.both(M.satin, box(V(352, 536, 78), 22, 30, 5, .4, 2));
  ex.both(M.chrome, new THREE.TorusGeometry(12.6, 2, 8, 30).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Z, md.clone().normalize())).translate(...mA.clone().addScaledVector(md, .035).toArray()));

  /* Fußrasten, Hebel, Seitenständer */
  const fp = part('Fussrasten');
  fp.both(M.alu, dome(poly([[368, 487], [396, 480], [420, 520], [414, 532], [396, 526]], 6), [[.96, 60], [1, 62], [1, 66], [.96, 68]]), dome(poly([[402, 545], [440, 542], [478, 562], [484, 578], [466, 580], [412, 562]], 6), [[.96, 55], [1, 57], [1, 64], [.96, 66]]), rod(V(406, 526, 64), V(420, 550, 62), 5));
  fp.both(M.alu, rod(V(424, 552, 62), V(424, 552, 86), 6)).both(M.rubber, rod(V(424, 552, 84), V(424, 552, 124), 8, 7.4)).both(M.chrome, ball(V(424, 552, 124), 7));
  fp.both(M.chrome, ...[[388, 494], [402, 518]].map(([x, y]) => rod(V(x, y, 66), V(x, y, 71), 4.5, 4.5, 6)));
  fp.both(M.polished, tube([V(424, 560, 72), V(455, 575, 84), V(484, 572, 98), V(498, 566, 104)], 3.6, 30, 10)).both(M.rubber, rod(V(498, 566, 98), V(498, 566, 122), 5));
  fp.add(M.satin, tube([V(470, 590, -52), V(440, 612, -64), V(385, 622, -72), V(352, 618, -76)], 5, 30, 10), box(V(348, 618, -77), 22, 5, 16, .2, 2));

  /* je Bauteil und Material zu einem Mesh zusammenfassen, in Meter umrechnen */
  for (const { n, m } of parts) {
    const inv = n.userData.w.clone().invert();
    for (const [mat, list] of m) {
      const gs = list.map(g => { g = g.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); g.clearGroups(); return g.index ? g : mergeVertices(g); });
      const mesh = new THREE.Mesh(mergeGeometries(gs).applyMatrix4(inv).scale(S, S, S), mat);
      mesh.name = n.name + '__' + mat.name; mesh.castShadow = mesh.receiveShadow = true; n.add(mesh);
    }
    n.position.multiplyScalar(S); n.userData = {};
  }
  return root;
}
