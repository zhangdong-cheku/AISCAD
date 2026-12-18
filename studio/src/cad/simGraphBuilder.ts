import { compoundHulls, prisms } from './contactGeometry';
import * as THREE from 'three';
import type { ScadPlacement } from './model';
import { workplaneRotation } from './faceMate';
import {
  extractActuatorAnchors,
  type SimActuatorAnchors,
} from './simActuatorParts';
import {
  type SimActuatorConfig,
  type SimBodySubRole,
  type SimCase,
  type SimJointDef,
  type SimTransmissionDef,
} from './simCase';

export interface SimPreparedGeometry {
  /** Interleaved local Three.js vertex coordinates (mm), length = 3 * vertexCount. */
  verticesMm: Float32Array;
  /** Triangle vertex indices, length = 3 * triCount. */
  indices: Uint32Array;
  /** Local-space bounding box in mm. */
  localBoxMm: THREE.Box3;
  /** Fast hash key for caching V-HACD convex decompositions in the worker. */
  meshHash: string;
  /** Estimated signed mesh volume in mm³. */
  volumeMm3: number;
}

interface ToothProfile {
  rack: boolean;
  teeth: number;
  mod: number;
}

export interface SimBodyNode {
  /** Unique node ID: `${placementId}` for ordinary parts, `${placementId}::stator` or `${placementId}::rotor` for actuators. */
  nodeId: string;
  placementId: string;
  role: SimBodySubRole;
  label: string;
  worldPosMm: [number, number, number];
  worldQuat: [number, number, number, number];
  worldBoxMm: THREE.Box3;
  geom: SimPreparedGeometry;
  useConcaveDecomp: boolean;
  pieces?: number[][];
  sphereRadius?: number;
  toothProfile?: ToothProfile;
}

export interface SimResolvedJoint {
  id: string;
  kind: 'actuator_revolute' | 'hinge' | 'slider' | 'ball';
  label: string;
  nodeA: string; // SimBodyNode.nodeId or '__ground__'
  nodeB: string;
  anchorWorldMm: [number, number, number];
  axisWorld: [number, number, number];
  limitsEnabled: boolean;
  limitMin: number; // rad for revolute/hinge, mm for slider
  limitMax: number;
  axialLoadN?: number;
  damping?: number;
  /** Planar chain hinge with two free in-plane translations. */
  axialFloatMm?: number;
  planar?: boolean;
  link?: boolean;
  tendon?: SimJointDef['tendon'];
  stiffness?: number;
  springRef?: number;
  /** Populated when `kind === 'actuator_revolute'`. */
  actuatorId?: string;
  actuatorConfig?: SimActuatorConfig;
  /** Marked true by DFS spanning-tree decomposition when closing a kinematic loop (e.g., 4-bar linkage). */
  isLoopClosure: boolean;
  autoDetected?: boolean;
}

export interface SimRigidCluster {
  clusterId: string;
  /** Other cluster IDs with explicit contact exemptions. Each pair is listed once. */
  excludeContactsWith?: string[];
  grounded: boolean;
  groundReason?: 'user' | 'auto_stationary' | 'auto_base';
  /** Root world pose of this compound rigid body at t = 0 (mm, Three.js right-handed space). */
  originWorldMm: [number, number, number];
  rotWorldQuat: [number, number, number, number];
  members: Array<{
    nodeId: string;
    placementId: string;
    role: SimBodySubRole;
    label: string;
    /** Offset of member local origin relative to cluster frame, in mm. */
    localOffsetMm: [number, number, number];
    /** Rotation of member local frame relative to cluster frame. */
    localQuat: [number, number, number, number];
    geom: SimPreparedGeometry;
    useConcaveDecomp: boolean;
    pieces?: number[][];
  sphereRadius?: number;
  toothProfile?: ToothProfile;
  }>;
}

export interface SimAutoWeldDiagnostic {
  fromNodeId: string;
  toNodeId: string;
  reason:
    | 'rotor_shaft_bore'
    | 'rotor_shaft_insert'
    | 'servo_horn_mount'
    | 'stator_bracket_mount'
    | 'user_weld'
    | 'auto_axle_hinge'
    | 'auto_gear_mesh';
  description: string;
}

export interface SimResolvedTransmission {
  id: string;
  kind: SimTransmissionDef['kind'];
  label: string;
  clusterA: string;
  clusterB: string;
  nodeA: string;
  nodeB: string;
  ratio: number;
  axisAWorld: [number, number, number];
  axisBWorld: [number, number, number];
  disablePairCollision: boolean;
  drive?: SimTransmissionDef['drive'];
  mix?: { cluster: string; ratio: number };
  tensionOnly?: boolean;
  autoDetected?: boolean;
  /** Maximum center-to-center distance (mm) for tooth engagement; exceeding this disengages force transfer live! */
  maxEngageDistMm?: number;
}

export interface SimAssemblyGraph {
  nodes: SimBodyNode[];
  clusters: SimRigidCluster[];
  joints: SimResolvedJoint[];
  transmissions: SimResolvedTransmission[];
  actuators: Array<{
    placementId: string;
    label: string;
    presetLabel: string;
    config: SimActuatorConfig;
    anchors: SimActuatorAnchors;
  }>;
  autoWelds: SimAutoWeldDiagnostic[];
  isMobileVehicle: boolean;
  loopClosureCount: number;
  summaryText: string;
}

/** Extracts indexed vertices/triangles, AABB, signed volume, and FNV-1a hash from a Three.js BufferGeometry. */
export function prepareGeometryForSim(geometry: THREE.BufferGeometry): SimPreparedGeometry {
  const posAttr = geometry.getAttribute('position');
  const idxAttr = geometry.getIndex();
  const localBox = new THREE.Box3();
  if (!posAttr || posAttr.count < 3) {
    return {
      verticesMm: new Float32Array(0),
      indices: new Uint32Array(0),
      localBoxMm: localBox,
      meshHash: 'empty',
      volumeMm3: 0,
    };
  }

  // Deduplicate vertices with 0.02mm quantization so Rapier convexHull & TriMesh run clean and fast
  const quant = 50; // 1 / 0.02mm
  const vertMap = new Map<string, number>();
  const uniqueCoords: number[] = [];
  const rawCount = idxAttr ? idxAttr.count : posAttr.count;
  const triCount = Math.floor(rawCount / 3);
  const outIndices = new Uint32Array(triCount * 3);

  let hash = 2166136261 >>> 0;
  let signedVol6 = 0;

  const getOrAddVertex = (attrIdx: number): number => {
    const x = posAttr.getX(attrIdx);
    const y = posAttr.getY(attrIdx);
    const z = posAttr.getZ(attrIdx);
    const qx = Math.round(x * quant);
    const qy = Math.round(y * quant);
    const qz = Math.round(z * quant);
    const key = `${qx},${qy},${qz}`;
    const hit = vertMap.get(key);
    if (hit !== undefined) return hit;
    const nextIdx = uniqueCoords.length / 3;
    uniqueCoords.push(x, y, z);
    localBox.expandByPoint(new THREE.Vector3(x, y, z));
    vertMap.set(key, nextIdx);
    hash = Math.imul(hash ^ (qx & 0xffff), 16777619) >>> 0;
    hash = Math.imul(hash ^ (qy & 0xffff), 16777619) >>> 0;
    hash = Math.imul(hash ^ (qz & 0xffff), 16777619) >>> 0;
    return nextIdx;
  };

  let writePtr = 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
    const v0 = getOrAddVertex(i0);
    const v1 = getOrAddVertex(i1);
    const v2 = getOrAddVertex(i2);
    if (v0 === v1 || v1 === v2 || v2 === v0) continue;
    outIndices[writePtr++] = v0;
    outIndices[writePtr++] = v1;
    outIndices[writePtr++] = v2;

    const ax = uniqueCoords[v0 * 3], ay = uniqueCoords[v0 * 3 + 1], az = uniqueCoords[v0 * 3 + 2];
    const bx = uniqueCoords[v1 * 3], by = uniqueCoords[v1 * 3 + 1], bz = uniqueCoords[v1 * 3 + 2];
    const cx = uniqueCoords[v2 * 3], cy = uniqueCoords[v2 * 3 + 1], cz = uniqueCoords[v2 * 3 + 2];
    signedVol6 += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }

  const finalIndices = writePtr === outIndices.length ? outIndices : outIndices.slice(0, writePtr);
  const verticesMm = new Float32Array(uniqueCoords);
  const volumeMm3 = Math.abs(signedVol6) / 6;
  const meshHash = `m_${verticesMm.length}_${finalIndices.length}_${hash.toString(16)}`;

  return {
    verticesMm,
    indices: finalIndices,
    localBoxMm: localBox,
    meshHash,
    volumeMm3,
  };
}

function computeWorldBox(
  localBox: THREE.Box3,
  pos: THREE.Vector3,
  quat: THREE.Quaternion
): THREE.Box3 {
  if (localBox.isEmpty()) {
    return new THREE.Box3().setFromCenterAndSize(pos, new THREE.Vector3(2, 2, 2));
  }
  const mat = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
  return localBox.clone().applyMatrix4(mat);
}

/** Distance from point `p` to infinite line `(lineOrigin, unitAxis)` and axial coordinate `t`. */
function projectOntoAxis(
  p: THREE.Vector3,
  lineOrigin: THREE.Vector3,
  unitAxis: THREE.Vector3
): { t: number; radialDist: number } {
  const rel = p.clone().sub(lineOrigin);
  const t = rel.dot(unitAxis);
  const perp = rel.addScaledVector(unitAxis, -t);
  return { t, radialDist: perp.length() };
}

/**
 * Checks whether an ordinary part's triangle mesh has a cylindrical bore or hub coaxial with
 * a motor shaft segment, OR sits directly on the shaft without colliding with the stator.
 */
