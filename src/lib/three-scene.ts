// @ts-nocheck
// Fond décoratif WebGL — module chargé dynamiquement par ThreeBackground.astro.
// Imports nominatifs pour permettre le tree-shaking par Vite/Rollup :
// seules les classes utilisées sont incluses dans le chunk au lieu de tout Three.js.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Clock,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  FogExp2,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  RingGeometry,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';

export async function initScene(canvas) {
// Découpe l'init en tâches courtes (< 50ms) → réduit TBT et le nombre de long tasks
const yieldToMain = () =>
  (window.scheduler && window.scheduler.yield)
    ? window.scheduler.yield()
    : new Promise((r) => setTimeout(r, 0));

// ── Renderer ──────────────────────────────────────────────────────────────────
const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
// Version allégée sur petit écran : moins de particules + pixelRatio réduit
const isMobile = window.innerWidth < 768;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1 : 1.5));
renderer.setClearColor(0x000000, 0);
renderer.setSize(canvas.offsetWidth, canvas.offsetHeight);
// Dimensions mises en cache : évite de lire le layout (forced reflow) à chaque frame
let canvasW = canvas.offsetWidth, canvasH = canvas.offsetHeight;

// ── Scene + Camera ────────────────────────────────────────────────────────────
const scene  = new Scene();
// Fog exponentiel pour simuler la profondeur de l'espace (lumière qui se perd
// avec la distance) — couleur bleu nuit très sombre, densité douce
scene.fog = new FogExp2(0x050816, 0.011);

const camera = new PerspectiveCamera(60, canvas.offsetWidth / canvas.offsetHeight, 0.1, 1000);
// Démarre TRÈS proche du centre — l'intro zoomera dehors pour passer de
// l'échelle humaine à l'échelle cosmique (effet "Powers of Ten")
camera.position.set(0, 0, 4);

// État de l'intro zoom cosmique
const INTRO_DURATION = 4.0;   // secondes
const CAMERA_START_Z = 4;     // proche (échelle humaine)
const CAMERA_END_Z   = 28;    // final (échelle cosmique)
let introProgress = 0;

// ── Modes (styles aléatoires) ─────────────────────────────────────────────────
// Chaque mode garde le côté futuriste. La forme terrestre (icosaèdres) reste
// toujours visible, indépendante du mode.
const MODES = [
  {
    name: 'constellation',
    palette: [0x915EFF, 0x00CFFD, 0xffffff],  // violet, cyan, blanc
    connectDist: 7,
    lineOpacity: 0.22,
    nodeOpacityBase: 0.55,
    nodeOpacityAmp:  0.35,
    driftScale: 1.0,
    trackForce: 0.0028,
    trackRadius: 6,
    swirl: 0,
  },
  {
    name: 'vortex',
    palette: [0xff5599, 0x915EFF, 0x00CFFD],  // rose/violet/cyan
    connectDist: 5.5,
    lineOpacity: 0.18,
    nodeOpacityBase: 0.6,
    nodeOpacityAmp:  0.3,
    driftScale: 0.6,
    trackForce: 0.0045,
    trackRadius: 7,
    swirl: 0.0009,
  },
  {
    name: 'neural',
    palette: [0x00ffaa, 0x60a5fa, 0xa78bfa],  // vert/bleu/violet
    connectDist: 8.5,
    lineOpacity: 0.32,
    nodeOpacityBase: 0.5,
    nodeOpacityAmp:  0.45,
    driftScale: 0.4,
    trackForce: 0.0035,
    trackRadius: 8,
    swirl: 0,
  },
  {
    name: 'galaxy',
    palette: [0xfbbf24, 0xfb923c, 0x915EFF],  // ambre/orange/violet
    connectDist: 6,
    lineOpacity: 0.16,
    nodeOpacityBase: 0.55,
    nodeOpacityAmp:  0.35,
    driftScale: 0.8,
    trackForce: 0.0022,
    trackRadius: 5.5,
    swirl: 0.0014,
  },
];

let modeIdx = 0;
let nextModeIdx = 0;
let modeBlend = 1;                 // 0 → mode courant, 1 → mode cible (atteint)
const MODE_DURATION = 14;          // secondes par mode
const MODE_BLEND_TIME = 2.2;       // secondes de transition
let lastModeSwitch = 0;

function pickNextMode() {
  let n;
  do { n = Math.floor(Math.random() * MODES.length); } while (n === modeIdx && MODES.length > 1);
  nextModeIdx = n;
  modeBlend = 0;
}

function lerp(a, b, t) { return a + (b - a) * t; }

function currentMode() { return MODES[modeIdx]; }
function targetMode()  { return MODES[nextModeIdx]; }

function blendedNum(key) {
  return lerp(currentMode()[key], targetMode()[key], modeBlend);
}

function blendedColor(i) {
  const c1 = new Color(currentMode().palette[i % currentMode().palette.length]);
  const c2 = new Color(targetMode().palette[i % targetMode().palette.length]);
  return c1.lerp(c2, modeBlend);
}

// ── Nodes ─────────────────────────────────────────────────────────────────────
// Rendus en UN SEUL Points (au lieu de 90 meshes = 90 draw calls).
// Chaque nœud reste un objet léger { position, ... } : les lignes de connexion
// (buildLines) et le drift par frame lisent nodes[i].position.
// NODE_COUNT réduit (Agent 2 #8) : buildLines() est O(N²) — passer de 90 à 55
// divise par ~2.7 le coût par appel (1485 paires vs 4005).
const NODE_COUNT = isMobile ? 35 : 55;
const SPREAD = 18;
const nodes  = [];
const nodePositions = new Float32Array(NODE_COUNT * 3);
const nodeColors    = new Float32Array(NODE_COUNT * 3);

for (let i = 0; i < NODE_COUNT; i++) {
  const node = {
    position: new Vector3(
      (Math.random() - 0.5) * SPREAD * 2,
      (Math.random() - 0.5) * SPREAD,
      (Math.random() - 0.5) * SPREAD * 1.5
    ),
    paletteIdx: Math.floor(Math.random() * 3),
    vx: (Math.random() - 0.5) * 0.012,
    vy: (Math.random() - 0.5) * 0.008,
    vz: (Math.random() - 0.5) * 0.006,
    phase: Math.random() * Math.PI * 2,
  };
  node.position.toArray(nodePositions, i * 3);
  nodes.push(node);
}

const nodeGeo = new BufferGeometry();
nodeGeo.setAttribute('position', new BufferAttribute(nodePositions, 3));
nodeGeo.setAttribute('color',    new BufferAttribute(nodeColors, 3));
const nodeMat = new PointsMaterial({
  size: 0.4,
  sizeAttenuation: true,
  vertexColors: true,
  transparent: true,
  depthWrite: false,
});
const nodePoints = new Points(nodeGeo, nodeMat);
scene.add(nodePoints);

// ── Lines (connections) ───────────────────────────────────────────────────────
const lineMat = new LineBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 0.22,
  blending: AdditiveBlending,
});
const lineSegments = [];

