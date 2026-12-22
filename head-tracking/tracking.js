// Liefert die Augenposition relativ zur Bildschirmmitte in cm:
// x nach rechts, y nach oben, z vom Bildschirm zum Betrachter.
import { Quaternion, Vector3, Euler, MathUtils } from 'three';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const EYE_DISTANCE_CM = 6.3;   // durchschnittlicher Pupillenabstand
const CAMERA_FOV = 65;         // Annahme: Blickwinkel der langen Bildseite einer Frontkamera
const LEFT_IRIS = 468, RIGHT_IRIS = 473;

export const screenAngle = () =>
  (((screen.orientation?.angle ?? window.orientation ?? 0) % 360) + 360) % 360;

// One-Euro-Filter: glättet stark bei Ruhe, reagiert schnell bei Bewegung.
class OneEuro {
  constructor(minCutoff, beta) { this.minCutoff = minCutoff; this.beta = beta; this.speed = 0; }
  static alpha(cutoff, dt) { return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt)); }
  next(value, dt) {
    if (this.value === undefined) return (this.value = value);
    this.speed += OneEuro.alpha(1, dt) * ((value - this.value) / dt - this.speed);
    this.value += OneEuro.alpha(this.minCutoff + this.beta * Math.abs(this.speed), dt) * (value - this.value);
    return this.value;
  }
}

export function eyeFromLandmarks(points, width, height) {
  const l = points[LEFT_IRIS], r = points[RIGHT_IRIS];
  // z hat dieselbe Skala wie x; dadurch bleibt der Abstand auch bei gedrehtem Kopf stabil.
  const ipd = Math.hypot((r.x - l.x) * width, (r.y - l.y) * height, (r.z - l.z) * width);
  const focal = Math.max(width, height) / 2 / Math.tan(MathUtils.degToRad(CAMERA_FOV / 2));
  const z = focal * EYE_DISTANCE_CM / ipd;
  return {
    // Das Kamerabild ist nicht gespiegelt: rechts vom Betrachter ist links im Bild.
    x: -((l.x + r.x) / 2 - 0.5) * width * z / focal,
    y: -((l.y + r.y) / 2 - 0.5) * height * z / focal,
    z,
  };
}

// MediaPipe bricht ab, wenn Zeitstempel nicht streng ansteigen (auch über Neustarts hinweg).
let lastStamp = 0;
const nextStamp = () => (lastStamp = Math.max(performance.now(), lastStamp + 1));

let landmarkerPromise;
function loadLandmarker() {
  landmarkerPromise ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks(WASM);
    const create = delegate => FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numFaces: 1,
    });
    try { return await create('GPU'); }
    catch (err) { console.warn('GPU-Tracking nicht verfügbar, nutze CPU', err); return create('CPU'); }
  })();
  landmarkerPromise.catch(() => { landmarkerPromise = undefined; });
  return landmarkerPromise;
}

export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Die Kamera funktioniert nur über HTTPS in einem normalen Browser.');
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
      audio: false,
    });
  } catch (err) {
    throw new Error({
      NotAllowedError: 'Kamera nicht freigegeben. Erlaube sie in den Browser-Einstellungen oder neige das Handy.',
      NotFoundError: 'Keine Kamera gefunden.',
      NotReadableError: 'Die Kamera wird gerade von einer anderen App benutzt.',
    }[err.name] ?? `Kamera startet nicht (${err.name}).`);
  }
  const stop = () => { stream.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  let landmarker;
  try {
    video.srcObject = stream;
    await video.play();
    landmarker = await loadLandmarker();
  } catch (err) {
    stop();
    console.error(err);
    throw new Error('Die Gesichtserkennung konnte nicht geladen werden. Prüfe deine Internetverbindung.');
  }

  let lastFrame = -1, lastTime = 0, filters, eye = null;
  return {
    stop,
    // eye ist null, solange kein Gesicht zu sehen ist.
    read(now) {
      if (video.readyState < 2 || video.currentTime === lastFrame) return eye;
      lastFrame = video.currentTime;
      const points = landmarker.detectForVideo(video, nextStamp()).faceLandmarks[0];
      if (!points) { filters = null; return (eye = null); }
      const raw = eyeFromLandmarks(points, video.videoWidth, video.videoHeight);
      const dt = Math.max((now - lastTime) / 1000, 1 / 120);
      lastTime = now;
      filters ??= { x: new OneEuro(1.5, 0.15), y: new OneEuro(1.5, 0.15), z: new OneEuro(0.6, 0.05) };
      eye = { x: filters.x.next(raw.x, dt), y: filters.y.next(raw.y, dt), z: filters.z.next(raw.z, dt) };
      return eye;
    },
  };
}

const VIEW_DISTANCE = 35;
const Z = new Vector3(0, 0, 1);

export function deviceQuaternion(alpha, beta, gamma, out = new Quaternion()) {
  const r = MathUtils.degToRad;
  // Spezifikation: R = Rz(alpha) · Rx(beta) · Ry(gamma)
  return out.setFromEuler(new Euler(r(beta), r(gamma), r(alpha), 'ZXY'));
}

// Muss direkt aus einem Tippen heraus aufgerufen werden (iOS-Freigabe).
export async function startTilt() {
  if (typeof DeviceOrientationEvent === 'undefined') throw new Error('Dieses Gerät hat keinen Neigungssensor.');
  if (DeviceOrientationEvent.requestPermission) {
    const answer = await DeviceOrientationEvent.requestPermission().catch(() => 'denied');
    if (answer !== 'granted') throw new Error('Neigungssensor nicht freigegeben.');
  }
  const q = new Quaternion(), viewer = new Vector3(), local = new Vector3(), normal = new Vector3();
  let ready = false, lastTime = 0, onFirst;
  const first = new Promise(resolve => { onFirst = resolve; });
  const listen = e => {
    if (e.beta === null) return;
    deviceQuaternion(e.alpha ?? 0, e.beta, e.gamma, q);
    if (!ready) { viewer.copy(Z).applyQuaternion(q); ready = true; onFirst(true); }
  };
  window.addEventListener('deviceorientation', listen);
  const stop = () => window.removeEventListener('deviceorientation', listen);
  if (!await Promise.race([first, new Promise(r => setTimeout(r, 1500, false))])) {
    stop();
    throw new Error('Der Neigungssensor liefert keine Daten.');
  }
  return {
    stop,
    read(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;
      // Die Ruhelage wandert langsam mit, falls man die Haltung ändert.
      normal.copy(Z).applyQuaternion(q);
      viewer.lerp(normal, 1 - Math.exp(-dt / 10)).normalize();
      local.copy(viewer).applyQuaternion(q.clone().invert());
      const depth = Math.max(local.z, 0.3);
      const x = local.x / depth * VIEW_DISTANCE, y = local.y / depth * VIEW_DISTANCE;
      const a = MathUtils.degToRad(screenAngle());
      return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a), z: VIEW_DISTANCE };
    },
  };
}
