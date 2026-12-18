/**
 * Mechanical motion simulation configuration persisted inside `CadProjectDesign.simCase`
 * (compatible with `.scadz` archives, `.cad.json`, and browser snapshots).
 *
 * Invalid or legacy fields are gracefully sanitized by `readSimCase()` so corrupted
 * optional metadata never blocks loading a project's 3D CAD geometry.
 */

import { readExtensionsObject } from './jsonExtensions';

export type SimMotorControlMode = 'constant' | 'sine' | 'step_angle';
export type SimMotorIdleBehavior = 'brake' | 'coast';

export type SimServoMode = 'position' | 'continuous_360';
export type SimServoWaveType = 'manual' | 'sweep';

export interface SimMotorConfig {
  kind: 'motor';
  enabled: boolean;
  /** Target no-load rotational speed in RPM (-600 .. +600). */
  targetRpm: number;
  /** Stall torque limit in N·m (0.01 .. 12.0). */
  stallTorqueNm: number;
  controlMode: SimMotorControlMode;
  idleBehavior: SimMotorIdleBehavior;
  /** Oscillation frequency (Hz) when `controlMode === 'sine'`. */
  sineFreqHz: number;
  /** Step index angle (deg) per pulse when `controlMode === 'step_angle'`. */
  stepDeg: number;
  /** Seconds per step pulse when `controlMode === 'step_angle'`. */
  stepPeriodSec: number;
  reversed: boolean;
}

export interface SimServoConfig {
  kind: 'servo';
  enabled: boolean;
  servoMode: SimServoMode;
  /** Lower physical stop angle in degrees (-180 .. 180). */
  minDeg: number;
  /** Upper physical stop angle in degrees (-180 .. 360). */
  maxDeg: number;
  /** Target closed-loop angle in degrees (or continuous RPM percentage when `continuous_360`). */
  targetDeg: number;
  /** Maximum angular speed for trapezoidal trajectory interpolation (deg/s, e.g. SG90 = 450). */
  slewRateDegS: number;
  /** Overload protection stall torque in kg·cm (e.g. SG90 = 1.8, MG996R = 11, DS3218 = 20). */
  stallTorqueKgCm: number;
  waveType: SimServoWaveType;
  /** Sweep frequency in Hz when `waveType === 'sweep'`. */
  freqHz: number;
  /** Phase offset in degrees (0..360) for multi-servo gait/coordinated motion! */
  phaseDeg: number;
  reversed: boolean;
}

export type SimActuatorConfig = SimMotorConfig | SimServoConfig;

export type SimJointKind = 'weld' | 'hinge' | 'slider' | 'ball';
export type SimBodySubRole = 'body' | 'stator' | 'rotor';

export interface SimJointDef {
  id: string;
  kind: SimJointKind;
  label?: string;
  /** First placement ID, or `'__ground__'` to pin directly to the world frame. */
  partA: string;
  roleA?: SimBodySubRole;
  /** Second placement ID. */
  partB: string;
  roleB?: SimBodySubRole;
  /** Anchor position in Three.js workplane world coordinates (mm) at initial CAD pose. */
  anchorWorld: [number, number, number];
  /** Unit axis vector in Three.js workplane world coordinates at initial CAD pose. */
  axisWorld: [number, number, number];
  limitsEnabled?: boolean;
  /** Viscous load in N·m·s/rad or N·s/m. */
  damping?: number;
  /** Planar chain hinge with two free in-plane translations. */
  axialFloatMm?: number;
  planar?: boolean;
  link?: boolean;
  /** Ordered tendon eyes in the assembled world, millimetres. */
  tendon?: Array<{part:string;point:[number,number,number]}>;
  stiffness?: number;
  springRef?: number;
  mount?: {
    a: [number,number,number]; b: [number,number,number]; pivot: [number,number,number];
    rotationA: [number,number,number]; rotationB: [number,number,number];
  };
  /** Lower limit (deg for hinge, mm for slider). */
  limitMin?: number;
  /** Upper limit (deg for hinge, mm for slider). */
  limitMax?: number;
}

export type SimTransmissionKind = 'gear' | 'belt' | 'rack_pinion' | 'lead_screw';

export interface SimTransmissionDef {
  id: string;
  kind: SimTransmissionKind;
  label?: string;
  partA: string;
  roleA?: SimBodySubRole;
  partB: string;
  roleB?: SimBodySubRole;
  /**
   * For `gear` / `belt`: angular velocity ratio `omega_B / omega_A`
   * (negative `-Z1/Z2` for external spur gears, positive `+D1/D2` for belt/chain).
   * For `rack_pinion` / `lead_screw`: linear mm travel of B per radian of A
   * (`pitchRadiusMm` for rack & pinion, `leadMm / (2 * Math.PI)` for lead screw).
   */
  ratio: number;
  /** Extra term in qB = ratio*qA + mix.ratio*qReference. */
  mix?: { part: string; ratio: number };
  /** A hanging cable can pull the load up but cannot push it down. */
  tensionOnly?: boolean;
  /** Rotation axis of A in Three.js world space. */
  axisAWorld: [number, number, number];
  /** Rotation axis (gear/belt) or translation axis (rack/lead_screw) of B in Three.js world space. */
  axisBWorld: [number, number, number];
  /** Disable direct faceted STL mesh collision between A and B so teeth never jam. */
  disablePairCollision: boolean;
  /** Optional one-way ratio follower. Its output is a physical hinge/slider relative to its parent. */
  drive?: { mode: 'servo' };
}

