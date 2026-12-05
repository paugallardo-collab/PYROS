/** Escena Three.js del laboratorio 3D completo (RF-30). Solo dibuja lo que decide la lógica pura:
 * `scene3d.logic.ts` (estado, cuerpos, vectores) y `lab3d.logic.ts` (ley d², tamaño, colocación y color de la llama).
 * 1 unidad de escena = 10 cm. El origen es la muestra: centro de la gota, punta de la mecha o centro del tejido.
 * La llama es un volumen trazado por rayos sobre el campo del motor educativo, que avanza en pasos de 1/12 s. */
import * as THREE from 'three';
import type { Run } from '../data/schema';
import { NX, NY, STEPS_PER_SECOND, sampleField, type Field } from './model';
import { fabricPlane, flowArrow, gravityArrow, toEngineConditions, type BodyId, type SceneState } from './scene3d.logic';
import { VESSEL, burnClock, dropletBurn, emissionColor, flameAnchorX, flameExtent, flamePalette, flowDuct, labViews, videoCamera, volumeBox, type Palette, type V3, type ViewId, type ViewPose } from './lab3d.logic';

export type { ViewId } from './lab3d.logic';
export interface LabScene {
  scene: THREE.Scene;
  views: Record<ViewId, ViewPose>;
  /** Cambia oxígeno, presión, flujo o gravedad sin reconstruir el laboratorio: solo la llama y los vectores. */
  setState(next: SceneState): void;
  /** Avanza el reloj; devuelve si cambió algo visible y el texto del indicador. */
  update(elapsed: number): {changed: boolean; hud: string};
  /** Antes de cada render: si la cámara está dentro del volumen de la llama, se trazan sus caras traseras. */
  frame(camera: THREE.Camera): void;
  dispose(): void;
}

const fmt = (x: number, d = 2) => x.toLocaleString('es-EC', {maximumFractionDigits: d, minimumFractionDigits: d});
const metal = (color = 0xb8bec6, roughness = 0.35) => new THREE.MeshStandardMaterial({color, metalness: 0.85, roughness});
const paint = (color: number, roughness = 0.6) => new THREE.MeshStandardMaterial({color, metalness: 0.05, roughness});
const glass = () => new THREE.MeshPhysicalMaterial({color: 0xd6ecf7, metalness: 0, roughness: 0.03, clearcoat: 1, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide});
const box = (w: number, h: number, d: number, m: THREE.Material, p: V3) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(...p); return o; };
/** Cilindro entre dos puntos. */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, segments = 12) {
  const d = new THREE.Vector3().subVectors(b, a);
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), segments), m);
  o.position.copy(a).addScaledVector(d, 0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return o;
}
function cable(points: V3[], m: THREE.Material, r = 0.03) {
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), 48, r, 8), m);
}

/* ---------- Módulo presurizado: prisma octogonal con racks, luces, pasamanos y una ventana al exterior ---------- */
const R = 10, LEN = 40, ZC = 4; // apotema 1 m, largo 4 m; la pared del fondo queda en z = −6
const SIDE = 2 * R * Math.tan(Math.PI / 8);
const WINDOW = {x: -4, y: 1.2, r: 1.4};
const RACK_COLORS = [0xdcd9d1, 0xcfd2d5, 0xd8d1c3, 0xe2e0da];

