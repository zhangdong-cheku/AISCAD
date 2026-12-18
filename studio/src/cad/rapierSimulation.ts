import RAPIER from '@dimforge/rapier3d-compat';
import {
  evaluateExternalForceFactor,
  evaluateTimelineTrack,
  type SimActuatorConfig,
  type SimServoConfig,
  type SimSpringDef,
  type SimTimelineDef,
} from './simCase';
import type {
  SimResolvedJoint,
  SimResolvedTransmission,
  SimRigidCluster,
} from './simGraphBuilder';
import { MagneticGrippers } from './simGrippers';
import type {
  SimActiveForceTelemetry,
  SimActuatorTelemetry,
  SimKinematicsTelemetry,
  SimSpringTelemetry,
  SimWorldSettings,
} from './simProtocol';

/**
 * Physical Scaling System: `(kg, cm, s)`
 * - 1 Sim Length Unit = 10 mm = 1 cm (`MM_TO_SIM = 0.1`, `SIM_TO_MM = 10.0`)
 * - PLA Material Density = `0.00125 kg/cm³` (1.25 g/cm³)
 * - Gravity = `-981.0 cm/s²` (-9.81 m/s² along Three.js Y-up axis)
 */
const MM_TO_SIM = 0.1;
const SIM_TO_MM = 10.0;
const GRAVITY_CM_S2 = -981.0;
const PLA_DENSITY_KG_CM3 = 0.00125;
const N_TO_SIM_FORCE = 100.0;
const NM_TO_SIM_TORQUE = 10000.0;
const KGCM_TO_SIM_TORQUE = 980.665;
const SUBSTEP_DT = 1.0 / 240;

interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function quatConjugate(q: Quat): Quat {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

function quatRotateVec(q: Quat, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

function signedTwistAngleRad(qRel: Quat, unitAxis: Vec3): number {
  const dot = qRel.x * unitAxis.x + qRel.y * unitAxis.y + qRel.z * unitAxis.z;
  const px = unitAxis.x * dot;
  const py = unitAxis.y * dot;
  const pz = unitAxis.z * dot;
  const norm = Math.hypot(px, py, pz, qRel.w);
  if (norm < 1e-9) return 0;
  const s = dot >= 0 ? Math.hypot(px, py, pz) : -Math.hypot(px, py, pz);
  let angle = 2 * Math.atan2(s / norm, qRel.w / norm);
  if (angle > Math.PI) angle -= 2 * Math.PI;
  if (angle < -Math.PI) angle += 2 * Math.PI;
  return angle;
}

function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function resolveGravitySim(s: SimWorldSettings): Vec3 {
  if (!s.gravityEnabled) return { x: 0, y: 0, z: 0 };
  if (s.gravity) {
    return {
      x: s.gravity[0] * 100,
      y: s.gravity[2] * 100,
      z: s.gravity[1] * 100,
    };
  }
  return { x: 0, y: GRAVITY_CM_S2, z: 0 };
}

function wrapAngle(rad: number): number {
  return Math.atan2(Math.sin(rad), Math.cos(rad));
}

interface RuntimeMember {
  nodeId: string;
  placementId: string;
  role: 'body' | 'stator' | 'rotor';
  nodeIndex: number;
  body: RAPIER.RigidBody;
  worldInitOffsetSim: Vec3;
  worldInitQuat: Quat;
  localBboxCenterSim: Vec3;
  halfSizeMm: Vec3;
}

interface RuntimeActuator {
  actuatorId: string;
  config: SimActuatorConfig;
  joint: RAPIER.UnitImpulseJoint;
  bodyA: RAPIER.RigidBody;
  bodyB: RAPIER.RigidBody;
  localAxis: Vec3;
  slewedAngleRad: number;
  unwrappedAngleRad: number;
  lastWrappedAngleRad: number;
  stallTimerSec: number;
  stalled: boolean;
  lastTargetDeg: number;
  lastTargetRpm: number;
  lastActualRpm: number;
}

interface RuntimeGuide {
  kind: 'hinge' | 'slider';
  joint: RAPIER.UnitImpulseJoint;
  parent: RAPIER.RigidBody;
  child: RAPIER.RigidBody;
  axis: Vec3;
}

interface RuntimeTransmission {
  def: SimResolvedTransmission;
  bodyA: RAPIER.RigidBody;
  bodyB: RAPIER.RigidBody;
  memberA?: RuntimeMember;
  memberB?: RuntimeMember;
  localAxisA: Vec3;
  localAxisB: Vec3;
  unwrappedA: number;
  lastWrappedA: number;
  initAnchorBSim: Vec3;
  guideA?: RuntimeGuide;
  guideB?: RuntimeGuide;
  phaseErrorRad: number;
  lastWrappedB: number;
  engaged: boolean;
}

interface RuntimeBearingJoint {
  joint: RAPIER.ImpulseJoint;
  fixedParent: RAPIER.RigidBody;
  movingChild: RAPIER.RigidBody;
}

let rapierReady: Promise<void> | null = null;
function ensureRapier(): Promise<void> {
  if (!rapierReady) rapierReady = RAPIER.init();
  return rapierReady;
}

// Cache V-HACD decomposed compound shapes by meshHash so resets & replays are instantaneous
const vhacdCache = new Map<string, RAPIER.Shape>();

function scaleVerticesToSim(verticesMm: Float32Array): Float32Array {
  const out = new Float32Array(verticesMm.length);
  for (let i = 0; i < verticesMm.length; i++) out[i] = verticesMm[i] * MM_TO_SIM;
  return out;
}

function buildFallbackBoxCollider(scaledVerts: Float32Array): RAPIER.ColliderDesc {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < scaledVerts.length; i += 3) {
    const x = scaledVerts[i], y = scaledVerts[i + 1], z = scaledVerts[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) return RAPIER.ColliderDesc.cuboid(0.2, 0.2, 0.2);
  const hx = Math.max(0.05, (maxX - minX) * 0.5);
  const hy = Math.max(0.05, (maxY - minY) * 0.5);
  const hz = Math.max(0.05, (maxZ - minZ) * 0.5);
  return RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(
    (minX + maxX) * 0.5,
    (minY + maxY) * 0.5,
    (minZ + maxZ) * 0.5
  );
}

function memberWorldCenterMm(m: RuntimeMember): Vec3 {
  const bt = m.body.translation();
  const br = m.body.rotation();
  const localInBody = quatRotateVec(m.worldInitQuat, m.localBboxCenterSim);
  const totalLocal: Vec3 = {
    x: m.worldInitOffsetSim.x + localInBody.x,
    y: m.worldInitOffsetSim.y + localInBody.y,
    z: m.worldInitOffsetSim.z + localInBody.z,
  };
  const rotOff = quatRotateVec(br, totalLocal);
  return {
    x: (bt.x + rotOff.x) * SIM_TO_MM,
    y: (bt.y + rotOff.y) * SIM_TO_MM,
    z: (bt.z + rotOff.z) * SIM_TO_MM,
  };
}

function relativeTwist(body: RAPIER.RigidBody, axis: Vec3, guide?: RuntimeGuide): number {
  const q = body.rotation();
  return signedTwistAngleRad(guide ? quatMultiply(quatConjugate(guide.parent.rotation()), q) : q, axis);
}

function followInput(tr: RuntimeTransmission, guide: RuntimeGuide, deltaA: number): void {
  const outputSign = vecDot(guide.axis, tr.localAxisB) < 0 ? -1 : 1;
  const ratio = tr.def.ratio * outputSign * (guide.kind === 'slider' ? MM_TO_SIM : 1);
  const speed = (ratio * deltaA) / SUBSTEP_DT;
  let target = tr.unwrappedA * ratio + speed * SUBSTEP_DT * 0.5;
  if (guide.joint.limitsEnabled()) {
    target = Math.max(guide.joint.limitsMin(), Math.min(guide.joint.limitsMax(), target));
  }
  const position = guide.kind === 'hinge' ? wrapAngle(target) : target;
  guide.joint.configureMotor(position, speed, 360000, 1200);
  if (Math.abs(speed) > 1e-6) guide.child.wakeUp();
}

export async function createRapierSimulation(
  [clusters, joints, transmissions]: [SimRigidCluster[], SimResolvedJoint[], SimResolvedTransmission[]],
  initialSettings: SimWorldSettings
) {
  await ensureRapier();
  let settings = { ...initialSettings };
  let world: RAPIER.World | null = new RAPIER.World(resolveGravitySim(settings));
  world.lengthUnit = settings.grippers?.length ? 10 : 100.0;
  world.timestep = SUBSTEP_DT;
  world.numSolverIterations = settings.solver?.solverIterations ?? 16;
  world.numInternalPgsIterations = 3;
  world.maxCcdSubsteps = 2;

  let groundBody: RAPIER.RigidBody | null = null;
  let groundCollider: RAPIER.Collider | null = null;

  const syncGroundBody = () => {
    if (!world) return;
    if (settings.groundEnabled) {
      if (!groundBody) {
        groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
        const desc = RAPIER.ColliderDesc.cuboid(2500, 12, 2500)
          .setTranslation(0, -12, 0)
          .setFriction(settings.groundFriction)
          .setRestitution(0.05);
        groundCollider = world.createCollider(desc, groundBody);
      } else if (groundCollider) {
        groundCollider.setFriction(settings.groundFriction);
      }
    } else if (groundBody) {
      world.removeRigidBody(groundBody);
      groundBody = null;
      groundCollider = null;
    }
  };
  syncGroundBody();

  const worldAnchorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const clusterBodies = new Map<string, RAPIER.RigidBody>();
  const bodyColliders = new Map<number, RAPIER.Collider[]>();
  const nodeToBody = new Map<string, RAPIER.RigidBody>();
  const nodeOrder: string[] = [];
  const runtimeMembers: RuntimeMember[] = [];
  const memberByNodeId = new Map<string, RuntimeMember>();
  const runtimeActuators = new Map<string, RuntimeActuator>();
  const runtimeTransmissions: RuntimeTransmission[] = [];
  const guides = new Map<number, RuntimeGuide>();
  const runtimeBearingsByBody = new Map<number, RuntimeBearingJoint[]>();
  const draggedBodyHandles = new Set<number>();
  let contactHooks: RAPIER.PhysicsHooks | undefined;
  let eventQueue: RAPIER.EventQueue | undefined;
  let grippers: MagneticGrippers | undefined;

  const colliderStats = { trimesh: 0, convex: 0, vhacd: 0 };

  function dispose() {
    eventQueue?.free();
    eventQueue = undefined;
    contactHooks = undefined;
    grippers = undefined;
    groundCollider = null;
    groundBody = null;
    if (world) {
      try {
        world.free();
      } catch {
        // ignore double free
      }
      world = null;
    }
  }

  try {
    for (const cluster of clusters) {
      const cOriginSim: Vec3 = {
        x: cluster.originWorldMm[0] * MM_TO_SIM,
        y: cluster.originWorldMm[1] * MM_TO_SIM,
        z: cluster.originWorldMm[2] * MM_TO_SIM,
      };
      const cQuat: Quat = {
        x: cluster.rotWorldQuat[0],
        y: cluster.rotWorldQuat[1],
        z: cluster.rotWorldQuat[2],
        w: cluster.rotWorldQuat[3],
      };

      const rbDesc = cluster.grounded
        ? RAPIER.RigidBodyDesc.fixed().setTranslation(cOriginSim.x, cOriginSim.y, cOriginSim.z)
        : RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(cOriginSim.x, cOriginSim.y, cOriginSim.z)
            .setCcdEnabled(true)
            .setLinearDamping(0.14)
            .setAngularDamping(0.18);
      const body = world.createRigidBody(rbDesc);
      if (!cluster.grounded) body.setAdditionalSolverIterations(8);
      clusterBodies.set(cluster.clusterId, body);
      const attachedCols: RAPIER.Collider[] = [];
      bodyColliders.set(body.handle, attachedCols);

      for (const member of cluster.members) {
        const nodeIndex = nodeOrder.length;
        nodeOrder.push(member.nodeId);
        nodeToBody.set(member.nodeId, body);

        const worldOffMm = quatRotateVec(cQuat, {
          x: member.localOffsetMm[0],
          y: member.localOffsetMm[1],
          z: member.localOffsetMm[2],
        });
        const worldOffSim: Vec3 = {
          x: worldOffMm.x * MM_TO_SIM,
          y: worldOffMm.y * MM_TO_SIM,
          z: worldOffMm.z * MM_TO_SIM,
        };
        const worldInitQuat = quatMultiply(cQuat, {
          x: member.localQuat[0],
          y: member.localQuat[1],
          z: member.localQuat[2],
          w: member.localQuat[3],
        });

        const lbMin = member.geom.localBoxMm.min;
        const lbMax = member.geom.localBoxMm.max;
        const localBboxCenterSim: Vec3 = Number.isFinite(lbMin.x)
          ? {
              x: (lbMin.x + lbMax.x) * 0.5 * MM_TO_SIM,
              y: (lbMin.y + lbMax.y) * 0.5 * MM_TO_SIM,
              z: (lbMin.z + lbMax.z) * 0.5 * MM_TO_SIM,
            }
          : { x: 0, y: 0, z: 0 };

        const rtMember: RuntimeMember = {
          nodeId: member.nodeId,
          placementId: member.placementId,
          role: member.role,
          nodeIndex,
          body,
          worldInitOffsetSim: worldOffSim,
          worldInitQuat,
          localBboxCenterSim,
          halfSizeMm: { x: (lbMax.x - lbMin.x) / 2, y: (lbMax.y - lbMin.y) / 2, z: (lbMax.z - lbMin.z) / 2 },
        };
        runtimeMembers.push(rtMember);
        memberByNodeId.set(member.nodeId, rtMember);

        if (member.geom.verticesMm.length < 9 || member.geom.indices.length < 3) continue;
        const scaledVerts = scaleVerticesToSim(member.geom.verticesMm);

        let colDesc: RAPIER.ColliderDesc | null = null;
        let explicitMassAssigned = false;
        if (cluster.grounded) {
          colDesc = RAPIER.ColliderDesc.trimesh(
            scaledVerts,
            member.geom.indices,
            RAPIER.TriMeshFlags.ORIENTED | RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES
          );
          colliderStats.trimesh++;
        } else if (member.useConcaveDecomp) {
          if (settings.concaveMode === 'vhacd') {
            const cachedShape = vhacdCache.get(member.geom.meshHash);
            if (cachedShape) {
              colDesc = new RAPIER.ColliderDesc(cachedShape);
              colliderStats.vhacd++;
            } else {
              colDesc = RAPIER.ColliderDesc.convexDecomposition(scaledVerts, member.geom.indices, {
                resolution: 26,
                concavity: 0.02,
                maxConvexHulls: 18,
                convexHullApproximation: true,
              });
              if (colDesc) {
                vhacdCache.set(member.geom.meshHash, colDesc.shape);
                colliderStats.vhacd++;
              }
            }
          } else {
            colDesc = RAPIER.ColliderDesc.trimesh(
              scaledVerts,
              member.geom.indices,
              RAPIER.TriMeshFlags.ORIENTED | RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES
            );
            const partMat = settings.partMaterials?.[member.placementId];
            const densityKgCm3 = (partMat?.densityGcm3 ?? 1.25) * 0.001;
            const volCm3 = Math.max(0.15, member.geom.volumeMm3 * 0.001);
            const massKg = Math.max(0.0015, volCm3 * densityKgCm3);
            const sx = Math.max(0.2, (lbMax.x - lbMin.x) * MM_TO_SIM);
            const sy = Math.max(0.2, (lbMax.y - lbMin.y) * MM_TO_SIM);
            const sz = Math.max(0.2, (lbMax.z - lbMin.z) * MM_TO_SIM);
            const ix = (massKg / 12) * (sy * sy + sz * sz);
            const iy = (massKg / 12) * (sx * sx + sz * sz);
            const iz = (massKg / 12) * (sx * sx + sy * sy);
            colDesc.setMassProperties(massKg, localBboxCenterSim, { x: ix, y: iy, z: iz }, { x: 0, y: 0, z: 0, w: 1 });
            explicitMassAssigned = true;
            colliderStats.trimesh++;
          }
        }

        if (!colDesc) {
          colDesc = RAPIER.ColliderDesc.convexHull(scaledVerts);
          if (colDesc) colliderStats.convex++;
        }
        if (!colDesc) {
          colDesc = buildFallbackBoxCollider(scaledVerts);
          colliderStats.convex++;
        }

        const partMat = settings.partMaterials?.[member.placementId];
        const isWheelOrRotor = member.role === 'rotor' || /wheel|轮|tire/i.test(member.label);
        colDesc
          .setTranslation(worldOffSim.x, worldOffSim.y, worldOffSim.z)
          .setRotation(worldInitQuat)
          .setFriction(partMat?.friction ?? (isWheelOrRotor ? 1.05 : 0.45))
          .setRestitution(partMat?.restitution ?? 0.05);
        if (!explicitMassAssigned) {
          colDesc.setDensity(partMat ? partMat.densityGcm3 * 0.001 : PLA_DENSITY_KG_CM3);
        }

        attachedCols.push(world.createCollider(colDesc, body));
      }
    }

    const disabledContactPairs = new Set<string>();
    const bodyPairKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

    for (const j of joints) {
      const bodyA = j.nodeA === '__ground__' ? worldAnchorBody : nodeToBody.get(j.nodeA);
      const bodyB = nodeToBody.get(j.nodeB);
      if (!bodyA || !bodyB || bodyA.handle === bodyB.handle) continue;

      const tA = bodyA.translation();
      const tB = bodyB.translation();
      const anchorSim: Vec3 = {
        x: j.anchorWorldMm[0] * MM_TO_SIM,
        y: j.anchorWorldMm[1] * MM_TO_SIM,
        z: j.anchorWorldMm[2] * MM_TO_SIM,
      };
      const localAnchorA: Vec3 = { x: anchorSim.x - tA.x, y: anchorSim.y - tA.y, z: anchorSim.z - tA.z };
      const localAnchorB: Vec3 = { x: anchorSim.x - tB.x, y: anchorSim.y - tB.y, z: anchorSim.z - tB.z };
      const axis: Vec3 = { x: j.axisWorld[0], y: j.axisWorld[1], z: j.axisWorld[2] };

      const jd =
        j.kind === 'actuator_revolute' || j.kind === 'hinge'
          ? RAPIER.JointData.revolute(localAnchorA, localAnchorB, axis)
          : j.kind === 'slider'
            ? RAPIER.JointData.prismatic(localAnchorA, localAnchorB, axis)
            : RAPIER.JointData.spherical(localAnchorA, localAnchorB);

      const impJoint = world.createImpulseJoint(jd, bodyA, bodyB, true);
      impJoint.setContactsEnabled(false);
      disabledContactPairs.add(bodyPairKey(bodyA.handle, bodyB.handle));

      if (j.kind !== 'ball' && bodyB.isDynamic() && !guides.has(bodyB.handle)) {
        guides.set(bodyB.handle, {
          kind: j.kind === 'slider' ? 'slider' : 'hinge',
          joint: impJoint as RAPIER.UnitImpulseJoint,
          parent: bodyA,
          child: bodyB,
          axis,
        });
      }

      if (!bodyA.isDynamic() && bodyB.isDynamic()) {
        const list = runtimeBearingsByBody.get(bodyB.handle) ?? [];
        list.push({ joint: impJoint, fixedParent: bodyA, movingChild: bodyB });
        runtimeBearingsByBody.set(bodyB.handle, list);
      } else if (!bodyB.isDynamic() && bodyA.isDynamic()) {
        const list = runtimeBearingsByBody.get(bodyA.handle) ?? [];
        list.push({ joint: impJoint, fixedParent: bodyB, movingChild: bodyA });
        runtimeBearingsByBody.set(bodyA.handle, list);
      }

      if (j.limitsEnabled && (j.kind === 'actuator_revolute' || j.kind === 'hinge' || j.kind === 'slider')) {
        const unitJ = impJoint as RAPIER.UnitImpulseJoint;
        const minVal = j.kind === 'slider' ? j.limitMin * MM_TO_SIM : j.limitMin;
        const maxVal = j.kind === 'slider' ? j.limitMax * MM_TO_SIM : j.limitMax;
        unitJ.setLimits(minVal, maxVal);
      }

      if (j.kind === 'actuator_revolute' && j.actuatorId && j.actuatorConfig) {
        const unitJ = impJoint as RAPIER.UnitImpulseJoint;
        unitJ.configureMotorModel(RAPIER.MotorModel.ForceBased);
        const cfg = j.actuatorConfig;
        runtimeActuators.set(j.actuatorId, {
          actuatorId: j.actuatorId,
          config: cfg,
          joint: unitJ,
          bodyA,
          bodyB,
          localAxis: axis,
          slewedAngleRad: 0,
          unwrappedAngleRad: 0,
          lastWrappedAngleRad: 0,
          stallTimerSec: 0,
          stalled: false,
          lastTargetDeg: cfg.kind === 'servo' ? cfg.targetDeg : 0,
          lastTargetRpm: cfg.kind === 'motor' ? cfg.targetRpm : 0,
          lastActualRpm: 0,
        });
      }
    }

    const branches = new Map<number, number>();
    for (const { parent } of guides.values()) {
      if (!parent.isDynamic()) continue;
      const count = (branches.get(parent.handle) ?? 0) + 1;
      branches.set(parent.handle, count);
      if (count >= 3) world.numInternalPgsIterations = 12;
    }

    const excludeContacts = (bodyA: RAPIER.RigidBody, bodyB: RAPIER.RigidBody) => {
      const key = bodyPairKey(bodyA.handle, bodyB.handle);
      if (bodyA.handle === bodyB.handle || disabledContactPairs.has(key)) return;
      if (!contactHooks) {
        eventQueue = new RAPIER.EventQueue(true);
        contactHooks = {
          filterContactPair: (_c1, _c2, a, b) =>
            disabledContactPairs.has(bodyPairKey(a, b)) ? null : RAPIER.SolverFlags.COMPUTE_IMPULSE,
          filterIntersectionPair: () => true,
        };
      }
      for (const col of bodyColliders.get(bodyA.handle) ?? []) {
        col.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
      }
      disabledContactPairs.add(key);
    };

    for (const cluster of clusters) {
      for (const otherId of cluster.excludeContactsWith ?? []) {
        const bodyA = clusterBodies.get(cluster.clusterId);
        const bodyB = clusterBodies.get(otherId);
        if (bodyA && bodyB) excludeContacts(bodyA, bodyB);
      }
    }

    for (const tr of transmissions) {
      const bodyA = clusterBodies.get(tr.clusterA);
      const bodyB = clusterBodies.get(tr.clusterB);
      if (!bodyA || !bodyB || bodyA.handle === bodyB.handle) continue;
      if (tr.disablePairCollision) excludeContacts(bodyA, bodyB);

      const posB = bodyB.translation();
      const guideB = tr.drive?.mode === 'servo' ? guides.get(bodyB.handle) : undefined;
      if (tr.drive?.mode === 'servo') {
        const linear = tr.kind === 'lead_screw' || tr.kind === 'rack_pinion';
        if (!guideB || guideB.kind !== (linear ? 'slider' : 'hinge')) {
          throw new Error(`「${tr.label}」的输出件需要作为${linear ? '直线滑轨' : '旋转铰链'}的从动端。`);
        }
        guideB.joint.configureMotorModel(RAPIER.MotorModel.AccelerationBased);
        if (guideB.kind === 'slider') {
          const source = runtimeActuators.get(memberByNodeId.get(tr.nodeA)?.placementId ?? '')?.config;
          const torque =
            source?.kind === 'motor'
              ? source.stallTorqueNm * NM_TO_SIM_TORQUE
              : source?.kind === 'servo'
                ? source.stallTorqueKgCm * KGCM_TO_SIM_TORQUE
                : Infinity;
          const maxThrust = torque / Math.abs(tr.ratio * MM_TO_SIM);
          guideB.joint.setMotorMaxForce(Math.min(maxThrust, bodyB.mass() * 10 * -GRAVITY_CM_S2));
        }
      }
      runtimeTransmissions.push({
        def: tr,
        bodyA,
        bodyB,
        memberA: memberByNodeId.get(tr.nodeA),
        memberB: memberByNodeId.get(tr.nodeB),
        localAxisA: { x: tr.axisAWorld[0], y: tr.axisAWorld[1], z: tr.axisAWorld[2] },
        localAxisB: { x: tr.axisBWorld[0], y: tr.axisBWorld[1], z: tr.axisBWorld[2] },
        unwrappedA: 0,
        lastWrappedA: 0,
        lastWrappedB: 0,
        phaseErrorRad: 0,
        engaged: true,
        guideA: guideB ? guides.get(bodyA.handle) : undefined,
        guideB,
        initAnchorBSim: { x: posB.x, y: posB.y, z: posB.z },
      });
    }

    const jointNeighbors = new Map<number, Set<number>>();
    for (const j of joints) {
      const bA = j.nodeA === '__ground__' ? worldAnchorBody : nodeToBody.get(j.nodeA);
      const bB = nodeToBody.get(j.nodeB);
      if (!bA || !bB || bA.handle === bB.handle) continue;
      if (!jointNeighbors.has(bA.handle)) jointNeighbors.set(bA.handle, new Set());
      if (!jointNeighbors.has(bB.handle)) jointNeighbors.set(bB.handle, new Set());
      jointNeighbors.get(bA.handle)!.add(bB.handle);
      jointNeighbors.get(bB.handle)!.add(bA.handle);
    }
    const sharesJointNeighbor = (h1: number, h2: number): boolean => {
      const n1 = jointNeighbors.get(h1);
      const n2 = jointNeighbors.get(h2);
      if (!n1 || !n2) return false;
      for (const mid of n1) if (n2.has(mid)) return true;
      return false;
    };

    world.propagateModifiedBodyPositionsToColliders();
    const dynamicBodies = [...clusterBodies.values()].filter((b) => b.isDynamic());
    for (let i = 0; i < dynamicBodies.length; i++) {
      for (let k = i + 1; k < dynamicBodies.length; k++) {
        const b1 = dynamicBodies[i];
        const b2 = dynamicBodies[k];
        if (disabledContactPairs.has(bodyPairKey(b1.handle, b2.handle))) continue;
        if (!sharesJointNeighbor(b1.handle, b2.handle)) continue;
        const cols1 = bodyColliders.get(b1.handle) ?? [];
        const cols2 = bodyColliders.get(b2.handle) ?? [];
        let deeplyOverlapping = false;
        for (let c1 = 0; c1 < cols1.length && !deeplyOverlapping; c1++) {
          for (let c2 = 0; c2 < cols2.length && !deeplyOverlapping; c2++) {
            const ct = cols1[c1].contactCollider(cols2[c2], 0.0);
            if (ct && ct.distance < -0.25) deeplyOverlapping = true;
          }
        }
        if (deeplyOverlapping) excludeContacts(b1, b2);
      }
    }

    if (settings.grippers?.length) {
      grippers = new MagneticGrippers(world, settings.grippers, (id) => {
        const m = memberByNodeId.get(id);
        if (!m) return;
        const q = quatMultiply(m.body.rotation(), m.worldInitQuat);
        const h = m.halfSizeMm;
        const x = quatRotateVec(q, { x: h.x, y: 0, z: 0 });
        const y = quatRotateVec(q, { x: 0, y: h.y, z: 0 });
        const z = quatRotateVec(q, { x: 0, y: 0, z: h.z });
        const half = (axis: keyof Vec3) => Math.abs(x[axis]) + Math.abs(y[axis]) + Math.abs(z[axis]);
        return { body: m.body, center: memberWorldCenterMm(m), hx: half('x'), hy: half('y'), hz: half('z') };
      });
    }

    const updateActuatorsForSubstep = (simTimeSec: number, timeline: SimTimelineDef | undefined, dt: number) => {
      const tlActive = Boolean(timeline?.enabled && timeline.tracks.length > 0);
      const tlTime =
        tlActive && timeline
          ? timeline.loop && timeline.durationSec > 0
            ? simTimeSec % timeline.durationSec
            : Math.min(simTimeSec, timeline.durationSec)
          : 0;

      for (const act of runtimeActuators.values()) {
        const qA = act.bodyA.rotation();
        const qB = act.bodyB.rotation();
        const qRel = quatMultiply(quatConjugate(qA), qB);
        const wrappedRad = signedTwistAngleRad(qRel, act.localAxis);

        let delta = wrappedRad - act.lastWrappedAngleRad;
        if (delta > Math.PI) delta -= 2 * Math.PI;
        else if (delta < -Math.PI) delta += 2 * Math.PI;
        act.unwrappedAngleRad += delta;
        act.lastWrappedAngleRad = wrappedRad;

        const worldAxisA = quatRotateVec(qA, act.localAxis);
        const wA = act.bodyA.angvel();
        const wB = act.bodyB.angvel();
        const relOmega =
          (wB.x - wA.x) * worldAxisA.x +
          (wB.y - wA.y) * worldAxisA.y +
          (wB.z - wA.z) * worldAxisA.z;
        const actualRpm = (relOmega * 60) / (2 * Math.PI);
        act.lastActualRpm = actualRpm;

        let tlValue: number | null = null;
        if (tlActive && timeline) {
          const track = timeline.tracks.find((tr) => tr.actuatorId === act.actuatorId);
          if (track) tlValue = evaluateTimelineTrack(track, tlTime);
        }

        if (act.config.kind === 'motor') {
          const cfg = act.config;
          const sign = cfg.reversed ? -1 : 1;
          const maxTorqueSim = Math.max(20, cfg.stallTorqueNm * NM_TO_SIM_TORQUE);

          if (!cfg.enabled) {
            act.lastTargetRpm = 0;
            act.stalled = false;
            act.stallTimerSec = 0;
            if (cfg.idleBehavior === 'coast') {
              act.joint.setMotorMaxForce(0);
              act.joint.configureMotorVelocity(0, 0);
            } else {
              act.joint.setMotorMaxForce(maxTorqueSim);
              act.joint.configureMotorVelocity(0, maxTorqueSim * 2.5);
            }
            continue;
          }

          if (cfg.controlMode === 'step_angle') {
            const period = Math.max(0.1, cfg.stepPeriodSec);
            const stepCount = Math.floor(simTimeSec / period);
            const targetDeg = sign * stepCount * cfg.stepDeg;
            const targetRad = (targetDeg * Math.PI) / 180;
            act.lastTargetDeg = targetDeg;
            act.lastTargetRpm = (cfg.stepDeg / period / 360) * 60 * sign;
            act.joint.setMotorMaxForce(maxTorqueSim);
            const remaining = targetRad - act.unwrappedAngleRad;
            const advance = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, remaining));
            act.joint.configureMotorPosition(wrapAngle(wrappedRad + advance), maxTorqueSim * 36, maxTorqueSim * 2.2);
            const posErrDeg = Math.abs(remaining * (180 / Math.PI));
            if (posErrDeg > 0.001) act.bodyB.wakeUp();
            if (posErrDeg > 12 && Math.abs(actualRpm) < 2) act.stallTimerSec += dt;
            else act.stallTimerSec = Math.max(0, act.stallTimerSec - dt * 2);
            act.stalled = act.stallTimerSec > 0.22;
            continue;
          }

          let cmdRpm = tlValue !== null ? tlValue : cfg.targetRpm;
          if (tlValue === null && cfg.controlMode === 'sine') {
            cmdRpm = cfg.targetRpm * Math.sin(2 * Math.PI * cfg.sineFreqHz * simTimeSec);
          }
          cmdRpm *= sign;
          act.lastTargetRpm = cmdRpm;

          if (Math.abs(cmdRpm) < 0.05 && cfg.idleBehavior === 'coast') {
            act.joint.setMotorMaxForce(0);
            act.joint.configureMotorVelocity(0, 0);
            act.stallTimerSec = 0;
            act.stalled = false;
          } else {
            const targetOmega = (cmdRpm * 2 * Math.PI) / 60;
            act.joint.setMotorMaxForce(maxTorqueSim);
            act.joint.configureMotorVelocity(targetOmega, maxTorqueSim * 2.8);
            act.bodyA.wakeUp();
            act.bodyB.wakeUp();

            if (Math.abs(cmdRpm) > 8 && Math.abs(actualRpm) < Math.abs(cmdRpm) * 0.16) {
              act.stallTimerSec += dt;
            } else {
              act.stallTimerSec = Math.max(0, act.stallTimerSec - dt * 2.5);
            }
            act.stalled = act.stallTimerSec > 0.22;
          }
        } else {
          const cfg: SimServoConfig = act.config;
          const sign = cfg.reversed ? -1 : 1;
          const maxTorqueSim = Math.max(20, cfg.stallTorqueKgCm * KGCM_TO_SIM_TORQUE);

          if (!cfg.enabled) {
            act.joint.setMotorMaxForce(0);
            act.joint.configureMotorVelocity(0, 0);
            act.stalled = false;
            act.stallTimerSec = 0;
            continue;
          }

          if (cfg.servoMode === 'continuous_360') {
            const rawVal = tlValue !== null ? tlValue : cfg.targetDeg;
            const cmdRpm = ((rawVal - 90) / 90) * 85 * sign;
            const targetOmega = (cmdRpm * 2 * Math.PI) / 60;
            act.lastTargetRpm = cmdRpm;
            act.lastTargetDeg = rawVal;
            act.joint.setMotorMaxForce(maxTorqueSim);
            act.joint.configureMotorVelocity(targetOmega, maxTorqueSim * 2.8);
            act.bodyA.wakeUp();
            act.bodyB.wakeUp();

            if (Math.abs(cmdRpm) > 6 && Math.abs(actualRpm) < Math.abs(cmdRpm) * 0.16) {
              act.stallTimerSec += dt;
            } else {
              act.stallTimerSec = Math.max(0, act.stallTimerSec - dt * 2.5);
            }
            act.stalled = act.stallTimerSec > 0.22;
          } else {
            const midDeg = 0.5 * (cfg.minDeg + cfg.maxDeg);
            const halfSpan = 0.5 * (cfg.maxDeg - cfg.minDeg);
            let desiredDeg = tlValue !== null ? tlValue : cfg.targetDeg;
            if (tlValue === null && cfg.waveType === 'sweep') {
              const phaseRad = (cfg.phaseDeg * Math.PI) / 180;
              desiredDeg = midDeg + halfSpan * Math.sin(2 * Math.PI * cfg.freqHz * simTimeSec + phaseRad);
            }
            desiredDeg = Math.max(cfg.minDeg, Math.min(cfg.maxDeg, desiredDeg));
            act.lastTargetDeg = desiredDeg;

            const desiredRelRad = (((desiredDeg - 90) * Math.PI) / 180) * sign;
            const maxStepRad = ((Math.max(15, cfg.slewRateDegS) * Math.PI) / 180) * dt;
            const diff = desiredRelRad - act.slewedAngleRad;
            act.slewedAngleRad =
              Math.abs(diff) <= maxStepRad ? desiredRelRad : act.slewedAngleRad + Math.sign(diff) * maxStepRad;

            act.joint.setMotorMaxForce(maxTorqueSim);
            act.joint.configureMotorPosition(act.slewedAngleRad, maxTorqueSim * 38, maxTorqueSim * 2.4);
            act.bodyA.wakeUp();
            act.bodyB.wakeUp();

            const trackErrDeg = Math.abs((desiredRelRad - act.unwrappedAngleRad) * (180 / Math.PI));
            if (trackErrDeg > 9 && Math.abs(actualRpm) < 1.8) act.stallTimerSec += dt;
            else act.stallTimerSec = Math.max(0, act.stallTimerSec - dt * 2.5);
            act.stalled = act.stallTimerSec > 0.24;
          }
        }
      }
    };

    const solveTransmissionCouplings = (updatePhase = true) => {
      if (runtimeTransmissions.length === 0) return;
      const erp = 18.0;
      const activeList: RuntimeTransmission[] = [];

      for (const tr of runtimeTransmissions) {
        const { bodyA, bodyB, def } = tr;
        if (!bodyA.isValid() || !bodyB.isValid()) continue;
        if (draggedBodyHandles.has(bodyA.handle) || draggedBodyHandles.has(bodyB.handle)) continue;

        if (def.maxEngageDistMm && tr.memberA && tr.memberB) {
          const cA = memberWorldCenterMm(tr.memberA);
          const cB = memberWorldCenterMm(tr.memberB);
          const distMm = Math.hypot(cB.x - cA.x, cB.y - cA.y, cB.z - cA.z);
          if (distMm > def.maxEngageDistMm) {
            const pB = bodyB.translation();
            tr.initAnchorBSim = { x: pB.x, y: pB.y, z: pB.z };
            tr.unwrappedA = 0;
            tr.engaged = false;
            tr.phaseErrorRad = 0;
            continue;
          }
        }

        if (updatePhase) {
          const wrapA = relativeTwist(bodyA, tr.localAxisA, tr.guideA);
          const dA = tr.engaged ? wrapAngle(wrapA - tr.lastWrappedA) : 0;
          tr.unwrappedA += dA;
          tr.lastWrappedA = wrapA;
          if (tr.guideB) {
            followInput(tr, tr.guideB, dA);
          } else if (def.kind === 'gear' || def.kind === 'belt') {
            const wrapB = relativeTwist(bodyB, tr.localAxisB);
            if (tr.engaged) {
              const dB = wrapAngle(wrapB - tr.lastWrappedB);
              tr.phaseErrorRad = wrapAngle(tr.phaseErrorRad + dB - def.ratio * dA);
            }
            tr.lastWrappedB = wrapB;
          }
          tr.engaged = true;
        }
        if (!tr.guideB) activeList.push(tr);
      }

      if (activeList.length === 0) return;
      const pgsIters = activeList.length > 1 ? 8 : 2;
      for (let iter = 0; iter < pgsIters; iter++) {
        for (const tr of activeList) {
          const { bodyA, bodyB, def } = tr;
          const eA = quatRotateVec(bodyA.rotation(), tr.localAxisA);
          const eB = quatRotateVec(bodyB.rotation(), tr.localAxisB);
          const wA = bodyA.angvel();
          const omegaA = vecDot(wA, eA);
          const invA = bodyA.isDynamic() ? Math.max(1e-4, 1.0 / Math.max(0.015, bodyA.mass())) : 0;
          const invB = bodyB.isDynamic() ? Math.max(1e-4, 1.0 / Math.max(0.015, bodyB.mass())) : 0;
          if (invA === 0 && invB === 0) continue;

          if (def.kind === 'gear' || def.kind === 'belt') {
            const k = def.ratio;
            const wB = bodyB.angvel();
            const omegaB = vecDot(wB, eB);
            const cDot = omegaB - k * omegaA + erp * tr.phaseErrorRad;
            const denom = invB + k * k * invA;
            if (denom < 1e-9) continue;
            const lambda = Math.max(-420, Math.min(420, -cDot / denom));
            const dOmegaB = invB * lambda;
            const dOmegaA = -k * invA * lambda;
            if (invA > 0 && Math.abs(dOmegaA) > 1e-6) {
              bodyA.setAngvel({ x: wA.x + eA.x * dOmegaA, y: wA.y + eA.y * dOmegaA, z: wA.z + eA.z * dOmegaA }, true);
            }
            if (invB > 0 && Math.abs(dOmegaB) > 1e-6) {
              bodyB.setAngvel({ x: wB.x + eB.x * dOmegaB, y: wB.y + eB.y * dOmegaB, z: wB.z + eB.z * dOmegaB }, true);
            }
          } else {
            const kSim = def.ratio * MM_TO_SIM;
            const vB = bodyB.linvel();
            const velB = vecDot(vB, eB);
            const posB = bodyB.translation();
            const dispB =
              (posB.x - tr.initAnchorBSim.x) * eB.x +
              (posB.y - tr.initAnchorBSim.y) * eB.y +
              (posB.z - tr.initAnchorBSim.z) * eB.z;
            const posDrift = dispB - kSim * tr.unwrappedA;
            const cDot = velB - kSim * omegaA + erp * posDrift;
            const denom = invB + kSim * kSim * invA;
            if (denom < 1e-9) continue;
            const lambda = Math.max(-420, Math.min(420, -cDot / denom));
            const dVelB = invB * lambda;
            const dOmegaA = -kSim * invA * lambda;
            if (invA > 0 && Math.abs(dOmegaA) > 1e-6) {
              bodyA.setAngvel({ x: wA.x + eA.x * dOmegaA, y: wA.y + eA.y * dOmegaA, z: wA.z + eA.z * dOmegaA }, true);
            }
            if (invB > 0 && Math.abs(dVelB) > 1e-6) {
              bodyB.setLinvel({ x: vB.x + eB.x * dVelB, y: vB.y + eB.y * dVelB, z: vB.z + eB.z * dVelB }, true);
            }
          }
        }
      }
    };

    interface RuntimeSpring {
      def: SimSpringDef;
      bodyA: RAPIER.RigidBody | null; // null = world ground
      bodyB: RAPIER.RigidBody;
      localASim: Vec3; // in bodyA frame (or world Sim coords when bodyA is null)
      localBSim: Vec3; // in bodyB frame
      restLengthMm: number;
      lastAThreeMm: [number, number, number];
      lastBThreeMm: [number, number, number];
      lastForceN: number;
    }

    let runtimeSprings: RuntimeSpring[] = [];
    let lastActiveForces: SimActiveForceTelemetry[] = [];

    const findMember = (partId: string, role?: 'body' | 'stator' | 'rotor') => {
      if (role && role !== 'body') {
        const sub = memberByNodeId.get(`${partId}::${role}`);
        if (sub) return sub;
      }
      return (
        memberByNodeId.get(partId) ??
        memberByNodeId.get(`${partId}::rotor`) ??
        memberByNodeId.get(`${partId}::stator`)
      );
    };

    const rebuildRuntimeSprings = (springDefs: SimSpringDef[] | undefined) => {
      runtimeSprings = [];
      if (!springDefs?.length) return;
      for (const sp of springDefs) {
        const mB = findMember(sp.partB, sp.roleB);
        if (!mB) continue;
        const mA = sp.partA === '__ground__' ? undefined : findMember(sp.partA, sp.roleA);
        if (sp.partA !== '__ground__' && !mA) continue;
        if (mA && mA.body.handle === mB.body.handle) continue;

        const wAThreeMm: Vec3 = sp.anchorAMm
          ? { x: sp.anchorAMm[0], y: sp.anchorAMm[2], z: sp.anchorAMm[1] }
          : mA
            ? memberWorldCenterMm(mA)
            : { x: 0, y: 0, z: 0 };
        const wBThreeMm: Vec3 = sp.anchorBMm
          ? { x: sp.anchorBMm[0], y: sp.anchorBMm[2], z: sp.anchorBMm[1] }
          : memberWorldCenterMm(mB);

        const pASim: Vec3 = {
          x: wAThreeMm.x * MM_TO_SIM,
          y: wAThreeMm.y * MM_TO_SIM,
          z: wAThreeMm.z * MM_TO_SIM,
        };
        const pBSim: Vec3 = {
          x: wBThreeMm.x * MM_TO_SIM,
          y: wBThreeMm.y * MM_TO_SIM,
          z: wBThreeMm.z * MM_TO_SIM,
        };

        const localASim = mA
          ? quatRotateVec(quatConjugate(mA.body.rotation()), {
              x: pASim.x - mA.body.translation().x,
              y: pASim.y - mA.body.translation().y,
              z: pASim.z - mA.body.translation().z,
            })
          : pASim;

        const localBSim = quatRotateVec(quatConjugate(mB.body.rotation()), {
          x: pBSim.x - mB.body.translation().x,
          y: pBSim.y - mB.body.translation().y,
          z: pBSim.z - mB.body.translation().z,
        });

        const initDistMm = Math.hypot(
          wBThreeMm.x - wAThreeMm.x,
          wBThreeMm.y - wAThreeMm.y,
          wBThreeMm.z - wAThreeMm.z
        );
        runtimeSprings.push({
          def: sp,
          bodyA: mA ? mA.body : null,
          bodyB: mB.body,
          localASim,
          localBSim,
          restLengthMm: sp.restLengthMm ?? Math.max(0.5, initDistMm),
          lastAThreeMm: [wAThreeMm.x, wAThreeMm.y, wAThreeMm.z],
          lastBThreeMm: [wBThreeMm.x, wBThreeMm.y, wBThreeMm.z],
          lastForceN: 0,
        });
      }
    };
    rebuildRuntimeSprings(settings.springs);

    const applyExternalLoadsAndSprings = (simTimeSec: number, dt: number) => {
      const nextForces: SimActiveForceTelemetry[] = [];
      for (const f of settings.forces ?? []) {
        if (!f.enabled) continue;
        const factor = evaluateExternalForceFactor(f, simTimeSec);
        if (Math.abs(factor) < 1e-9) continue;
        const m = findMember(f.partId, f.role);
        if (!m || !m.body.isValid()) continue;

        const bt = m.body.translation();
        const br = m.body.rotation();
        const qPart = quatMultiply(br, m.worldInitQuat);
        const partOriginSim = {
          x: bt.x + quatRotateVec(br, m.worldInitOffsetSim).x,
          y: bt.y + quatRotateVec(br, m.worldInitOffsetSim).y,
          z: bt.z + quatRotateVec(br, m.worldInitOffsetSim).z,
        };

        let appSim: Vec3;
        if (f.localPointMm) {
          const off = quatRotateVec(qPart, {
            x: f.localPointMm[0] * MM_TO_SIM,
            y: f.localPointMm[2] * MM_TO_SIM,
            z: f.localPointMm[1] * MM_TO_SIM,
          });
          appSim = { x: partOriginSim.x + off.x, y: partOriginSim.y + off.y, z: partOriginSim.z + off.z };
        } else {
          const cMm = memberWorldCenterMm(m);
          appSim = { x: cMm.x * MM_TO_SIM, y: cMm.y * MM_TO_SIM, z: cMm.z * MM_TO_SIM };
        }

        const fBase: Vec3 = {
          x: f.force[0] * factor,
          y: f.force[2] * factor,
          z: f.force[1] * factor,
        };
        const fThree = f.space === 'local' ? quatRotateVec(qPart, fBase) : fBase;

        const tCad = f.torque ?? [0, 0, 0];
        // Pseudovector reflection under Y<->Z swap reverses sign: (-Tx, -Tz, -Ty)
        const tBase: Vec3 = {
          x: -tCad[0] * factor,
          y: -tCad[2] * factor,
          z: -tCad[1] * factor,
        };
        const tThree = f.space === 'local' ? quatRotateVec(qPart, tBase) : tBase;

        if (m.body.isDynamic() && !draggedBodyHandles.has(m.body.handle)) {
          if (Math.abs(fThree.x) + Math.abs(fThree.y) + Math.abs(fThree.z) > 1e-9) {
            m.body.applyImpulseAtPoint(
              {
                x: fThree.x * N_TO_SIM_FORCE * dt,
                y: fThree.y * N_TO_SIM_FORCE * dt,
                z: fThree.z * N_TO_SIM_FORCE * dt,
              },
              appSim,
              true
            );
          }
          if (Math.abs(tThree.x) + Math.abs(tThree.y) + Math.abs(tThree.z) > 1e-9) {
            m.body.applyTorqueImpulse(
              {
                x: tThree.x * NM_TO_SIM_TORQUE * dt,
                y: tThree.y * NM_TO_SIM_TORQUE * dt,
                z: tThree.z * NM_TO_SIM_TORQUE * dt,
              },
              true
            );
          }
        }

        nextForces.push({
          id: f.id,
          anchorThreeMm: [appSim.x * SIM_TO_MM, appSim.y * SIM_TO_MM, appSim.z * SIM_TO_MM],
          forceThreeN: [fThree.x, fThree.y, fThree.z],
          torqueThreeNm: [tThree.x, tThree.y, tThree.z],
        });
      }
      lastActiveForces = nextForces;

      const velAtPoint = (body: RAPIER.RigidBody | null, ptSim: Vec3): Vec3 => {
        if (!body || !body.isDynamic()) return { x: 0, y: 0, z: 0 };
        const lv = body.linvel();
        const av = body.angvel();
        const com = body.translation();
        const r = { x: ptSim.x - com.x, y: ptSim.y - com.y, z: ptSim.z - com.z };
        const wCrossR = vecCross(av, r);
        return { x: lv.x + wCrossR.x, y: lv.y + wCrossR.y, z: lv.z + wCrossR.z };
      };

      for (const sp of runtimeSprings) {
        if (!sp.def.enabled || !sp.bodyB.isValid() || (sp.bodyA && !sp.bodyA.isValid())) {
          sp.lastForceN = 0;
          continue;
        }
        const pASim: Vec3 = sp.bodyA
          ? (() => {
              const t = sp.bodyA.translation();
              const off = quatRotateVec(sp.bodyA.rotation(), sp.localASim);
              return { x: t.x + off.x, y: t.y + off.y, z: t.z + off.z };
            })()
          : sp.localASim;
        const pBSim: Vec3 = (() => {
          const t = sp.bodyB.translation();
          const off = quatRotateVec(sp.bodyB.rotation(), sp.localBSim);
          return { x: t.x + off.x, y: t.y + off.y, z: t.z + off.z };
        })();

        sp.lastAThreeMm = [pASim.x * SIM_TO_MM, pASim.y * SIM_TO_MM, pASim.z * SIM_TO_MM];
        sp.lastBThreeMm = [pBSim.x * SIM_TO_MM, pBSim.y * SIM_TO_MM, pBSim.z * SIM_TO_MM];

        const dxMm = (pBSim.x - pASim.x) * SIM_TO_MM;
        const dyMm = (pBSim.y - pASim.y) * SIM_TO_MM;
        const dzMm = (pBSim.z - pASim.z) * SIM_TO_MM;
        const lenMm = Math.hypot(dxMm, dyMm, dzMm);
        if (lenMm < 1e-6) {
          sp.lastForceN = 0;
          continue;
        }
        const ux = dxMm / lenMm,
          uy = dyMm / lenMm,
          uz = dzMm / lenMm;

        const vA = velAtPoint(sp.bodyA, pASim);
        const vB = velAtPoint(sp.bodyB, pBSim);
        const relVelMS = ((vB.x - vA.x) * ux + (vB.y - vA.y) * uy + (vB.z - vA.z) * uz) * 0.01;

        const extensionMm = lenMm - sp.restLengthMm;
        let forceN =
          sp.def.stiffnessNmm * extensionMm +
          (sp.def.preloadN ?? 0) +
          (sp.def.dampingNsM ?? 0.5) * relVelMS;

        if (sp.def.mode === 'tension_only' && forceN < 0) forceN = 0;
        if (sp.def.mode === 'compression_only' && forceN > 0) forceN = 0;
        forceN = Math.max(-50000, Math.min(50000, forceN));
        sp.lastForceN = forceN;

        if (Math.abs(forceN) < 1e-9) continue;
        const impMag = forceN * N_TO_SIM_FORCE * dt;
        if (sp.bodyB.isDynamic() && !draggedBodyHandles.has(sp.bodyB.handle)) {
          sp.bodyB.applyImpulseAtPoint(
            { x: -ux * impMag, y: -uy * impMag, z: -uz * impMag },
            pBSim,
            true
          );
        }
        if (sp.bodyA && sp.bodyA.isDynamic() && !draggedBodyHandles.has(sp.bodyA.handle)) {
          sp.bodyA.applyImpulseAtPoint(
            { x: ux * impMag, y: uy * impMag, z: uz * impMag },
            pASim,
            true
          );
        }
      }
    };

    function step(timeBeforeSubstep: number, timeline: SimTimelineDef | undefined) {
      if (!world) return;
      const t = timeBeforeSubstep + SUBSTEP_DT;
      world.timestep = SUBSTEP_DT;
      updateActuatorsForSubstep(t, timeline, SUBSTEP_DT);
      applyExternalLoadsAndSprings(t, SUBSTEP_DT);
      solveTransmissionCouplings(true);
      grippers?.step(timeline, t, SUBSTEP_DT);
      world.step(eventQueue, contactHooks);
      if (runtimeTransmissions.length > 0) solveTransmissionCouplings(false);
    }

    function snapshot() {
      const poses = new Float32Array(nodeOrder.length * 7);
      if (world) {
        for (const m of runtimeMembers) {
          const bt = m.body.translation();
          const br = m.body.rotation();
          const rotOff = quatRotateVec(br, m.worldInitOffsetSim);
          const wq = quatMultiply(br, m.worldInitQuat);
          const base = m.nodeIndex * 7;
          poses[base] = (bt.x + rotOff.x) * SIM_TO_MM;
          poses[base + 1] = (bt.y + rotOff.y) * SIM_TO_MM;
          poses[base + 2] = (bt.z + rotOff.z) * SIM_TO_MM;
          poses[base + 3] = wq.x;
          poses[base + 4] = wq.y;
          poses[base + 5] = wq.z;
          poses[base + 6] = wq.w;
        }
      }
      const actuators: SimActuatorTelemetry[] = [];
      for (const act of runtimeActuators.values()) {
        const sign = act.config.reversed ? -1 : 1;
        const curDeg =
          act.config.kind === 'servo' && act.config.servoMode === 'position'
            ? 90 + ((act.unwrappedAngleRad * 180) / Math.PI) * sign
            : ((act.unwrappedAngleRad * 180) / Math.PI) * sign;
        actuators.push({
          actuatorId: act.actuatorId,
          kind: act.config.kind,
          currentAngleDeg: Number(curDeg.toFixed(1)),
          targetAngleDeg: Number(act.lastTargetDeg.toFixed(1)),
          currentRpm: Number((act.lastActualRpm * sign).toFixed(1)),
          targetRpm: Number((act.lastTargetRpm * sign).toFixed(1)),
          stalled: act.stalled,
        });
      }
      let kineticEnergyJ = 0;
      let maxSpeedMmS = 0;
      if (world) {
        for (const body of dynamicBodies) {
          if (!body.isValid()) continue;
          const lv = body.linvel();
          const speedMmS = Math.hypot(lv.x, lv.y, lv.z) * SIM_TO_MM;
          if (speedMmS > maxSpeedMmS) maxSpeedMmS = speedMmS;
          const ke =
            typeof (body as unknown as { kineticEnergy?: () => number }).kineticEnergy === 'function'
              ? (body as unknown as { kineticEnergy: () => number }).kineticEnergy() * 1e-4
              : 0.5 * body.mass() * (lv.x * lv.x + lv.y * lv.y + lv.z * lv.z) * 1e-4;
          if (Number.isFinite(ke)) kineticEnergyJ += ke;
        }
      }
      const springsTelemetry: SimSpringTelemetry[] = runtimeSprings
        .filter((s) => s.def.enabled)
        .map((s) => ({
          id: s.def.id,
          aThreeMm: s.lastAThreeMm,
          bThreeMm: s.lastBThreeMm,
          forceN: Number(s.lastForceN.toFixed(3)),
          lengthMm: Number(
            Math.hypot(
              s.lastBThreeMm[0] - s.lastAThreeMm[0],
              s.lastBThreeMm[1] - s.lastAThreeMm[1],
              s.lastBThreeMm[2] - s.lastAThreeMm[2]
            ).toFixed(2)
          ),
        }));
      const kinematics: SimKinematicsTelemetry = {
        kineticEnergyJ: Number(kineticEnergyJ.toFixed(5)),
        maxSpeedMmS: Number(maxSpeedMmS.toFixed(2)),
      };
      return {
        poses,
        actuators,
        ...(lastActiveForces.length ? { activeForces: lastActiveForces } : {}),
        ...(springsTelemetry.length ? { springs: springsTelemetry } : {}),
        kinematics,
        grips: grippers?.snapshot() ?? [],
      };
    }

    function setMotor(actuatorId: string, config: SimActuatorConfig) {
      const hit = runtimeActuators.get(actuatorId);
      if (hit) {
        hit.config = config;
        hit.bodyA.wakeUp();
        hit.bodyB.wakeUp();
      }
    }

    function environment(nextSettings: SimWorldSettings) {
      const prevSpringsJson = JSON.stringify(settings.springs);
      settings = { ...settings, ...nextSettings };
      if (!world) return;
      world.gravity = resolveGravitySim(settings);
      if (JSON.stringify(settings.springs) !== prevSpringsJson) {
        rebuildRuntimeSprings(settings.springs);
      }
      world.forEachRigidBody((b) => {
        if (b.isDynamic()) b.wakeUp();
      });
      syncGroundBody();
    }

    function setPartPose(
      placementId: string,
      worldPosMm: [number, number, number],
      worldQuatArr: [number, number, number, number],
      dragging: boolean
    ) {
      if (!world) return;
      const primary = memberByNodeId.get(placementId) ?? memberByNodeId.get(`${placementId}::stator`);
      if (!primary || !primary.body.isValid()) return;

      const targetPosSim: Vec3 = {
        x: worldPosMm[0] * MM_TO_SIM,
        y: worldPosMm[1] * MM_TO_SIM,
        z: worldPosMm[2] * MM_TO_SIM,
      };
      const targetQuat: Quat = {
        x: worldQuatArr[0],
        y: worldQuatArr[1],
        z: worldQuatArr[2],
        w: worldQuatArr[3],
      };

      const oldBodyPos = primary.body.translation();
      const oldBodyRot = primary.body.rotation();
      const newBodyRot = quatMultiply(targetQuat, quatConjugate(primary.worldInitQuat));
      const rotOffset = quatRotateVec(newBodyRot, primary.worldInitOffsetSim);
      const newBodyPos: Vec3 = {
        x: targetPosSim.x - rotOffset.x,
        y: targetPosSim.y - rotOffset.y,
        z: targetPosSim.z - rotOffset.z,
      };

      const applyToBody = (b: RAPIER.RigidBody, pos: Vec3, rot: Quat) => {
        b.setTranslation(pos, true);
        b.setRotation(rot, true);
        if (b.isDynamic()) {
          b.setLinvel({ x: 0, y: 0, z: 0 }, true);
          b.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }
        if (dragging) draggedBodyHandles.add(b.handle);
        else draggedBodyHandles.delete(b.handle);

        const bearings = runtimeBearingsByBody.get(b.handle);
        if (bearings) {
          for (const brg of bearings) {
            if (!brg.joint.isValid() || !brg.fixedParent.isValid()) continue;
            const pPos = brg.fixedParent.translation();
            const pRotInv = quatConjugate(brg.fixedParent.rotation());
            const worldAnchor2 = quatRotateVec(rot, brg.joint.anchor2());
            brg.joint.setAnchor1(
              quatRotateVec(pRotInv, {
                x: pos.x + worldAnchor2.x - pPos.x,
                y: pos.y + worldAnchor2.y - pPos.y,
                z: pos.z + worldAnchor2.z - pPos.z,
              })
            );
            brg.joint.setFrameX1(quatMultiply(pRotInv, quatMultiply(rot, brg.joint.frameX2())));
          }
        }
      };

      applyToBody(primary.body, newBodyPos, newBodyRot);

      const rotorMember = memberByNodeId.get(`${placementId}::rotor`);
      if (rotorMember && rotorMember.body.isValid() && rotorMember.body.handle !== primary.body.handle) {
        const deltaRot = quatMultiply(newBodyRot, quatConjugate(oldBodyRot));
        const oldRotorPos = rotorMember.body.translation();
        const relVec = quatRotateVec(deltaRot, {
          x: oldRotorPos.x - oldBodyPos.x,
          y: oldRotorPos.y - oldBodyPos.y,
          z: oldRotorPos.z - oldBodyPos.z,
        });
        applyToBody(
          rotorMember.body,
          { x: newBodyPos.x + relVec.x, y: newBodyPos.y + relVec.y, z: newBodyPos.z + relVec.z },
          quatMultiply(deltaRot, rotorMember.body.rotation())
        );
      }

      world.propagateModifiedBodyPositionsToColliders();
      world.forEachRigidBody((b) => {
        if (b.isDynamic()) b.wakeUp();
      });
    }

    return {
      engine: undefined as string | undefined,
      nodeOrder,
      colliderStats,
      step,
      snapshot,
      setMotor,
      environment,
      setPartPose,
      dispose,
    };
  } catch (err) {
    dispose();
    throw err;
  }
}
