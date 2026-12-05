import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';

const byId = (id) => document.getElementById(id);
const modeButtons = [...document.querySelectorAll('[data-mode]')];
const stageButtons = [...document.querySelectorAll('[data-stage]')];
const layerInputs = [...document.querySelectorAll('[data-group]')];
const pieces = [];
const view = byId('scene');
const number = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const stages = [
  [0, 'Captación', 'El campo del módulo atrae dos barras de 4 kg desde la carga que avanza por la faja principal.'],
  [0.20, 'Arrastre', 'Los tacos acompañan el avance transversal hacia el extremo de descarga. Las barras giran al entrar en contacto.'],
  [0.43, 'Descarga', 'Las barras pasan por la rampa y los deflectores hacia la bandeja del receptor.'],
];
const titles = {
  structure: 'Puente y bastidor', guards: 'Guardas', magnet: 'Módulo magnético',
  drive: 'Accionamiento y banda', receiver: 'Receptor y bandeja',
};
const looks = {
  steel: [0x3c5062, .31, .66], guard: [0xe8a83c, .12, .55],
  stainless: [0xa1b2b3, .43, .35], core: [0x776d60, .23, .55],
  machined: [0x74828b, .42, .38], motor: [0x53616b, .30, .56],
  polymer: [0x292e2d, .03, .88], receiver: [0x849d9b, .37, .43],
};
const modes = {
  assembly: { target: [65, 250, 0], camera: [3450, 2485, 3840], scale: 1230, halfWidth: 1370, label: 'Isométrica' },
  operation: { target: [155, 160, 0], camera: [2720, 1745, 3630], scale: 1290, halfWidth: 1400, label: 'Operación transversal' },
  exploded: { target: [130, 245, 0], camera: [3680, 2450, 3720], scale: 1220, label: 'Separación de conjuntos' },
  impact: { target: [920, -192, 15], camera: [1870, 370, 1600], scale: 505, label: 'Detalle de la descarga' },
};
const exploded = {
  structure: [0, 185, 0], guards: [70, 220, -155], magnet: [-90, -160, 290],
  drive: [-155, 30, -180], receiver: [385, -70, 75],
};

let settings = modes.assembly;
let mode = 'assembly';
let time = 0;
let lastClock = 0;
let playing = false;
let edgeOn = true;
let selected = null;
let displayStage = -1;
let data;
let changed = true;
let orbit, renderer, scene, camera, light, conveyor, rocks, cyclePath;
const tacos = [];
const bars = [];
const badge = 'Vista de ingeniería para revisión del funcionamiento.';

function fetchAsset(name, type) {
  return fetch(new URL(`./assets/${name}`, import.meta.url)).then((response) => {
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    return response[type]();
  });
}

function makeScene() {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.20;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  view.append(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1800, 1800, 1100, -1100, 10, 18500);
  orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = .11;
  orbit.minZoom = .55;
  orbit.maxZoom = 4.0;
  orbit.maxPolarAngle = Math.PI * .82;
  orbit.addEventListener('change', () => { changed = true; });
  new ResizeObserver(resize).observe(view);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x919e91, 2.45));
  light = new THREE.DirectionalLight(0xffedda, 3.05);
  light.position.set(1650, 3600, 2400);
  light.castShadow = true;
  light.shadow.mapSize.set(1536, 1536);
  light.shadow.camera.left = -2050;
  light.shadow.camera.right = 2050;
  light.shadow.camera.top = 2050;
  light.shadow.camera.bottom = -2050;
  light.shadow.camera.far = 7600;
  light.shadow.normalBias = 3;
  light.shadow.bias = -.0002;
  scene.add(light, light.target);
  const fill = new THREE.DirectionalLight(0xbddffa, 1.18);
  fill.position.set(-2020, 950, -1800);
  scene.add(fill);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(18000, 18000), new THREE.ShadowMaterial({ color: 0x273d35, opacity: .16 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -640;
  ground.receiveShadow = true;
  scene.add(ground);
}

function resize() {
  const width = view.clientWidth;
  const height = view.clientHeight;
  if (!width || !height || !renderer) return;
  const ratio = width / height;
  const minHalfWidth = settings.halfWidth ?? settings.scale * 1.28;
  const halfHeight = Math.max(settings.scale, minHalfWidth / ratio);
  camera.left = -halfHeight * ratio;
  camera.right = halfHeight * ratio;
  camera.top = halfHeight;
  camera.bottom = -halfHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  changed = true;
}

function resetCamera() {
  camera.position.fromArray(settings.camera);
  orbit.target.fromArray(settings.target);
  camera.zoom = 1;
  orbit.update();
  resize();
}

function addCadMeshes(metadata, binary) {
  for (const row of metadata.meshes) {
    const [color, metalness, roughness] = looks[row.material];
    const material = new THREE.MeshStandardMaterial({ color, metalness, roughness, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(binary, ...row.positions).slice(), 3));
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(binary, ...row.indices), 1));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.group = row.group;
    const edgeGeometry = new THREE.BufferGeometry();
    edgeGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(binary, ...row.edges).slice(), 3));
    const lines = new THREE.LineSegments(edgeGeometry, new THREE.LineBasicMaterial({ color: 0x132324, transparent: true, opacity: .68 }));
    const holder = new THREE.Group();
    holder.add(mesh, lines);
    holder.renderOrder = 1;
    if (row.movement === 'drive' || row.movement === 'tail') {
      const pivot = row.movement === 'drive' ? data.loop.right : data.loop.left;
      holder.position.x = pivot;
      mesh.position.x = -pivot;
      lines.position.x = -pivot;
    }
    scene.add(holder);
    pieces.push({ holder, mesh, lines, row, from: holder.position.clone() });
  }
}

