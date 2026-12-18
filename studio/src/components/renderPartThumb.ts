import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { renderScadToStl } from '../cad/openscadEngine';
import { buildCall, parseModule } from '../cad/scadLibrary';

// Runtime fallback: when no pre-baked thumbnail exists (e.g. user-imported .scad or ZIP),
// render a real 3D shaded preview from the part's OpenSCAD source and cache it as a data URL.
const WIDTH = 240;
const HEIGHT = 160;
const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();
let renderer: THREE.WebGLRenderer | null = null;
let chain: Promise<unknown> = Promise.resolve();

function getRenderer(): THREE.WebGLRenderer {
  if (renderer) {
    try {
      if (renderer.getContext().isContextLost()) {
        renderer.dispose();
        renderer = null;
      }
    } catch {
      renderer = null;
    }
  }
  if (!renderer) {
    const canvas = document.createElement('canvas');
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      renderer = null;
    });
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(WIDTH, HEIGHT, false);
    renderer.setPixelRatio(1);
  }
  return renderer;
}

function snapshot(stl: ArrayBuffer, hole: boolean, file: string): string {
  const geometry = new STLLoader().parse(stl);
  const material = new THREE.MeshStandardMaterial({
    color: hole ? 0xe4566c : 0x229ad8,
    roughness: 0.42,
    metalness: 0.08,
    transparent: hole,
    opacity: hole ? 0.78 : 1,
  });
  try {
    const motor = file.startsWith('sim_motor_') || file === 'sim_electric_motor.scad';
    const servo = file === 'sim_servo_mg995.scad';
    if (motor || servo) {
      // Contrast the output hardware against the housing on the actual STL.
      // In the axial models the rear face mirrors the shaft mounting plane.
      geometry.computeBoundingBox();
      const tt = file === 'sim_motor_tt.scad' || file === 'sim_electric_motor.scad';
      const body = new THREE.Color(tt ? 0xffb818 : file.endsWith('byg.scad') ? 0x395876 : 0x229ad8);
      const metal = new THREE.Color(0xd4e3f1);
      const pos = geometry.getAttribute('position');
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i += 3) {
        const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
        const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
        const output = servo ? z > 21.8 : tt ? Math.abs(y) > 10.4 : y > -geometry.boundingBox!.min.y + 0.01;
        for (let j = i; j < i + 3; j++) (output ? metal : body).toArray(colors, j * 3);
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      material.color.set(0xffffff);
      material.vertexColors = true;
    }
    geometry.computeVertexNormals();
    geometry.center();
    geometry.computeBoundingSphere();
    const radius = geometry.boundingSphere?.radius || 1;
    const mesh = new THREE.Mesh(geometry, material);
    // OpenSCAD is Z-up; the thumbnail scene is Y-up.
    mesh.rotation.x = -Math.PI / 2;
    // The axial motor's +Y output otherwise faces straight away from the
    // camera. Turn only its thumbnail to show the shaft and mounting flange.
    if (motor) mesh.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI);
    const scene = new THREE.Scene();
    scene.add(mesh);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8ea4bc, 1.15));
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(3, 5, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xd8ecff, 0.55);
    fill.position.set(-4, 2, -2);
    scene.add(fill);

    const camera = new THREE.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, Math.max(10, radius * 24));
    const dist = (radius / Math.sin((camera.fov * Math.PI) / 360)) * (motor || servo ? 0.87 : 1.12);
    if (motor) camera.position.set(1.45, 0.75, 1.1);
    else if (servo) camera.position.set(0.85, 1.2, 1.8);
    else camera.position.set(1.05, 0.88, 1.18);
    camera.position.normalize().multiplyScalar(dist);
    camera.lookAt(0, 0, 0);

    const r = getRenderer();
    r.setClearColor(0xe7eef5, 1);
    r.render(scene, camera);
    return r.domElement.toDataURL('image/png');
  } finally {
    geometry.dispose();
    material.dispose();
  }
}

export function renderPartThumb(part: { file: string; source: string; hole?: boolean }): Promise<string | null> {
  const key = `${part.file}\0${part.source}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = chain.then(async () => {
    try {
      const parsed = parseModule(part.source);
      if (!parsed) return null;
      const call = buildCall(parsed.name, parsed.params);
      const code = `$fn = 24;\n${part.source}\n${call}\n`;
      const { stl } = await renderScadToStl(code, [], { cancellablePreview: false });
      return snapshot(stl, Boolean(part.hole), part.file);
    } catch {
      return null;
    }
  }).then((url) => {
    if (url) cache.set(key, url);
    inflight.delete(key);
    return url;
  });
  inflight.set(key, job);
  chain = job.catch(() => undefined);
  return job;
}