function buildLines() {
  lineSegments.forEach(l => { scene.remove(l); l.geometry.dispose(); });
  lineSegments.length = 0;

  const positions = [];
  const colors    = [];
  const palA = blendedColor(0);
  const palB = blendedColor(1);
  const connectDist = blendedNum('connectDist');

  for (let i = 0; i < NODE_COUNT; i++) {
    for (let j = i + 1; j < NODE_COUNT; j++) {
      const d = nodes[i].position.distanceTo(nodes[j].position);
      if (d < connectDist) {
        const col = palA.clone().lerp(palB, Math.random());
        positions.push(...nodes[i].position.toArray(), ...nodes[j].position.toArray());
        colors.push(col.r, col.g, col.b, col.r, col.g, col.b);
      }
    }
  }

  if (positions.length === 0) return;
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('color',    new Float32BufferAttribute(colors, 3));
  lineMat.opacity = blendedNum('lineOpacity');
  const line = new LineSegments(geo, lineMat);
  scene.add(line);
  lineSegments.push(line);
}

buildLines();

// ── Forme terrestre : icosaèdres centraux (préservés, indépendants du mode) ──
const icoGeo = new IcosahedronGeometry(4.5, 1);
const icoMat = new MeshBasicMaterial({ color: 0x915EFF, wireframe: true, transparent: true, opacity: 0.08 });
const ico = new Mesh(icoGeo, icoMat);
scene.add(ico);

const ico2Geo = new IcosahedronGeometry(7, 1);
const ico2Mat = new MeshBasicMaterial({ color: 0x00CFFD, wireframe: true, transparent: true, opacity: 0.04 });
const ico2 = new Mesh(ico2Geo, ico2Mat);
ico2.rotation.z = 0.5;
scene.add(ico2);

await yieldToMain();
// ── Fond étoilé profond (champ stellaire dense, multi-couleurs) ───────────────
// 3000 étoiles distribuées sur une sphère, palette riche évoquant les vraies
// teintes du ciel profond (blanc, bleu, jaune, orange, rougeâtre).
// STARFIELD_COUNT réduit (Agent 2 #8) : 1800 → 900 (desktop), 900 → 500 (mobile).
// 900 étoiles restent visuellement denses, sans saturer le GPU/compositor.
const STARFIELD_COUNT  = isMobile ? 500 : 900;
const STARFIELD_RADIUS = 90;
const starPositions = new Float32Array(STARFIELD_COUNT * 3);
const starColors    = new Float32Array(STARFIELD_COUNT * 3);
const starColorPalette = [
  new Color(0xffffff),  // blanc (40%)
  new Color(0xffffff),
  new Color(0xc8d6ff),  // bleuté
  new Color(0xbfd3ff),
  new Color(0xffe9c0),  // jaunâtre
  new Color(0xffd0b5),  // orangé
  new Color(0xfcb6c4),  // rosé
  new Color(0xe9d5ff),  // lavande pâle
];
for (let i = 0; i < STARFIELD_COUNT; i++) {
  const u = Math.random();
  const v = Math.random();
  const theta = 2 * Math.PI * u;
  const phi   = Math.acos(2 * v - 1);
  const r     = STARFIELD_RADIUS * (0.65 + Math.random() * 0.7);
  starPositions[i * 3]     = r * Math.sin(phi) * Math.cos(theta);
  starPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
  starPositions[i * 3 + 2] = r * Math.cos(phi);
  const col = starColorPalette[Math.floor(Math.random() * starColorPalette.length)];
  const intensity = 0.35 + Math.pow(Math.random(), 1.5) * 0.65;
  starColors[i * 3]     = col.r * intensity;
  starColors[i * 3 + 1] = col.g * intensity;
  starColors[i * 3 + 2] = col.b * intensity;
}
const starGeo = new BufferGeometry();
starGeo.setAttribute('position', new BufferAttribute(starPositions, 3));
starGeo.setAttribute('color',    new BufferAttribute(starColors, 3));
const starMat = new PointsMaterial({
  size: 0.55,
  vertexColors: true,
  transparent: true,
  opacity: 0.95,
  sizeAttenuation: true,
  blending: AdditiveBlending,
  depthWrite: false,
});
const starfield = new Points(starGeo, starMat);
scene.add(starfield);

// ── Étoiles brillantes (premier plan stellaire) ───────────────────────────────
// ~80 étoiles plus grosses avec halo doux — donne le contraste de l'image.
const BRIGHT_COUNT = isMobile ? 45 : 80;
const brightPositions = new Float32Array(BRIGHT_COUNT * 3);
const brightColors    = new Float32Array(BRIGHT_COUNT * 3);
const brightPhases    = new Float32Array(BRIGHT_COUNT);
const brightPalette = [
  new Color(0xffffff),
  new Color(0xdce8ff),
  new Color(0xfff2c8),
];
for (let i = 0; i < BRIGHT_COUNT; i++) {
  const u = Math.random();
  const v = Math.random();
  const theta = 2 * Math.PI * u;
  const phi   = Math.acos(2 * v - 1);
  const r     = 75 + Math.random() * 25;
  brightPositions[i * 3]     = r * Math.sin(phi) * Math.cos(theta);
  brightPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
  brightPositions[i * 3 + 2] = r * Math.cos(phi);
  const col = brightPalette[Math.floor(Math.random() * brightPalette.length)];
  brightColors[i * 3]     = col.r;
  brightColors[i * 3 + 1] = col.g;
  brightColors[i * 3 + 2] = col.b;
  brightPhases[i] = Math.random() * Math.PI * 2;
}
const brightGeo = new BufferGeometry();
brightGeo.setAttribute('position', new BufferAttribute(brightPositions, 3));
brightGeo.setAttribute('color',    new BufferAttribute(brightColors, 3));
const brightMat = new PointsMaterial({
  size: 2.6,
  vertexColors: true,
  transparent: true,
  opacity: 0.95,
  sizeAttenuation: true,
  blending: AdditiveBlending,
  depthWrite: false,
});
const brightStars = new Points(brightGeo, brightMat);
scene.add(brightStars);

await yieldToMain();
// ── Nuages galactiques animés (nébulosité interstellaire) ─────────────────────
// 6 nuages diffus aux couleurs de l'univers (violet, magenta, lavande, crème,
// bleu profond, pourpre). Chaque nuage est un ensemble de gros points très
// translucides, distribués en blob 3D gaussien, qui dérive lentement.
const NEBULA_COLORS = [
  { core: 0x9333ea, halo: 0xc4b5fd },   // violet → lavande
  { core: 0xd946ef, halo: 0xfbcfe8 },   // magenta → rose pâle
  { core: 0x6d28d9, halo: 0x818cf8 },   // pourpre → indigo
  { core: 0xfed7aa, halo: 0xfef3c7 },   // crème / orange doux (centre galactique)
  { core: 0x3b1d68, halo: 0x7c3aed },   // bleu nuit profond → violet
  { core: 0xec4899, halo: 0xa78bfa },   // rose magenta → violet pâle
];
const NEBULA_POINTS_PER_CLOUD = isMobile ? 120 : 200;
const nebulaClouds = [];