export interface SimTimelineKeyframe {
  timeSec: number;
  /** Target value (`deg` for servo, `rpm` for motor). */
  value: number;
}

export interface SimTimelineTrack {
  actuatorId: string;
  keyframes: SimTimelineKeyframe[];
}

export interface SimTimelineDef {
  enabled: boolean;
  durationSec: number;
  loop: boolean;
  tracks: SimTimelineTrack[];
}

export type SimConcaveMode = 'auto' | 'convex' | 'vhacd';

export type SimGripperMode = 'magnetic' | 'pinch';

export interface SimGripperDef {
  toolId: string;
  /** 'magnetic' (top-down pickup) or 'pinch' (3D multi-jaw / multi-finger lateral clamping in any orientation). */
  mode?: SimGripperMode;
  /** Opposing jaw or finger placement IDs for 3D pinch-grasp centroid & span closure detection. */
  jawIds?: string[];
  gapMm: number;
  toleranceMm: number;
  targets: {partId:string; goalId?:string}[];
}

export interface SimCameraConfig {
  /** Optional dynamic part ID for smooth horizontal XZ camera follow (e.g. mobile AGV chassis). */
  followPartId?: string;
  /** Optional initial camera azimuth in degrees around vertical Y-up axis. */
  azimuthDeg?: number;
  /** Optional initial camera elevation in degrees above horizon (5..85). */
  elevationDeg?: number;
  /** Optional distance multiplier relative to current scene orbit radius (0.4..3.0). */
  distanceScale?: number;
}

export type SimForceWaveform = 'constant' | 'sine' | 'pulse' | 'ramp';

export interface SimExternalForce {
  id: string;
  label?: string;
  /** Target `placements[].id`. */
  partId: string;
  role?: SimBodySubRole;
  enabled: boolean;
  /** Coordinate frame of `force` and `torque`: `'world'` (global CAD X,Y,Z, Z-up) or `'local'` (part-attached CAD frame). */
  space?: 'world' | 'local';
  /** External force vector [Fx, Fy, Fz] in Newtons (N), CAD Z-up axes. */
  force: [number, number, number];
  /** Optional external torque vector [Tx, Ty, Tz] in N·m, CAD Z-up axes. */
  torque?: [number, number, number];
  /** Optional point of application offset [dx, dy, dz] in mm relative to the part's CAD local origin (omit for CoM). */
  localPointMm?: [number, number, number];
  waveform?: SimForceWaveform;
  /** Frequency in Hz when `waveform === 'sine'` (0.05 .. 50). */
  freqHz?: number;
  /** Phase in degrees when `waveform === 'sine'` (-360 .. 360). */
  phaseDeg?: number;
  /** Start time in seconds when `waveform === 'pulse' | 'ramp'` (0 .. 120). */
  startSec?: number;
  /** Duration in seconds for `'pulse'` width or `'ramp'` rise time (0.01 .. 120). */
  durationSec?: number;
}

export type SimSpringMode = 'both' | 'tension_only' | 'compression_only';

export interface SimSpringDef {
  id: string;
  label?: string;
  enabled: boolean;
  /** First `placements[].id` or `'__ground__'`. */
  partA: string;
  roleA?: SimBodySubRole;
  /** Second `placements[].id`. */
  partB: string;
  roleB?: SimBodySubRole;
  /** Initial attachment point A in CAD world coordinates (mm, Z-up); defaults to partA center. */
  anchorAMm?: [number, number, number];
  /** Initial attachment point B in CAD world coordinates (mm, Z-up); defaults to partB center. */
  anchorBMm?: [number, number, number];
  /** Linear spring stiffness k in N/mm (0.001 .. 5000). */
  stiffnessNmm: number;
  /** Linear viscous damping c in N·s/m (0 .. 500). */
  dampingNsM?: number;
  /** Free rest length L0 in mm (> 0); omit to use initial assembled distance. */
  restLengthMm?: number;
  /** Preload force in N (positive = tension pulling together, negative = pushing apart). */
  preloadN?: number;
  mode?: SimSpringMode;
}

