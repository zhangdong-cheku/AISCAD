import * as THREE from 'three';
import type { FemFace, FemLoad, FemResult, FemSupport } from './femSolver';
import { displacedNodes, femSurface } from './femSurface';

export type FemDisplayMetric =
  | 'stress'
  | 'safety'
  | 'displacement'
  | 'principal'
  | 'shear';

// Viridis-inspired high-contrast engineering stress palette (RGB 0..1)
const STRESS_STOPS: Array<[number, number, number]> = [
  [0.18, 0.24, 0.58],
  [0.14, 0.48, 0.62],
  [0.16, 0.68, 0.52],
  [0.58, 0.82, 0.28],
  [0.98, 0.86, 0.22],
  [0.94, 0.32, 0.18],
];

// Safety factor palette: low SF (<1.0) = red, 1.0..1.5 = orange/yellow, >=2.5 = emerald/blue
const SAFETY_STOPS: Array<[number, number, number]> = [
  [0.88, 0.14, 0.22], // SF <= 0.8 (critical yield)
  [0.96, 0.48, 0.12], // SF ~ 1.1
  [0.96, 0.82, 0.22], // SF ~ 1.5
  [0.18, 0.74, 0.44], // SF ~ 2.5
  [0.14, 0.46, 0.78], // SF >= 4.0
];

function samplePalette(
  stops: Array<[number, number, number]>,
  tRaw: number
): [number, number, number] {
  const t = Math.max(0, Math.min(1, Number.isFinite(tRaw) ? tRaw : 0));
  const scaled = t * (stops.length - 1);
  const lo = Math.min(Math.floor(scaled), stops.length - 2);
  const frac = scaled - lo;
  const a = stops[lo];
  const b = stops[lo + 1];
  return [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac, a[2] + (b[2] - a[2]) * frac];
}

/** Convert OpenSCAD CAD point [x, y, z] (Z-up, mm) to Three.js workplane [x, z, y] (Y-up, mm). */
function cadToThree(p: [number, number, number]): THREE.Vector3 {
  return new THREE.Vector3(p[0], p[2], p[1]);
}

function cadDirToThree(d: [number, number, number]): THREE.Vector3 {
  const v = new THREE.Vector3(d[0], d[2], d[1]);
  return v.lengthSq() > 1e-14 ? v.normalize() : new THREE.Vector3(0, -1, 0);
}

const FACE_NORMAL_CAD: Record<FemFace, [number, number, number]> = {
  'x-': [-1, 0, 0],
  'x+': [1, 0, 0],
  'y-': [0, -1, 0],
  'y+': [0, 1, 0],
  'z-': [0, 0, -1],
  'z+': [0, 0, 1],
};

function createArrowMesh(
  anchorThree: THREE.Vector3,
  dirThree: THREE.Vector3,
  lengthMm: number,
  colorHex: number,
  inwardToAnchor = false
): THREE.Group {
  const group = new THREE.Group();
  const len = Math.max(6, lengthMm);
  const headLen = Math.min(len * 0.36, Math.max(3.5, len * 0.28));
  const shaftLen = Math.max(2, len - headLen);
  const radius = Math.max(0.55, len * 0.045);

  const start = inwardToAnchor
    ? anchorThree.clone().addScaledVector(dirThree, -len)
    : anchorThree.clone();

  const mat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false, transparent: true, opacity: 0.94 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, shaftLen, 12), mat);
  shaft.position.y = shaftLen * 0.5;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.5, headLen, 14), mat);
  cone.position.y = shaftLen + headLen * 0.5;

  const pivot = new THREE.Group();
  pivot.add(shaft, cone);
  pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirThree.clone().normalize());
  pivot.position.copy(start);
  pivot.renderOrder = 18;
  group.add(pivot);
  return group;
}

export interface FemViewportOverlayParams {
  result: FemResult | null;
  metric: FemDisplayMetric;
  deformationScale: number;
  showWireframe: boolean;
  supports: FemSupport[];
  loads: FemLoad[];
  fallbackBounds?: [[number, number, number], [number, number, number]] | null;
}

function facePatchCenterCad(
  bounds: [[number, number, number], [number, number, number]],
  face: FemFace,
  region?: [number, number, number, number]
): [number, number, number] {
  const [lo, hi] = bounds;
  const [u0, u1, v0, v1] = region ?? [0, 1, 0, 1];
  const um = 0.5 * (u0 + u1);
  const vm = 0.5 * (v0 + v1);
  const axis = 'xyz'.indexOf(face[0]);
  const plus = face[1] === '+';
  const [u, v] = [0, 1, 2].filter((a) => a !== axis);
  const out: [number, number, number] = [0, 0, 0];
  out[axis] = plus ? hi[axis] : lo[axis];
  out[u] = lo[u] + um * (hi[u] - lo[u]);
  out[v] = lo[v] + vm * (hi[v] - lo[v]);
  return out;
}