function createNebulaCloud(colorPair, center, radius) {
  const positions = new Float32Array(NEBULA_POINTS_PER_CLOUD * 3);
  const colors    = new Float32Array(NEBULA_POINTS_PER_CLOUD * 3);
  const coreCol = new Color(colorPair.core);
  const haloCol = new Color(colorPair.halo);
  for (let i = 0; i < NEBULA_POINTS_PER_CLOUD; i++) {
    const dist = (Math.random() + Math.random() + Math.random()) / 3;
    const theta = Math.random() * Math.PI * 2;
    const phi   = Math.acos(2 * Math.random() - 1);
    const r = dist * radius;
    positions[i * 3]     = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.65;
    positions[i * 3 + 2] = r * Math.cos(phi) * 0.45;
    const col = coreCol.clone().lerp(haloCol, dist);
    const intensity = 0.4 + (1 - dist) * 0.7;
    colors[i * 3]     = col.r * intensity;
    colors[i * 3 + 1] = col.g * intensity;
    colors[i * 3 + 2] = col.b * intensity;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('color',    new BufferAttribute(colors, 3));
  const mat = new PointsMaterial({
    size: 4.5,
    vertexColors: true,
    transparent: true,
    opacity: 0.22,
    sizeAttenuation: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const points = new Points(geo, mat);
  points.position.set(center.x, center.y, center.z);
  return {
    mesh: points,
    mat,
    basePosition: { ...center },
    // Profondeur cyclique : le nuage se rapproche puis s'éloigne dans la
    // profondeur (effet de "fog reveal" — disparaît dans le lointain, revient)
    zNear: center.z,                  // position de présence (visible)
    zFar:  center.z - 40,             // position lointaine (invisible dans le fog)
    cycleDuration: 30 + Math.random() * 35,  // 30-65s par nuage
    cyclePhase: Math.random(),        // déphasage initial 0..1
    driftPhase: Math.random() * Math.PI * 2,
    driftSpeed: 0.04 + Math.random() * 0.06,
    rotSpeed:   (Math.random() - 0.5) * 0.012,
    twinkleBase:  0.16 + Math.random() * 0.12,
    twinkleAmp:   0.06 + Math.random() * 0.06,
    twinklePhase: Math.random() * Math.PI * 2,
  };
}

// 6 nuages aux positions variées en profondeur (z entre -45 et -75)
const NEBULA_LAYOUT = [
  { name: 'Nébuleuse violette', x: -35, y:  15, z: -55 },
  { name: 'Brume magenta',      x:  30, y:  20, z: -65 },
  { name: 'Bras pourpre',       x: -20, y: -22, z: -50 },
  { name: 'Cœur galactique',    x:  25, y: -18, z: -60 },
  { name: 'Voile cosmique',     x:   0, y:  10, z: -75 },
  { name: 'Brume rose',         x:  -5, y: -30, z: -45 },
];
for (let i = 0; i < NEBULA_LAYOUT.length; i++) {
  const layout = NEBULA_LAYOUT[i];
  const cloud = createNebulaCloud(
    NEBULA_COLORS[i % NEBULA_COLORS.length],
    { x: layout.x, y: layout.y, z: layout.z },
    18 + Math.random() * 8,
  );
  cloud.name = layout.name;
  cloud.color = NEBULA_COLORS[i % NEBULA_COLORS.length].core;
  scene.add(cloud.mesh);
  nebulaClouds.push(cloud);
}

await yieldToMain();
// ── Planètes orbitales (rotation continue) ────────────────────────────────────
// 4 planètes en orbite autour du centre, profondeurs variées, vitesses
// différentes (loi de Kepler simplifiée : plus loin = plus lent).
const planets = [];

function makePlanet({ name, radius, color, orbitR, orbitSpeed, orbitTilt, zNear, zFar, cycleDuration, hasRing, ringColor, isEarth }) {
  // La sphère elle-même
  const sphereMat = new MeshBasicMaterial({ color, transparent: true, opacity: 0 });
  const sphere = new Mesh(new SphereGeometry(radius, 16, 16), sphereMat);
  // Halo atmosphérique léger
  const haloMat = new MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: AdditiveBlending });
  const halo = new Mesh(new SphereGeometry(radius * 1.35, 16, 16), haloMat);
  sphere.add(halo);

  // Track all materials with their peak opacity (pour fade in/out)
  const tracked = [
    { m: sphereMat, peak: 0.92 },
    { m: haloMat,   peak: 0.18 },
  ];

  // Anneaux optionnels (style Saturne)
  if (hasRing) {
    const ringMat = new MeshBasicMaterial({
      color: ringColor,
      side: DoubleSide,
      transparent: true,
      opacity: 0,
    });
    const ring = new Mesh(new RingGeometry(radius * 1.5, radius * 2.4, 64), ringMat);
    ring.rotation.x = Math.PI / 2 - 0.4;
    sphere.add(ring);
    tracked.push({ m: ringMat, peak: 0.55 });
  }

  return {
    name,
    color,
    mesh: sphere,
    tracked,
    orbitR,
    orbitSpeed,
    orbitTilt,
    zNear,
    zFar,
    cycleDuration,
    cyclePhase: Math.random(),                    // 0..1, déphasage initial
    phase: Math.random() * Math.PI * 2,
    spinSpeed: 0.4 + Math.random() * 0.6,
    isEarth: !!isEarth,
  };
}

// Profondeur variable + cycle apparition/disparition propre à chaque planète :
// zNear = la planète est "présente" (proche, visible)
// zFar  = la planète est "lointaine" (loin, invisible)
// cycleDuration = durée d'un cycle complet (apparition → disparition → retour)
const PLANET_CONFIG = [
  // ── 4 planètes telluriques (rocheuses) ────────────────────────────────────
  { name: 'Mercure', radius: 0.35, color: 0x8d6e63, orbitR: 4,   orbitSpeed: 0.14,  orbitTilt: -0.03,
    zNear: -6, zFar: -38, cycleDuration: 24, hasRing: false },
  { name: 'Vénus',   radius: 0.55, color: 0xfde047, orbitR: 5.5, orbitSpeed: 0.11,  orbitTilt: 0.06,
    zNear: -7, zFar: -40, cycleDuration: 26, hasRing: false },
  { name: 'Terre',   radius: 0.7,  color: 0x4f8df5, orbitR: 11,  orbitSpeed: 0.065, orbitTilt: 0.04,
    zNear: -9, zFar: -45, cycleDuration: 32, hasRing: false, isEarth: true },
  { name: 'Mars',    radius: 0.5,  color: 0xc05a3b, orbitR: 7,   orbitSpeed: 0.09,  orbitTilt: -0.08,
    zNear: -8, zFar: -42, cycleDuration: 28, hasRing: false },

  // ── 2 géantes gazeuses ────────────────────────────────────────────────────
  { name: 'Jupiter', radius: 1.0,  color: 0xfb923c, orbitR: 15,  orbitSpeed: 0.055, orbitTilt: 0.12,
    zNear: -10, zFar: -55, cycleDuration: 38, hasRing: false },
  { name: 'Saturne', radius: 0.85, color: 0xfde68a, orbitR: 19,  orbitSpeed: 0.045, orbitTilt: 0.25,
    zNear: -14, zFar: -60, cycleDuration: 48, hasRing: true, ringColor: 0xd6c894 },

  // ── 2 géantes glacées ─────────────────────────────────────────────────────
  { name: 'Uranus',  radius: 0.78, color: 0x67e8f9, orbitR: 24,  orbitSpeed: 0.038, orbitTilt: -0.22,
    zNear: -16, zFar: -68, cycleDuration: 52, hasRing: true, ringColor: 0x7dd3fc },
  { name: 'Neptune', radius: 0.75, color: 0x4f7ff5, orbitR: 28,  orbitSpeed: 0.032, orbitTilt: 0.20,
    zNear: -22, zFar: -75, cycleDuration: 55, hasRing: false },

  // ── Planète naine ─────────────────────────────────────────────────────────
  { name: 'Pluton',  radius: 0.28, color: 0xc8b0a2, orbitR: 33,  orbitSpeed: 0.025, orbitTilt: -0.30,
    zNear: -26, zFar: -78, cycleDuration: 65, hasRing: false },
];

PLANET_CONFIG.forEach(cfg => {
  const p = makePlanet(cfg);
  scene.add(p.mesh);
  planets.push(p);
});

// ── Lune (satellite de la Terre) ──────────────────────────────────────────────
// La Lune suit la Terre et orbite autour d'elle (rotation rapide).
const moonGeo = new SphereGeometry(0.18, 24, 24);
const moonMat = new MeshBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0 });
const moon = new Mesh(moonGeo, moonMat);
const moonHaloMat = new MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0, blending: AdditiveBlending });
const moonHalo = new Mesh(new SphereGeometry(0.28, 18, 18), moonHaloMat);
moon.add(moonHalo);
scene.add(moon);
const MOON_ORBIT_R     = 1.6;       // distance Lune ↔ Terre
const MOON_ORBIT_SPEED = 1.4;       // ~4-5 secondes par tour