export interface SimPartMaterial {
  preset?: string;
  /** Physical density in g/cm³ (0.05 .. 25, default PLA = 1.25). */
  densityGcm3: number;
  /** Contact friction coefficient (0 .. 5, default 0.45). */
  friction: number;
  /** Contact restitution / bounce (0 .. 1, default 0.08). */
  restitution: number;
}

export interface SimProbeDef {
  id: string;
  label?: string;
  kind: 'body_kinematics' | 'distance' | 'joint' | 'force';
  partId: string;
  targetPartId?: string;
}

export interface SimSolverOptions {
  substepHz?: number;
  solverIterations?: number;
  integrator?: 'auto' | 'implicit' | 'implicitfast' | 'pgs';
}

export interface SimCase {
  engine?: 'mujoco';
  grippers?: SimGripperDef[];
  /** Read-only import of legacy files. Never evaluated by the simulator. */
  robotProgram?: string;
  gravityEnabled: boolean;
  /** Optional custom 3D gravity acceleration [gx, gy, gz] in m/s² along CAD Z-up axes (default [0, 0, -9.81]). */
  gravity?: [number, number, number];
  groundEnabled: boolean;
  groundFriction: number;
  /** Coulomb resistance on a designated linear output, in newtons. */
  axialLoad?: {joint:string;newtons:number};
  /** Render covers translucently during simulation, retaining collision geometry. */
  inspection?: {covers:string[];enabled:boolean};
  timeScale: number;
  /** Automatically scan shaft-bore coaxiality, horn contact, and chassis mounting on play. */
  autoConnect: boolean;
  concaveMode: SimConcaveMode;
  /** Placement IDs explicitly locked as fixed frame (`RigidBodyType.Fixed`). */
  groundedIds: string[];
  /** Placement IDs explicitly marked as free-moving chassis (overrides single-motor auto-ground). */
  ungroundedIds: string[];
  /** Placement IDs explicitly marked for V-HACD concave collision decomposition. */
  concaveIds: string[];
  /** Component pairs exempt from contact, e.g. a through-shaft inside a convex approximation of a bearing. */
  disabledCollisionPairs?: [string, string][];
  actuators: Record<string, SimActuatorConfig>;
  joints: SimJointDef[];
  transmissions: SimTransmissionDef[];
  /** Applied external forces and torques on parts. */
  forces?: SimExternalForce[];
  /** Point-to-point 3D linear spring-damper elements. */
  springs?: SimSpringDef[];
  /** Per-part physical density, friction, and restitution overrides. */
  partMaterials?: Record<string, SimPartMaterial>;
  /** Virtual telemetry probes and sensors. */
  probes?: SimProbeDef[];
  /** Optional physics solver tuning parameters. */
  solver?: SimSolverOptions;
  /** Optional viewport camera framing and mobile-robot follow target. */
  camera?: SimCameraConfig;
  timeline?: SimTimelineDef;
  /** Preserved vendor / custom simulation extensions. */
  extensions?: Record<string, unknown>;
}

export function createDefaultSimCase(): SimCase {
  return {
    gravityEnabled: true,
    groundEnabled: true,
    groundFriction: 0.85,
    timeScale: 1.0,
    autoConnect: true,
    concaveMode: 'auto',
    groundedIds: [],
    ungroundedIds: [],
    concaveIds: [],
    actuators: {},
    joints: [],
    transmissions: [],
  };
}

export function createDefaultMotorConfig(overrides: Partial<SimMotorConfig> = {}): SimMotorConfig {
  return {
    kind: 'motor',
    enabled: true,
    targetRpm: 120,
    stallTorqueNm: 0.35,
    controlMode: 'constant',
    idleBehavior: 'brake',
    sineFreqHz: 0.6,
    stepDeg: 45,
    stepPeriodSec: 0.8,
    reversed: false,
    ...overrides,
  };
}

export function createDefaultServoConfig(overrides: Partial<SimServoConfig> = {}): SimServoConfig {
  return {
    kind: 'servo',
    enabled: true,
    servoMode: 'position',
    minDeg: 0,
    maxDeg: 180,
    targetDeg: 90,
    slewRateDegS: 450,
    stallTorqueKgCm: 1.8,
    waveType: 'manual',
    freqHz: 0.7,
    phaseDeg: 0,
    reversed: false,
    ...overrides,
  };
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function readVec3(v: unknown, fallback: [number, number, number]): [number, number, number] {
  if (Array.isArray(v) && v.length === 3 && v.every(isFiniteNum)) {
    return [v[0], v[1], v[2]];
  }
  return fallback;
}

function readRole(v: unknown): SimBodySubRole | undefined {
  return v === 'body' || v === 'stator' || v === 'rotor' ? v : undefined;
}

function readStringArray(v: unknown, maxLen = 256): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim());
      if (out.length >= maxLen) break;
    }
  }
  return [...new Set(out)];
}