function checkPartOnMotorShaft(
  partNode: SimBodyNode,
  statorBox: THREE.Box3,
  segStart: THREE.Vector3,
  segAxis: THREE.Vector3,
  segLen: number,
  shaftRadius: number
): 'rotor_shaft_bore' | 'rotor_shaft_insert' | null {
  // Quick AABB broadphase check against shaft segment expanded by 4mm
  const segEnd = segStart.clone().addScaledVector(segAxis, segLen);
  const segBox = new THREE.Box3()
    .setFromPoints([segStart, segEnd])
    .expandByScalar(Math.max(4.5, shaftRadius + 2.5));
  if (!partNode.worldBoxMm.intersectsBox(segBox)) return null;

  // Reject if this part is actually a huge chassis plate that wraps around the entire stator body
  const statorSize = statorBox.getSize(new THREE.Vector3());
  const partSize = partNode.worldBoxMm.getSize(new THREE.Vector3());
  const overlapBox = partNode.worldBoxMm.clone().intersect(statorBox);
  if (!overlapBox.isEmpty()) {
    const ovSize = overlapBox.getSize(new THREE.Vector3());
    const ovVol = ovSize.x * ovSize.y * ovSize.z;
    const stVol = Math.max(1, statorSize.x * statorSize.y * statorSize.z);
    if (ovVol > stVol * 0.28) return null;
  }

  const pos = new THREE.Vector3(...partNode.worldPosMm);
  const quat = new THREE.Quaternion(...partNode.worldQuat);
  const verts = partNode.geom.verticesMm;
  const idx = partNode.geom.indices;

  // 1. Scan triangles for a coaxial cylindrical bore surface around the shaft line
  let boreTriHits = 0;
  let axialOverlapVerts = 0;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();

  const maxRadialForBore = shaftRadius + 2.4;
  const minRadialForBore = Math.max(0.4, shaftRadius * 0.52);

  for (let i = 0; i + 2 < idx.length; i += 3) {
    const i0 = idx[i] * 3, i1 = idx[i + 1] * 3, i2 = idx[i + 2] * 3;
    vA.set(verts[i0], verts[i0 + 1], verts[i0 + 2]).applyQuaternion(quat).add(pos);
    vB.set(verts[i1], verts[i1 + 1], verts[i1 + 2]).applyQuaternion(quat).add(pos);
    vC.set(verts[i2], verts[i2 + 1], verts[i2 + 2]).applyQuaternion(quat).add(pos);

    const pA = projectOntoAxis(vA, segStart, segAxis);
    if (pA.t >= -2.5 && pA.t <= segLen + 3.0) {
      if (pA.radialDist <= maxRadialForBore + 1.5) axialOverlapVerts++;
      if (pA.radialDist >= minRadialForBore && pA.radialDist <= maxRadialForBore) {
        const pB = projectOntoAxis(vB, segStart, segAxis);
        const pC = projectOntoAxis(vC, segStart, segAxis);
        if (
          pB.radialDist >= minRadialForBore &&
          pB.radialDist <= maxRadialForBore &&
          pC.radialDist >= minRadialForBore &&
          pC.radialDist <= maxRadialForBore
        ) {
          const triNormal = e1.subVectors(vB, vA).cross(e2.subVectors(vC, vA)).normalize();
          if (Math.abs(triNormal.dot(segAxis)) < 0.32) {
            boreTriHits++;
            if (boreTriHits >= 5) return 'rotor_shaft_bore';
          }
        }
      }
    }
  }

  // 2. Beginner friendly fallback: solid wheel/propeller/arm placed coaxially on the shaft without cutting a hole
  const boxCenter = partNode.worldBoxMm.getCenter(new THREE.Vector3());
  const centerProj = projectOntoAxis(boxCenter, segStart, segAxis);
  const originProj = projectOntoAxis(pos, segStart, segAxis);
  const radialErr = Math.min(centerProj.radialDist, originProj.radialDist);
  const bestT = centerProj.radialDist <= originProj.radialDist ? centerProj.t : originProj.t;

  if (
    radialErr <= Math.max(2.2, shaftRadius * 0.95) &&
    bestT >= -2.0 &&
    bestT <= segLen + Math.min(14, Math.max(partSize.x, partSize.y, partSize.z) * 0.45) &&
    (axialOverlapVerts >= 3 || partNode.worldBoxMm.containsPoint(segEnd) || partNode.worldBoxMm.distanceToPoint(segEnd) < 1.8)
  ) {
    return 'rotor_shaft_insert';
  }

  return null;
}

/** Checks whether an ordinary part sits on a servo horn's mounting face / pin pad without wrapping the servo stator. */
function checkPartOnServoHorn(
  partNode: SimBodyNode,
  statorBox: THREE.Box3,
  anchors: SimActuatorAnchors
): boolean {
  if (!anchors.hornTopCenter || !anchors.hornTopNormal) return false;
  const hornR = anchors.hornRadiusMm ?? 16;

  // Reject if this part is the base bracket holding the servo stator housing
  const statorCenter = statorBox.getCenter(new THREE.Vector3());
  const partCenter = partNode.worldBoxMm.getCenter(new THREE.Vector3());
  const hornPlaneOffset = partCenter.clone().sub(anchors.hornTopCenter).dot(anchors.hornTopNormal);
  const statorPlaneOffset = statorCenter.clone().sub(anchors.hornTopCenter).dot(anchors.hornTopNormal);
  // Part's center should be on the horn side, not deep down around the stator body
  if (hornPlaneOffset < statorPlaneOffset * 0.35) return false;

  // Check proximity of part AABB / vertices to hornTopCenter or hornPins
  const distToTop = partNode.worldBoxMm.distanceToPoint(anchors.hornTopCenter);
  if (distToTop <= 2.4) return true;

  for (const pin of anchors.hornPins) {
    if (partNode.worldBoxMm.distanceToPoint(pin.position) <= 1.8) {
      return true;
    }
  }

  // Also check if part origin is coaxial with servo shaft right above hornTopCenter
  const proj = projectOntoAxis(new THREE.Vector3(...partNode.worldPosMm), anchors.pivotWorld, anchors.axisWorld);
  if (proj.radialDist <= Math.max(4.0, hornR * 0.35) && proj.t >= 0 && proj.t <= 16) {
    return true;
  }
  return false;
}

/** Checks whether an actuator stator touches / mounts into a structural bracket or chassis plate. */
function checkStatorMountedToPart(
  statorNode: SimBodyNode,
  candidateNode: SimBodyNode,
  rotorWeldedPlacementIds: Set<string>
): boolean {
  if (rotorWeldedPlacementIds.has(candidateNode.placementId)) return false;
  // Expand stator box by 1.8mm mounting tolerance to detect flush contact or bracket pocket insertion
  const expandedStator = statorNode.worldBoxMm.clone().expandByScalar(1.8);
  if (!expandedStator.intersectsBox(candidateNode.worldBoxMm)) return false;

  // Check actual vertex proximity so diagonal AABB false hits are excluded
  const candBoxExpanded = candidateNode.worldBoxMm.clone().expandByScalar(1.8);
  const pos = new THREE.Vector3(...statorNode.worldPosMm);
  const quat = new THREE.Quaternion(...statorNode.worldQuat);
  const verts = statorNode.geom.verticesMm;
  const step = Math.max(1, Math.floor(verts.length / (3 * 120))) * 3;
  const v = new THREE.Vector3();
  let nearHits = 0;
  for (let i = 0; i + 2 < verts.length; i += step) {
    v.set(verts[i], verts[i + 1], verts[i + 2]).applyQuaternion(quat).add(pos);
    if (candBoxExpanded.containsPoint(v)) {
      nearHits++;
      if (nearHits >= 2) return true;
    }
  }

  // Or check candidate vertices inside expanded stator box (e.g. small mounting tab touching large flat motor side)
  const cPos = new THREE.Vector3(...candidateNode.worldPosMm);
  const cQuat = new THREE.Quaternion(...candidateNode.worldQuat);
  const cVerts = candidateNode.geom.verticesMm;
  const cStep = Math.max(1, Math.floor(cVerts.length / (3 * 120))) * 3;
  for (let i = 0; i + 2 < cVerts.length; i += cStep) {
    v.set(cVerts[i], cVerts[i + 1], cVerts[i + 2]).applyQuaternion(cQuat).add(cPos);
    if (expandedStator.containsPoint(v)) {
      nearHits++;
      if (nearHits >= 2) return true;
    }
  }
  return false;
}