// ── Orbites visualisées (anneaux fins en arrière-plan) ────────────────────────
// 3 anneaux discrets pour matérialiser les trajectoires : Terre, Jupiter, Saturne
// + l'orbite de la Lune autour de la Terre. Couleur très atténuée, opacité basse.
function makeOrbitRing(radius, color, opacity, yScale = 0.35) {
  const segments = 64;
  const positions = new Float32Array((segments + 1) * 3);
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions[i * 3]     = Math.cos(a) * radius;
    positions[i * 3 + 1] = Math.sin(a) * radius * yScale;
    positions[i * 3 + 2] = 0;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  const mat = new LineBasicMaterial({
    color, transparent: true, opacity, blending: AdditiveBlending,
  });
  return { line: new LineLoop(geo, mat), mat, peak: opacity };
}

// Orbites planétaires : Terre/Jupiter/Saturne (placées à un Z proche du
// "milieu" de leur cycle de profondeur pour rester visibles)
const earthOrbitVis   = makeOrbitRing(11, 0x4f8df5, 0.20);
const jupiterOrbitVis = makeOrbitRing(15, 0xfb923c, 0.14);
const saturnOrbitVis  = makeOrbitRing(19, 0xfde68a, 0.14);
earthOrbitVis.line.position.z   = -22;
jupiterOrbitVis.line.position.z = -28;
saturnOrbitVis.line.position.z  = -32;
scene.add(earthOrbitVis.line, jupiterOrbitVis.line, saturnOrbitVis.line);

// Orbite de la Lune autour de la Terre (rappel visuel — suivra la Terre)
const moonOrbitVis = makeOrbitRing(MOON_ORBIT_R, 0xcbd5e1, 0.25, 0.4);
scene.add(moonOrbitVis.line);

// ── Resize ────────────────────────────────────────────────────────────────────
let rebuildTimer;
function onResize() {
  const w = canvas.offsetWidth, h = canvas.offsetHeight;
  canvasW = w; canvasH = h;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(buildLines, 400);
}
window.addEventListener('resize', onResize, { passive: true });
// ResizeObserver complémentaire (Agent 2 #9) : capte les changements de
// taille du canvas causés par le layout (chargement d'images, polices,
// View Transitions) — pas seulement le redimensionnement de la fenêtre.
// Sans ça, canvasW/H devenaient obsolètes après le 1er paint et la
// projection 3D des pills tombait sur de mauvaises coordonnées →
// pills cosmiques visuellement superposées.
if ('ResizeObserver' in window) {
  const ro = new ResizeObserver(() => onResize());
  ro.observe(canvas);
}

await yieldToMain();
// ── Constellations en arrière-plan ────────────────────────────────────────────
// Représentations stylisées des grandes constellations, projetées sur un plan
// lointain (z = -28). Une seule visible à la fois, fade in/out toutes les 10s.
// Coordonnées dans un repère local [-1, 1] remappées à l'échelle scène.
const BG_Z          = -28;
const CONST_SCALE_X = 22;
const CONST_SCALE_Y = 11;

