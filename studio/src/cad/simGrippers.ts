import RAPIER from '@dimforge/rapier3d-compat';
import { evaluateTimelineTrack, type SimGripperDef, type SimTimelineDef } from './simCase';
import type { SimGripTelemetry } from './simProtocol';

interface Bounds {
  body: RAPIER.RigidBody;
  center: RAPIER.Vector;
  hx: number;
  hy: number;
  hz: number;
}

interface Tool {
  spec: SimGripperDef;
  state: SimGripTelemetry;
  joint?: RAPIER.ImpulseJoint;
  jawJoints: RAPIER.ImpulseJoint[];
  initialPos: Map<string, { x: number; y: number; z: number }>;
  settled: Map<string, number>;
  lifted: Set<string>;
  deliveredSet: Set<string>;
  maxOpenRadiusMm: number;
  capturedRadiusMm: number;
}

// The joint preserves the *current* relative 6-DOF pose. The payload never snaps
// to a scripted location, and retains its linear & angular momentum on release.
function attach(world: RAPIER.World, a: RAPIER.RigidBody, b: RAPIER.RigidBody) {
  const qa = a.rotation(), q = b.rotation();
  const { x, y, z, w } = { x: -qa.x, y: -qa.y, z: -qa.z, w: qa.w };
  const relative = {
    x: w * q.x + x * q.w + y * q.z - z * q.y,
    y: w * q.y - x * q.z + y * q.w + z * q.x,
    z: w * q.z + x * q.y - y * q.x + z * q.w,
    w: w * q.w - x * q.x - y * q.y - z * q.z,
  };
  const p = a.translation(), t = b.translation();
  const u = t.x - p.x, v = t.y - p.y, r = t.z - p.z;
  const dx = 2 * (y * r - z * v), dy = 2 * (z * u - x * r), dz = 2 * (x * v - y * u);
  const offset = { x: u + w * dx + y * dz - z * dy, y: v + w * dy + z * dx - x * dz, z: r + w * dz + x * dy - y * dx };
  const joint = world.createImpulseJoint(
    RAPIER.JointData.fixed(offset, relative, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }),
    a,
    b,
    true
  );
  joint.setContactsEnabled(false);
  return joint;
}

/**
 * Multi-mode Robotic Grasping Controller (v0.3.0):
 * - `magnetic` (default): vertical top-down pickup from `toolId` bottom face.
 * - `pinch` (or when `jawIds` has >= 2 jaws/fingers): true 3D multi-orientation lateral/palm
 *   pinch grasping driven either by `timeline` track on `toolId` OR automatically by physical
 *   jaw-span closure & reopening! Also supports recessed pocket trays for `delivered`.
 */
export class MagneticGrippers {
  private tools: Tool[];

  constructor(
    private world: RAPIER.World,
    specs: SimGripperDef[],
    private bounds: (id: string) => Bounds | undefined
  ) {
    this.tools = specs.map((spec) => ({
      spec,
      state: { toolId: spec.toolId, powered: false, tipMm: [0, 0, 0], delivered: [] },
      jawJoints: [],
      initialPos: new Map(
        spec.targets.map((t) => {
          const c = bounds(t.partId)?.center;
          return [t.partId, { x: c?.x ?? 0, y: c?.y ?? 0, z: c?.z ?? 0 }];
        })
      ),
      lifted: new Set(),
      deliveredSet: new Set(),
      settled: new Map(),
      maxOpenRadiusMm: 0,
      capturedRadiusMm: 0,
    }));
  }

  private releaseTool(tool: Tool) {
    if (tool.joint) {
      this.world.removeImpulseJoint(tool.joint, true);
      tool.joint = undefined;
    }
    for (const jj of tool.jawJoints) {
      this.world.removeImpulseJoint(jj, true);
    }
    tool.jawJoints.length = 0;
    tool.state.heldId = undefined;
  }

