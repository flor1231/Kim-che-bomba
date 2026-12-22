// Erzeugt Continental_GT.glb aus model.js im Headless-Browser.
// Aufruf: node export.mjs <Ordner mit node_modules/three> [Ordner für Vorschaubilder]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const here = import.meta.dirname, lib = path.resolve(process.argv[2] ?? here), shots = process.argv[3];
const page = `<!DOCTYPE html><style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/lib/node_modules/three/build/three.module.js","three/addons/":"/lib/node_modules/three/examples/jsm/"}}</script><script type="module">
import * as THREE from 'three';import {buildMotorcycle} from '/model.js';import {FontLoader} from 'three/addons/loaders/FontLoader.js';import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
const font=await new FontLoader().loadAsync('/lib/node_modules/three/examples/fonts/gentilis_bold.typeface.json');const m=buildMotorcycle(font);
let tris=0;m.traverse(o=>{if(o.isMesh)tris+=o.geometry.index.count/3});const b=new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
window.info={tris,size:b.toArray()};
window.glb=async()=>{const a=new Uint8Array(await new GLTFExporter().parseAsync(m,{binary:true}));let s='';for(let i=0;i<a.length;i+=32768)s+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(s)};
const r=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});r.setSize(1125,793);r.toneMapping=THREE.ACESFilmicToneMapping;document.body.append(r.domElement);
const s=new THREE.Scene();s.background=new THREE.Color('#e9e9ea');s.environment=new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(),.03).texture;s.add(m);const l=new THREE.DirectionalLight('#fff',1.5);l.position.set(1,3,2);s.add(l);
window.shot=(p,t=[0,.55,0],f=28,flat)=>{let c;if(flat){const k=.0022222;c=new THREE.OrthographicCamera(-565*k,560*k,690*k,-103*k,.1,20);c.position.set(0,0,6);}else{c=new THREE.PerspectiveCamera(f,1125/793,.05,50);c.position.set(...p);c.lookAt(...t)}r.render(s,c)};window.ready=1</script>`;
const srv = http.createServer((q, a) => {
  const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') return a.setHeader('content-type', 'text/html; charset=utf-8').end(page);
  const f = u.startsWith('/lib/') ? path.join(lib, u.slice(5)) : path.join(here, u);
  fs.readFile(f, (e, d) => e ? a.writeHead(404).end() : a.setHeader('content-type', /js$/.test(f) ? 'text/javascript; charset=utf-8' : 'application/octet-stream').end(d));
}).listen(0);
const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await br.newPage({ viewport: { width: 1125, height: 793 } });
p.on('console', m => m.type() === 'error' && console.log(m.text())); p.on('pageerror', e => console.log(e.stack));
await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction('window.ready', null, { timeout: 60000 });
console.log(await p.evaluate('info'));
fs.writeFileSync(path.join(here, 'Continental_GT.glb'), Buffer.from(await p.evaluate('glb()'), 'base64'));
if (shots) for (const [n, a] of Object.entries({ side: 'null,null,0,1', front: '[6,.9,0],[0,.55,0],15', q1: '[2.6,1.2,2.6]', q2: '[-2.6,1.3,2.4]', left: '[1.6,1,-3.2]', eng: '[.5,.7,1.9],[.05,.45,0],32', bars: '[-.5,1.5,.9],[.45,.95,0],36' })) { await p.evaluate(`shot(${a})`); await p.screenshot({ path: `${shots}/${n}.png` }); }
await br.close(); srv.close();