function buildModule(g: THREE.Group, experimentRack: boolean) {
  const shell = paint(0xc4c7cb, 0.75);
  const dark = paint(0x2f343a, 0.5);
  const led = (c: number) => new THREE.MeshStandardMaterial({color: c, emissive: c, emissiveIntensity: 2.5});
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    const wall = new THREE.Group();
    wall.position.set(0, R * Math.cos(a), ZC + R * Math.sin(a));
    wall.rotation.x = a; // el eje local +y apunta hacia afuera de esa cara; el local z es la dirección a lo largo de la cara
    const back = k === 6;
    if (back) {
      // Pared con un hueco redondo para la ventana (en coordenadas locales x, z).
      const shape = new THREE.Shape();
      shape.moveTo(-LEN / 2, -SIDE / 2); shape.lineTo(LEN / 2, -SIDE / 2); shape.lineTo(LEN / 2, SIDE / 2); shape.lineTo(-LEN / 2, SIDE / 2); shape.closePath();
      const hole = new THREE.Path(); hole.absarc(WINDOW.x, WINDOW.y, WINDOW.r, 0, Math.PI * 2, false); shape.holes.push(hole);
      const panel = new THREE.Mesh(new THREE.ShapeGeometry(shape, 48), shell);
      panel.rotation.x = Math.PI / 2; panel.material.side = THREE.DoubleSide;
      wall.add(panel);
    } else wall.add(box(LEN, 0.1, SIDE, shell, [0, 0.05, 0]));
    for (let i = 0; i < 9; i++) {
      const x = -16 + 4 * i;
      if (back && (x === WINDOW.x || (experimentRack && x === 0))) continue;
      if (k === 0 && i % 2 === 0) { // techo: paneles de luz
        const lamp = box(3.4, 0.12, SIDE * 0.5, new THREE.MeshStandardMaterial({color: 0xffffff, emissive: 0xf4f6ff, emissiveIntensity: 1.6}), [x, -0.1, 0]);
        wall.add(lamp); continue;
      }
      const rack = box(3.85, 0.35, SIDE * 0.94, paint(RACK_COLORS[(i + k) % RACK_COLORS.length], 0.7), [x, -0.2, 0]);
      wall.add(rack);
      // Subpaneles, cajones y pilotos: el detalle que hace legible un rack.
      for (let j = 0; j < 3; j++) wall.add(box(3.2, 0.06, SIDE * 0.22, j === 1 ? dark : paint(0xb9bcc0, 0.5), [x, -0.4, (j - 1) * SIDE * 0.28]));
      wall.add(box(0.12, 0.05, 0.12, led([0x4ade80, 0xfbbf24, 0x60a5fa][(i + k) % 3]), [x + 1.4, -0.45, SIDE * 0.4]));
      if (k % 2 === 1) wall.add(rod(new THREE.Vector3(x - 1.4, -0.75, SIDE * 0.47), new THREE.Vector3(x + 1.4, -0.75, SIDE * 0.47), 0.06, paint(0xe8b23a, 0.5)));
    }
    g.add(wall);
  }
  // Tapas octogonales con escotilla.
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.CircleGeometry(R / Math.cos(Math.PI / 8), 8, Math.PI / 8), shell);
    cap.position.set(sx * LEN / 2, 0, ZC); cap.rotation.y = -sx * Math.PI / 2; g.add(cap);
    const hatch = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.35, 16, 64), metal(0x9aa1a9));
    hatch.position.set(sx * (LEN / 2 - 0.3), 0, ZC); hatch.rotation.y = Math.PI / 2; g.add(hatch);
  }
  // Ventana: marco, cristal y anillo de pernos.
  const wz = ZC - R;
  const frame = new THREE.Mesh(new THREE.TorusGeometry(WINDOW.r + 0.1, 0.16, 16, 64), metal(0x8e959d, 0.3));
  frame.position.set(WINDOW.x, WINDOW.y, wz + 0.1); g.add(frame);
  // Con rotation.z = π/2, el ángulo θ del cilindro queda en (y, z) = (r·sen θ, r·cos θ).
    const pane = new THREE.Mesh(new THREE.CircleGeometry(WINDOW.r, 48), glass());
  pane.position.set(WINDOW.x, WINDOW.y, wz); g.add(pane);
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8), metal(0x6b727a));
    bolt.rotation.x = Math.PI / 2; bolt.position.set(WINDOW.x + Math.cos(a) * (WINDOW.r + 0.38), WINDOW.y + Math.sin(a) * (WINDOW.r + 0.38), wz + 0.15); g.add(bolt);
  }
}