const CONSTELLATIONS = [
  // ── Les 7 grandes/complexes (déjà présentes) ────────────────────────────────
  {
    name: 'Hydre',
    fact: "La plus grande constellation du ciel (1303°²) · 68 étoiles à l'œil nu · s'étend sur 100° du ciel · visible de janvier à juin",
    stars: [
      [-0.92,  0.55], [-0.82, 0.65], [-0.78, 0.48], [-0.7, 0.6],
      [-0.55, 0.42], [-0.35, 0.2], [-0.15, 0.05], [0.05, -0.08],
      [0.25, -0.2], [0.45, -0.32], [0.6, -0.48], [0.78, -0.6], [0.95, -0.78],
    ],
    edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,7],[7,8],[8,9],[9,10],[10,11],[11,12]],
    specials: [],
  },
  {
    name: 'Éridan',
    fact: "6ᵉ plus grande (1138°²) · le fleuve mythologique du nord au sud · Achernar, étoile bleue très brillante (mag. 0,46)",
    stars: [
      [0.7, 0.85], [0.5, 0.72], [0.6, 0.55], [0.4, 0.45],
      [0.5, 0.25], [0.3, 0.12], [0.1, -0.02], [-0.05, -0.22],
      [0.05, -0.4], [-0.15, -0.55], [-0.05, -0.72], [-0.3, -0.88],
    ],
    edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,7],[7,8],[8,9],[9,10],[10,11]],
    specials: [{ index: 11, name: 'Achernar', size: 0.42 }],
  },
  {
    name: 'Centaure',
    fact: "9ᵉ plus grande · abrite α Centauri, système stellaire le plus proche du Soleil (4,37 al) · Oméga Centauri, amas globulaire spectaculaire",
    stars: [
      [-0.65, 0.55], [-0.45, 0.45], [-0.25, 0.6], [-0.05, 0.35],
      [0.18, 0.5], [0.3, 0.18], [0.45, -0.02],
      [-0.55, -0.45], [-0.35, -0.6], [0.05, -0.55],
      [0.55, -0.3], [0.72, -0.55],
    ],
    edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,10],[10,11],[1,7],[7,8],[5,9],[9,11]],
    specials: [{ index: 11, name: 'α Centauri', size: 0.48 }],
  },
  {
    name: 'Poupe',
    fact: "Partie arrière du Navire Argo (constellation antique divisée en 3) · ζ Puppis, étoile supergéante très chaude",
    stars: [
      [-0.55, 0.65], [-0.3, 0.78], [-0.05, 0.6], [0.18, 0.7],
      [0.05, 0.3], [-0.18, 0.15], [-0.42, 0.22], [-0.55, 0.0],
    ],
    edges: [[0,1],[1,2],[2,3],[2,4],[4,5],[5,6],[6,7],[4,7]],
    specials: [],
  },
  {
    name: 'Carène',
    fact: "Quille du Navire Argo · contient Canopus, 2ᵉ étoile la plus brillante du ciel (mag. -0,74) après Sirius",
    stars: [
      [-0.7, -0.35], [-0.48, -0.48], [-0.18, -0.55], [0.1, -0.6],
      [0.4, -0.62], [0.65, -0.5], [0.48, -0.3], [0.18, -0.38],
      [-0.92, -0.72],
    ],
    edges: [[8,0],[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,7],[7,2]],
    specials: [{ index: 8, name: 'Canopus', size: 0.55 }],
  },
  {
    name: 'Voiles',
    fact: "Les voiles du Navire Argo · contient la Nébuleuse des Voiles, vestige d'une supernova explosée il y a ~11 000 ans",
    stars: [
      [0.0, 0.65], [-0.32, 0.45], [-0.52, 0.2], [-0.42, -0.12],
      [-0.1, -0.05], [0.22, 0.18], [0.32, 0.45], [-0.02, 0.28],
    ],
    edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,0],[7,1],[7,5]],
    specials: [],
  },
  {
    name: 'Hercule',
    fact: "5ᵉ plus grande · forme complexe difficile à identifier · abrite M13, l'amas globulaire le plus spectaculaire de l'hémisphère nord",
    stars: [
      [-0.72, 0.72], [-0.42, 0.52], [-0.58, 0.32], [-0.22, 0.58],
      [-0.3, 0.1], [-0.08, 0.0], [0.12, 0.05],
      [0.0, -0.2], [0.22, -0.28],
      [0.4, 0.42], [0.58, 0.6], [0.3, 0.72],
      [-0.18, 0.0],
    ],
    edges: [[0,1],[1,2],[2,3],[3,9],[9,10],[10,11],[1,4],[4,5],[5,6],[6,9],[5,7],[6,8]],
    specials: [{ index: 12, name: 'M13', size: 0.4 }],
  },
  // ── 10 constellations les plus connues du grand public ──────────────────────
  {
    name: 'Grande Ourse',
    fact: "Astérisme de la Grande Casserole / Big Dipper · 7 étoiles emblématiques · Mizar, première étoile double historique découverte (1650)",
    stars: [
      [-0.55, 0.35], [-0.7, 0.18], [-0.6, -0.05], [-0.4, 0.12],
      [-0.15, 0.2], [0.1, 0.35], [0.35, 0.45],
    ],
    edges: [[0,1],[1,2],[2,3],[3,0],[3,4],[4,5],[5,6]],
    specials: [{ index: 5, name: 'Mizar', size: 0.4 }],
  },
  {
    name: 'Petite Ourse',
    fact: "Contient Polaris, l'étoile polaire qui indique le Nord vrai à <1° près · circumpolaire dans l'hémisphère nord",
    stars: [
      [-0.1, 0.85], [-0.15, 0.6], [-0.05, 0.4], [-0.1, 0.15],
      [-0.05, -0.1], [-0.3, -0.05], [-0.3, 0.18],
    ],
    edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,2]],
    specials: [{ index: 0, name: 'Polaris', size: 0.5 }],
  },
  {
    name: 'Orion',
    fact: "Le Chasseur · Bételgeuse (géante rouge en fin de vie) et Rigel (supergéante bleue) · Ceinture d'Orion · Nébuleuse M42 visible à l'œil nu",
    stars: [
      [-0.35, 0.55], [0.35, 0.5],          // Bételgeuse, Bellatrix
      [-0.15, 0.05], [0.0, 0.0], [0.15, -0.05],  // Ceinture
      [-0.4, -0.55], [0.35, -0.5],         // Saiph, Rigel
    ],
    edges: [[0,1],[0,2],[1,4],[2,3],[3,4],[2,5],[4,6],[5,6]],
    specials: [
      { index: 0, name: 'Bételgeuse', size: 0.5 },
      { index: 6, name: 'Rigel',      size: 0.5 },
    ],
  },
  {
    name: 'Cassiopée',
    fact: "Le W céleste · 5 étoiles formant un W (ou M selon saison) · circumpolaire et opposée à la Grande Ourse autour de Polaris",
    stars: [
      [-0.75, 0.05], [-0.45, 0.45], [-0.05, -0.05], [0.35, 0.35], [0.65, -0.05],
    ],
    edges: [[0,1],[1,2],[2,3],[3,4]],
    specials: [],
  },
  {
    name: 'Cygne',
    fact: "La Croix du Nord · Deneb forme l'un des 3 sommets du Triangle d'été (avec Véga et Altaïr) · vole le long de la Voie lactée",
    stars: [
      [0.0, 0.75], [0.0, 0.25], [0.55, 0.15], [-0.55, 0.15], [0.0, -0.55],
    ],
    edges: [[0,1],[1,2],[1,3],[1,4]],
    specials: [{ index: 0, name: 'Deneb', size: 0.5 }],
  },
  {
    name: 'Lion',
    fact: "Régulus, le « cœur du Lion » · faucille (tête) + triangle (arrière) · les Léonides, pluie de météores spectaculaire en novembre",
    stars: [
      [-0.45, -0.3], [-0.4, 0.0], [-0.6, 0.15], [-0.75, 0.35], [-0.55, 0.45], [-0.78, 0.55],
      [0.2, 0.25], [0.3, -0.05], [0.65, 0.2],
    ],
    edges: [[5,3],[3,4],[4,2],[2,1],[1,0],[1,6],[6,8],[8,7],[7,0]],
    specials: [{ index: 0, name: 'Régulus', size: 0.48 }],
  },
  {
    name: 'Scorpion',
    fact: "Antarès, géante rouge rivale de Mars (« anti-Arès ») · sa queue se termine par Shaula, le dard · zodiacale, visible en été",
    stars: [
      [-0.7, 0.55], [-0.55, 0.4], [-0.3, 0.3], [-0.1, 0.0],
      [-0.18, -0.15], [0.1, -0.3], [0.3, -0.45], [0.55, -0.5], [0.75, -0.3],
    ],
    edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,7],[7,8]],
    specials: [{ index: 3, name: 'Antarès', size: 0.5 }],
  },
  {
    name: 'Taureau',
    fact: "Aldébaran, l'œil rouge du Taureau · contient les Pléiades (M45, amas ouvert visible à l'œil nu) et les Hyades autour d'Aldébaran",
    stars: [
      [-0.55, 0.3], [-0.3, 0.15], [0.0, 0.0], [0.3, 0.2], [0.55, 0.4],
      [-0.75, 0.55], [0.75, 0.7],
    ],
    edges: [[0,1],[1,2],[2,3],[3,4],[0,5],[4,6]],
    specials: [{ index: 2, name: 'Aldébaran', size: 0.5 }],
  },
  {
    name: 'Gémeaux',
    fact: "Castor (système de 6 étoiles) et Pollux (géante orange) forment les têtes des jumeaux · zodiacale · pluie des Géminides en décembre",
    stars: [
      [-0.25, 0.65], [0.25, 0.55],
      [-0.3, 0.25], [0.2, 0.18],
      [-0.4, -0.3], [0.05, -0.4],
    ],
    edges: [[0,1],[0,2],[1,3],[2,4],[3,5],[4,5]],
    specials: [
      { index: 0, name: 'Castor', size: 0.42 },
      { index: 1, name: 'Pollux', size: 0.45 },
    ],
  },
  {
    name: 'Lyre',
    fact: "Véga, 2ᵉ étoile la plus brillante de l'hémisphère nord · contient la Nébuleuse de l'Anneau M57 et le Triangle d'été",
    stars: [
      [0.0, 0.6], [-0.18, 0.42], [0.18, 0.42], [-0.22, 0.05], [0.22, 0.1], [0.0, -0.3],
    ],
    edges: [[0,1],[0,2],[1,2],[1,3],[2,4],[3,5],[4,5],[3,4]],
    specials: [{ index: 0, name: 'Véga', size: 0.55 }],
  },
];