function makeLoop(loop) {
  const length = loop.right - loop.left;
  const delta = loop.pitchDrive - loop.pitchTail;
  const top = Math.acos(-delta / length);
  const bottom = -top;
  const lineLength = Math.sqrt(length ** 2 - delta ** 2);
  const sections = [
    [lineLength, (v) => [loop.left + v * length, loop.outerTail + v * (loop.outerDrive - loop.outerTail), bottom]],
    [2 * top * loop.pitchDrive, (v) => [loop.right, loop.outerDrive, bottom + v * 2 * top]],
    [lineLength, (v) => [loop.right - v * length, loop.outerDrive - v * (loop.outerDrive - loop.outerTail), top]],
    [(2 * Math.PI - 2 * top) * loop.pitchTail, (v) => [loop.left, loop.outerTail, top + v * (2 * Math.PI - 2 * top)]],
  ];
  const circumference = sections.reduce((sum, section) => sum + section[0], 0);
  return { circumference, at(distance) {
    let remaining = ((distance % circumference) + circumference) % circumference;
    for (const [span, segment] of sections) {
      if (remaining <= span) {
        const [x, radius, angle] = segment(remaining / span);
        return [(radius + 15) * Math.cos(angle) + x, (radius + 15) * Math.sin(angle), angle];
      }
      remaining -= span;
    }
    return [loop.left, -loop.outerTail - 15, bottom];
  } };
}

function box(width, height, length, color, target) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, length), new THREE.MeshStandardMaterial({ color, roughness: .78 }));
  mesh.castShadow = mesh.receiveShadow = true;
  target.add(mesh);
  return mesh;
}

function makePlant() {
  conveyor = new THREE.Group();
  scene.add(conveyor);
  const { y, width } = data.mainBelt;
  box(width - 170, 14, 2440, 0x353c37, conveyor).position.set(0, y - 7, 0);
  for (const sign of [-1, 1]) {
    const side = box(97, 14, 2440, 0x353c37, conveyor);
    side.position.set(sign * (width / 2 - 42), y + 11, 0);
    side.rotation.z = sign * .36;
    box(30, 69, 2460, 0x727c77, conveyor).position.set(sign * (width / 2 + 18), y - 36, 0);
    for (const z of [-860, -294, 294, 860]) {
      box(37, 126, 43, 0x6e7b75, conveyor).position.set(sign * (width / 2 + 18), y - 101, z);
    }
  }
  const rockGeometry = new THREE.IcosahedronGeometry(1, 0);
  const rockMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .95 });
  rocks = new THREE.InstancedMesh(rockGeometry, rockMaterial, 225);
  const palette = [0x66584a, 0x977f65, 0xaa8e74, 0x756a5e, 0xb0a092, 0x4d514b];
  let seed = 14571;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  rocks.userData.stones = Array.from({ length: rocks.count }, (_, index) => {
    rocks.setColorAt(index, new THREE.Color(palette[index % palette.length]));
    return { x: (random() - .5) * (width - 105), z: (random() - .5) * 2360,
      y: y + 22 + random() * 23, size: 15 + random() * 24, tilt: random() * 6 };
  });
  conveyor.add(rocks);
  rocks.castShadow = rocks.receiveShadow = true;
}

