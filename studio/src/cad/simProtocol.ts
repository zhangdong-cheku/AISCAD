import type {
  SimActuatorConfig,
  SimExternalForce,
  SimGripperDef,
  SimPartMaterial,
  SimSolverOptions,
  SimSpringDef,
  SimTimelineDef,
} from './simCase';
import type {
  SimResolvedJoint,
  SimResolvedTransmission,
  SimRigidCluster,
} from './simGraphBuilder';

export interface SimWorldSettings {
  engine?: 'mujoco';
  gravityEnabled: boolean;
  gravity?: [number, number, number];
  groundEnabled: boolean;
  groundFriction: number;
  axialLoad?: { joint: string; newtons: number };
  timeScale: number;
  frameRate?: number;
  grippers?: SimGripperDef[];
  concaveMode?: 'auto' | 'convex' | 'vhacd';
  forces?: SimExternalForce[];
  springs?: SimSpringDef[];
  partMaterials?: Record<string, SimPartMaterial>;
  solver?: SimSolverOptions;
}

export interface SimActuatorTelemetry {
  actuatorId: string;
  kind: 'motor' | 'servo';
  currentAngleDeg: number;
  targetAngleDeg: number;
  currentRpm: number;
  targetRpm: number;
  stalled: boolean;
  torqueNm?: number;
}

export interface SimJointReading {
  id: string;
  label: string;
  linear: boolean;
  position: number; // degrees or mm, relative to parent
  speed: number; // RPM or mm/s
  locked: boolean;
}

export interface SimGripTelemetry {
  toolId: string;
  powered: boolean;
  heldId?: string;
  tipMm: [number, number, number];
  delivered: string[];
}

export interface SimActiveForceTelemetry {
  id: string;
  anchorThreeMm: [number, number, number];
  forceThreeN: [number, number, number];
  torqueThreeNm: [number, number, number];
}

export interface SimSpringTelemetry {
  id: string;
  aThreeMm: [number, number, number];
  bThreeMm: [number, number, number];
  forceN: number;
  lengthMm: number;
}

export interface SimKinematicsTelemetry {
  kineticEnergyJ: number;
  maxSpeedMmS: number;
}

export type SimWorkerCommand =
  | {
      type: 'init';
      clusters: SimRigidCluster[];
      joints: SimResolvedJoint[];
      transmissions: SimResolvedTransmission[];
      settings: SimWorldSettings;
      timeline?: SimTimelineDef;
      autoPlay: boolean;
    }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'lock_joint'; id: string; locked: boolean }
  | { type: 'step_once' }
  | { type: 'update_settings'; settings: Partial<SimWorldSettings> }
  | { type: 'update_actuator'; actuatorId: string; config: SimActuatorConfig }
  | { type: 'update_timeline'; timeline?: SimTimelineDef; seekTimeSec?: number }
  | {
      type: 'set_part_pose';
      placementId: string;
      worldPosMm: [number, number, number];
      worldQuat: [number, number, number, number];
      dragging: boolean;
    }
  | { type: 'dispose' };

export type SimWorkerEvent =
  | {
      type: 'ready';
      engine?: string;
      playing: boolean;
      nodeOrder: string[];
      buildMs: number;
      colliderStats: { trimesh: number; convex: number; vhacd: number };
    }
  | {
      type: 'frame';
      playing: boolean;
      simTimeSec: number;
      /** Packed `[px_mm, py_mm, pz_mm, qx, qy, qz, qw]` per entry in `nodeOrder`. */
      poses: Float32Array;
      actuators: SimActuatorTelemetry[];
      readings?: SimJointReading[];
      cables?: number[][];
      contacts?: string[];
      activeForces?: SimActiveForceTelemetry[];
      springs?: SimSpringTelemetry[];
      kinematics?: SimKinematicsTelemetry;
      grips: SimGripTelemetry[];
    }
  | {
      type: 'error';
      message: string;
    };