// Couleur thématique du tracé de chaque constellation (chacune a sa
// signature visuelle ; couleurs choisies en lien avec l'étoile dominante
// ou la mythologie : Hydre/eau=turquoise, Cygne=blanc pur, Antarès=rouge…)
const CONST_LINE_COLOR = {
  'Hydre':         0x06b6d4,   // cyan turquoise (l'hydre aquatique)
  'Éridan':        0x6366f1,   // indigo (le fleuve nocturne)
  'Centaure':      0xd946ef,   // magenta (mythologique)
  'Poupe':         0xfb923c,   // ambre (bois de navire)
  'Carène':        0xfbbf24,   // or (Canopus, étoile éclatante)
  'Voiles':        0xbae6fd,   // bleu pâle (voiles claires)
  'Hercule':       0xa78bfa,   // violet royal (héros divin)
  'Grande Ourse':  0x60a5fa,   // bleu clair
  'Petite Ourse':  0x7dd3fc,   // cyan glacé (pôle Nord)
  'Orion':         0xf97316,   // orange ardent (Bételgeuse rouge)
  'Cassiopée':     0xf472b6,   // rose (reine)
  'Cygne':         0xffffff,   // blanc pur
  'Lion':          0xfacc15,   // or félin
  'Scorpion':      0xdc2626,   // rouge sang (Antarès)
  'Taureau':       0xea580c,   // orange (Aldébaran)
  'Gémeaux':       0x818cf8,   // bleu-violet (duo)
  'Lyre':          0x34d399,   // vert émeraude (Véga)
};
const constMatBase = { star: 0xd8e3ff, starBright: 0xffd96a };

let _cBuilt = 0;
for (const c of CONSTELLATIONS) {
  const g = new Group();
  g.position.set(0, 0, BG_Z);

  const lineCol = CONST_LINE_COLOR[c.name] ?? 0x6da3ff;

  c.starsRef = [];
  c.stars.forEach((p, i) => {
    const special = c.specials.find(s => s.index === i);
    const r = special ? special.size : 0.16;
    const mat = new MeshBasicMaterial({
      color: special ? constMatBase.starBright : constMatBase.star,
      transparent: true,
      opacity: 0,
    });
    const sphere = new Mesh(new SphereGeometry(r, 12, 12), mat);
    sphere.position.set(p[0] * CONST_SCALE_X, p[1] * CONST_SCALE_Y, 0);
    g.add(sphere);
    c.starsRef.push(sphere);

    // Halo subtil pour les étoiles brillantes notables
    if (special) {
      const haloMat = new MeshBasicMaterial({
        color: constMatBase.starBright,
        transparent: true,
        opacity: 0,
      });
      const halo = new Mesh(new SphereGeometry(r * 2.4, 14, 14), haloMat);
      halo.position.copy(sphere.position);
      halo.userData.isHalo = true;
      g.add(halo);
      c.starsRef.push(halo);
    }
  });

  // Lines avec couleur thématique propre à la constellation
  const positions = [];
  c.edges.forEach(([a, b]) => {
    const pa = c.stars[a], pb = c.stars[b];
    positions.push(pa[0] * CONST_SCALE_X, pa[1] * CONST_SCALE_Y, 0);
    positions.push(pb[0] * CONST_SCALE_X, pb[1] * CONST_SCALE_Y, 0);
  });
  const lineGeo = new BufferGeometry();
  lineGeo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const lineMatC = new LineBasicMaterial({
    color: lineCol,
    linewidth: 2,            // (ignoré par WebGL standard mais utile en doc)
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
  });
  c.linesRef = new LineSegments(lineGeo, lineMatC);
  // On utilise un Group avec 2 passes pour épaissir visuellement la ligne
  // (additive blending) — donne une vraie présence à la couleur
  const lineMatGlow = new LineBasicMaterial({
    color: lineCol,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
  });
  c.linesGlow = new LineSegments(lineGeo.clone(), lineMatGlow);
  c.linesGlow.scale.set(1.02, 1.02, 1.02);
  g.add(c.linesGlow);
  g.add(c.linesRef);

  g.visible = false;     // masqué par défaut ; la boucle active la constellation courante
  scene.add(g);
  c.group = g;
  if (++_cBuilt % 4 === 0) await yieldToMain();   // fractionne le build des 17 constellations
}

// État du cycle constellation
let constIdx     = 0;
let constTimer   = 0;
const CONST_INTERVAL = 6;         // 6s par constellation (cycle complet)
const CONST_FADE     = 0.9;       // 0.9s fade in / out
const CONST_PEAK_OP  = 0.9;       // opacité max (constellations bien visibles)
const CONST_ZOOM_AMP = 0.6;       // (utilisé pour le zoom inclusif)
const CONST_Z_OFFSET = 14;        // distance Z parcourue à chaque switch (zoom inclusif)

const labelEl     = document.getElementById('three-bg-label');
const labelNameEl = labelEl?.querySelector('[data-cn-name]');
const labelFactEl = labelEl?.querySelector('[data-cn-fact]');

await yieldToMain();
// ── Pills DOM (étiquettes 2D suivant les objets célestes en arrière-plan) ────
// Chaque pill se positionne via projection 3D → écran à chaque frame.
const pillsContainer = document.getElementById('cosmic-pills');
const cosmicPills = [];   // [{ el, getPos, getOpacity, color }]
const _projVec = new Vector3();

function makePill(name, colorHex) {
  if (!pillsContainer) return null;
  const el = document.createElement('span');
  el.className = 'cosmic-pill';
  el.textContent = name;
  const colorStr = '#' + colorHex.toString(16).padStart(6, '0');
  el.style.setProperty('--pill-color', colorStr);
  pillsContainer.appendChild(el);
  return el;
}

// Pills pour chaque planète
planets.forEach(p => {
  const el = makePill(p.name, p.color);
  if (!el) return;
  cosmicPills.push({
    el,
    getPos: () => p.mesh.position,
    getOpacity: () => p.tracked[0].m.opacity / p.tracked[0].peak,  // 0..1 selon présence
    offsetY: -22,
  });
});

// Pill pour la Lune
{
  const el = makePill('Lune', 0xcbd5e1);
  if (el) {
    cosmicPills.push({
      el,
      getPos: () => moon.position,
      getOpacity: () => moonMat.opacity / 0.9,
      offsetY: -18,
    });
  }
}

// Pills pour les nuages cosmiques
nebulaClouds.forEach(c => {
  const el = makePill(c.name, c.color);
  if (!el) return;
  cosmicPills.push({
    el,
    getPos: () => c.mesh.position,
    getOpacity: () => Math.min(1, c.mat.opacity / 0.28),
    offsetY: 0,
  });
});

function updateCosmicPills() {
  const w = canvasW, h = canvasH;  // dimensions en cache : zéro lecture de layout par frame
  for (let i = 0; i < cosmicPills.length; i++) {
    const p = cosmicPills[i];
    const opacity = p.getOpacity();
    // Masquer si quasi-invisible (économie de DOM)
    if (opacity < 0.08) {
      if (p.el.style.opacity !== '0') p.el.style.opacity = '0';
      continue;
    }
    _projVec.copy(p.getPos()).project(camera);
    // Hors écran ? (NDC > 1 ou < -1 en X/Y, ou Z > 1 = derrière camera)
    if (_projVec.z > 1 || Math.abs(_projVec.x) > 1.15 || Math.abs(_projVec.y) > 1.15) {
      if (p.el.style.opacity !== '0') p.el.style.opacity = '0';
      continue;
    }
    const x = (_projVec.x * 0.5 + 0.5) * w;
    const y = (-_projVec.y * 0.5 + 0.5) * h + (p.offsetY || 0);
    p.el.style.setProperty('--pill-x', x + 'px');
    p.el.style.setProperty('--pill-y', y + 'px');
    p.el.style.opacity = String(opacity * 0.85);
  }
}