/** Lo que se ve por la ventana: la Tierra desde órbita o el suelo del cuerpo. */
function buildOutside(scene: THREE.Scene, body: BodyId) {
  const sky = {orbita: 0x02040a, tierra: 0x9cc3e4, luna: 0x020203, marte: 0xd2a57c}[body];
  scene.background = new THREE.Color(sky);
  const sun = new THREE.DirectionalLight(0xfff4e0, 3); sun.position.set(-200, 160, -300); scene.add(sun, sun.target);
  sun.target.position.set(0, 0, -600);
  if (body === 'orbita') {
    const earth = new THREE.Mesh(new THREE.SphereGeometry(500, 96, 64), new THREE.MeshStandardMaterial({color: 0x2b5f9e, roughness: 0.85, emissive: 0x0a1a33, emissiveIntensity: 0.4}));
    earth.position.set(-60, -560, -900); scene.add(earth);
    const air = new THREE.Mesh(new THREE.SphereGeometry(512, 96, 64), new THREE.MeshBasicMaterial({color: 0x6fb4ff, transparent: true, opacity: 0.18, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false}));
    air.position.copy(earth.position); scene.add(air);
    return;
  }
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1500, 64), new THREE.MeshStandardMaterial({color: {tierra: 0x6d7f5a, luna: 0x8d8c88, marte: 0xb5562f}[body], roughness: 1}));
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, -14, -200); scene.add(ground);
  const rock = new THREE.MeshStandardMaterial({color: {tierra: 0x5d6b4c, luna: 0x77756f, marte: 0x8f3f22}[body], roughness: 1, flatShading: true});
  for (let i = 0; i < 18; i++) { // relieve determinista (sin azar): la escena se reproduce igual cada vez
    const s = 3 + (i * 7) % 11, x = -160 + i * 19, z = -60 - (i * 37) % 260;
    const r = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), rock); r.position.set(x, -14 + s * 0.3, z); r.scale.y = 0.45; scene.add(r);
  }
  if (body !== 'luna') scene.fog = new THREE.Fog(sky, 120, 900);
}

/* ---------- Llama en volumen ---------- */
const VERTEX = /* glsl */`
varying vec3 vOrigin; varying vec3 vDirection;
void main() {
  vOrigin = vec3(inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  vDirection = position - vOrigin;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */`