export function readActuatorConfig(raw: unknown): SimActuatorConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  if (rec.kind === 'motor') {
    const mode = rec.controlMode;
    const idle = rec.idleBehavior;
    return createDefaultMotorConfig({
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : true,
      targetRpm: isFiniteNum(rec.targetRpm) ? clamp(rec.targetRpm, -1200, 1200) : 120,
      stallTorqueNm: isFiniteNum(rec.stallTorqueNm) ? clamp(rec.stallTorqueNm, 0.01, 20) : 0.35,
      controlMode:
        mode === 'constant' || mode === 'sine' || mode === 'step_angle'
          ? mode
          : 'constant',
      idleBehavior: idle === 'brake' || idle === 'coast' ? idle : 'brake',
      sineFreqHz: isFiniteNum(rec.sineFreqHz) ? clamp(rec.sineFreqHz, 0.05, 10) : 0.6,
      stepDeg: isFiniteNum(rec.stepDeg) ? clamp(rec.stepDeg, 1.8, 360) : 45,
      stepPeriodSec: isFiniteNum(rec.stepPeriodSec) ? clamp(rec.stepPeriodSec, 0.1, 10) : 0.8,
      reversed: Boolean(rec.reversed),
    });
  }
  if (rec.kind === 'servo') {
    const mode = rec.servoMode;
    const wave = rec.waveType;
    const minDeg = isFiniteNum(rec.minDeg) ? clamp(rec.minDeg, -360, 360) : 0;
    const maxDeg = isFiniteNum(rec.maxDeg) ? clamp(rec.maxDeg, minDeg + 1, 720) : Math.max(180, minDeg + 180);
    return createDefaultServoConfig({
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : true,
      servoMode: mode === 'position' || mode === 'continuous_360' ? mode : 'position',
      minDeg,
      maxDeg,
      targetDeg: isFiniteNum(rec.targetDeg) ? clamp(rec.targetDeg, -360, 720) : clamp(90, minDeg, maxDeg),
      slewRateDegS: isFiniteNum(rec.slewRateDegS) ? clamp(rec.slewRateDegS, 15, 2400) : 450,
      stallTorqueKgCm: isFiniteNum(rec.stallTorqueKgCm) ? clamp(rec.stallTorqueKgCm, 0.1, 120) : 1.8,
      waveType: wave === 'sweep' ? 'sweep' : 'manual',
      freqHz: isFiniteNum(rec.freqHz) ? clamp(rec.freqHz, 0.05, 10) : 0.7,
      phaseDeg: isFiniteNum(rec.phaseDeg) ? clamp(rec.phaseDeg, -360, 360) : 0,
      reversed: Boolean(rec.reversed),
    });
  }
  return undefined;
}