export function buildFemViewportOverlayGroup(params: FemViewportOverlayParams): THREE.Group {
  const { result, metric, deformationScale, showWireframe, supports, loads, fallbackBounds } = params;
  const root = new THREE.Group();
  root.name = '__oscad_fem_viewport_overlay';

  const bounds: [[number, number, number], [number, number, number]] | null =
    result?.modelBounds ?? fallbackBounds ?? null;

  if (result) {
    const surface = femSurface(result);
    const nodes = displacedNodes(surface, result, deformationScale);

    const fieldArray =
      metric === 'displacement'
        ? result.displacements
        : metric === 'safety'
          ? result.safetyFactors
          : metric === 'principal'
            ? result.principalStresses
            : metric === 'shear'
              ? result.shearStresses
              : result.stresses;

    let minVal = 0;
    let maxVal = 0;
    if (metric === 'principal') {
      minVal = Math.min(0, ...fieldArray);
      maxVal = Math.max(1e-9, ...fieldArray);
    } else {
      for (let i = 0; i < fieldArray.length; i++) {
        if (fieldArray[i] > maxVal) maxVal = fieldArray[i];
      }
    }

    const triCount = surface.faces.length * 2;
    const positions = new Float32Array(triCount * 9);
    const colors = new Float32Array(triCount * 9);

    let ptr = 0;
    for (const face of surface.faces) {
      // Note: swapping Y and Z flips handedness, so reverse quad winding [0, 3, 2] & [0, 2, 1]
      const [n0, n1, n2, n3] = face.nodes;
      const p0 = nodes[n0],
        p1 = nodes[n1],
        p2 = nodes[n2],
        p3 = nodes[n3];

      let rgb: [number, number, number];
      const val = fieldArray[face.cell];
      if (metric === 'safety') {
        // Map SF [0.5 .. 4.0] smoothly
        const t = (Math.min(4, Math.max(0.5, val)) - 0.5) / 3.5;
        rgb = samplePalette(SAFETY_STOPS, t);
      } else if (metric === 'principal' && minVal < 0) {
        const span = Math.max(1e-9, maxVal - minVal);
        rgb = samplePalette(STRESS_STOPS, (val - minVal) / span);
      } else {
        rgb = samplePalette(STRESS_STOPS, maxVal > 1e-12 ? val / maxVal : 0);
      }

      const writeVert = (p: [number, number, number]) => {
        positions[ptr] = p[0];
        positions[ptr + 1] = p[2];
        positions[ptr + 2] = p[1];
        colors[ptr] = rgb[0];
        colors[ptr + 1] = rgb[1];
        colors[ptr + 2] = rgb[2];
        ptr += 3;
      };

      writeVert(p0);
      writeVert(p3);
      writeVert(p2);
      writeVert(p0);
      writeVert(p2);
      writeVert(p1);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.computeVertexNormals();

    const mesh = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.42,
        metalness: 0.08,
        side: THREE.DoubleSide,
      })
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);

    if (showWireframe) {
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(geom, 1),
        new THREE.LineBasicMaterial({
          color: 0x0f172a,
          transparent: true,
          opacity: 0.28,
        })
      );
      root.add(wire);
    }
  }

  if (bounds) {
    const span = Math.max(
      12,
      bounds[1][0] - bounds[0][0],
      bounds[1][1] - bounds[0][1],
      bounds[1][2] - bounds[0][2]
    );
    const arrowLen = Math.max(10, Math.min(48, span * 0.26));
    const markerSize = Math.max(2.2, Math.min(10, span * 0.055));

    for (const sup of supports) {
      if (sup.enabled === false) continue;
      const anchorCad =
        sup.kind === 'point' && sup.point
          ? sup.point
          : sup.face
            ? facePatchCenterCad(bounds, sup.face, sup.region)
            : null;
      if (!anchorCad) continue;
      const pos = cadToThree(anchorCad);
      const isRoller = sup.dof === 'roller';
      const markerGeom = isRoller
        ? new THREE.SphereGeometry(markerSize * 0.65, 14, 14)
        : new THREE.BoxGeometry(markerSize, markerSize, markerSize);
      const marker = new THREE.Mesh(
        markerGeom,
        new THREE.MeshBasicMaterial({
          color: isRoller ? 0x38bdf8 : 0x2563eb,
          depthTest: false,
          transparent: true,
          opacity: 0.9,
        })
      );
      marker.position.copy(pos);
      marker.renderOrder = 17;
      root.add(marker);
    }

    const palette = [0xf97316, 0xa855f7, 0xeab308, 0x06b6d4, 0xec4899, 0x10b981];
    loads.forEach((load, idx) => {
      if (load.enabled === false) return;
      const kind = load.kind ?? (load.point ? 'point' : 'force');
      const color = palette[idx % palette.length];
      const anchorCad =
        kind === 'point' && load.point
          ? load.point
          : facePatchCenterCad(bounds, load.face, load.region);
      const anchorThree = cadToThree(anchorCad);

      if (kind === 'force' || kind === 'point') {
        if (!load.force.some((n) => n !== 0)) return;
        const dirThree = cadDirToThree(load.force);
        root.add(createArrowMesh(anchorThree, dirThree, arrowLen, color, kind === 'point'));
      } else if (kind === 'pressure' && load.pressure) {
        const nCad = FACE_NORMAL_CAD[load.face];
        const sign = load.pressure > 0 ? -1 : 1;
        const dirThree = cadDirToThree([nCad[0] * sign, nCad[1] * sign, nCad[2] * sign]);
        root.add(createArrowMesh(anchorThree, dirThree, arrowLen * 0.85, color, load.pressure > 0));
      } else if (kind === 'torque' && load.torqueNm?.some((n) => n !== 0)) {
        const axisThree = cadDirToThree(load.torqueNm);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(arrowLen * 0.42, Math.max(0.5, arrowLen * 0.038), 10, 28, Math.PI * 1.55),
          new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.92 })
        );
        ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axisThree);
        ring.position.copy(anchorThree);
        ring.renderOrder = 18;
        root.add(ring);
        root.add(createArrowMesh(anchorThree, axisThree, arrowLen * 0.65, color, false));
      }
    });
  }

  return root;
}