uniform sampler2D uField; uniform sampler2D uPalette; uniform float uMode; uniform float uIntensity; uniform float uAbsorb;
uniform float uClip; uniform float uClipY;
varying vec3 vOrigin; varying vec3 vDirection;
vec2 hitBox(vec3 o, vec3 d) {
  vec3 inv = 1.0 / d; vec3 t0 = (vec3(-0.5) - o) * inv; vec3 t1 = (vec3(0.5) - o) * inv;
  vec3 lo = min(t0, t1); vec3 hi = max(t0, t1);
  return vec2(max(lo.x, max(lo.y, lo.z)), min(hi.x, min(hi.y, hi.z)));
}
float emissionAt(vec3 p) {
  // Revolución: la sección del motor gira alrededor del eje vertical (gota, mecha).
  // Extrusión: la sección se repite a lo ancho de la muestra y se apaga en sus bordes (tejido).
  float u = uMode < 0.5 ? 0.5 + sign(p.x) * length(p.xz) : 0.5 + p.x;
  if (u < 0.0 || u > 1.0) return 0.0;
  float w = uMode < 0.5 ? 1.0 : 1.0 - smoothstep(0.42, 0.5, abs(p.z));
  return texture2D(uField, vec2(u, 0.5 - p.y)).r * w;
}
void main() {
  vec3 dir = normalize(vDirection);
  vec2 b = hitBox(vOrigin, dir);
  if (b.x > b.y) discard;
  b.x = max(b.x, 0.0);
  float delta = (b.y - b.x) / float(STEPS);
  vec3 p = vOrigin + (b.x + 0.5 * delta) * dir;
  vec3 col = vec3(0.0); float trans = 1.0;
  // El tejido es opaco: el rayo se detiene al cruzar su plano (la llama del otro lado queda oculta).
  float side = sign(p.y - uClipY);
  for (int i = 0; i < STEPS; i++) {
    if (uClip > 0.5 && sign(p.y - uClipY) != side) break;
    float e = emissionAt(p);
    if (e > 0.004) {
      col += trans * texture2D(uPalette, vec2(e, 0.5)).rgb * e * delta * uIntensity;
      trans *= exp(-e * delta * uAbsorb);
    }
    p += dir * delta;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function paletteTexture(palette: Palette) {
  const data = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) { const c = emissionColor(i / 255, palette); data.set([...c.map(v => Math.round(v * 255)), 255], i * 4); }
  const t = new THREE.DataTexture(data, 256, 1, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

function weaveTexture() {
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = 205 + ((((x >> 2) ^ (y >> 2)) & 1) ? 30 : 0) + ((x + y) % 4 === 0 ? -18 : 0);
    data.set([v, v - 8, v - 26, 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/* ---------- Escena completa ---------- */
/** `lowPower`: renderizador por software (sin GPU). Se omiten sombras y se acortan los pasos del trazado de la llama. */
export function buildLab(state: SceneState, run: Run | undefined, environment: THREE.Texture | null, lowPower = false): LabScene {
  const scene = new THREE.Scene();
  scene.environment = environment; scene.environmentIntensity = 0.45;
  const world = new THREE.Group(); scene.add(world);
  const isFabric = state.sample === 'tejido';
  buildModule(world, true);
  buildOutside(scene, state.body);
  scene.add(new THREE.HemisphereLight(0xe8eef5, 0x3a3e44, 0.6));
  const key = new THREE.SpotLight(0xf4f6ff, 170, 40, Math.PI / 5, 0.6, 2);
  key.position.set(1.5, 9, 3); key.target.position.set(0, 0, 0); key.castShadow = !lowPower;
  key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; scene.add(key, key.target);

  // Rack de experimentos con banco extraíble.
  const plane = fabricPlane(run);
  const duct = flowDuct(run), ductLen = duct.length, ductWid = duct.width, ductH = duct.height;
  const benchY = isFabric ? -1.75 : -2.1, benchW = isFabric ? ductLen + 1 : 6, benchFront = isFabric ? ductWid / 2 + 1.3 : 3.1;
  const video = videoCamera(state, run);
  /** Cámara de vídeo: cuerpo y objetivo orientados hacia la muestra según `videoCamera`. */
  const videoRig = () => {
    const cam = new THREE.Group();
    cam.add(box(0.5, 0.36, 0.36, paint(0x1f2328, 0.4), [0, 0, 0]));
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.28, 24), metal(0x2a2e33, 0.25)); lens.rotation.x = Math.PI / 2; lens.position.z = 0.3; cam.add(lens);
    const glassLens = new THREE.Mesh(new THREE.CircleGeometry(0.1, 24), new THREE.MeshPhysicalMaterial({color: 0x1b2a3a, metalness: 0.2, roughness: 0.05, clearcoat: 1})); glassLens.position.z = 0.441; cam.add(glassLens);
    const rec = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), new THREE.MeshStandardMaterial({color: 0xff3b30, emissive: 0xff3b30, emissiveIntensity: 2})); rec.position.set(0.17, 0.12, 0.19); cam.add(rec);
    cam.position.set(...video.body); cam.lookAt(...video.target); world.add(cam);
  };
  const rackZ = ZC - R + 0.45;
  world.add(box(4, SIDE * 0.96, 0.9, paint(0xd5d0c4, 0.65), [0, 0, rackZ]));
  world.add(box(3.3, SIDE * 0.5, 0.1, paint(0x2b3036, 0.4), [0, 0.6, rackZ + 0.46]));
  for (let i = 0; i < 6; i++) world.add(box(0.14, 0.06, 0.06, new THREE.MeshStandardMaterial({color: 0x4ade80, emissive: 0x4ade80, emissiveIntensity: 2}), [-1.2 + i * 0.3, 3.1, rackZ + 0.52]));
  const benchDepth = benchFront - (rackZ + 0.45);
  world.add(box(benchW, 0.12, benchDepth, metal(0xa7adb4, 0.45), [0, benchY, rackZ + 0.45 + benchDepth / 2]));
  for (const sx of [-1, 1]) world.add(rod(new THREE.Vector3(sx * (benchW / 2 - 0.2), benchY, benchFront - 0.2), new THREE.Vector3(sx * (benchW / 2 - 0.2), benchY - 1.2, rackZ + 0.5), 0.06, metal(0x7d848c)));
  const cableMat = paint(0x24272b, 0.6);
  const toRack = (from: V3): V3[] => [from, [from[0] * 0.6, Math.min(from[1], benchY) - 0.4, (from[2] + rackZ) / 2], [from[0] * 0.3, benchY - 0.3, rackZ + 0.5]];

  // Muestra, soporte y encendedor.
  const d0 = run && state.sample === 'gota' ? dropletBurn(run, 0) : null;
  let droplet: THREE.Mesh | null = null;
  const igniters: THREE.MeshStandardMaterial[] = [];
  let fan: THREE.Group | null = null;
  const flameX = flameAnchorX(state, run);
  if (!isFabric) {
    // Cámara de combustión: recipiente metálico con una ventana frontal, anillos, tapas con pernos y cunas.
    const cr = VESSEL.radius, cl = VESSEL.length, win = VESSEL.window; // la ventana abarca ±win rad alrededor de +z
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, cl, 72, 1, true, win, Math.PI * 2 - 2 * win), metal(0x8f969e, 0.42));
    shell.rotation.z = Math.PI / 2; world.add(shell);
    // Interior negro mate, como en las cámaras que filman llamas tenues.
    const lining = new THREE.Mesh(shell.geometry, new THREE.MeshStandardMaterial({color: 0x15181c, roughness: 0.92, metalness: 0.1, side: THREE.BackSide}));
    lining.rotation.z = Math.PI / 2; lining.scale.set(0.995, 1, 0.995); world.add(lining);
    const pane = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, cl - 0.5, 48, 1, true, -win, 2 * win), glass()); pane.rotation.z = Math.PI / 2; world.add(pane);
    for (const t of [-win, win]) world.add(box(cl, 0.1, 0.1, metal(0x6b727a, 0.3), [0, cr * Math.sin(t), cr * Math.cos(t)]));
    const inner = new THREE.PointLight(0xdfe8ff, 0.12, 3.5, 2); inner.position.set(-1.2, 1.1, -0.6); world.add(inner);
    for (const x of [-cl / 2, 0, cl / 2]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(cr + 0.02, 0.07, 12, 72), metal()); ring.position.x = x; ring.rotation.y = Math.PI / 2; world.add(ring); }
    for (const sx of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(cr + 0.15, cr + 0.15, 0.25, 64), metal(0x9ea5ad, 0.3));
      cap.rotation.z = Math.PI / 2; cap.position.x = sx * (cl / 2 + 0.12); world.add(cap);
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 8), metal(0x5f666e));
        bolt.rotation.z = Math.PI / 2; bolt.position.set(sx * (cl / 2 + 0.28), Math.cos(a) * (cr + 0.05), Math.sin(a) * (cr + 0.05)); world.add(bolt);
      }
      world.add(box(0.4, 0.5, 2.6, metal(0x868d95, 0.5), [sx * 1.2, -cr - 0.2, 0]));
    }
    if (state.sample === 'gota') {
      const diameter0 = d0?.diameter ?? 2;
      droplet = new THREE.Mesh(new THREE.SphereGeometry(diameter0 / 200, 48, 32), new THREE.MeshPhysicalMaterial({color: 0xdff0ff, roughness: 0.04, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.85}));
      world.add(droplet);
      world.add(rod(new THREE.Vector3(-0.7, 0, 0), new THREE.Vector3(0.7, 0, 0), 0.0007, paint(0x6b6f74, 0.4), 6)); // fibra
      for (const sx of [-1, 1]) {
        world.add(rod(new THREE.Vector3(sx * 0.14, 0, 0), new THREE.Vector3(sx * (cl / 2), 0, 0), 0.0035, metal(0xd5dade, 0.2), 8)); // agujas
        world.add(rod(new THREE.Vector3(sx * 1.2, 0, 0), new THREE.Vector3(sx * (cl / 2), 0, 0), 0.03, metal(0x8a9199), 10)); // portaagujas
      }
      for (const sz of [-1, 1]) { // encendedores de hilo caliente a cada lado
        const m = new THREE.MeshStandardMaterial({color: 0x9a7b5a, metalness: 0.6, roughness: 0.4, emissive: 0xff6a1a, emissiveIntensity: 0});
        igniters.push(m);
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.008, 0.0018, 8, 24), m); coil.position.set(0, -0.025, sz * 0.03); world.add(coil);
        world.add(rod(new THREE.Vector3(0, -0.033, sz * 0.03), new THREE.Vector3(0, -cr + 0.05, sz * 0.5), 0.004, metal(0x8a9199), 8));
      }
      // Barra de 1 cm junto a la gota.
      world.add(rod(new THREE.Vector3(-0.05, -0.06, 0.08), new THREE.Vector3(0.05, -0.06, 0.08), 0.0012, new THREE.MeshBasicMaterial({color: 0xf5f4ee}), 6));
    } else {
      world.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.6, 40), paint(0xf1ebdd, 0.55)).translateY(-0.33));
      world.add(rod(new THREE.Vector3(0, -0.04, 0), new THREE.Vector3(0.004, 0.025, 0), 0.004, paint(0x1d1b19, 0.9), 6)); // mecha
      world.add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.04, 32), metal()).translateY(-0.65));
      world.add(rod(new THREE.Vector3(0, -0.67, 0), new THREE.Vector3(0, -cr + 0.05, 0), 0.04, metal(0x8a9199)));
      const m = new THREE.MeshStandardMaterial({color: 0x9a7b5a, metalness: 0.6, roughness: 0.4, emissive: 0xff6a1a, emissiveIntensity: 0});
      igniters.push(m);
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.004, 8, 24), m); coil.position.set(0.06, 0.03, 0); world.add(coil);
      world.add(rod(new THREE.Vector3(0.08, 0.03, 0), new THREE.Vector3(0.9, -cr + 0.05, 0), 0.006, metal(0x8a9199), 8));
    }
    // Cámara de vídeo, sensor de O₂ y transductor de presión, con sus cables al rack.
    const o2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 16), paint(0xc9a227, 0.4)); o2.position.set(1.3, -0.9, -0.6); world.add(o2);
    const gauge = new THREE.Group();
    gauge.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.35, 16), metal()));
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 32), paint(0xf2f2ee, 0.4)); dial.position.y = 0.25; dial.rotation.x = Math.PI / 2; gauge.add(dial);
    gauge.position.set(cl / 2 + 0.45, 0.9, 0); gauge.rotation.z = -Math.PI / 2; world.add(gauge);
    world.add(cable([[cl / 2 + 0.6, 0.9, 0], ...toRack([cl / 2 + 0.6, 0.4, -0.4]).slice(1)], cableMat));
    world.add(cable([[cl / 2 + 0.3, -0.9, -0.6], ...toRack([cl / 2 + 0.4, -1, -0.8]).slice(1)], cableMat));
  } else {
    // Túnel de flujo: base metálica, paredes transparentes, perfiles en las aristas, ventilador y rejilla.
    const y0 = -1.5, y1 = y0 + ductH;
    world.add(box(ductLen, 0.08, ductWid, metal(0x9aa1a9, 0.5), [0, y0, 0]));
    const top = new THREE.Mesh(new THREE.PlaneGeometry(ductLen, ductWid), glass()); top.rotation.x = -Math.PI / 2; top.position.y = y1; world.add(top);
    for (const sz of [-1, 1]) { const side = new THREE.Mesh(new THREE.PlaneGeometry(ductLen, ductH), glass()); side.position.set(0, (y0 + y1) / 2, sz * ductWid / 2); world.add(side); }
    const beam = metal(0xb5bcc4, 0.3);
    for (const y of [y0, y1]) for (const sz of [-1, 1]) world.add(box(ductLen, 0.08, 0.08, beam, [0, y, sz * ductWid / 2]));
    for (const x of [-ductLen / 2, -ductLen / 4, 0, ductLen / 4, ductLen / 2]) for (const sz of [-1, 1]) world.add(box(0.08, ductH, 0.08, beam, [x, (y0 + y1) / 2, sz * ductWid / 2]));
    world.add(box(0.5, ductH, ductWid, paint(0x3a3f45, 0.5), [-ductLen / 2 - 0.25, (y0 + y1) / 2, 0]));
    fan = new THREE.Group();
    fan.add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.3, 24), metal(0x6b727a)).rotateZ(Math.PI / 2));
    for (let i = 0; i < 6; i++) { const blade = box(0.04, ductH * 0.42, 0.32, paint(0x9aa3ad, 0.4), [0, ductH * 0.22, 0]); const holder = new THREE.Group(); holder.rotation.x = i * Math.PI / 3; blade.rotation.y = 0.5; holder.add(blade); fan.add(holder); }
    fan.position.set(-ductLen / 2 + 0.05, (y0 + y1) / 2, 0); world.add(fan);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(ductH * 0.46, 0.05, 10, 64), metal()); ring.position.copy(fan.position); ring.rotation.y = Math.PI / 2; world.add(ring);
    for (let i = 0; i < 9; i++) world.add(box(0.05, ductH * 0.95, 0.04, metal(0x7d848c), [ductLen / 2, (y0 + y1) / 2, -ductWid / 2 + (i + 1) * ductWid / 10]));
    // Muestra a escala real con marco; la zona quemada (aguas arriba del frente) es esquemática.
    const weave = weaveTexture(); weave.repeat.set(plane.length * 12, plane.width * 12);
    const fabric = new THREE.Mesh(new THREE.PlaneGeometry(plane.length, plane.width), new THREE.MeshStandardMaterial({color: 0xf0e6cf, map: weave, roughness: 0.95, side: THREE.DoubleSide}));
    fabric.rotation.x = -Math.PI / 2; world.add(fabric);
    const charLen = flameX - (-plane.length / 2) - 0.1;
    const charred = new THREE.Mesh(new THREE.PlaneGeometry(charLen, plane.width * 0.98), new THREE.MeshStandardMaterial({color: 0x1f1a16, roughness: 1, side: THREE.DoubleSide}));
    charred.rotation.x = -Math.PI / 2; charred.position.set(-plane.length / 2 + charLen / 2, 0.002, 0); world.add(charred);
    const fm = metal(0xa9b0b8, 0.35);
    for (const sz of [-1, 1]) world.add(box(plane.length + 0.3, 0.05, 0.15, fm, [0, 0, sz * (plane.width / 2 + 0.075)]));
    for (const sx of [-1, 1]) world.add(box(0.15, 0.05, plane.width + 0.3, fm, [sx * (plane.length / 2 + 0.075), 0, 0]));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) world.add(rod(new THREE.Vector3(sx * plane.length / 2, 0, sz * plane.width / 2), new THREE.Vector3(sx * plane.length / 2, y0, sz * plane.width / 2), 0.03, fm, 8));
    const m = new THREE.MeshStandardMaterial({color: 0x9a7b5a, metalness: 0.6, roughness: 0.4, emissive: 0xff6a1a, emissiveIntensity: 0});
    igniters.push(m);
    world.add(rod(new THREE.Vector3(-plane.length / 2 + 0.05, 0.02, -plane.width / 2), new THREE.Vector3(-plane.length / 2 + 0.05, 0.02, plane.width / 2), 0.012, m, 8));
    // Cámara sobre el túnel, sensor de O₂, transductor de presión y anemómetro.
    world.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 16), paint(0xc9a227, 0.4)).translateX(-ductLen / 2 + 0.8).translateY(y0 + 0.2).translateZ(-ductWid / 2 + 0.4));
    world.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.4, 16), metal()).translateX(ductLen / 2 - 0.6).translateY(y1 + 0.2));
    world.add(rod(new THREE.Vector3(-ductLen / 2 + 1.4, y1, 0), new THREE.Vector3(-ductLen / 2 + 1.4, 0.9, 0), 0.012, metal(0xd5dade, 0.2), 8));
  }

  // Cámara de vídeo sobre un poste anclado al banco, con su cable al rack por debajo del banco.
  videoRig();
  const [vx, vy, vz] = video.body;
  world.add(rod(new THREE.Vector3(vx, vy - 0.18, vz), new THREE.Vector3(vx, benchY, vz), 0.035, metal(0x6b727a, 0.4)));
  world.add(box(0.5, 0.05, 0.5, metal(0x5f666e, 0.5), [vx, benchY + 0.08, vz]));
  world.add(cable([[vx - 0.2, vy - 0.1, vz - 0.15], [vx - 0.3, benchY + 0.15, vz - 0.4], ...toRack([vx - 0.5, benchY, vz - 1.2]).slice(1)], cableMat));

  // Vectores de gravedad y flujo, y barra de escala de 10 cm.
  // Se rehacen en setState: no forman parte del laboratorio estático.
  const arrows = new THREE.Group(); scene.add(arrows);
  const side = isFabric ? ductLen / 2 + 0.8 : 2.9;
  const drawArrows = (s: SceneState) => {
    for (const o of [...arrows.children]) { (o as THREE.ArrowHelper).dispose(); arrows.remove(o); }
    const g = gravityArrow(s.gravity.value ?? 0), f = flowArrow(s.flow.value);
    if (g.length > 0) arrows.add(new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(side, 1.2, 0.8), g.length, 0xffd166, 0.14, 0.09));
    if (f.length > 0) arrows.add(new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(isFabric ? -ductLen / 2 + 0.7 : -1.2, isFabric ? 1.1 : -1.2, isFabric ? 0 : 1.3), f.length, 0x80cced, 0.12, 0.08));
  };
  drawArrows(state);
  const barY = benchY + 0.08;
  world.add(rod(new THREE.Vector3(-0.5, barY, benchFront - 0.15), new THREE.Vector3(0.5, barY, benchFront - 0.15), 0.012, new THREE.MeshBasicMaterial({color: 0xf5f4ee}), 6));

  world.traverse(o => { if ((o as THREE.Mesh).isMesh) { const m = o as THREE.Mesh; const mat = m.material as THREE.Material; if (!mat.transparent) { m.castShadow = true; m.receiveShadow = true; } } });

  // Llama: volumen + luz puntual con el color de la paleta.
  const palette = flamePalette(run);
  const fieldTex = new THREE.DataTexture(new Uint8Array(NX * NY), NX, NY, THREE.RedFormat, THREE.UnsignedByteType);
  fieldTex.magFilter = fieldTex.minFilter = THREE.LinearFilter; fieldTex.needsUpdate = true;
  const palTex = paletteTexture(palette.palette);
  const flameMat = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: {STEPS: lowPower ? 32 : 72}, side: THREE.FrontSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {uField: {value: fieldTex}, uPalette: {value: palTex}, uMode: {value: isFabric ? 1 : 0}, uClip: {value: isFabric ? 1 : 0}, uClipY: {value: 0},
      uIntensity: {value: palette.palette === 'azul' ? 1.6 : 10}, uAbsorb: {value: palette.palette === 'azul' ? 0.6 : 1.5}},
  });
  const flame = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), flameMat);
  flame.name = 'llama'; flame.renderOrder = 2; flame.visible = false; world.add(flame);
  const lightColor = new THREE.Color(...emissionColor(0.9, palette.palette));
  const flameLight = new THREE.PointLight(lightColor, 0, isFabric ? 8 : 3, 2); world.add(flameLight);

  let conditions = toEngineConditions(state);
  let gravity = state.gravity.value ?? 0;
  let lastTick = -1;
  const setState = (next: SceneState) => {
    conditions = toEngineConditions(next); gravity = next.gravity.value ?? 0;
    drawArrows(next); lastTick = -1;
  };
  const burn0 = d0;
  const update = (elapsed: number) => {
    const tick = 60 + Math.floor(elapsed * STEPS_PER_SECOND);
    if (tick === lastTick) return {changed: false, hud: ''};
    lastTick = tick;
    let burning = true, dMm: number | null = null, tShown = elapsed;
    if (burn0 && run) {
      const clock = burnClock(elapsed, burn0.duration);
      const now = dropletBurn(run, clock.t)!;
      burning = clock.burning; dMm = now.diameter; tShown = clock.t;
      droplet?.scale.setScalar(now.diameter / burn0.diameter);
      igniters.forEach(m => { m.emissiveIntensity = clock.burning && clock.t < 0.35 ? 3 : 0; });
    } else igniters.forEach(m => { m.emissiveIntensity = (elapsed % 30) < 0.35 ? 3 : 0; });
    if (fan) fan.rotation.x = elapsed * 9;
    let field: Field | null = null;
    if (burning) field = sampleField(conditions, gravity, tick);
    const ext = flameExtent(state, run, dMm);
    const vb = field ? volumeBox(ext.extent, field) : null;
    if (field && vb) {
      (fieldTex.image.data as Uint8Array).set(field.emission); fieldTex.needsUpdate = true;
      flame.scale.set(vb.sx, vb.sy, isFabric ? plane.width : vb.sx);
      flame.position.set(flameX, -vb.sourceFromBottom + vb.sy / 2, 0);
      flameMat.uniforms.uClipY.value = vb.sourceFromBottom / vb.sy - 0.5;
      flame.visible = true;
      let sum = 0; for (let i = 0; i < field.emission.length; i++) sum += field.emission[i];
      const mean = sum / (255 * field.emission.length);
      flameLight.position.set(flameX, vb.sy * 0.15, 0);
      flameLight.intensity = mean * (palette.palette === 'azul' ? 6 : 60) * (isFabric ? 6 : state.sample === 'mecha' ? 1 : 0.15);
    } else { flame.visible = false; flameLight.intensity = 0; }
    const status = !burning ? `extinguida a ${fmt(dMm ?? 0)} mm (publicado)` : field?.extinguished ? 'sin llama: O₂ por debajo del umbral educativo' : 'llama del motor educativo';
    const hud = `t = ${fmt(tShown, 1)} s${dMm !== null ? ` · d = ${fmt(dMm)} mm` : ''} · ${status}`;
    return {changed: true, hud};
  };

  const views = labViews(state, run);

  const dispose = () => {
    scene.traverse(o => {
      const m = o as THREE.Mesh; m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach(x => { for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose(); x.dispose(); });
    });
    fieldTex.dispose(); palTex.dispose();
  };
  const local = new THREE.Vector3();
  const frame = (camera: THREE.Camera) => {
    if (!flame.visible) return;
    flame.updateMatrixWorld();
    local.copy(camera.position); flame.worldToLocal(local);
    const inside = Math.max(Math.abs(local.x), Math.abs(local.y), Math.abs(local.z)) < 0.5;
    const side = inside ? THREE.BackSide : THREE.FrontSide;
    if (flameMat.side !== side) { flameMat.side = side; flameMat.needsUpdate = true; }
  };
  return {scene, views, setState, update, frame, dispose};
}