function setConstellationAlpha(c, alpha) {
  c.starsRef.forEach(s => {
    const isHalo = s.userData && s.userData.isHalo;
    s.material.opacity = alpha * (isHalo ? 0.5 : 1);
  });
  // Tracés très lisibles : ligne principale + ligne glow plus large
  c.linesRef.material.opacity = alpha * 0.95;
  if (c.linesGlow) c.linesGlow.material.opacity = alpha * 0.55;
}

// ── Animation loop ────────────────────────────────────────────────────────────
// Boucle pausable (hors-vue / onglet caché) + plafonnée à ~30 fps : un fond
// décoratif n'a pas besoin de 60 fps, et libérer le main-thread corrige TBT/TTI.
let frameCount = 0;
const clock = new Clock();
let running = false;
let rafId = 0;
let lastFrame = 0;
const FRAME_MS = 33;            // ~30 fps

function loop(now) {
  if (!running) return;
  rafId = requestAnimationFrame(loop);
  if (now - lastFrame < FRAME_MS) return;   // plafonne le framerate
  lastFrame = now;
  animate();
}
function startLoop() {
  if (running) return;
  running = true;
  clock.getDelta();            // reset le delta pour éviter un saut de dt après pause
  rafId = requestAnimationFrame(loop);
}
function stopLoop() {
  running = false;
  cancelAnimationFrame(rafId);
}