export function readSimCase(value: unknown): SimCase | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const load=raw.axialLoad as Partial<SimCase['axialLoad']>;
  const inspection=raw.inspection as Partial<SimCase['inspection']>;
  const base = createDefaultSimCase();

  const actuators: Record<string, SimActuatorConfig> = {};
  if (raw.actuators && typeof raw.actuators === 'object') {
    for (const [id, item] of Object.entries(raw.actuators as Record<string, unknown>)) {
      if (!id.trim()) continue;
      const cfg = readActuatorConfig(item);
      if (cfg) actuators[id] = cfg;
    }
  }

  const readMount=(m:Record<string,unknown>)=>({
    rotationA:readVec3(m.rotationA,[0,0,0]), rotationB:readVec3(m.rotationB,[0,0,0]),
    a:readVec3(m.a,[0,0,0]), b:readVec3(m.b,[0,0,0]), pivot:readVec3(m.pivot,[0,0,0]),
  });
  const joints: SimJointDef[] = [];
  if (Array.isArray(raw.joints)) {
    for (const item of raw.joints.slice(0, 128)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (
        (r.kind !== 'weld' && r.kind !== 'hinge' && r.kind !== 'slider' && r.kind !== 'ball') ||
        typeof r.id !== 'string' ||
        !r.id.trim() ||
        typeof r.partA !== 'string' ||
        !r.partA.trim() ||
        typeof r.partB !== 'string' ||
        !r.partB.trim() ||
        r.partA === r.partB
      ) {
        continue;
      }
      joints.push({
        id: r.id,
        kind: r.kind,
        ...(typeof r.label === 'string' && r.label.trim() ? { label: r.label.trim() } : {}),
        partA: r.partA,
        ...(readRole(r.roleA) ? { roleA: readRole(r.roleA) } : {}),
        partB: r.partB,
        ...(readRole(r.roleB) ? { roleB: readRole(r.roleB) } : {}),
        anchorWorld: readVec3(r.anchorWorld, [0, 0, 0]),
        axisWorld: readVec3(r.axisWorld, [0, 1, 0]),
        ...(Array.isArray(r.tendon) && r.tendon.length<=64 && r.tendon.every(t=>t && typeof t.part==='string' && Array.isArray(t.point))
          ? {tendon:r.tendon.map(t=>({part:t.part,point:readVec3(t.point,[0,0,0])}))} : {}),
        ...(r.link===true && {link:true}),
        ...(isFiniteNum(r.axialFloatMm) && r.axialFloatMm>0 && {axialFloatMm:clamp(r.axialFloatMm,.001,100)}),
        ...(r.planar===true && {planar:true}),
        ...(isFiniteNum(r.stiffness) && {stiffness:clamp(r.stiffness,0,100000)}),
        ...(isFiniteNum(r.springRef) && {springRef:clamp(r.springRef,-10,10)}),
        ...(r.mount && typeof r.mount==='object' ? {mount:readMount(r.mount as Record<string,unknown>)} : {}),
        ...(isFiniteNum(r.damping) ? { damping: clamp(r.damping, 0, 100) } : {}),
        ...(typeof r.limitsEnabled === 'boolean' ? { limitsEnabled: r.limitsEnabled } : {}),
        ...(isFiniteNum(r.limitMin) ? { limitMin: r.limitMin } : {}),
        ...(isFiniteNum(r.limitMax) ? { limitMax: r.limitMax } : {}),
      });
    }
  }

  const transmissions: SimTransmissionDef[] = [];
  if (Array.isArray(raw.transmissions)) {
    for (const item of raw.transmissions.slice(0, 128)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (
        (r.kind !== 'gear' && r.kind !== 'belt' && r.kind !== 'rack_pinion' && r.kind !== 'lead_screw') ||
        typeof r.id !== 'string' ||
        !r.id.trim() ||
        typeof r.partA !== 'string' ||
        !r.partA.trim() ||
        typeof r.partB !== 'string' ||
        !r.partB.trim() ||
        r.partA === r.partB ||
        !isFiniteNum(r.ratio) ||
        Math.abs(r.ratio) < 1e-6
      ) {
        continue;
      }
      const mix = r.mix as {part?: unknown; ratio?: unknown} | undefined;
      transmissions.push({
        id: r.id,
        kind: r.kind,
        ...(typeof r.label === 'string' && r.label.trim() ? { label: r.label.trim() } : {}),
        partA: r.partA,
        ...(readRole(r.roleA) ? { roleA: readRole(r.roleA) } : {}),
        partB: r.partB,
        ...(readRole(r.roleB) ? { roleB: readRole(r.roleB) } : {}),
        ratio: clamp(r.ratio, -500, 500),
        ...(typeof mix?.part === 'string' && isFiniteNum(mix.ratio)
          ? { mix: { part: mix.part, ratio: clamp(mix.ratio, -500, 500) } } : {}),
        ...(r.tensionOnly === true ? { tensionOnly: true } : {}),
        axisAWorld: readVec3(r.axisAWorld, [0, 1, 0]),
        axisBWorld: readVec3(r.axisBWorld, [0, 1, 0]),
        disablePairCollision: typeof r.disablePairCollision === 'boolean' ? r.disablePairCollision : true,
        ...(r.drive && typeof r.drive === 'object' && (r.drive as {mode?:unknown}).mode === 'servo'
          ? { drive: {mode:'servo' as const} } : {}),
      });
    }
  }

  let timeline: SimTimelineDef | undefined;
  if (raw.timeline && typeof raw.timeline === 'object') {
    const tl = raw.timeline as Record<string, unknown>;
    const tracks: SimTimelineTrack[] = [];
    if (Array.isArray(tl.tracks)) {
      for (const tr of tl.tracks.slice(0, 64)) {
        if (!tr || typeof tr !== 'object') continue;
        const trec = tr as Record<string, unknown>;
        if (typeof trec.actuatorId !== 'string' || !trec.actuatorId.trim() || !Array.isArray(trec.keyframes)) continue;
        const keyframes: SimTimelineKeyframe[] = [];
        for (const kf of trec.keyframes.slice(0, 64)) {
          if (!kf || typeof kf !== 'object') continue;
          const krec = kf as Record<string, unknown>;
          if (isFiniteNum(krec.timeSec) && isFiniteNum(krec.value)) {
            keyframes.push({ timeSec: clamp(krec.timeSec, 0, 120), value: clamp(krec.value, -2000, 2000) });
          }
        }
        keyframes.sort((a, b) => a.timeSec - b.timeSec);
        if (keyframes.length > 0) {
          tracks.push({ actuatorId: trec.actuatorId.trim(), keyframes });
        }
      }
    }
    timeline = {
      enabled: Boolean(tl.enabled),
      durationSec: isFiniteNum(tl.durationSec) ? clamp(tl.durationSec, 0.5, 120) : 4.0,
      loop: typeof tl.loop === 'boolean' ? tl.loop : true,
      tracks,
    };
  }

  const concaveMode = raw.concaveMode;
  const disabledCollisionPairs: [string,string][] = [];
  if (Array.isArray(raw.disabledCollisionPairs)) {
    for (const pair of raw.disabledCollisionPairs.slice(0, 1024)) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [a,b] = pair;
      if (typeof a === 'string' && a && typeof b === 'string' && b && a !== b)
        disabledCollisionPairs.push([a,b]);
    }
  }
  const grippers: SimGripperDef[] = [];
  if(Array.isArray(raw.grippers))for(const item of raw.grippers){
    if(!item || typeof item.toolId!=='string' || !item.toolId || !Array.isArray(item.targets))continue;
    if(grippers.some(g=>g.toolId===item.toolId))continue;
    const targets:SimGripperDef['targets']=[];
    for(const t of item.targets){
      if(!t || typeof t.partId!=='string' || !t.partId || t.partId===item.toolId || targets.some(a=>a.partId===t.partId))continue;
      targets.push({partId:t.partId,goalId:typeof t.goalId==='string' && t.goalId!==t.partId?t.goalId:undefined});
    }
    const jawIds = readStringArray(item.jawIds, 8).filter(id => id !== item.toolId);
    const mode: SimGripperMode | undefined =
      item.mode === 'pinch' || item.mode === 'magnetic' ? item.mode : jawIds.length >= 2 ? 'pinch' : undefined;
    grippers.push({
      toolId: item.toolId,
      ...(mode ? { mode } : {}),
      ...(jawIds.length ? { jawIds } : {}),
      targets,
      gapMm: isFiniteNum(item.gapMm) ? clamp(item.gapMm, 0, 120) : 2,
      toleranceMm: isFiniteNum(item.toleranceMm) ? clamp(item.toleranceMm, 0.1, 160) : 5,
    });
  }

  const forces: SimExternalForce[] = [];
  if (Array.isArray(raw.forces)) {
    const seenForces = new Set<string>();
    for (const item of raw.forces.slice(0, 64)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const id = typeof r.id === 'string' ? r.id.trim() : '';
      const partId = typeof r.partId === 'string' ? r.partId.trim() : '';
      if (!id || !partId || seenForces.has(id)) continue;
      seenForces.add(id);
      const fVec = readVec3(r.force, [0, 0, 0]).map((v) => clamp(v, -10000, 10000)) as [number, number, number];
      const tVec = Array.isArray(r.torque)
        ? (readVec3(r.torque, [0, 0, 0]).map((v) => clamp(v, -1000, 1000)) as [number, number, number])
        : undefined;
      const wf = r.waveform;
      const waveform: SimForceWaveform =
        wf === 'sine' || wf === 'pulse' || wf === 'ramp' || wf === 'constant' ? wf : 'constant';
      forces.push({
        id,
        ...(typeof r.label === 'string' && r.label.trim() ? { label: r.label.trim() } : {}),
        partId,
        ...(readRole(r.role) ? { role: readRole(r.role) } : {}),
        enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
        ...(r.space === 'local' || r.space === 'world' ? { space: r.space } : {}),
        force: fVec,
        ...(tVec && tVec.some((v) => v !== 0) ? { torque: tVec } : {}),
        ...(Array.isArray(r.localPointMm) && r.localPointMm.length === 3 && r.localPointMm.every(isFiniteNum)
          ? { localPointMm: [clamp(r.localPointMm[0], -10000, 10000), clamp(r.localPointMm[1], -10000, 10000), clamp(r.localPointMm[2], -10000, 10000)] }
          : {}),
        ...(waveform !== 'constant' || r.waveform === 'constant' ? { waveform } : {}),
        ...(isFiniteNum(r.freqHz) ? { freqHz: clamp(r.freqHz, 0.05, 50) } : {}),
        ...(isFiniteNum(r.phaseDeg) ? { phaseDeg: clamp(r.phaseDeg, -360, 360) } : {}),
        ...(isFiniteNum(r.startSec) ? { startSec: clamp(r.startSec, 0, 120) } : {}),
        ...(isFiniteNum(r.durationSec) ? { durationSec: clamp(r.durationSec, 0.01, 120) } : {}),
      });
    }
  }

  const springs: SimSpringDef[] = [];
  if (Array.isArray(raw.springs)) {
    const seenSprings = new Set<string>();
    for (const item of raw.springs.slice(0, 64)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const id = typeof r.id === 'string' ? r.id.trim() : '';
      const partA = typeof r.partA === 'string' ? r.partA.trim() : '';
      const partB = typeof r.partB === 'string' ? r.partB.trim() : '';
      if (!id || !partA || !partB || partA === partB || partB === '__ground__' || seenSprings.has(id)) continue;
      if (!isFiniteNum(r.stiffnessNmm) || r.stiffnessNmm <= 0) continue;
      seenSprings.add(id);
      const mode: SimSpringMode | undefined =
        r.mode === 'tension_only' || r.mode === 'compression_only' || r.mode === 'both' ? r.mode : undefined;
      springs.push({
        id,
        ...(typeof r.label === 'string' && r.label.trim() ? { label: r.label.trim() } : {}),
        enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
        partA,
        ...(readRole(r.roleA) ? { roleA: readRole(r.roleA) } : {}),
        partB,
        ...(readRole(r.roleB) ? { roleB: readRole(r.roleB) } : {}),
        ...(Array.isArray(r.anchorAMm) && r.anchorAMm.length === 3 && r.anchorAMm.every(isFiniteNum)
          ? { anchorAMm: [r.anchorAMm[0], r.anchorAMm[1], r.anchorAMm[2]] }
          : {}),
        ...(Array.isArray(r.anchorBMm) && r.anchorBMm.length === 3 && r.anchorBMm.every(isFiniteNum)
          ? { anchorBMm: [r.anchorBMm[0], r.anchorBMm[1], r.anchorBMm[2]] }
          : {}),
        stiffnessNmm: clamp(r.stiffnessNmm, 0.001, 5000),
        ...(isFiniteNum(r.dampingNsM) ? { dampingNsM: clamp(r.dampingNsM, 0, 500) } : {}),
        ...(isFiniteNum(r.restLengthMm) && r.restLengthMm > 0 ? { restLengthMm: clamp(r.restLengthMm, 0.1, 10000) } : {}),
        ...(isFiniteNum(r.preloadN) ? { preloadN: clamp(r.preloadN, -1000, 1000) } : {}),
        ...(mode ? { mode } : {}),
      });
    }
  }

  const partMaterials: Record<string, SimPartMaterial> = {};
  if (raw.partMaterials && typeof raw.partMaterials === 'object' && !Array.isArray(raw.partMaterials)) {
    let matCount = 0;
    for (const [partId, item] of Object.entries(raw.partMaterials as Record<string, unknown>)) {
      const cleanId = partId.trim();
      if (!cleanId || !item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      partMaterials[cleanId] = {
        ...(typeof m.preset === 'string' && m.preset.trim() ? { preset: m.preset.trim() } : {}),
        densityGcm3: isFiniteNum(m.densityGcm3) ? clamp(m.densityGcm3, 0.05, 25) : 1.25,
        friction: isFiniteNum(m.friction) ? clamp(m.friction, 0, 5) : 0.45,
        restitution: isFiniteNum(m.restitution) ? clamp(m.restitution, 0, 1) : 0.08,
      };
      if (++matCount >= 256) break;
    }
  }

  const probes: SimProbeDef[] = [];
  if (Array.isArray(raw.probes)) {
    const seenProbes = new Set<string>();
    for (const item of raw.probes.slice(0, 64)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const id = typeof r.id === 'string' ? r.id.trim() : '';
      const partId = typeof r.partId === 'string' ? r.partId.trim() : '';
      const kind = r.kind;
      if (
        !id ||
        !partId ||
        seenProbes.has(id) ||
        (kind !== 'body_kinematics' && kind !== 'distance' && kind !== 'joint' && kind !== 'force')
      ) {
        continue;
      }
      seenProbes.add(id);
      probes.push({
        id,
        ...(typeof r.label === 'string' && r.label.trim() ? { label: r.label.trim() } : {}),
        kind,
        partId,
        ...(typeof r.targetPartId === 'string' && r.targetPartId.trim()
          ? { targetPartId: r.targetPartId.trim() }
          : {}),
      });
    }
  }

  let gravity: [number, number, number] | undefined;
  if (Array.isArray(raw.gravity) && raw.gravity.length === 3 && raw.gravity.every(isFiniteNum)) {
    gravity = [
      clamp(raw.gravity[0], -200, 200),
      clamp(raw.gravity[1], -200, 200),
      clamp(raw.gravity[2], -200, 200),
    ];
  }

  let solver: SimSolverOptions | undefined;
  if (raw.solver && typeof raw.solver === 'object' && !Array.isArray(raw.solver)) {
    const s = raw.solver as Record<string, unknown>;
    const next: SimSolverOptions = {};
    if (isFiniteNum(s.substepHz) && Number.isInteger(s.substepHz)) {
      next.substepHz = clamp(s.substepHz, 60, 1000);
    }
    if (isFiniteNum(s.solverIterations) && Number.isInteger(s.solverIterations)) {
      next.solverIterations = clamp(s.solverIterations, 4, 200);
    }
    if (
      s.integrator === 'auto' ||
      s.integrator === 'implicit' ||
      s.integrator === 'implicitfast' ||
      s.integrator === 'pgs'
    ) {
      next.integrator = s.integrator;
    }
    if (Object.keys(next).length > 0) solver = next;
  }

  let camera: SimCameraConfig | undefined;
  if (raw.camera && typeof raw.camera === 'object' && !Array.isArray(raw.camera)) {
    const c = raw.camera as Record<string, unknown>;
    const nextCam: SimCameraConfig = {};
    if (typeof c.followPartId === 'string' && c.followPartId.trim()) nextCam.followPartId = c.followPartId.trim();
    if (isFiniteNum(c.azimuthDeg)) nextCam.azimuthDeg = clamp(c.azimuthDeg, -360, 360);
    if (isFiniteNum(c.elevationDeg)) nextCam.elevationDeg = clamp(c.elevationDeg, 5, 85);
    if (isFiniteNum(c.distanceScale)) nextCam.distanceScale = clamp(c.distanceScale, 0.4, 3.0);
    if (Object.keys(nextCam).length > 0) camera = nextCam;
  }

  const extensions = readExtensionsObject(raw.extensions, 5);

  return {
    ...(raw.engine === 'mujoco' ? {engine: 'mujoco' as const} : {}),
    ...(grippers.length ? {grippers} : {}),
    ...(typeof raw.robotProgram === 'string' && raw.robotProgram.length <= 8000 ? { robotProgram: raw.robotProgram } : {}),
    gravityEnabled: typeof raw.gravityEnabled === 'boolean' ? raw.gravityEnabled : base.gravityEnabled,
    ...(gravity ? { gravity } : {}),
    groundEnabled: typeof raw.groundEnabled === 'boolean' ? raw.groundEnabled : base.groundEnabled,
    ...(load && typeof load.joint==='string' && isFiniteNum(load.newtons)
      ? {axialLoad:{joint:load.joint,newtons:clamp(load.newtons,0,20)}}:{}),
    ...(inspection && Array.isArray(inspection.covers)
      ? {inspection:{covers:readStringArray(inspection.covers),enabled:inspection.enabled===true}}:{}),
    groundFriction: isFiniteNum(raw.groundFriction) ? clamp(raw.groundFriction, 0, 3) : base.groundFriction,
    timeScale: isFiniteNum(raw.timeScale) ? clamp(raw.timeScale, 0.1, 4) : base.timeScale,
    autoConnect: typeof raw.autoConnect === 'boolean' ? raw.autoConnect : base.autoConnect,
    concaveMode:
      concaveMode === 'auto' || concaveMode === 'convex' || concaveMode === 'vhacd'
        ? concaveMode
        : base.concaveMode,
    groundedIds: readStringArray(raw.groundedIds),
    ungroundedIds: readStringArray(raw.ungroundedIds),
    concaveIds: readStringArray(raw.concaveIds),
    ...(disabledCollisionPairs.length ? {disabledCollisionPairs} : {}),
    actuators,
    joints,
    transmissions,
    ...(forces.length ? { forces } : {}),
    ...(springs.length ? { springs } : {}),
    ...(Object.keys(partMaterials).length ? { partMaterials } : {}),
    ...(probes.length ? { probes } : {}),
    ...(solver ? { solver } : {}),
    ...(camera ? { camera } : {}),
    ...(timeline ? { timeline } : {}),
    ...(extensions ? { extensions } : {}),
  };
}