  step(timeline: SimTimelineDef | undefined, time: number, dt: number) {
    for (const tool of this.tools) {
      const { spec, state } = tool;
      const head = this.bounds(spec.toolId);
      if (!head) continue;

      const jawBounds = (spec.jawIds ?? [])
        .map((jid) => this.bounds(jid))
        .filter((b): b is Bounds => Boolean(b));
      const isPinch = spec.mode === 'pinch' || jawBounds.length >= 2;

      const track = timeline?.enabled ? timeline.tracks.find((t) => t.actuatorId === spec.toolId) : undefined;
      const t = timeline?.loop && timeline.durationSec > 0 ? time % timeline.durationSec : time;

      let tipX = head.center.x;
      let tipY = head.center.y - head.hy;
      let tipZ = head.center.z;
      let jawRadiusMm = 0;

      if (isPinch && jawBounds.length >= 2) {
        let sx = 0, sy = 0, sz = 0;
        for (const jb of jawBounds) {
          sx += jb.center.x;
          sy += jb.center.y;
          sz += jb.center.z;
        }
        tipX = sx / jawBounds.length;
        tipY = sy / jawBounds.length;
        tipZ = sz / jawBounds.length;
        let rSum = 0;
        for (const jb of jawBounds) {
          rSum += Math.hypot(jb.center.x - tipX, jb.center.y - tipY, jb.center.z - tipZ);
        }
        jawRadiusMm = rSum / jawBounds.length;
        if (!tool.joint && jawRadiusMm > tool.maxOpenRadiusMm) {
          tool.maxOpenRadiusMm = jawRadiusMm;
        }
      }

      if (track) {
        state.powered = (evaluateTimelineTrack(track, t) ?? 0) >= 0.5;
      } else if (isPinch && jawBounds.length >= 2) {
        // Automatic physical jaw-closure & reopen hysteresis when no explicit timeline track is needed!
        if (!tool.joint) {
          state.powered = tool.maxOpenRadiusMm > 1 && jawRadiusMm <= tool.maxOpenRadiusMm - 2.2;
        } else {
          state.powered = jawRadiusMm < tool.capturedRadiusMm + 1.8;
        }
      } else {
        state.powered = false;
      }

      state.tipMm = [tipX, tipY, tipZ];

      if (!state.powered && tool.joint) {
        this.releaseTool(tool);
        tool.maxOpenRadiusMm = jawRadiusMm;
      }

      for (const { partId, goalId } of spec.targets) {
        const part = this.bounds(partId);
        if (!part || !part.body.isDynamic() || part.body === head.body) continue;
        if (jawBounds.some((jb) => jb.body === part.body)) continue;

        const c = part.center;
        let canCapture = false;
        if (isPinch) {
          const dist3d = Math.hypot(tipX - c.x, tipY - c.y, tipZ - c.z);
          canCapture = dist3d <= Math.max(spec.toleranceMm, spec.gapMm);
        } else {
          const gap = tipY - c.y - part.hy;
          canCapture =
            gap >= -2 &&
            gap <= spec.gapMm &&
            Math.hypot(head.center.x - c.x, head.center.z - c.z) <= spec.toleranceMm;
        }

        if (
          state.powered &&
          !tool.joint &&
          canCapture &&
          !this.tools.some((other) => other.state.heldId === partId)
        ) {
          tool.joint = attach(this.world, head.body, part.body);
          state.heldId = partId;
          tool.capturedRadiusMm = jawRadiusMm;
          tool.deliveredSet.delete(partId);
          tool.settled.set(partId, 0);
        }

        const init = tool.initialPos.get(partId) ?? { x: c.x, y: c.y, z: c.z };
        if (
          state.heldId === partId &&
          (c.y > init.y + 4 || Math.hypot(c.x - init.x, c.y - init.y, c.z - init.z) > 6)
        ) {
          tool.lifted.add(partId);
        }

        if (!goalId || !tool.lifted.has(partId)) continue;
        const goal = this.bounds(goalId);
        if (!goal) continue;
        const speed = part.body.linvel();
        const partBottom = c.y - part.hy;
        const goalFloor = goal.center.y - goal.hy - 2.0;
        const goalTop = goal.center.y + goal.hy + 4.0;
        // Accepts both flat landing pads and recessed sorting trays (solver velocity in cm/s)
        const inside =
          state.heldId !== partId &&
          Math.abs(c.x - goal.center.x) + part.hx <= goal.hx + 3.5 &&
          Math.abs(c.z - goal.center.z) + part.hz <= goal.hz + 3.5 &&
          partBottom >= goalFloor &&
          partBottom <= goalTop &&
          Math.hypot(speed.x, speed.y, speed.z) < 2.5;
        const elapsed = inside ? (tool.settled.get(partId) ?? 0) + dt : 0;
        tool.settled.set(partId, elapsed);
        if (elapsed >= 0.22) tool.deliveredSet.add(partId);
      }
      state.delivered = Array.from(tool.deliveredSet);
    }
  }

  snapshot() {
    return this.tools.map((tool) => ({ ...tool.state }));
  }
}