function animate() {
  const t  = clock.getElapsedTime();
  const dt = Math.min(0.033, clock.getDelta() || 0.016);
  frameCount++;

  // Mode switching
  if (lastModeSwitch === 0) lastModeSwitch = t;
  if (modeBlend < 1) {
    modeBlend = Math.min(1, modeBlend + dt / MODE_BLEND_TIME);
    if (modeBlend >= 1) {
      modeIdx = nextModeIdx;
      lastModeSwitch = t;
    }
  } else if (t - lastModeSwitch > MODE_DURATION) {
    pickNextMode();
  }

  // Mode params (interpolés)
  const driftScale  = blendedNum('driftScale');
  const opacBase    = blendedNum('nodeOpacityBase');
  const opacAmp     = blendedNum('nodeOpacityAmp');
  const swirl       = blendedNum('swirl');

  // Twinkle subtil du fond étoilé
  starMat.opacity = 0.85 + 0.12 * Math.sin(t * 0.4);
  brightMat.opacity = 0.85 + 0.15 * Math.sin(t * 0.8 + 1.2);

  // Rotation très lente de tout le champ stellaire (effet "cosmos qui tourne")
  starfield.rotation.y = t * 0.008;
  starfield.rotation.x = Math.sin(t * 0.02) * 0.05;
  brightStars.rotation.y = t * 0.008;

  // Expansion de l'Univers : "breathing" subtil du champ stellaire
  // (les étoiles dérivent légèrement vers l'extérieur puis reviennent)
  const expansion = 1 + Math.sin(t * 0.04) * 0.04;
  starfield.scale.setScalar(expansion);
  brightStars.scale.setScalar(expansion);

  // Animation des nuages galactiques — drift + rotation + twinkle + cycle de
  // profondeur (chaque nuage part du lointain, vient au premier plan, repart)
  nebulaClouds.forEach((c, i) => {
    // Cycle de présence (0 → 1 → 0 en sinusoïde lisse)
    const cycle = (t / c.cycleDuration + c.cyclePhase) % 1;
    const presence = 0.5 - 0.5 * Math.cos(cycle * 2 * Math.PI);
    // Z varie : très loin (fog atténue à zéro) → proche (visible)
    const z = c.zFar + (c.zNear - c.zFar) * presence;

    // Drift sinusoïdal autour de la position de base
    c.mesh.position.x = c.basePosition.x + Math.sin(t * c.driftSpeed + c.driftPhase) * 2.5;
    c.mesh.position.y = c.basePosition.y + Math.cos(t * c.driftSpeed * 0.7 + c.driftPhase) * 1.8;
    c.mesh.position.z = z;
    // Rotation lente sur Z
    c.mesh.rotation.z += c.rotSpeed * dt * 2;
    // Twinkle d'opacité × présence (fade in/out lié à la profondeur)
    const twinkle = c.twinkleBase + c.twinkleAmp * Math.sin(t * 0.3 + c.twinklePhase);
    const opacityFactor = Math.pow(presence, 1.3);  // accentue la disparition
    c.mat.opacity = twinkle * opacityFactor;
  });

  // Planètes orbitales : cycle apparition (du lointain) → présence → disparition
  // chacune a son propre rythme, profondeur et déphasage
  let earthRef = null;
  let earthPresence = 0;
  planets.forEach(p => {
    // Cycle de présence (0 → 1 → 0 en sinusoïde lisse)
    const cycle = (t / p.cycleDuration + p.cyclePhase) % 1;
    const presence = 0.5 - 0.5 * Math.cos(cycle * 2 * Math.PI);   // 0 ↗ 1 ↘ 0
    // Z varie entre zFar (loin, invisible) et zNear (proche, visible)
    const zBase = p.zFar + (p.zNear - p.zFar) * presence;

    // Orbite XY (toujours active)
    const angle = t * p.orbitSpeed + p.phase;
    p.mesh.position.x = Math.cos(angle) * p.orbitR;
    p.mesh.position.y = Math.sin(angle) * p.orbitR * 0.35 + p.orbitTilt * p.orbitR;
    p.mesh.position.z = zBase + Math.sin(angle) * 2;
    p.mesh.rotation.y += dt * p.spinSpeed;

    // Fade in/out via opacité (en plus du fog qui atténue déjà la lumière)
    // Courbe en puissance 1.4 pour que la "disparition" soit plus marquée
    const opacityFactor = Math.pow(presence, 1.4);
    p.tracked.forEach(entry => { entry.m.opacity = entry.peak * opacityFactor; });

    if (p.isEarth) { earthRef = p; earthPresence = presence; }
  });

  // Lune : orbite autour de la Terre, visible quand la Terre l'est
  if (earthRef) {
    const moonAng = t * MOON_ORBIT_SPEED;
    moon.position.x = earthRef.mesh.position.x + Math.cos(moonAng) * MOON_ORBIT_R;
    moon.position.y = earthRef.mesh.position.y + Math.sin(moonAng) * MOON_ORBIT_R * 0.4;
    moon.position.z = earthRef.mesh.position.z + Math.sin(moonAng) * 0.6;
    const moonOpacity = Math.pow(earthPresence, 1.4);
    moonMat.opacity     = 0.9  * moonOpacity;
    moonHaloMat.opacity = 0.25 * moonOpacity;
    // L'anneau d'orbite de la Lune suit la Terre
    moonOrbitVis.line.position.copy(earthRef.mesh.position);
    moonOrbitVis.mat.opacity = moonOrbitVis.peak * moonOpacity;
  }

  // Anneaux orbitaux des planètes : opacité légère oscillante (subtilité)
  const ringPulse = 0.7 + 0.3 * Math.sin(t * 0.2);
  earthOrbitVis.mat.opacity   = earthOrbitVis.peak * ringPulse;
  jupiterOrbitVis.mat.opacity = jupiterOrbitVis.peak * ringPulse;
  saturnOrbitVis.mat.opacity  = saturnOrbitVis.peak * ringPulse;

  // Icosaèdres (forme terrestre, inchangée par le mode)
  ico.rotation.x  = t * 0.08;
  ico.rotation.y  = t * 0.11;
  ico2.rotation.x = t * 0.05;
  ico2.rotation.y = -t * 0.07;

  // Nodes — un seul Points : on met à jour positions + couleurs dans les buffers
  for (let n = 0; n < NODE_COUNT; n++) {
    const node = nodes[n];

    // Drift + swirl (rotation orbitale légère autour du centre)
    if (swirl !== 0) {
      const x = node.position.x, z = node.position.z;
      const cos = Math.cos(swirl), sin = Math.sin(swirl);
      node.position.x = x * cos - z * sin;
      node.position.z = x * sin + z * cos;
    }
    node.position.x += node.vx * driftScale;
    node.position.y += node.vy * driftScale;
    node.position.z += node.vz * driftScale;
    node.position.y += Math.sin(t * 0.6 + node.phase) * 0.002;

    // Boundary wrap
    const B = SPREAD;
    if (node.position.x >  B) node.position.x = -B;
    if (node.position.x < -B) node.position.x =  B;
    if (node.position.y >  B * 0.7) node.position.y = -B * 0.7;
    if (node.position.y < -B * 0.7) node.position.y =  B * 0.7;
    if (node.position.z >  B) node.position.z = -B;
    if (node.position.z < -B) node.position.z =  B;
    node.position.toArray(nodePositions, n * 3);

    // Couleur × opacité bakée dans le vertex color (fond sombre → atténuer ≈ alpha)
    const col = blendedColor(node.paletteIdx);
    const a = opacBase + opacAmp * Math.sin(t * 1.2 + node.phase);
    nodeColors[n * 3]     = col.r * a;
    nodeColors[n * 3 + 1] = col.g * a;
    nodeColors[n * 3 + 2] = col.b * a;
  }
  nodeGeo.attributes.position.needsUpdate = true;
  nodeGeo.attributes.color.needsUpdate = true;

  // Rebuild lines périodiquement (Agent 2 #3) — fréquence divisée par 5 :
  // avant : tous les 6 frames (= 5×/s à 30fps) = long-tasks rouges récurrents
  //         dans DevTools Performance, GC pressure permanente.
  // après : tous les 30 frames (= 1×/s) — divise par 5 le coût GC et
  //         supprime les pics réguliers de long-tasks.
  if (frameCount % 30 === 0) buildLines();

  // Constellations en arrière-plan : fade in → hold → fade out → switch
  // ZOOM INCLUSIF : à chaque switch, la constellation arrive du lointain
  // (z = BG_Z - CONST_Z_OFFSET) et se rapproche de la caméra (z = BG_Z).
  // À la disparition, elle continue d'avancer (z = BG_Z + CONST_Z_OFFSET)
  // tout en se dilatant uniformément (scale 1 → 1.6) pour "englober" l'écran.
  constTimer += dt;
  const hold = CONST_INTERVAL - 2 * CONST_FADE;
  let alpha;
  let zoomScale = 1;
  let zPos = BG_Z;
  if (constTimer < CONST_FADE) {
    // Fade in : opacity 0→peak, scale 0.45→1.0, z avance vers la caméra
    const p = constTimer / CONST_FADE;
    const eased = 1 - Math.pow(1 - p, 3);  // easeOutCubic
    alpha = p * CONST_PEAK_OP;
    zoomScale = 0.45 + 0.55 * eased;
    zPos = BG_Z - CONST_Z_OFFSET * (1 - eased);
  } else if (constTimer < CONST_FADE + hold) {
    alpha = CONST_PEAK_OP;
    zoomScale = 1;
    zPos = BG_Z;
  } else if (constTimer < CONST_INTERVAL) {
    // Fade out : opacity peak→0, scale 1.0→1.6, z continue d'avancer
    const p = (constTimer - CONST_FADE - hold) / CONST_FADE;
    const eased = Math.pow(p, 2);  // easeInQuad
    alpha = (1 - p) * CONST_PEAK_OP;
    zoomScale = 1 + CONST_ZOOM_AMP * eased;
    zPos = BG_Z + CONST_Z_OFFSET * eased;
  } else {
    // Switch — masque/reset l'ancienne, passe à la suivante
    const old = CONSTELLATIONS[constIdx];
    setConstellationAlpha(old, 0);
    old.group.scale.set(1, 1, 1);
    old.group.position.z = BG_Z;
    constIdx = (constIdx + 1) % CONSTELLATIONS.length;
    constTimer = 0;
    alpha = 0;
    zoomScale = 0.45;            // démarre tout petit (zoom in à venir)
    zPos = BG_Z - CONST_Z_OFFSET;  // démarre loin
  }
  // Légère rotation lente du groupe pour donner de la vie
  const cur = CONSTELLATIONS[constIdx];
  cur.group.visible = true;
  cur.group.rotation.z = Math.sin(t * 0.05) * 0.04;
  // Zoom inclusif : scale uniforme + translate Z vers la caméra
  cur.group.scale.setScalar(zoomScale);
  cur.group.position.z = zPos;
  setConstellationAlpha(cur, alpha);

  // Masque les autres + reset leur position/scale (au cas où après resize/HMR)
  CONSTELLATIONS.forEach((c, i) => {
    if (i !== constIdx) {
      c.group.visible = false;   // invisible → plus dessinée (≈140 draw calls en moins)
      c.group.scale.set(1, 1, 1);
      c.group.position.z = BG_Z;
    }
  });

  // Label HTML (apparaît avec la constellation)
  if (labelEl && labelNameEl && labelFactEl) {
    labelNameEl.textContent = cur.name;
    labelFactEl.textContent = cur.fact;
    labelEl.style.opacity = String(Math.min(1, alpha / CONST_PEAK_OP * 0.95));
  }

  // Update positions des pills DOM (projection 3D → écran) — 1 frame sur 2
  if (frameCount % 2 === 0) updateCosmicPills();

  // Intro zoom cosmique : caméra recule de l'échelle humaine (z=4) vers
  // l'échelle cosmique (z=28) avec easing easeOutQuart, puis orbite douce.
  if (introProgress < 1) {
    introProgress = Math.min(1, introProgress + dt / INTRO_DURATION);
    const eased = 1 - Math.pow(1 - introProgress, 4);  // easeOutQuart
    camera.position.z = CAMERA_START_Z + (CAMERA_END_Z - CAMERA_START_Z) * eased;
    // Pendant l'intro, garde la caméra centrée (pas d'orbite encore)
    camera.position.x = 0;
    camera.position.y = 0;
  } else {
    // Après l'intro : orbite douce continue (effet "vol spatial")
    const orbit = (t - INTRO_DURATION) * 0.025;
    camera.position.z = CAMERA_END_Z;
    camera.position.x = Math.sin(orbit) * 1.8;
    camera.position.y = Math.sin((t - INTRO_DURATION) * 0.06) * 0.9;
  }
  camera.lookAt(scene.position);

  renderer.render(scene, camera);
}

// Pause la boucle quand le hero sort du viewport (scroll) ou que l'onglet est
// caché → rend le main-thread idle, ce que Lighthouse récompense (TTI/TBT).
if ('IntersectionObserver' in window) {
  new IntersectionObserver((entries) => {
    entries[0].isIntersecting ? startLoop() : stopLoop();
  }, { threshold: 0 }).observe(canvas);
}
document.addEventListener('visibilitychange', () => {
  document.hidden ? stopLoop() : startLoop();
});

startLoop();
} // fin initScene