/** Evaluate time-dependent modulation factor for an external force/torque load at `simTimeSec`. */
export function evaluateExternalForceFactor(load: SimExternalForce, simTimeSec: number): number {
  if (!load.enabled) return 0;
  const wf = load.waveform ?? 'constant';
  if (wf === 'constant') return 1;
  if (wf === 'sine') {
    const freq = load.freqHz ?? 1;
    const phaseRad = ((load.phaseDeg ?? 0) * Math.PI) / 180;
    return Math.sin(2 * Math.PI * freq * simTimeSec + phaseRad);
  }
  const start = load.startSec ?? 0;
  const dur = Math.max(0.01, load.durationSec ?? 1);
  if (wf === 'pulse') {
    return simTimeSec >= start && simTimeSec <= start + dur ? 1 : 0;
  }
  if (wf === 'ramp') {
    if (simTimeSec <= start) return 0;
    return Math.min(1, (simTimeSec - start) / dur);
  }
  return 1;
}

/**Interpolate a keyframe track at time `tSec`. */
export function evaluateTimelineTrack(track: SimTimelineTrack, tSec: number): number | null {
  const kfs = track.keyframes;
  if (!kfs.length) return null;
  if (tSec <= kfs[0].timeSec) return kfs[0].value;
  if (tSec >= kfs[kfs.length - 1].timeSec) return kfs[kfs.length - 1].value;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (tSec >= a.timeSec && tSec <= b.timeSec) {
      const span = b.timeSec - a.timeSec;
      if (span <= 1e-6) return b.value;
      const u = (tSec - a.timeSec) / span;
      // Smoothstep easing so multi-servo motion feels natural without jerk spikes
      const smooth = u * u * (3 - 2 * u);
      return a.value + (b.value - a.value) * smooth;
    }
  }
  return kfs[kfs.length - 1].value;
}