function makeAnimationParts() {
  cyclePath = makeLoop(data.loop);
  const ribGeometry = new THREE.BoxGeometry(30, 10, 610);
  const ribMaterial = new THREE.MeshStandardMaterial({ color: 0x3f4441, roughness: .92 });
  const ribEdges = new THREE.EdgesGeometry(ribGeometry);
  for (let i = 0; i < 10; i++) {
    const rib = new THREE.Mesh(ribGeometry, ribMaterial);
    rib.castShadow = rib.receiveShadow = true;
    const lines = new THREE.LineSegments(ribEdges, new THREE.LineBasicMaterial({ color: 0x101e1c, transparent: true, opacity: .6 }));
    rib.add(lines);
    tacos.push(rib);
    scene.add(rib);
  }
  const barGeometry = new THREE.CylinderGeometry(data.test.diameter / 2, data.test.diameter / 2, data.test.length, 24);
  for (const color of [0xe3bd7c, 0xcdced0]) {
    const bar = new THREE.Mesh(barGeometry, new THREE.MeshStandardMaterial({ color, metalness: .44, roughness: .36 }));
    bar.castShadow = true;
    bar.visible = false;
    scene.add(bar);
    bars.push(bar);
  }
}

function interpolate(samples, t) {
  if (t <= samples[0][0]) return samples[0].slice(1);
  const end = samples.length - 1;
  if (t >= samples[end][0]) return samples[end].slice(1);
  let lower = 0, upper = end;
  while (upper - lower > 1) {
    const middle = (upper + lower) >> 1;
    if (samples[middle][0] > t) upper = middle;
    else lower = middle;
  }
  const a = samples[lower], b = samples[upper];
  const fraction = (t - a[0]) / (b[0] - a[0]);
  return a.slice(1).map((value, idx) => value + (b[idx + 1] - value) * fraction);
}

const stoneTransform = new THREE.Object3D();
const up = new THREE.Vector3(0, 1, 0);
const axis = new THREE.Vector3();

function applyScene() {
  const animated = mode === 'operation';
  const diff = mode === 'exploded';
  const impact = mode === 'impact';
  const exposed = animated || impact;
  const show = Object.fromEntries(layerInputs.map((input) => [input.dataset.group, input.checked]));
  const trayY = exposed ? interpolate(impact ? data.impact : data.test.tray, time)[0] + 318 : 0;
  for (const part of pieces) {
    const { holder, mesh, lines, row, from } = part;
    holder.visible = show[row.group];
    holder.position.copy(from);
    holder.rotation.z = 0;
    if (diff) holder.position.add(new THREE.Vector3(...exploded[row.group]));
    if (row.movement === 'tray') holder.position.y += trayY;
    if (animated && row.movement === 'drive') holder.rotation.z = time * data.loop.speed / data.loop.pitchDrive;
    if (animated && row.movement === 'tail') holder.rotation.z = time * data.loop.speed / data.loop.pitchTail;
    const isCover = exposed && row.group === 'guards';
    mesh.material.transparent = isCover;
    mesh.material.opacity = isCover ? .19 : 1;
    mesh.material.depthWrite = !isCover;
    mesh.material.emissive.set(selected === row.group ? 0x274e3f : 0x000000);
    mesh.castShadow = !isCover;
    lines.visible = edgeOn;
    lines.material.opacity = isCover ? .34 : .72;
  }
  tacos.forEach((rib, index) => {
    const [x, y, angle] = cyclePath.at((animated ? time * data.loop.speed : 0) + index * cyclePath.circumference / tacos.length);
    rib.position.set(x, y, 0);
    if (diff) rib.position.add(new THREE.Vector3(...exploded.drive));
    rib.rotation.z = angle;
    rib.visible = show.drive;
    rib.children[0].visible = edgeOn;
  });
  bars.forEach((bar, index) => {
    bar.visible = animated;
    if (!animated) return;
    const trajectory = data.test.bars[index];
    bar.position.fromArray(interpolate(trajectory.poses, time));
    axis.fromArray(interpolate(trajectory.axes, time)).normalize();
    bar.quaternion.setFromUnitVectors(up, axis);
  });
  conveyor.visible = animated;
  if (animated) {
    const shift = time * data.mainBelt.speed;
    rocks.userData.stones.forEach((item, index) => {
      const z = ((item.z + 1180 + shift) % 2360) - 1180;
      stoneTransform.position.set(item.x, item.y, z);
      stoneTransform.rotation.set(item.tilt * .5, item.tilt, .1 * item.tilt);
      stoneTransform.scale.set(item.size, item.size * .68, item.size * .86);
      stoneTransform.updateMatrix();
      rocks.setMatrixAt(index, stoneTransform.matrix);
    });
    rocks.instanceMatrix.needsUpdate = true;
  }
  changed = true;
}

function displayProgress() {
  byId('elapsed').textContent = `${number.format(time)} s`;
  byId('timeline').value = String(time);
  const index = mode === 'impact' ? -1 : (time >= stages[2][0] ? 2 : time >= stages[1][0] ? 1 : 0);
  if (displayStage === index) return;
  displayStage = index;
  stageButtons.forEach((button, idx) => button.setAttribute('aria-pressed', String(idx === index)));
  byId('stage-title').textContent = index < 0 ? 'Impacto y retorno' : stages[index][1];
  byId('stage-detail').textContent = index < 0
    ? 'Contraste de 60 J sobre la bandeja. Esta corrida calcula 24,92 mm de carrera de absorción.'
    : stages[index][2];
}