/** Infers gear tooth count / pitch radius / screw pitch from an OpenSCAD module call string + bounding box. */
export function inferPartTransmissionMetrics(
  part: ScadPlacement,
  worldBoxMm?: THREE.Box3,
  axisWorld?: THREE.Vector3
): { teeth?: number; mod?: number; pitchRadiusMm: number; leadMm?: number } {
  const nums = new Map<string, number>();
  for (const m of part.call.matchAll(/([A-Za-z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?)/g)) {
    nums.set(m[1], Number(m[2]));
  }
  const teeth = nums.get('teeth');
  const mod = nums.get('mod') ?? nums.get('m') ?? (nums.get('circular_pitch') ? nums.get('circular_pitch')! / Math.PI : undefined);
  const lead = nums.get('lead') ?? (nums.get('pitch') ? nums.get('pitch')! * (nums.get('starts') ?? 1) : undefined);

  let pitchRadiusMm = 15;
  if (teeth !== undefined && mod !== undefined && teeth > 0 && mod > 0) {
    pitchRadiusMm = (teeth * mod) / 2;
  } else if (nums.get('wheel_d')) {
    pitchRadiusMm = nums.get('wheel_d')! / 2;
  } else if (nums.get('outer_d')) {
    pitchRadiusMm = nums.get('outer_d')! / 2;
  } else if (nums.get('r_outer')) {
    pitchRadiusMm = nums.get('r_outer')!;
  } else if (nums.get('r')) {
    pitchRadiusMm = nums.get('r')!;
  } else if (worldBoxMm) {
    const size = worldBoxMm.getSize(new THREE.Vector3());
    if (axisWorld) {
      // Pick dimensions perpendicular to rotation axis
      const ax = Math.abs(axisWorld.x), ay = Math.abs(axisWorld.y), az = Math.abs(axisWorld.z);
      if (ay >= ax && ay >= az) pitchRadiusMm = Math.max(size.x, size.z) / 2;
      else if (ax >= ay && ax >= az) pitchRadiusMm = Math.max(size.y, size.z) / 2;
      else pitchRadiusMm = Math.max(size.x, size.y) / 2;
    } else {
      const sorted = [size.x, size.y, size.z].sort((a, b) => b - a);
      pitchRadiusMm = sorted[1] / 2;
    }
  }

  return {
    ...(teeth !== undefined ? { teeth } : {}),
    ...(mod !== undefined ? { mod } : {}),
    pitchRadiusMm: Math.max(2, pitchRadiusMm),
    ...(lead !== undefined ? { leadMm: lead } : {}),
  };
}

interface DetectedDriveElement {
  node: SimBodyNode;
  part: ScadPlacement;
  driveKind: 'spur_gear' | 'bevel_gear' | 'ring_gear' | 'worm' | 'rack';
  centerWorld: THREE.Vector3;
  /** World rotation axis for gears/worms, or linear slide axis for racks. */
  axisWorld: THREE.Vector3;
  teeth?: number;
  modMm: number;
  pitchRadiusMm: number;
  tipRadiusMm: number;
  faceWidthMm: number;
}

function detectDriveElement(part: ScadPlacement, node: SimBodyNode): DetectedDriveElement | null {
  if (part.hole || node.role !== 'body') return null;
  const sig = `${part.file} ${part.call} ${part.label}`;
  if (/mount|bracket|case|housing|pedestal|peg_hook_rack|track_link|belt\.scad|chain\.scad/i.test(part.file)) {
    return null;
  }

  const nums = new Map<string, number>();
  for (const m of part.call.matchAll(/([A-Za-z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?)/g)) {
    nums.set(m[1], Number(m[2]));
  }

  const quat = new THREE.Quaternion(...node.worldQuat);
  const localSize = node.geom.localBoxMm.getSize(new THREE.Vector3());
  const centerWorld = node.worldBoxMm.getCenter(new THREE.Vector3());

  // 1. Linear Gear Rack (`rt_gear_rack`, `metric_rack`, `齿条`)
  if (/gear_rack|metric_rack|\brack\b|齿条/i.test(sig) && !/peg|hook|server/i.test(sig)) {
    const localSlide =
      localSize.x >= localSize.y && localSize.x >= localSize.z
        ? new THREE.Vector3(1, 0, 0)
        : localSize.z >= localSize.x && localSize.z >= localSize.y
          ? new THREE.Vector3(0, 0, 1)
          : new THREE.Vector3(0, 1, 0);
    const modMm = nums.get('mod') ?? nums.get('m') ?? 2.0;
    return {
      node,
      part,
      driveKind: 'rack',
      centerWorld,
      axisWorld: localSlide.applyQuaternion(quat).normalize(),
      teeth: nums.get('teeth'),
      modMm,
      pitchRadiusMm: Math.max(localSize.x, localSize.y, localSize.z) * 0.5,
      tipRadiusMm: Math.max(localSize.x, localSize.y, localSize.z) * 0.5,
      faceWidthMm: Math.min(localSize.x, localSize.z, Math.max(4, localSize.y)),
    };
  }

  // 2. Helical Worm Shaft (`rt_worm_shaft`, `蜗杆`)
  if (/worm_shaft|\bworm\b|蜗杆/i.test(sig) && !/wheel|蜗轮/i.test(sig)) {
    const localAx =
      localSize.x >= localSize.y && localSize.x >= localSize.z
        ? new THREE.Vector3(1, 0, 0)
        : localSize.y >= localSize.x && localSize.y >= localSize.z
          ? new THREE.Vector3(0, 1, 0)
          : new THREE.Vector3(0, 0, 1);
    const r = nums.get('r') ?? Math.min(localSize.y, localSize.z) * 0.5;
    const pitch = nums.get('pitch') ?? 4.0;
    return {
      node,
      part,
      driveKind: 'worm',
      centerWorld,
      axisWorld: localAx.applyQuaternion(quat).normalize(),
      teeth: Math.max(1, Math.round(nums.get('starts') ?? 1)),
      modMm: pitch / Math.PI,
      pitchRadiusMm: Math.max(2, r * 0.82),
      tipRadiusMm: Math.max(3, r + 1.0),
      faceWidthMm: Math.max(localSize.x, localSize.y, localSize.z),
    };
  }

  // 3. Spur / Bevel / Ring / Worm-Wheel / Timing Pulley / Sprocket Gears
  const hasTeethParam = nums.has('teeth') && (nums.get('teeth') ?? 0) >= 5;
  const isGearName =
    /gear|pinion|worm_wheel|timing_pulley|sprocket|齿轮|锥齿|蜗轮|内齿|行星轮|太阳轮|同步轮|链轮/i.test(sig);
  if (!hasTeethParam && !isGearName) return null;

  let localRotAxis = new THREE.Vector3(0, 1, 0);
  const dXY = Math.abs(localSize.x - localSize.y);
  const dXZ = Math.abs(localSize.x - localSize.z);
  const dYZ = Math.abs(localSize.y - localSize.z);
  if (dYZ < dXZ * 0.35 && dYZ < dXY * 0.35) {
    localRotAxis.set(1, 0, 0);
  } else if (dXY < dXZ * 0.35 && dXY < dYZ * 0.35) {
    localRotAxis.set(0, 0, 1);
  }

  const diameterSpan =
    localRotAxis.y > 0.5
      ? Math.max(localSize.x, localSize.z)
      : localRotAxis.x > 0.5
        ? Math.max(localSize.y, localSize.z)
        : Math.max(localSize.x, localSize.y);
  const faceWidth =
    localRotAxis.y > 0.5
      ? localSize.y
      : localRotAxis.x > 0.5
        ? localSize.x
        : localSize.z;

  const teeth = nums.get('teeth');
  const explicitMod =
    nums.get('mod') ??
    nums.get('m') ??
    (nums.get('circular_pitch') ? nums.get('circular_pitch')! / Math.PI : undefined);
  const outerR = Math.max(3, diameterSpan * 0.5);

  const isRing = /ring_gear|internal_gear|内齿/i.test(sig);
  const isBevel = /bevel|锥齿/i.test(sig);

  let modMm = explicitMod ?? 2.0;
  let pitchRadiusMm = outerR * 0.9;
  let tipRadiusMm = outerR;

  if (teeth && teeth > 0) {
    if (explicitMod && explicitMod > 0) {
      pitchRadiusMm = (teeth * explicitMod) / 2;
      tipRadiusMm = isRing ? Math.max(outerR, pitchRadiusMm + explicitMod) : Math.max(outerR, pitchRadiusMm + 0.95 * explicitMod);
    } else if (nums.get('r_outer')) {
      tipRadiusMm = nums.get('r_outer')!;
      modMm = (2 * tipRadiusMm) / (teeth + 1.8);
      pitchRadiusMm = (teeth * modMm) / 2;
    } else if (nums.get('r')) {
      pitchRadiusMm = nums.get('r')!;
      modMm = (2 * pitchRadiusMm) / teeth;
      tipRadiusMm = Math.max(outerR, pitchRadiusMm + 0.9 * modMm);
    } else {
      modMm = (2 * outerR) / (teeth + 1.8);
      pitchRadiusMm = (teeth * modMm) / 2;
      tipRadiusMm = outerR;
    }
  }

  return {
    node,
    part,
    driveKind: isRing ? 'ring_gear' : isBevel ? 'bevel_gear' : 'spur_gear',
    centerWorld,
    axisWorld: localRotAxis.applyQuaternion(quat).normalize(),
    ...(teeth ? { teeth } : {}),
    modMm: Math.max(0.4, modMm),
    pitchRadiusMm: Math.max(2, pitchRadiusMm),
    tipRadiusMm: Math.max(2.5, tipRadiusMm),
    faceWidthMm: Math.max(2, faceWidth),
  };
}

function checkStationaryPinInPartBore(
  part: ScadPlacement,
  partNode: SimBodyNode,
  pinPart: ScadPlacement,
  pinNode: SimBodyNode
): { anchor: [number, number, number]; axis: [number, number, number] } | null {
  if (!partNode.worldBoxMm.intersectsBox(pinNode.worldBoxMm)) return null;
  if (!/cylinder|shaft|pin|axle|standoff|bolt|screw|轴|销|柱/i.test(`${pinPart.file} ${pinPart.label} ${pinPart.call}`)) {
    return null;
  }
  const nums = new Map<string, number>();
  for (const m of part.call.matchAll(/([A-Za-z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?)/g)) {
    nums.set(m[1], Number(m[2]));
  }
  const boreD = nums.get('bore') ?? nums.get('bore_d') ?? nums.get('hole') ?? nums.get('hole_d') ?? nums.get('axle_d');
  if (boreD !== undefined && boreD <= 0.5) return null;

  const pinLocalSize = pinNode.geom.localBoxMm.getSize(new THREE.Vector3());
  const pinQuat = new THREE.Quaternion(...pinNode.worldQuat);
  const pinLocalAxis = new THREE.Vector3(0, 1, 0);
  let pinRadius = Math.max(pinLocalSize.x, pinLocalSize.z) * 0.5;
  let pinLen = pinLocalSize.y;
  if (pinLocalSize.x > pinLocalSize.y * 1.3 && pinLocalSize.x > pinLocalSize.z * 1.3) {
    pinLocalAxis.set(1, 0, 0);
    pinRadius = Math.max(pinLocalSize.y, pinLocalSize.z) * 0.5;
    pinLen = pinLocalSize.x;
  } else if (pinLocalSize.z > pinLocalSize.y * 1.3 && pinLocalSize.z > pinLocalSize.x * 1.3) {
    pinLocalAxis.set(0, 0, 1);
    pinRadius = Math.max(pinLocalSize.x, pinLocalSize.y) * 0.5;
    pinLen = pinLocalSize.z;
  }
  if (pinLen < 3 || pinRadius > 18) return null;
  if (boreD !== undefined && (pinRadius * 2 > boreD + 1.6 || pinRadius * 2 < boreD * 0.45)) return null;

  const partSize = partNode.worldBoxMm.getSize(new THREE.Vector3());
  if (Math.max(partSize.x, partSize.y, partSize.z) <= pinRadius * 2.5) return null;

  const pinCenter = pinNode.worldBoxMm.getCenter(new THREE.Vector3());
  const pinWorldAxis = pinLocalAxis.applyQuaternion(pinQuat).normalize();
  const partCenter = partNode.worldBoxMm.getCenter(new THREE.Vector3());
  const proj = projectOntoAxis(partCenter, pinCenter, pinWorldAxis);

  if (proj.radialDist <= 2.0 && Math.abs(proj.t) <= pinLen * 0.55 + 2.0) {
    const anchor = pinCenter.clone().addScaledVector(pinWorldAxis, proj.t);
    return {
      anchor: [anchor.x, anchor.y, anchor.z],
      axis: [pinWorldAxis.x, pinWorldAxis.y, pinWorldAxis.z],
    };
  }
  return null;
}

function resolveNodeId(
  placementId: string,
  role: SimBodySubRole | undefined,
  actuatorIds: Set<string>,
  defaultActuatorRole: 'stator' | 'rotor'
): string {
  if (placementId === '__ground__') return '__ground__';
  if (!actuatorIds.has(placementId)) return placementId;
  if (role === 'stator' || role === 'rotor') return `${placementId}::${role}`;
  return `${placementId}::${defaultActuatorRole}`;
}

/**
 * Builds the complete rigid-body cluster & kinematic joint graph from CAD placements,
 * prepared STL geometries, and `SimCase` configuration.
 */
export function buildSimAssemblyGraph(
  placements: readonly ScadPlacement[],
  geometries: ReadonlyMap<string, SimPreparedGeometry>,
  simCase: SimCase
): SimAssemblyGraph {
  const solidPlacements = placements.filter((p) => !p.hole);
  const nodes: SimBodyNode[] = [];
  const nodeById = new Map<string, SimBodyNode>();
  const actuatorIds = new Set<string>();
  const actuatorsMeta: SimAssemblyGraph['actuators'] = [];

  const explicitlyJointedPartIds = new Set<string>();
  for (const j of simCase.joints) {
    if (j.kind !== 'weld') {
      explicitlyJointedPartIds.add(j.partA);
      explicitlyJointedPartIds.add(j.partB);
    }
  }

  // 1. Create SimBodyNodes (splitting dual-role motors & servos into stator + rotor!)
  for (const part of solidPlacements) {
    const worldPos = new THREE.Vector3(part.x, part.z, part.y);
    const worldQuat = new THREE.Quaternion().setFromEuler(workplaneRotation(part));
    const wpTuple: [number, number, number] = [worldPos.x, worldPos.y, worldPos.z];
    const wqTuple: [number, number, number, number] = [
      worldQuat.x,
      worldQuat.y,
      worldQuat.z,
      worldQuat.w,
    ];

    const anchors = extractActuatorAnchors(part);
    const statorGeom = geometries.get(`${part.id}::stator`);
    const rotorGeom = geometries.get(`${part.id}::rotor`);

    if (anchors && statorGeom && rotorGeom && statorGeom.indices.length > 0 && rotorGeom.indices.length > 0) {
      actuatorIds.add(part.id);
      const savedCfg = simCase.actuators[part.id];
      const config: SimActuatorConfig =
        savedCfg && savedCfg.kind === anchors.defaultConfig.kind
          ? savedCfg
          : anchors.defaultConfig;
      actuatorsMeta.push({
        placementId: part.id,
        label: part.label,
        presetLabel: anchors.presetLabel,
        config,
        anchors,
      });

      const statorNode: SimBodyNode = {
        nodeId: `${part.id}::stator`,
        placementId: part.id,
        role: 'stator',
        label: `${part.label} (定子机壳)`,
        worldPosMm: wpTuple,
        worldQuat: wqTuple,
        worldBoxMm: computeWorldBox(statorGeom.localBoxMm, worldPos, worldQuat),
        geom: statorGeom,
        useConcaveDecomp: false,
      };
      const rotorNode: SimBodyNode = {
        nodeId: `${part.id}::rotor`,
        placementId: part.id,
        role: 'rotor',
        label: `${part.label} (转子驱动轴)`,
        worldPosMm: wpTuple,
        worldQuat: wqTuple,
        worldBoxMm: computeWorldBox(rotorGeom.localBoxMm, worldPos, worldQuat),
        geom: rotorGeom,
        useConcaveDecomp: false,
      };
      nodes.push(statorNode, rotorNode);
      nodeById.set(statorNode.nodeId, statorNode);
      nodeById.set(rotorNode.nodeId, rotorNode);
      continue;
    }

    const bodyGeom = geometries.get(part.id);
    if (!bodyGeom || bodyGeom.indices.length === 0) continue;

    const bboxSize = bodyGeom.localBoxMm.getSize(new THREE.Vector3());
    const bboxVol = Math.max(1, bboxSize.x * bboxSize.y * bboxSize.z);
    const fillRatio = bodyGeom.volumeMm3 / bboxVol;
    const triCount = bodyGeom.indices.length / 3;
    const isWheelPart = /wheel|tire|车轮|轮胎/i.test(`${part.file} ${part.label}`);
    const isConcaveMechanismPart =
      /gear|rack|cam|ratchet|geneva|claw|gripper|slot|fork|yoke|case|shell|齿轮|齿条|凸轮|棘轮|槽轮|夹爪|叉/i.test(
        `${part.file} ${part.label}`
      );
    const autoConcave =
      simCase.concaveMode === 'vhacd' ||
      simCase.concaveIds.includes(part.id) ||
      (simCase.concaveMode === 'auto' &&
        !isWheelPart &&
        (isConcaveMechanismPart || (!explicitlyJointedPartIds.has(part.id) && fillRatio < 0.45)) &&
        triCount >= 12 &&
        triCount <= 6000);

    const bodyNode: SimBodyNode = {
      nodeId: part.id,
      placementId: part.id,
      role: 'body',
      label: part.label,
      worldPosMm: wpTuple,
      worldQuat: wqTuple,
      worldBoxMm: computeWorldBox(bodyGeom.localBoxMm, worldPos, worldQuat),
      geom: bodyGeom,
      useConcaveDecomp: autoConcave,
    };
    if (simCase.engine==='mujoco' && part.file==='solid_sphere.scad' && simCase.concaveIds.includes(part.id)){
      const rad=Number(/\br\s*=\s*([.\d]+)/.exec(part.call)?.[1]);
      if(rad>0 && bodyGeom.verticesMm.length){
        const v=bodyGeom.verticesMm;
        for(let k=0;k<v.length;k+=3) if(Math.abs(Math.hypot(v[k],v[k+1],v[k+2])-rad)>.002)
          throw Error('滚珠的球心或半径与网格不符 · '+part.label);
        bodyNode.sphereRadius=rad;
      }
    }
    if (simCase.engine==='mujoco' && simCase.concaveIds.includes(part.id) &&
        (part.file==='rt_spur_gear.scad' || part.file==='rt_gear_rack.scad')) {
      const {teeth,mod} = inferPartTransmissionMetrics(part);
      if (!teeth || !Number.isInteger(teeth) || teeth<3 || teeth>256 || !mod || mod<=0) {
        throw new Error('请检查齿数和模数 · '+part.label);
      }
      bodyNode.toothProfile = {teeth,mod,rack:part.file==='rt_gear_rack.scad'};
    }
    if(simCase.engine==='mujoco' && bodyGeom.verticesMm.length && simCase.concaveIds.includes(part.id)){
      if (part.file.startsWith('rt_compound_')) {
        bodyNode.pieces=compoundHulls(part.source);
        const box=new THREE.Box3(), vertex=new THREE.Vector3();
        for(const hull of bodyNode.pieces) {
          for(let k=0;k<hull.length;k+=3) box.expandByPoint(vertex.fromArray(hull,k));
        }
        if(box.min.distanceTo(bodyGeom.localBoxMm.min)>.02 || box.max.distanceTo(bodyGeom.localBoxMm.max)>.02)
          throw Error('碰撞面与渲染尺寸不一致，请检查零件变换 · '+part.label);
      } else if (!bodyNode.toothProfile && !bodyNode.sphereRadius) {
        // Decompose any prismatic/stepped concave part in `concaveIds` (custom cycloid disks, 16-pin flanged housings, recessed trays, rings)
        const decomposed = prisms(bodyGeom);
        if (decomposed.length) {
          bodyNode.pieces = decomposed;
        } else if (['rt_internal.scad','rt_cycloid.scad','rt_pin_housing.scad','rt_roller_ring.scad','rt_journal_plate.scad'].includes(part.file)) {
          throw Error('无法分解接触面 · '+part.label);
        }
      }
    }
    nodes.push(bodyNode);
    nodeById.set(bodyNode.nodeId, bodyNode);
  }

  // Union-Find for rigid weld clusters
  const parent = new Map<string, string>();
  for (const n of nodes) parent.set(n.nodeId, n.nodeId);
  const find = (x: string): string => {
    let cur = x;
    while (parent.get(cur) !== cur) {
      const p = parent.get(cur)!;
      parent.set(cur, parent.get(p)!);
      cur = p;
    }
    return cur;
  };
  const unite = (a: string, b: string): boolean => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return false;
    parent.set(rb, ra);
    return true;
  };

  const autoWelds: SimAutoWeldDiagnostic[] = [];
  const forcedGroundNodes = new Set<string>();
  const ungroundedSet = new Set(simCase.ungroundedIds);

  for (const gid of simCase.groundedIds) {
    if (ungroundedSet.has(gid)) continue;
    if (actuatorIds.has(gid)) forcedGroundNodes.add(`${gid}::stator`);
    else if (nodeById.has(gid)) forcedGroundNodes.add(gid);
  }

  // Apply explicit user `weld` joints first
  const nonWeldUserJoints: SimJointDef[] = [];
  // A saved bench joint belongs to its two mounting points. Moving a
  // part in CAD must not leave a constraint stretching across the gap.
  const moved=new Set<string>();
  for (let j of simCase.joints) {
    if (j.mount && simCase.engine==='mujoco') {
      const {a,b,pivot,rotationA,rotationB}=j.mount;
      const na=nodeById.get(resolveNodeId(j.partA,j.roleA,actuatorIds,'rotor'));
      const nb=nodeById.get(resolveNodeId(j.partB,j.roleB,actuatorIds,'stator'));
      if (!na || !nb) continue;
      const da=new THREE.Vector3(...na.worldPosMm).sub(new THREE.Vector3(...a));
      const db=new THREE.Vector3(...nb.worldPosMm).sub(new THREE.Vector3(...b));
      if(da.length()>.02) moved.add(j.partA);
      if(db.length()>.02) moved.add(j.partB);
      const anchor=(node:SimBodyNode, center:number[], [rx,ry,rz]:number[])=>{
        const original=new THREE.Quaternion().setFromEuler(workplaneRotation({rx,ry,rz}));
        const delta=new THREE.Quaternion(...node.worldQuat).multiply(original.invert());
        return new THREE.Vector3(...pivot).sub(new THREE.Vector3(...center))
          .applyQuaternion(delta).add(new THREE.Vector3(...node.worldPosMm));
      };
      const end=anchor(nb,b,rotationB);
      if(!simCase.groundedIds.includes(j.partA)){
        if(anchor(na,a,rotationA).distanceTo(end)>.02) continue;
        if(na.role==='rotor' && j.kind==='weld' && na.geom.verticesMm.length && nb.geom.verticesMm.length &&
          !na.worldBoxMm.clone().expandByScalar(.02).intersectsBox(nb.worldBoxMm)) continue;
      }
      if (pivot.every((v,i)=>Math.abs(v-j.anchorWorld[i])<.001))
        j={...j,anchorWorld:end.toArray()};
    }
    if (j.kind === 'weld') {
      if (j.partA === '__ground__') {
        const nb = resolveNodeId(j.partB, j.roleB, actuatorIds, 'stator');
        if (nodeById.has(nb)) forcedGroundNodes.add(nb);
      } else {
        const na = resolveNodeId(j.partA, j.roleA, actuatorIds, 'rotor');
        const nb = resolveNodeId(j.partB, j.roleB, actuatorIds, 'stator');
        if (nodeById.has(na) && nodeById.has(nb) && unite(na, nb)) {
          autoWelds.push({
            fromNodeId: na,
            toNodeId: nb,
            reason: 'user_weld',
            description: `${nodeById.get(na)!.label} ⟷ ${nodeById.get(nb)!.label} (手动刚性固连)`,
          });
        }
      }
    } else {
      nonWeldUserJoints.push(j);
    }
  }

  // Collect pairs connected by explicit kinematic joints so auto-weld never welds them together!
  const kinematicLinkedPairs = new Set<string>();
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const j of nonWeldUserJoints) {
    kinematicLinkedPairs.add(pairKey(j.partA, j.partB));
  }
  for (const tr of simCase.transmissions) {
    kinematicLinkedPairs.add(pairKey(tr.partA, tr.partB));
  }

  // 2. Level-1 Zero-Config Geometric Auto-Connection (Rotor Shaft/Horn Welds + Stator Mount Welds)
  const rotorWeldedPlacements = new Set<string>();
  const motorWheelCount = new Map<string, number>();

  if (simCase.autoConnect && actuatorsMeta.length > 0) {
    // Pass 2A: Rotor shaft & servo horn -> ordinary parts (wheels, gears, propellers, swing arms, gimbal U-brackets)
    for (const act of actuatorsMeta) {
      const statorNode = nodeById.get(`${act.placementId}::stator`);
      const rotorNode = nodeById.get(`${act.placementId}::rotor`);
      if (!statorNode || !rotorNode) continue;

      for (const candidate of nodes) {
        if (candidate.placementId === act.placementId) continue;
        // If candidate is another actuator's rotor, never auto-weld rotor-to-rotor unless user requested;
        // HOWEVER, another actuator's STATOR CAN sit on a servo's U-bracket horn (2-DOF pan-tilt gimbal / serial robot arm)!
        if (candidate.role === 'rotor') continue;
        if (kinematicLinkedPairs.has(pairKey(act.placementId, candidate.placementId))) continue;
        if (forcedGroundNodes.has(candidate.nodeId)) continue;

        if (act.anchors.actuatorKind === 'motor' && candidate.role === 'body') {
          let hitKind: 'rotor_shaft_bore' | 'rotor_shaft_insert' | null = null;
          for (const seg of act.anchors.shaftSegments) {
            hitKind = checkPartOnMotorShaft(
              candidate,
              statorNode.worldBoxMm,
              seg.start,
              seg.axis,
              seg.lengthMm,
              seg.radiusMm
            );
            if (hitKind) break;
          }
          if (hitKind && unite(rotorNode.nodeId, candidate.nodeId)) {
            rotorWeldedPlacements.add(candidate.placementId);
            motorWheelCount.set(act.placementId, (motorWheelCount.get(act.placementId) ?? 0) + 1);
            autoWelds.push({
              fromNodeId: rotorNode.nodeId,
              toNodeId: candidate.nodeId,
              reason: hitKind,
              description: `${act.label} 输出轴 ⟶ ${candidate.label} (${
                hitKind === 'rotor_shaft_bore' ? '同轴圆孔啮合' : '轴端套入焊接'
              })`,
            });
          }
        } else if (act.anchors.actuatorKind === 'servo') {
          if (checkPartOnServoHorn(candidate, statorNode.worldBoxMm, act.anchors)) {
            // Prevent welding a servo's own stator ancestor into a cycle
            if (find(candidate.nodeId) !== find(statorNode.nodeId) && unite(rotorNode.nodeId, candidate.nodeId)) {
              rotorWeldedPlacements.add(candidate.placementId);
              autoWelds.push({
                fromNodeId: rotorNode.nodeId,
                toNodeId: candidate.nodeId,
                reason: 'servo_horn_mount',
                description: `${act.label} 舵盘 ⟶ ${candidate.label} (舵盘贴合联动)`,
              });
            }
          }
        }
      }
    }

    // Pass 2B: Actuator stators -> chassis plates / mounting brackets (without forming stator==rotor self-weld!)
    for (const act of actuatorsMeta) {
      const statorNode = nodeById.get(`${act.placementId}::stator`);
      const rotorNode = nodeById.get(`${act.placementId}::rotor`);
      if (!statorNode || !rotorNode) continue;

      for (const candidate of nodes) {
        if (candidate.placementId === act.placementId || candidate.role !== 'body') continue;
        if (kinematicLinkedPairs.has(pairKey(act.placementId, candidate.placementId))) continue;
        // Critical: never merge an actuator's stator into the same rigid cluster as its OWN rotor!
        if (find(candidate.nodeId) === find(rotorNode.nodeId)) continue;

        if (checkStatorMountedToPart(statorNode, candidate, rotorWeldedPlacements)) {
          if (unite(candidate.nodeId, statorNode.nodeId)) {
            autoWelds.push({
              fromNodeId: statorNode.nodeId,
              toNodeId: candidate.nodeId,
              reason: 'stator_bracket_mount',
              description: `${act.label} 定子 ⟶ ${candidate.label} (机座贴合固定)`,
            });
          }
        }
      }
    }
  }

  // 3. Group nodes into RigidClusters
  const clusterMembersMap = new Map<string, SimBodyNode[]>();
  for (const n of nodes) {
    const root = find(n.nodeId);
    const list = clusterMembersMap.get(root);
    if (list) list.push(n);
    else clusterMembersMap.set(root, [n]);
  }

  // Determine Smart Auto-Grounding (Mobile Wheeled Car vs Stationary Rig/Arm/Turret/Gearbox)
  let isMobileVehicle = false;
  if (simCase.autoConnect && forcedGroundNodes.size === 0 && actuatorsMeta.length > 0) {
    // Check if any cluster carries >= 2 horizontal-shaft motors with wheels attached (or user explicitly ungrounded a chassis)
    const motorsPerStatorCluster = new Map<string, number>();
    for (const act of actuatorsMeta) {
      if (act.anchors.actuatorKind !== 'motor') continue;
      const isHorizontalShaft = Math.abs(act.anchors.axisWorld.y) < 0.45;
      const hasRotorLoad = (motorWheelCount.get(act.placementId) ?? 0) > 0;
      if (isHorizontalShaft && hasRotorLoad) {
        const stCluster = find(`${act.placementId}::stator`);
        motorsPerStatorCluster.set(stCluster, (motorsPerStatorCluster.get(stCluster) ?? 0) + 1);
      }
    }
    for (const [cid, count] of motorsPerStatorCluster) {
      const members = clusterMembersMap.get(cid) ?? [];
      const anyUngrounded = members.some((m) => ungroundedSet.has(m.placementId));
      if (count >= 2 || anyUngrounded) {
        isMobileVehicle = true;
        break;
      }
    }
  }

  // Identify which clusters are driven by a rotor or kinematic child so we only auto-ground true root frames
  const drivenClusters = new Set<string>();
  for (const act of actuatorsMeta) {
    drivenClusters.add(find(`${act.placementId}::rotor`));
  }

  const autoGroundedClusters = new Map<string, 'auto_stationary' | 'auto_base'>();
  if (simCase.autoConnect && forcedGroundNodes.size === 0 && !isMobileVehicle) {
    // Ground root actuator stator clusters (that aren't sitting on another actuator's moving rotor!)
    for (const act of actuatorsMeta) {
      const stCluster = find(`${act.placementId}::stator`);
      const anyUngrounded = (clusterMembersMap.get(stCluster) ?? []).some((m) =>
        ungroundedSet.has(m.placementId)
      );
      if (!drivenClusters.has(stCluster) && !anyUngrounded) {
        autoGroundedClusters.set(stCluster, 'auto_stationary');
      }
    }
    // Also if user built a passive linkage / gear stand on a bottom baseplate without motors, ground the lowest baseplate attached to a joint
    if (autoGroundedClusters.size === 0 && nonWeldUserJoints.length > 0) {
      let lowestCluster: string | null = null;
      let lowestMinY = Infinity;
      for (const j of nonWeldUserJoints) {
        for (const pid of [j.partA, j.partB]) {
          if (pid === '__ground__' || ungroundedSet.has(pid)) continue;
          const nid = resolveNodeId(pid, undefined, actuatorIds, 'stator');
          const node = nodeById.get(nid);
          if (!node) continue;
          const cid = find(nid);
          if (node.worldBoxMm.min.y < lowestMinY) {
            lowestMinY = node.worldBoxMm.min.y;
            lowestCluster = cid;
          }
        }
      }
      if (lowestCluster) autoGroundedClusters.set(lowestCluster, 'auto_base');
    }
  }

  const clusters: SimRigidCluster[] = [];
  const nodeToClusterId = new Map<string, string>();

  for (const [rootId, memberNodes] of clusterMembersMap) {
    const userGrounded = memberNodes.some((m) => forcedGroundNodes.has(m.nodeId));
    const autoReason = autoGroundedClusters.get(rootId);
    const grounded = userGrounded || Boolean(autoReason);

    const anchorNode = memberNodes[0];
    const cPos = new THREE.Vector3(...anchorNode.worldPosMm);
    const cQuat = new THREE.Quaternion(...anchorNode.worldQuat);
    const cQuatInv = cQuat.clone().invert();

    const clusterId = `cluster_${rootId}`;
    for (const m of memberNodes) nodeToClusterId.set(m.nodeId, clusterId);

    clusters.push({
      clusterId,
      grounded,
      ...(userGrounded ? { groundReason: 'user' } : autoReason ? { groundReason: autoReason } : {}),
      originWorldMm: [cPos.x, cPos.y, cPos.z],
      rotWorldQuat: [cQuat.x, cQuat.y, cQuat.z, cQuat.w],
      members: memberNodes.map((m) => {
        const mPos = new THREE.Vector3(...m.worldPosMm);
        const mQuat = new THREE.Quaternion(...m.worldQuat);
        const relPos = mPos.sub(cPos).applyQuaternion(cQuatInv);
        const relQuat = cQuatInv.clone().multiply(mQuat);
        return {
          nodeId: m.nodeId,
          placementId: m.placementId,
          role: m.role,
          label: m.label,
          localOffsetMm: [relPos.x, relPos.y, relPos.z],
          localQuat: [relQuat.x, relQuat.y, relQuat.z, relQuat.w],
          geom: m.geom,
          sphereRadius:m.sphereRadius, toothProfile: m.toothProfile, pieces:m.pieces,
          useConcaveDecomp: !grounded && m.useConcaveDecomp,
        };
      }),
    });
  }

  // Resolve after welding. Supports role-qualified IDs (`motor::rotor`, `motor::stator`) and prevents
  // unqualified dual-role motor IDs from accidentally suppressing grounded concave housings welded to stator.
  if (simCase.disabledCollisionPairs?.length) {
    const byKey = new Map<string, Set<SimRigidCluster>>();
    const concaveSet = new Set(simCase.concaveIds);
    for (const cluster of clusters) {
      for (const member of cluster.members) {
        for (const k of [member.placementId, member.nodeId]) {
          const set = byKey.get(k) ?? new Set();
          set.add(cluster);
          byKey.set(k, set);
        }
      }
    }
    const resolveClusters = (id: string, otherId: string): Set<SimRigidCluster> => {
      if (id.includes('::') || !actuatorIds.has(id)) return byKey.get(id) ?? new Set();
      // If `otherId` is an active concave meshing gear/cycloid, never disable a grounded concave housing
      // welded to `id::stator` unless `id::stator` or that housing was explicitly specified!
      if (concaveSet.has(otherId)) {
        const rotorSet = byKey.get(`${id}::rotor`);
        if (rotorSet?.size) return rotorSet;
      }
      return byKey.get(id) ?? new Set();
    };
    for (const [idA, idB] of simCase.disabledCollisionPairs) {
      for (const a of resolveClusters(idA, idB)) for (const b of resolveClusters(idB, idA)) {
        if (a === b || (a.grounded && b.grounded)) continue;
        const [first,second] = a.clusterId < b.clusterId ? [a,b] : [b,a];
        const list = first.excludeContactsWith ??= [];
        if (!list.includes(second.clusterId)) list.push(second.clusterId);
      }
    }
  }

  // 4. Assemble kinematic joints (built-in actuator stator<->rotor joints + user Hinge/Slider/Ball joints)
  const rawJoints: Omit<SimResolvedJoint, 'isLoopClosure'>[] = [];

  for (const act of actuatorsMeta) {
    const stNode = `${act.placementId}::stator`;
    const roNode = `${act.placementId}::rotor`;
    if (nodeToClusterId.get(stNode) === nodeToClusterId.get(roNode)) continue;

    const isPositionServo =
      act.config.kind === 'servo' && act.config.servoMode === 'position';
    // Note: servo initial angle in CAD corresponds to joint angle 0 rad; map [minDeg..maxDeg] centered around 90° default or relative range
    const servoZeroDeg = 90;
    const minRad =
      isPositionServo && act.config.kind === 'servo'
        ? THREE.MathUtils.degToRad(act.config.minDeg - servoZeroDeg)
        : 0;
    const maxRad =
      isPositionServo && act.config.kind === 'servo'
        ? THREE.MathUtils.degToRad(act.config.maxDeg - servoZeroDeg)
        : 0;

    rawJoints.push({
      id: `act_joint_${act.placementId}`,
      kind: 'actuator_revolute',
      label: `${act.label} (${act.presetLabel})`,
      nodeA: stNode,
      nodeB: roNode,
      anchorWorldMm: [
        act.anchors.pivotWorld.x,
        act.anchors.pivotWorld.y,
        act.anchors.pivotWorld.z,
      ],
      axisWorld: [
        act.anchors.axisWorld.x,
        act.anchors.axisWorld.y,
        act.anchors.axisWorld.z,
      ],
      limitsEnabled: isPositionServo,
      limitMin: minRad,
      limitMax: maxRad,
      actuatorId: act.placementId,
      actuatorConfig: act.config,
      autoDetected: true,
    });
  }

  for (const j of nonWeldUserJoints) {
    const na = resolveNodeId(j.partA, j.roleA, actuatorIds, 'rotor');
    const nb = resolveNodeId(j.partB, j.roleB, actuatorIds, 'stator');
    if (na !== '__ground__' && !nodeById.has(na)) continue;
    if (!nodeById.has(nb)) continue;
    const ca = na === '__ground__' ? '__ground__' : nodeToClusterId.get(na);
    const cb = nodeToClusterId.get(nb);
    if (!ca || !cb || ca === cb) continue;

    const axisVec = new THREE.Vector3(...j.axisWorld);
    if (axisVec.lengthSq() < 1e-8) axisVec.set(0, 1, 0);
    else axisVec.normalize();

    const limitsOn = Boolean(j.limitsEnabled && j.limitMin !== undefined && j.limitMax !== undefined);
    const lMin =
      j.kind === 'hinge'
        ? THREE.MathUtils.degToRad(j.limitMin ?? -180)
        : (j.limitMin ?? -50);
    const lMax =
      j.kind === 'hinge'
        ? THREE.MathUtils.degToRad(j.limitMax ?? 180)
        : (j.limitMax ?? 50);

    rawJoints.push({
      id: j.id,
      kind: j.kind === 'hinge' ? 'hinge' : j.kind === 'slider' ? 'slider' : 'ball',
      label:
        j.label ||
        `${j.kind === 'hinge' ? '旋转销轴' : j.kind === 'slider' ? '直线滑轨' : '球铰'} (${
          na === '__ground__' ? '地面机架' : nodeById.get(na)?.label ?? na
        } ⟷ ${nodeById.get(nb)?.label ?? nb})`,
      nodeA: na,
      nodeB: nb,
      anchorWorldMm: j.anchorWorld,
      tendon:j.tendon?.some(t=>moved.has(t.part))?undefined:j.tendon,
      axialFloatMm:j.axialFloatMm,
      axialLoadN:simCase.axialLoad?.joint===j.id ? simCase.axialLoad.newtons : undefined,
      damping: j.damping, planar:j.planar, link:j.link, stiffness:j.stiffness, springRef:j.springRef,
      axisWorld: [axisVec.x, axisVec.y, axisVec.z],
      limitsEnabled: limitsOn,
      limitMin: Math.min(lMin, lMax),
      limitMax: Math.max(lMin, lMax),
    });
  }

  // 5. Auto-Detect Gear Trains, Pin-in-Bore Hinges, & Gear/Rack Force Transmission Couplings!
  const partById = new Map(solidPlacements.map((p) => [p.id, p]));
  const driveElements: DetectedDriveElement[] = [];
  for (const n of nodes) {
    if (n.role !== 'body') continue;
    const p = partById.get(n.placementId);
    if (!p) continue;
    const de = detectDriveElement(p, n);
    if (de) driveElements.push(de);
  }

  const supportedClusters = new Set<string>();
  for (const rj of rawJoints) {
    if (rj.nodeA !== '__ground__') {
      const ca = nodeToClusterId.get(rj.nodeA);
      if (ca) supportedClusters.add(ca);
    }
    const cb = nodeToClusterId.get(rj.nodeB);
    if (cb) supportedClusters.add(cb);
  }

  // 5A. Automatic Pin-in-Bore Passive Hinge (e.g. gear, pulley, or rocker arm placed on a cylindrical axle post)
  if (simCase.autoConnect) {
    for (const part of solidPlacements) {
      const pNode = nodeById.get(part.id);
      if (!pNode || pNode.role !== 'body') continue;
      const pCluster = nodeToClusterId.get(pNode.nodeId);
      if (!pCluster || supportedClusters.has(pCluster)) continue;
      const pClusterObj = clusters.find((c) => c.clusterId === pCluster);
      if (pClusterObj?.grounded) continue;

      for (const pinPart of solidPlacements) {
        if (pinPart.id === part.id) continue;
        const pinNode = nodeById.get(pinPart.id);
        if (!pinNode || pinNode.role !== 'body') continue;
        const pinCluster = nodeToClusterId.get(pinNode.nodeId);
        if (!pinCluster || pinCluster === pCluster) continue;

        const match = checkStationaryPinInPartBore(part, pNode, pinPart, pinNode);
        if (match) {
          rawJoints.push({
            id: `auto_pin_hinge_${part.id}_${pinPart.id}`,
            kind: 'hinge',
            label: `自动销孔轴承 (${pinPart.label} ⟷ ${part.label})`,
            nodeA: pinNode.nodeId,
            nodeB: pNode.nodeId,
            anchorWorldMm: match.anchor,
            axisWorld: match.axis,
            limitsEnabled: false,
            limitMin: 0,
            limitMax: 0,
            autoDetected: true,
          });
          supportedClusters.add(pCluster);
          autoWelds.push({
            fromNodeId: pinNode.nodeId,
            toNodeId: pNode.nodeId,
            reason: 'auto_axle_hinge',
            description: `${part.label} 绕轴 ${pinPart.label} (自动识别圆孔旋转副)`,
          });
          break;
        }
      }
    }
  }

  // 5B. Resolve Explicit + Automatic Gear / Worm / Rack Force Couplings
  const transmissions: SimResolvedTransmission[] = [];
  const existingTrPairs = new Set<string>();

  for (const tr of simCase.transmissions) {
    const na = resolveNodeId(tr.partA, tr.roleA, actuatorIds, 'rotor');
    const nb = resolveNodeId(tr.partB, tr.roleB, actuatorIds, 'rotor');
    const ca = nodeToClusterId.get(na);
    const cb = nodeToClusterId.get(nb);
    if (!ca || !cb || ca === cb) continue;

    const axA = new THREE.Vector3(...tr.axisAWorld);
    if (axA.lengthSq() < 1e-8) axA.set(0, 1, 0);
    else axA.normalize();

    const axB = new THREE.Vector3(...tr.axisBWorld);
    if (axB.lengthSq() < 1e-8) axB.set(0, 1, 0);
    else axB.normalize();

    existingTrPairs.add(pairKey(ca, cb));
    const reference = tr.mix && nodeToClusterId.get(resolveNodeId(tr.mix.part, undefined, actuatorIds, 'rotor'));
    if (tr.mix && !reference) throw new Error('传动约束缺少参考轴，请检查 ' + tr.mix.part);
    transmissions.push({
      id: tr.id,
      kind: tr.kind,
      label:
        tr.label ||
        `${
          tr.kind === 'gear'
            ? '齿轮啮合'
            : tr.kind === 'belt'
              ? '同步带传动'
              : tr.kind === 'rack_pinion'
                ? '齿轮齿条'
                : '丝杠螺母'
        } (${nodeById.get(na)?.label ?? na} ⟶ ${nodeById.get(nb)?.label ?? nb})`,
      clusterA: ca,
      clusterB: cb,
      nodeA: na,
      nodeB: nb,
      ratio: tr.ratio,
      ...(tr.mix && reference ? {mix:{cluster:reference, ratio:tr.mix.ratio}} : {}),
      tensionOnly: tr.tensionOnly,
      axisAWorld: [axA.x, axA.y, axA.z],
      axisBWorld: [axB.x, axB.y, axB.z],
      disablePairCollision: tr.disablePairCollision,
      ...(tr.drive ? {drive:tr.drive} : {}),
    });
  }

  // Automatic 3D Gear-Train / Bevel / Ring / Worm / Rack Meshing Scanner
  const meshedDriveElements = new Set<DetectedDriveElement>();
  if (simCase.autoConnect && driveElements.length >= 2) {
    for (let i = 0; i < driveElements.length; i++) {
      for (let k = i + 1; k < driveElements.length; k++) {
        const elA = driveElements[i];
        const elB = driveElements[k];
        const ca = nodeToClusterId.get(elA.node.nodeId);
        const cb = nodeToClusterId.get(elB.node.nodeId);
        if (!ca || !cb || ca === cb) continue;
        const cObjA = clusters.find((c) => c.clusterId === ca);
        const cObjB = clusters.find((c) => c.clusterId === cb);
        if (cObjA?.grounded && cObjB?.grounded) continue;
        if (existingTrPairs.has(pairKey(ca, cb))) continue;

        // Case 1: Gear + Linear Rack
        if (
          (elA.driveKind !== 'rack' && elB.driveKind === 'rack') ||
          (elA.driveKind === 'rack' && elB.driveKind !== 'rack')
        ) {
          const gear = elA.driveKind === 'rack' ? elB : elA;
          const rack = elA.driveKind === 'rack' ? elA : elB;
          const cGear = nodeToClusterId.get(gear.node.nodeId)!;
          const cRack = nodeToClusterId.get(rack.node.nodeId)!;

          if (Math.abs(gear.axisWorld.dot(rack.axisWorld)) > 0.35) continue;
          const expandedGearBox = gear.node.worldBoxMm.clone().expandByScalar(2.6);
          if (!expandedGearBox.intersectsBox(rack.node.worldBoxMm)) continue;

          const contactPt = rack.node.worldBoxMm.clampPoint(gear.centerWorld, new THREE.Vector3());
          const rVec = contactPt.sub(gear.centerWorld);
          if (rVec.lengthSq() < 1) {
            rVec.set(0, -gear.pitchRadiusMm, 0);
          }
          const tangentDir = new THREE.Vector3().crossVectors(gear.axisWorld, rVec);
          const feedSign = tangentDir.dot(rack.axisWorld) >= 0 ? 1 : -1;
          const feedMmPerRad = feedSign * gear.pitchRadiusMm;

          existingTrPairs.add(pairKey(cGear, cRack));
          meshedDriveElements.add(gear);
          meshedDriveElements.add(rack);
          transmissions.push({
            id: `auto_rack_${gear.part.id}_${rack.part.id}`,
            kind: 'rack_pinion',
            label: `自动齿轮齿条啮合 (${gear.part.label} ⟷ ${rack.part.label})`,
            clusterA: cGear,
            clusterB: cRack,
            nodeA: gear.node.nodeId,
            nodeB: rack.node.nodeId,
            ratio: Number(feedMmPerRad.toFixed(4)),
            axisAWorld: [gear.axisWorld.x, gear.axisWorld.y, gear.axisWorld.z],
            axisBWorld: [rack.axisWorld.x, rack.axisWorld.y, rack.axisWorld.z],
            disablePairCollision: true,
            autoDetected: true,
            maxEngageDistMm: gear.tipRadiusMm + rack.pitchRadiusMm + 8.0,
          });
          autoWelds.push({
            fromNodeId: gear.node.nodeId,
            toNodeId: rack.node.nodeId,
            reason: 'auto_gear_mesh',
            description: `${gear.part.label} ⟷ ${rack.part.label} (自动齿轮齿条力传递 ${feedMmPerRad.toFixed(1)} mm/rad)`,
          });
          continue;
        }

        if (elA.driveKind === 'rack' || elB.driveKind === 'rack') continue;

        // Case 2: Gear <-> Gear / Ring / Bevel / Worm
        const delta = elB.centerWorld.clone().sub(elA.centerWorld);
        const dist = delta.length();
        const axisDot = elA.axisWorld.dot(elB.axisWorld);
        const absAxisDot = Math.abs(axisDot);

        if (absAxisDot > 0.8 && elA.driveKind !== 'worm' && elB.driveKind !== 'worm') {
          const axialSep = Math.abs(delta.dot(elA.axisWorld));
          if (axialSep > (elA.faceWidthMm + elB.faceWidthMm) * 0.5 + 4.0) continue;
          const radialVec = delta.clone().addScaledVector(elA.axisWorld, -delta.dot(elA.axisWorld));
          const radialDist = radialVec.length();

          const hasRing = elA.driveKind === 'ring_gear' || elB.driveKind === 'ring_gear';
          const maxTipSum = elA.tipRadiusMm + elB.tipRadiusMm + 2.8;
          const minExtDist = Math.max(2.5, (elA.pitchRadiusMm + elB.pitchRadiusMm) * 0.68);
          const internalMaxDist = Math.abs(elA.pitchRadiusMm - elB.pitchRadiusMm) + elA.modMm * 3.5 + 3.0;

          const isInternalMesh = hasRing && radialDist <= internalMaxDist;
          const isExternalMesh = !isInternalMesh && radialDist >= minExtDist && radialDist <= maxTipSum;
          if (!isInternalMesh && !isExternalMesh) continue;

          const radialDir =
            radialDist > 1e-4 ? radialVec.clone().divideScalar(radialDist) : new THREE.Vector3(1, 0, 0);
          let rVecA: THREE.Vector3;
          let rVecB: THREE.Vector3;
          if (isInternalMesh) {
            const aIsInner = elA.pitchRadiusMm <= elB.pitchRadiusMm;
            const outwardDir = aIsInner ? radialDir.clone().negate() : radialDir.clone();
            rVecA = outwardDir.clone().multiplyScalar(elA.pitchRadiusMm);
            rVecB = outwardDir.clone().multiplyScalar(elB.pitchRadiusMm);
          } else {
            rVecA = radialDir.clone().multiplyScalar(elA.pitchRadiusMm);
            rVecB = radialDir.clone().multiplyScalar(-elB.pitchRadiusMm);
          }

          const uA = new THREE.Vector3().crossVectors(elA.axisWorld, rVecA);
          const uB = new THREE.Vector3().crossVectors(elB.axisWorld, rVecB);
          const sign = uA.dot(uB) >= 0 ? 1 : -1;
          const mag =
            elA.teeth && elB.teeth
              ? elA.teeth / elB.teeth
              : elA.pitchRadiusMm / Math.max(2, elB.pitchRadiusMm);
          const ratio = Number((sign * mag).toFixed(5));

          existingTrPairs.add(pairKey(ca, cb));
          meshedDriveElements.add(elA);
          meshedDriveElements.add(elB);
          transmissions.push({
            id: `auto_gear_${elA.part.id}_${elB.part.id}`,
            kind: 'gear',
            label: `自动齿轮啮合 (${elA.part.label} ⟷ ${elB.part.label}, i=${ratio.toFixed(2)})`,
            clusterA: ca,
            clusterB: cb,
            nodeA: elA.node.nodeId,
            nodeB: elB.node.nodeId,
            ratio,
            axisAWorld: [elA.axisWorld.x, elA.axisWorld.y, elA.axisWorld.z],
            axisBWorld: [elB.axisWorld.x, elB.axisWorld.y, elB.axisWorld.z],
            disablePairCollision: true,
            autoDetected: true,
            maxEngageDistMm: isInternalMesh ? internalMaxDist + 3.0 : maxTipSum + 1.5,
          });
          autoWelds.push({
            fromNodeId: elA.node.nodeId,
            toNodeId: elB.node.nodeId,
            reason: 'auto_gear_mesh',
            description: `${elA.part.label} ⟷ ${elB.part.label} (${
              isInternalMesh ? '内齿啮合' : '外齿啮合'
            }传动比 ${ratio.toFixed(2)})`,
          });
          continue;
        }

        if (absAxisDot < 0.55) {
          const expA = elA.node.worldBoxMm.clone().expandByScalar(2.8);
          if (!expA.intersectsBox(elB.node.worldBoxMm)) continue;

          const hasWorm = elA.driveKind === 'worm' || elB.driveKind === 'worm';
          const driver = elA.driveKind === 'worm' ? elA : elB.driveKind === 'worm' ? elB : elA;
          const driven = driver === elA ? elB : elA;
          const cDriver = nodeToClusterId.get(driver.node.nodeId)!;
          const cDriven = nodeToClusterId.get(driven.node.nodeId)!;

          const contactPt = driver.centerWorld
            .clone()
            .multiplyScalar(driven.pitchRadiusMm)
            .addScaledVector(driven.centerWorld, driver.pitchRadiusMm)
            .divideScalar(Math.max(1, driver.pitchRadiusMm + driven.pitchRadiusMm));
          const rA = contactPt.clone().sub(driver.centerWorld);
          const rB = contactPt.clone().sub(driven.centerWorld);
          const uA = new THREE.Vector3().crossVectors(driver.axisWorld, rA);
          const uB = new THREE.Vector3().crossVectors(driven.axisWorld, rB);
          const sign = uA.dot(uB) >= 0 ? 1 : -1;
          const mag = hasWorm
            ? (driver.teeth ?? 1) / Math.max(6, driven.teeth ?? Math.round((2 * driven.pitchRadiusMm) / 2))
            : driver.teeth && driven.teeth
              ? driver.teeth / driven.teeth
              : driver.pitchRadiusMm / Math.max(2, driven.pitchRadiusMm);
          const ratio = Number((sign * mag).toFixed(5));

          existingTrPairs.add(pairKey(cDriver, cDriven));
          meshedDriveElements.add(driver);
          meshedDriveElements.add(driven);
          transmissions.push({
            id: `auto_ortho_gear_${driver.part.id}_${driven.part.id}`,
            kind: 'gear',
            label: `${hasWorm ? '自动蜗轮蜗杆啮合' : '自动锥齿轮正交啮合'} (${driver.part.label} ⟷ ${driven.part.label})`,
            clusterA: cDriver,
            clusterB: cDriven,
            nodeA: driver.node.nodeId,
            nodeB: driven.node.nodeId,
            ratio,
            axisAWorld: [driver.axisWorld.x, driver.axisWorld.y, driver.axisWorld.z],
            axisBWorld: [driven.axisWorld.x, driven.axisWorld.y, driven.axisWorld.z],
            disablePairCollision: true,
            autoDetected: true,
            maxEngageDistMm: dist + 6.0,
          });
          autoWelds.push({
            fromNodeId: driver.node.nodeId,
            toNodeId: driven.node.nodeId,
            reason: 'auto_gear_mesh',
            description: `${driver.part.label} ⟷ ${driven.part.label} (${
              hasWorm ? '蜗杆减速' : '正交锥齿'
            }传动比 ${ratio.toFixed(3)})`,
          });
        }
      }
    }

    const findSupportingBaseNode = (target: SimBodyNode): string => {
      const exp = target.worldBoxMm.clone().expandByScalar(2.5);
      for (const c of clusters) {
        if (!c.grounded) continue;
        for (const m of c.members) {
          if (m.role !== 'body') continue;
          const cand = nodeById.get(m.nodeId);
          if (cand && exp.intersectsBox(cand.worldBoxMm)) {
            return cand.nodeId;
          }
        }
      }
      return '__ground__';
    };

    for (const de of meshedDriveElements) {
      const cid = nodeToClusterId.get(de.node.nodeId);
      if (!cid || supportedClusters.has(cid)) continue;
      const cObj = clusters.find((c) => c.clusterId === cid);
      if (cObj?.grounded) continue;

      const baseNodeId = findSupportingBaseNode(de.node);
      if (de.driveKind === 'rack') {
        rawJoints.push({
          id: `auto_rack_rail_${de.part.id}`,
          kind: 'slider',
          label: `自动齿条直线导轨 (${de.part.label})`,
          nodeA: baseNodeId,
          nodeB: de.node.nodeId,
          anchorWorldMm: [de.centerWorld.x, de.centerWorld.y, de.centerWorld.z],
          axisWorld: [de.axisWorld.x, de.axisWorld.y, de.axisWorld.z],
          limitsEnabled: false,
          limitMin: 0,
          limitMax: 0,
          autoDetected: true,
        });
      } else {
        rawJoints.push({
          id: `auto_gear_bearing_${de.part.id}`,
          kind: 'hinge',
          label: `自动齿轮轴心支承 (${de.part.label})`,
          nodeA: baseNodeId,
          nodeB: de.node.nodeId,
          anchorWorldMm: [de.centerWorld.x, de.centerWorld.y, de.centerWorld.z],
          axisWorld: [de.axisWorld.x, de.axisWorld.y, de.axisWorld.z],
          limitsEnabled: false,
          limitMin: 0,
          limitMax: 0,
          autoDetected: true,
        });
      }
      supportedClusters.add(cid);
    }
  }

  // 6. DFS Spanning-Tree Decomposition to detect closed kinematic loops (4-bar linkages, parallel arms)
  const clusterGroundSet = new Set(clusters.filter((c) => c.grounded).map((c) => c.clusterId));
  clusterGroundSet.add('__ground__');

  const canonicalGraphVertex = (nodeId: string): string => {
    if (nodeId === '__ground__') return '__GROUND_SUPER__';
    const cid = nodeToClusterId.get(nodeId) ?? nodeId;
    return clusterGroundSet.has(cid) ? '__GROUND_SUPER__' : cid;
  };

  const ufLoop = new Map<string, string>();
  const findLoop = (v: string): string => {
    if (!ufLoop.has(v)) ufLoop.set(v, v);
    let cur = v;
    while (ufLoop.get(cur) !== cur) {
      const p = ufLoop.get(cur)!;
      ufLoop.set(cur, ufLoop.get(p)!);
      cur = p;
    }
    return cur;
  };

  let loopClosureCount = 0;
  const orderedRaw = [...rawJoints].sort((a, b) =>
    a.kind === 'actuator_revolute' && b.kind !== 'actuator_revolute'
      ? -1
      : b.kind === 'actuator_revolute' && a.kind !== 'actuator_revolute'
        ? 1
        : 0
  );

  const joints: SimResolvedJoint[] = orderedRaw.map((rj) => {
    const va = canonicalGraphVertex(rj.nodeA);
    const vb = canonicalGraphVertex(rj.nodeB);
    const ra = findLoop(va);
    const rb = findLoop(vb);
    const isLoopClosure = ra === rb;
    if (isLoopClosure) loopClosureCount++;
    else ufLoop.set(rb, ra);
    return { ...rj, isLoopClosure };
  });

  const modeBadge = isMobileVehicle
    ? '移动载具底盘'
    : clusters.some((c) => c.grounded)
      ? '固定机架台架'
      : '自由刚体落体';
  const summaryParts = [
    `${clusters.length} 刚体组`,
    actuatorsMeta.length ? `${actuatorsMeta.length} 驱动源` : '',
    autoWelds.length ? `${autoWelds.length} 固连` : '',
    nonWeldUserJoints.length ? `${nonWeldUserJoints.length} 运动副` : '',
    transmissions.length ? `${transmissions.length} 传动比耦合` : '',
    loopClosureCount ? `${loopClosureCount} 闭环连杆` : '',
    modeBadge,
  ].filter(Boolean);

  return {
    nodes,
    clusters,
    joints,
    transmissions,
    actuators: actuatorsMeta,
    autoWelds,
    isMobileVehicle,
    loopClosureCount,
    summaryText: summaryParts.join(' · '),
  };
}
