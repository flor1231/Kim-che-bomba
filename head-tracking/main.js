import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { startCamera, startTilt } from './tracking.js';

const $ = id => document.getElementById(id);
const canvas = $('scene'), video = $('cam');
const setStatus = text => { if ($('status').textContent !== text) $('status').textContent = text; };

// ---------- Szene: 1 Einheit = 1 cm, der Bildschirm liegt in der Ebene z = 0 ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x16231f);
const camera = new THREE.PerspectiveCamera();
camera.matrixAutoUpdate = true;
const key = new THREE.DirectionalLight(0xfff1d6, 1.3);
key.position.set(-6, 12, 14);
scene.add(key);

scene.environmentIntensity = 0.5;

const room = new THREE.Group(), garment = new THREE.Group();
scene.add(room, garment);
const view = { w: 1, h: 1 };
// CSS-Pixel pro cm: Handys haben ca. 160 px/Zoll, Laptops ca. 110.
const cmPerPixel = 2.54 / (matchMedia('(pointer: coarse)').matches ? 160 : 110);

function buildRoom() {
  room.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  room.clear();
  const { w, h } = view, depth = Math.max(w, h) * 0.9, step = Math.min(w, h) / 6;
  const wall = (width, height, color, place) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color }));
    place(mesh);
    room.add(mesh);
    const points = [], nx = Math.max(1, Math.round(width / step)), ny = Math.max(1, Math.round(height / step));
    for (let i = 0; i <= nx; i++) { const x = (i / nx - 0.5) * width; points.push(x, -height / 2, 0.01, x, height / 2, 0.01); }
    for (let i = 0; i <= ny; i++) { const y = (i / ny - 0.5) * height; points.push(-width / 2, y, 0.01, width / 2, y, 0.01); }
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xa9c2b4, transparent: true, opacity: 0.38 }));
    mesh.add(lines);
  };
  wall(w, h, 0x4a6459, m => m.position.set(0, 0, -depth));
  wall(depth, h, 0x3a5047, m => { m.position.set(-w / 2, 0, -depth / 2); m.rotation.y = Math.PI / 2; });
  wall(depth, h, 0x3a5047, m => { m.position.set(w / 2, 0, -depth / 2); m.rotation.y = -Math.PI / 2; });
  wall(w, depth, 0x31453d, m => { m.position.set(0, -h / 2, -depth / 2); m.rotation.x = -Math.PI / 2; });
  wall(w, depth, 0x577265, m => { m.position.set(0, h / 2, -depth / 2); m.rotation.x = Math.PI / 2; });
}

let modelSize = null;
function placeGarment() {
  if (!modelSize) return;
  const scale = Math.min(view.w * 0.86 / modelSize.x, view.h * 0.6 / modelSize.y);
  garment.scale.setScalar(scale);
  // Knapp hinter der Scheibe, sodass die Vorderseite etwas herausragt.
  garment.position.set(0, view.h * 0.06, -modelSize.z * scale * 0.2);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  view.w = w * cmPerPixel;
  view.h = h * cmPerPixel;
  buildRoom();
  placeGarment();
}
addEventListener('resize', resize);
resize();

setStatus('3D-Modell wird geladen …');
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('model.glb').then(({ scene: model }) => {
  const box = new THREE.Box3().setFromObject(model);
  modelSize = box.getSize(new THREE.Vector3());
  model.position.sub(box.getCenter(new THREE.Vector3()));
  garment.add(model);
  placeGarment();
  setStatus('');
}).catch(err => { console.error(err); setStatus('Das 3D-Modell konnte nicht geladen werden. Lade die Seite neu.'); });

new HDRLoader().loadAsync('../brown_photostudio_02_1k.hdr').then(texture => {
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(texture).texture;
  texture.dispose();
  pmrem.dispose();
}).catch(err => {
  console.error(err);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 2.5));
});

// ---------- Fenster-Perspektive ----------
const REST = { x: 0, y: 0, z: 35 };
const eye = { ...REST };       // aktuelle, geglättete Augenposition
let neutral = null;            // Kopfhaltung, die als "gerade davor" gilt
let tracker = null;
let drag = { x: 0, y: 0 };     // Vorschau mit Finger oder Maus, solange nichts trackt

function applyOffAxis({ x, y, z }) {
  const near = 1, far = 500, s = near / z;
  camera.position.set(x, y, z);
  // Der Sichtkegel geht immer exakt durch die vier Bildschirmecken.
  camera.projectionMatrix.makePerspective(
    (-view.w / 2 - x) * s, (view.w / 2 - x) * s, (view.h / 2 - y) * s, (-view.h / 2 - y) * s,
    near, far, camera.coordinateSystem);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

let lastTime = 0, lostSince = 0;
function frame(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  let target = { ...REST, x: drag.x, y: drag.y }, ease = 0.06;
  if (tracker) {
    const raw = tracker.read(now);
    if (raw) {
      lostSince = 0;
      neutral ??= { x: raw.x, y: raw.y };
      const z = THREE.MathUtils.clamp(raw.z, 15, 100), strength = Number($('strength').value), limit = z * 1.1;
      target = {
        x: THREE.MathUtils.clamp((raw.x - neutral.x) * strength, -limit, limit),
        y: THREE.MathUtils.clamp((raw.y - neutral.y) * strength, -limit, limit),
        z,
      };
      ease = 0.035;
      setStatus('');
    } else {
      // Kurze Aussetzer überbrücken, danach sanft zur Mitte zurück.
      lostSince ||= now;
      if (now - lostSince < 600) target = { ...eye };
      else { target = REST; ease = 0.5; setStatus('Kein Gesicht zu sehen. Halte das Handy vor dich.'); }
    }
  }
  const k = 1 - Math.exp(-dt / ease);
  for (const axis of ['x', 'y', 'z']) eye[axis] += (target[axis] - eye[axis]) * k;
  applyOffAxis(eye);
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);

canvas.addEventListener('pointermove', e => {
  drag = { x: (e.clientX / innerWidth - 0.5) * 36, y: (0.5 - e.clientY / innerHeight) * 24 };
});

// ---------- Bedienung ----------
const startButtons = [$('startCam'), $('startTilt')];
async function start(begin, busyText, withCamera) {
  startButtons.forEach(b => { b.disabled = true; });
  setStatus(busyText);
  try {
    tracker = await begin();
    neutral = null;
    lostSince = 0;
    setStatus('');
    $('start').hidden = true;
    $('controls').hidden = false;
    $('preview').hidden = !withCamera;
  } catch (err) {
    setStatus(err.message);
  } finally {
    startButtons.forEach(b => { b.disabled = false; });
  }
}
function showPreview(on) {
  video.classList.toggle('show', on);
  $('preview').setAttribute('aria-pressed', on);
}
$('startCam').onclick = () => start(() => startCamera(video), 'Kamera und Gesichtserkennung starten …', true);
$('startTilt').onclick = () => start(startTilt, 'Neigungssensor startet …', false);
$('center').onclick = () => { neutral = null; };
$('preview').onclick = () => showPreview(!video.classList.contains('show'));
$('back').onclick = () => {
  tracker.stop();
  tracker = null;
  drag = { x: 0, y: 0 };
  showPreview(false);
  setStatus('');
  $('start').hidden = false;
  $('controls').hidden = true;
};
const showStrength = () => { $('strengthOut').textContent = `${Number($('strength').value).toLocaleString('de')}×`; };
$('strength').oninput = showStrength;
showStrength();