function setPlaying(value) {
  playing = value;
  byId('play-label').textContent = value ? 'Pausar' : 'Reproducir';
  byId('play-icon').textContent = value ? 'Ⅱ' : '▶';
}

function setTime(value) {
  time = Math.max(0, Math.min(value, duration()));
  displayProgress();
  applyScene();
}

function duration() {
  return mode === 'impact' ? .32 : .84;
}

function setMode(value) {
  mode = value;
  settings = modes[value];
  selected = null;
  byId('camera-view').textContent = settings.label;
  byId('model-info').textContent = mode === 'operation' ? 'Trayectorias calculadas. Faja de planta ilustrativa.' : badge;
  modeButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mode === value)));
  byId('timeline').max = String(duration());
  displayStage = -2;
  setPlaying(false);
  setTime(0);
  resetCamera();
}

function frame(clock) {
  const delta = Math.min(.04, (clock - (lastClock || clock)) / 1000);
  lastClock = clock;
  if (playing) {
    setTime(time + delta * (mode === 'impact' ? .23 : .45));
    if (time >= duration()) setPlaying(false);
  }
  orbit.update();
  if (changed) {
    renderer.render(scene, camera);
    changed = false;
  }
  requestAnimationFrame(frame);
}

function bindControls() {
  modeButtons.forEach((button) => button.addEventListener('click', () => setMode(button.dataset.mode)));
  byId('play').addEventListener('click', () => {
    if (mode !== 'operation' && mode !== 'impact') setMode('operation');
    if (time >= duration()) setTime(0);
    setPlaying(!playing);
  });
  byId('reset-time').addEventListener('click', () => { setPlaying(false); setTime(0); });
  byId('timeline').addEventListener('input', (event) => {
    const value = Number(event.target.value);
    if (mode !== 'operation' && mode !== 'impact') setMode('operation');
    setPlaying(false);
    setTime(value);
  });
  stageButtons.forEach((button) => button.addEventListener('click', () => {
    if (mode !== 'operation') setMode('operation');
    setPlaying(false);
    setTime(stages[Number(button.dataset.stage)][0]);
  }));
  byId('reset-camera').addEventListener('click', resetCamera);
  for (const [id, factor] of [['zoom-in', 1.24], ['zoom-out', 1 / 1.24]]) {
    byId(id).addEventListener('click', () => {
      camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, orbit.minZoom, orbit.maxZoom);
      camera.updateProjectionMatrix();
      changed = true;
    });
  }
  byId('edges').addEventListener('click', (event) => {
    edgeOn = !edgeOn;
    event.currentTarget.setAttribute('aria-pressed', String(edgeOn));
    applyScene();
  });
  layerInputs.forEach((input) => input.addEventListener('change', applyScene));
  let press;
  view.addEventListener('pointerdown', (event) => { press = [event.clientX, event.clientY]; });
  view.addEventListener('pointerup', (event) => {
    if (!press || Math.hypot(event.clientX - press[0], event.clientY - press[1]) > 4) return;
    const bounds = view.getBoundingClientRect();
    const pointer = new THREE.Vector2(2 * (event.clientX - bounds.left) / bounds.width - 1, 1 - 2 * (event.clientY - bounds.top) / bounds.height);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, camera);
    const visible = pieces.filter(({ holder, mesh }) => holder.visible && mesh.material.opacity > .5).map(({ mesh }) => mesh);
    selected = ray.intersectObjects(visible, false)[0]?.object.userData.group ?? null;
    byId('model-info').textContent = selected ? `Selección · ${titles[selected]}` : badge;
    applyScene();
  });
}

async function start() {
  try {
    const [metadata, binary, cycle, changes] = await Promise.all([
      fetchAsset('geometria.json', 'json'), fetchAsset('geometria.bin', 'arrayBuffer'),
      fetchAsset('ciclo.json', 'json'), fetchAsset('materiales.json', 'json'),
    ]);
    data = cycle;
    makeScene();
    addCadMeshes(metadata, binary);
    makePlant();
    makeAnimationParts();
    const list = document.createElement('ul');
    for (const change of changes) {
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = change.title;
      item.append(title, ` ${change.text}`);
      list.append(item);
    }
    byId('materials-changes').replaceChildren(list);
    bindControls();
    setMode('assembly');
    byId('loading').hidden = true;
    view.dataset.ready = 'true';
    requestAnimationFrame(frame);
  } catch (error) {
    byId('loading').textContent = 'No se pudo abrir el modelo 3D. Recarga la página o prueba un navegador con WebGL 2.';
    console.error(error);
  }
}

start();
