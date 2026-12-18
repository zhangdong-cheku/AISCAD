import type { SimActuatorConfig, SimTimelineDef } from './simCase';
import type {
  SimResolvedJoint,
  SimResolvedTransmission,
  SimRigidCluster,
} from './simGraphBuilder';
import type {
  SimActiveForceTelemetry,
  SimActuatorTelemetry,
  SimGripTelemetry,
  SimJointReading,
  SimKinematicsTelemetry,
  SimSpringTelemetry,
  SimWorkerCommand,
  SimWorkerEvent,
  SimWorldSettings,
} from './simProtocol';

const SUBSTEP_HZ = 240;
const SUBSTEP_DT = 1.0 / SUBSTEP_HZ;
const SUBSTEPS_PER_TICK = 4; // Single-step always advances 1/60 s.

interface PhysicsBackend {
  engine?: string;
  nodeOrder: string[];
  colliderStats: { trimesh: number; convex: number; vhacd: number };
  step(timeBeforeSubstep: number, timeline: SimTimelineDef | undefined): void;
  snapshot(): {
    poses: Float32Array;
    actuators: SimActuatorTelemetry[];
    readings?: SimJointReading[];
    cables?: number[][];
    contacts?: string[];
    activeForces?: SimActiveForceTelemetry[];
    springs?: SimSpringTelemetry[];
    kinematics?: SimKinematicsTelemetry;
    grips: SimGripTelemetry[];
  };
  setMotor(id: string, config: SimActuatorConfig): void;
  environment(settings: SimWorldSettings): void;
  lockJoint?(id: string, locked: boolean): void;
  setPartPose?(
    placementId: string,
    worldPosMm: [number, number, number],
    worldQuat: [number, number, number, number],
    dragging: boolean
  ): void;
  dispose(): void;
}

let backend: PhysicsBackend | undefined;
let settings: SimWorldSettings = {
  gravityEnabled: true,
  groundEnabled: true,
  groundFriction: 0.85,
  timeScale: 1.0,
};
let timeline: SimTimelineDef | undefined;
let simTimeSec = 0;
let playing = false;
let loopTimer: ReturnType<typeof setInterval> | null = null;
let initGeneration = 0;

function stopLoop(): void {
  playing = false;
  if (loopTimer !== null) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
}

function destroyWorld(): void {
  stopLoop();
  backend?.dispose();
  backend = undefined;
}

function broadcastSnapshot(): void {
  if (!backend) return;
  const frame = backend.snapshot();
  const evt: SimWorkerEvent = {
    type: 'frame',
    playing,
    simTimeSec,
    ...frame,
  };
  self.postMessage(evt, { transfer: [frame.poses.buffer] });
}

function stepPhysicsTick(steps = SUBSTEPS_PER_TICK): void {
  if (!backend) return;
  for (let i = 0; i < steps; i++) {
    backend.step(simTimeSec, timeline);
    simTimeSec += SUBSTEP_DT;
  }
  broadcastSnapshot();
}

function startLoop(): void {
  if (playing || !backend) return;
  playing = true;
  const frameMs = 1000 / (settings.frameRate === 30 ? 30 : 60);
  let previous = performance.now();
  let pending = 0;
  loopTimer = setInterval(() => {
    try {
      const now = performance.now();
      const rate = Math.max(0.1, Math.min(3, settings.timeScale || 1));
      const maxSteps = settings.axialLoad ? Math.ceil((frameMs * rate * SUBSTEP_HZ) / 1000) : 24;
      pending = Math.min(maxSteps + (pending % 1), pending + ((now - previous) * rate * SUBSTEP_HZ) / 1000);
      previous = now;
      const steps = Math.floor(pending);
      pending -= steps;
      if (steps) stepPhysicsTick(steps);
    } catch (err) {
      stopLoop();
      self.postMessage({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      } satisfies SimWorkerEvent);
    }
  }, frameMs);
}

async function initSimulation(
  clusters: SimRigidCluster[],
  joints: SimResolvedJoint[],
  transmissions: SimResolvedTransmission[],
  nextSettings: SimWorldSettings,
  nextTimeline: SimTimelineDef | undefined,
  autoPlay: boolean
): Promise<void> {
  const gen = ++initGeneration;
  const t0 = performance.now();
  destroyWorld();

  settings = { ...nextSettings };
  timeline = nextTimeline;
  simTimeSec = 0;

  let created: PhysicsBackend;
  if (nextSettings.engine === 'mujoco') {
    const { createMujocoSimulation } = await import('./mujocoSimulation');
    const mj = await createMujocoSimulation([clusters, joints, transmissions], settings);
    created = {
      ...mj,
      colliderStats: { convex: mj.convex, trimesh: 0, vhacd: 0 },
    };
  } else {
    const { createRapierSimulation } = await import('./rapierSimulation');
    created = await createRapierSimulation([clusters, joints, transmissions], settings);
  }

  if (gen !== initGeneration) {
    created.dispose();
    return;
  }

  backend = created;
  self.postMessage({
    type: 'ready',
    ...(created.engine ? { engine: created.engine } : {}),
    playing: autoPlay,
    nodeOrder: created.nodeOrder,
    buildMs: Math.round(performance.now() - t0),
    colliderStats: created.colliderStats,
  } satisfies SimWorkerEvent);
  if (autoPlay) startLoop();
  broadcastSnapshot();
}

self.onmessage = (event: MessageEvent<SimWorkerCommand>) => {
  const cmd = event.data;
  switch (cmd.type) {
    case 'init':
      void initSimulation(
        cmd.clusters,
        cmd.joints,
        cmd.transmissions,
        cmd.settings,
        cmd.timeline,
        cmd.autoPlay
      ).catch((err) => {
        self.postMessage({
          type: 'error',
          message: err instanceof Error ? err.message : String(err),
        } satisfies SimWorkerEvent);
      });
      break;

    case 'play':
      startLoop();
      break;

    case 'pause':
      stopLoop();
      broadcastSnapshot();
      break;

    case 'step_once':
      stopLoop();
      stepPhysicsTick();
      break;

    case 'lock_joint':
      backend?.lockJoint?.(cmd.id, cmd.locked);
      if (!playing) broadcastSnapshot();
      break;

    case 'update_settings':
      settings = { ...settings, ...cmd.settings };
      backend?.environment(settings);
      break;

    case 'update_actuator':
      backend?.setMotor(cmd.actuatorId, cmd.config);
      break;

    case 'update_timeline':
      timeline = cmd.timeline;
      if (typeof cmd.seekTimeSec === 'number' && Number.isFinite(cmd.seekTimeSec)) {
        simTimeSec = Math.max(0, cmd.seekTimeSec);
        if (!playing) broadcastSnapshot();
      }
      break;

    case 'set_part_pose':
      backend?.setPartPose?.(cmd.placementId, cmd.worldPosMm, cmd.worldQuat, cmd.dragging);
      if (!playing) broadcastSnapshot();
      break;

    case 'dispose':
      ++initGeneration;
      destroyWorld();
      break;
  }
};
