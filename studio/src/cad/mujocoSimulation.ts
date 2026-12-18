import loadMujoco, { type MainModule } from '@mujoco/mujoco';
import { Quaternion, Vector3 } from 'three';
import { buildMujocoModel, MJ_DT, MJ_STEPS } from './mujocoModel';
import {
  evaluateExternalForceFactor,
  evaluateTimelineTrack,
  type SimActuatorConfig,
  type SimSpringDef,
  type SimTimelineDef,
} from './simCase';
import type {
  SimActiveForceTelemetry,
  SimActuatorTelemetry,
  SimSpringTelemetry,
  SimWorldSettings,
} from './simProtocol';

const RAD_S = Math.PI / 30;
const DEG = 180 / Math.PI;
let engine: Promise<MainModule> | undefined;
const indexOf = (handle: {id:number; delete:()=>void}) => {
  try { return handle.id; } finally { handle.delete(); }
};

export async function createMujocoSimulation(
  args: [
    Parameters<typeof buildMujocoModel>[0],
    Parameters<typeof buildMujocoModel>[1],
    Parameters<typeof buildMujocoModel>[2],
  ],
  settings: SimWorldSettings
) {
  let activeSettings: SimWorldSettings = { ...settings };
  const mj = await (engine ??= loadMujoco());
  const spec = buildMujocoModel(...args, settings.partMaterials);
  const model = mj.MjModel.from_xml_string(spec.xml);
  const data = new mj.MjData(model);
  function dispose() {
    data.delete();
    model.delete();
  }
  try {
    const members = spec.members.map(({body,m,pos,q}) => ({
      nodeId:m.nodeId, placementId:m.placementId, role:m.role, pos, q, body:indexOf(model.body(body.name)),
      centerLocalM: new Vector3(
        (m.geom.localBoxMm.min.x + m.geom.localBoxMm.max.x) * 0.0005,
        (m.geom.localBoxMm.min.y + m.geom.localBoxMm.max.y) * 0.0005,
        (m.geom.localBoxMm.min.z + m.geom.localBoxMm.max.z) * 0.0005
      ),
    }));
    const findMjMember = (partId: string, role?: 'body' | 'stator' | 'rotor') => {
      if (role && role !== 'body') {
        const sub = members.find((item) => item.nodeId === `${partId}::${role}`);
        if (sub) return sub;
      }
      return (
        members.find((item) => item.nodeId === partId) ??
        members.find((item) => item.nodeId === `${partId}::rotor`) ??
        members.find((item) => item.nodeId === `${partId}::stator`)
      );
    };
    function coordinate(body: typeof spec.axes[number]) {
      const joint = indexOf(model.jnt('j'+body.name));
      return {pos:model.jnt_qposadr[joint], vel:model.jnt_dofadr[joint], def:body.joint!};
    }
    const axes = spec.axes.map(body=>({
      ...coordinate(body), lock:indexOf(model.eq('lock'+body.name)),
    }));
    const motors = spec.drives.map(body=>({
      ...coordinate(body), config:body.joint!.actuatorConfig!, phaseShift:0, stallTime:0, target:0, goal:0, servo:0,
    }));
    const paths=spec.cables.map(path=>path.map(s=>indexOf(model.site(s))));
    const gainStride = model.actuator_gainprm.length / model.nu;
    const biasStride = model.actuator_biasprm.length / model.nu;
    const ground = indexOf(model.geom('ground'));
    let hadExternalForces = false;
    let lastActiveForces: SimActiveForceTelemetry[] = [];
    let lastSpringTelemetry: SimSpringTelemetry[] = [];

    interface MjSpringRuntime {
      def: SimSpringDef;
      bodyA: number; // 0 = world
      bodyB: number;
      localAM: Vector3;
      localBM: Vector3;
      restLengthMm: number;
    }
    let mjSprings: MjSpringRuntime[] = [];

    const memberWorldCenterM = (m: (typeof members)[number]) => {
      const k = m.body * 4;
      const bRot = new Quaternion(data.xquat[k + 1], data.xquat[k + 2], data.xquat[k + 3], data.xquat[k]);
      const bPos = new Vector3().fromArray(data.xpos, m.body * 3);
      const mRot = bRot.clone().multiply(m.q);
      const mOrigin = m.pos.clone().applyQuaternion(bRot).add(bPos);
      return m.centerLocalM.clone().applyQuaternion(mRot).add(mOrigin);
    };

    const rebuildMjSprings = (springDefs: SimSpringDef[] | undefined) => {
      mjSprings = [];
      if (!springDefs?.length) return;
      mj.mj_kinematics(model, data);
      for (const sp of springDefs) {
        const mB = findMjMember(sp.partB, sp.roleB);
        if (!mB) continue;
        const mA = sp.partA === '__ground__' ? undefined : findMjMember(sp.partA, sp.roleA);
        if (sp.partA !== '__ground__' && !mA) continue;
        if (mA && mA.body === mB.body) continue;

        const pAM = sp.anchorAMm
          ? new Vector3(sp.anchorAMm[0] * 0.001, sp.anchorAMm[2] * 0.001, sp.anchorAMm[1] * 0.001)
          : mA
            ? memberWorldCenterM(mA)
            : new Vector3(0, 0, 0);
        const pBM = sp.anchorBMm
          ? new Vector3(sp.anchorBMm[0] * 0.001, sp.anchorBMm[2] * 0.001, sp.anchorBMm[1] * 0.001)
          : memberWorldCenterM(mB);

        const toBodyLocal = (bodyId: number, worldPt: Vector3) => {
          if (bodyId === 0) return worldPt.clone();
          const k = bodyId * 4;
          const bRotInv = new Quaternion(
            data.xquat[k + 1],
            data.xquat[k + 2],
            data.xquat[k + 3],
            data.xquat[k]
          ).invert();
          const bPos = new Vector3().fromArray(data.xpos, bodyId * 3);
          return worldPt.clone().sub(bPos).applyQuaternion(bRotInv);
        };

        mjSprings.push({
          def: sp,
          bodyA: mA ? mA.body : 0,
          bodyB: mB.body,
          localAM: toBodyLocal(mA ? mA.body : 0, pAM),
          localBM: toBodyLocal(mB.body, pBM),
          restLengthMm: sp.restLengthMm ?? Math.max(0.5, pAM.distanceTo(pBM) * 1000),
        });
      }
    };

    function environment(s: SimWorldSettings) {
      const prevSpringsJson = JSON.stringify(activeSettings.springs);
      activeSettings = { ...activeSettings, ...s };
      for(const a of axes) if(s.axialLoad?.joint===a.def.id && a.def.kind==='slider')
        model.dof_frictionloss[a.vel]=s.axialLoad.newtons;
      const opt = model.opt;
      if (s.gravityEnabled) {
        const g = s.gravity ?? [0, 0, -9.81];
        opt.gravity[0] = g[0];
        opt.gravity[1] = g[2];
        opt.gravity[2] = g[1];
      } else {
        opt.gravity[0] = 0;
        opt.gravity[1] = 0;
        opt.gravity[2] = 0;
      }
      opt.delete();
      model.geom_contype[ground] = model.geom_conaffinity[ground] = s.groundEnabled ? 1 : 0;
      model.geom_friction[ground*3] = s.groundFriction;
      if (JSON.stringify(activeSettings.springs) !== prevSpringsJson) {
        rebuildMjSprings(activeSettings.springs);
      }
    }
    environment(settings);
    mj.mj_forward(model,data);
    rebuildMjSprings(settings.springs);

    function lockJoint(id:string, locked:boolean) {
      const axis = axes.find(a=>a.def.id===id);
      if (!axis) return;
      // Pin the current joint coordinate using an engine equality, never
      // overwrite the state. The motor and the load still apply torque.
      if (locked) model.eq_data[axis.lock * (model.eq_data.length / model.neq)] = data.qpos[axis.pos];
      data.eq_active[axis.lock] = +locked;
    }

    function setMotor(id:string, config:SimActuatorConfig) {
      const motor = motors.find(a=>a.def.actuatorId===id);
      if (!motor) return;
      const previous=motor.config;
      if(spec.rolling && previous.kind==='motor' && config.kind==='motor'){
        motor.phaseShift+=(previous.sineFreqHz-config.sineFreqHz)*data.time;
      }
      motor.config=config;
    }

    // A pair appears only if the native contact constraint carries a
    // positive normal force. A bearing or tendon is a separate load path.
    const labels=new Map(spec.members.map(({m})=>[m.nodeId,m.label]));
    labels.set('ground','地面');
    const recent=new Map<string,number>();
    function sampleContacts(){
      if(!data.ncon) return;
      const list=data.contact, force=data.efc_force;
      try {
        for(let i=0;i<data.ncon;i++){
          const contact=list.get(i)!;
          const k=contact.efc_address;
          // Elliptic constraints store the normal directly. A 3D pyramid has four edges.
          if(k>=0 && (spec.rolling ? force[k] : force[k]+force[k+1]+force[k+2]+force[k+3])>1e-7){
            const a=spec.owners[contact.geom1],b=spec.owners[contact.geom2];
            recent.set([labels.get(a),labels.get(b)].join(' ↔ '),data.time);
          }
          contact.delete();
        }
      } finally { list.delete(); }
    }

    function step(time:number, timeline:SimTimelineDef|undefined) {
      const tracks = timeline?.enabled ? timeline.tracks : undefined;
      for (let sub=0;sub<MJ_STEPS;sub++) {
        const t = time + (sub+1)*MJ_DT;
        const localTime = timeline?.loop && timeline.durationSec>0 ? t%timeline.durationSec : t;
        const q = data.qpos, v = data.qvel, ctrl = data.ctrl;
        for (const [i,a] of motors.entries()) {
          const cfg = a.config;
          const track = tracks?.find(tr=>tr.actuatorId===a.def.actuatorId);
          const setpoint = track && evaluateTimelineTrack(track,localTime);
          const sign = cfg.reversed ? -1 : 1;
          const limit = cfg.kind==='motor' ? cfg.stallTorqueNm : cfg.stallTorqueKgCm*0.0980665;
          const omega = v[a.vel];
          let requested = 0;
          let gain = 0.04;
          let coast = false;
          if (cfg.kind==='motor') {
            let rpm = setpoint ?? cfg.targetRpm;
            if (cfg.controlMode==='step_angle') {
              a.goal = sign*Math.floor(t/Math.max(.1,cfg.stepPeriodSec))*cfg.stepDeg;
              requested = Math.max(-50,Math.min(50, 45*(a.goal/DEG-q[a.pos])));
            } else {
              if (setpoint == null && cfg.controlMode==='sine') rpm *= Math.sin(2*Math.PI*(cfg.sineFreqHz*t+a.phaseShift));
              requested = sign*rpm*RAD_S;
              // A DC motor's nominal speed sets the slope of the torque-speed curve.
              gain = limit / Math.max(1, Math.abs(cfg.targetRpm)*RAD_S);
            }
            coast = cfg.idleBehavior==='coast' && (!cfg.enabled || Math.abs(requested)<1e-6);
          } else {
            coast = !cfg.enabled;
            a.goal = setpoint ?? cfg.targetDeg;
            if (cfg.servoMode==='continuous_360') requested = sign*(a.goal-90)*85/90*RAD_S;
            else {
              if (setpoint==null && cfg.waveType==='sweep') {
                a.goal = (cfg.minDeg+cfg.maxDeg)/2 + (cfg.maxDeg-cfg.minDeg)/2*Math.sin(2*Math.PI*cfg.freqHz*t+cfg.phaseDeg/DEG);
              }
              const maxStep = cfg.slewRateDegS*MJ_DT;
              a.servo += Math.max(-maxStep,Math.min(maxStep,sign*(a.goal-90)-a.servo));
              requested = 45*(a.servo/DEG-q[a.pos]);
            }
          }
          a.target = cfg.enabled ? requested : 0;
          model.actuator_forcerange[2*i] = -limit;
          model.actuator_forcerange[2*i+1] = limit;
          // The velocity actuator and its damping are integrated by MuJoCo.
          // Freewheeling removes both drive torque and electrical braking.
          model.actuator_gainprm[i*gainStride] = coast ? 0 : gain;
          model.actuator_biasprm[i*biasStride+2] = coast ? 0 : -gain;
          ctrl[i] = a.target;
          a.stallTime = Math.abs(a.target) > .35 && Math.abs(omega) < .16*Math.abs(a.target)
            ? Math.min(.4,a.stallTime+MJ_DT) : Math.max(0,a.stallTime-2*MJ_DT);
        }

        const hasExtForces = Boolean(activeSettings.forces?.some((f) => f.enabled));
        const hasExtSprings = mjSprings.some((s) => s.def.enabled);
        if (hasExtForces || hasExtSprings || hadExternalForces) {
          data.xfrc_applied.fill(0);
          hadExternalForces = hasExtForces || hasExtSprings;
        }
        if (hasExtForces || hasExtSprings) {
          mj.mj_kinematics(model, data);
          const nextForces: SimActiveForceTelemetry[] = [];
          const bRot = new Quaternion();
          const bPos = new Vector3();
          const comPos = new Vector3();

          const applyWorldForceAtPointM = (bodyId: number, fWorldN: Vector3, ptWorldM: Vector3) => {
            if (bodyId <= 0) return;
            comPos.fromArray(data.xipos, bodyId * 3);
            const arm = ptWorldM.clone().sub(comPos);
            const inducedTorque = arm.cross(fWorldN);
            const base = bodyId * 6;
            data.xfrc_applied[base] += fWorldN.x;
            data.xfrc_applied[base + 1] += fWorldN.y;
            data.xfrc_applied[base + 2] += fWorldN.z;
            data.xfrc_applied[base + 3] += inducedTorque.x;
            data.xfrc_applied[base + 4] += inducedTorque.y;
            data.xfrc_applied[base + 5] += inducedTorque.z;
          };

          for (const f of activeSettings.forces ?? []) {
            if (!f.enabled) continue;
            const factor = evaluateExternalForceFactor(f, t);
            if (Math.abs(factor) < 1e-9) continue;
            const m = findMjMember(f.partId, f.role);
            if (!m) continue;

            const k = m.body * 4;
            bRot.set(data.xquat[k + 1], data.xquat[k + 2], data.xquat[k + 3], data.xquat[k]);
            bPos.fromArray(data.xpos, m.body * 3);
            const partRot = bRot.clone().multiply(m.q);
            const partOriginM = m.pos.clone().applyQuaternion(bRot).add(bPos);

            const appPtM = f.localPointMm
              ? new Vector3(
                  f.localPointMm[0] * 0.001,
                  f.localPointMm[2] * 0.001,
                  f.localPointMm[1] * 0.001
                )
                  .applyQuaternion(partRot)
                  .add(partOriginM)
              : m.centerLocalM.clone().applyQuaternion(partRot).add(partOriginM);

            const fVec = new Vector3(f.force[0] * factor, f.force[2] * factor, f.force[1] * factor);
            if (f.space === 'local') fVec.applyQuaternion(partRot);

            const tCad = f.torque ?? [0, 0, 0];
            const tVec = new Vector3(-tCad[0] * factor, -tCad[2] * factor, -tCad[1] * factor);
            if (f.space === 'local') tVec.applyQuaternion(partRot);

            if (fVec.lengthSq() > 1e-18) applyWorldForceAtPointM(m.body, fVec, appPtM);
            if (tVec.lengthSq() > 1e-18 && m.body > 0) {
              const base = m.body * 6;
              data.xfrc_applied[base + 3] += tVec.x;
              data.xfrc_applied[base + 4] += tVec.y;
              data.xfrc_applied[base + 5] += tVec.z;
            }
            if (sub === MJ_STEPS - 1) {
              nextForces.push({
                id: f.id,
                anchorThreeMm: [appPtM.x * 1000, appPtM.y * 1000, appPtM.z * 1000],
                forceThreeN: [fVec.x, fVec.y, fVec.z],
                torqueThreeNm: [tVec.x, tVec.y, tVec.z],
              });
            }
          }

          const nextSprings: SimSpringTelemetry[] = [];
          for (const sp of mjSprings) {
            if (!sp.def.enabled) continue;
            const bodyPointWorldM = (bodyId: number, localM: Vector3) => {
              if (bodyId === 0) return localM.clone();
              const k = bodyId * 4;
              bRot.set(data.xquat[k + 1], data.xquat[k + 2], data.xquat[k + 3], data.xquat[k]);
              bPos.fromArray(data.xpos, bodyId * 3);
              return localM.clone().applyQuaternion(bRot).add(bPos);
            };
            const pAM = bodyPointWorldM(sp.bodyA, sp.localAM);
            const pBM = bodyPointWorldM(sp.bodyB, sp.localBM);
            const diffM = pBM.clone().sub(pAM);
            const lenM = diffM.length();
            if (lenM < 1e-9) continue;
            const dir = diffM.divideScalar(lenM);
            const lenMm = lenM * 1000;
            // Damping uses stiffness + preload; MuJoCo's implicit integrator damps joint velocities
            let forceN = sp.def.stiffnessNmm * (lenMm - sp.restLengthMm) + (sp.def.preloadN ?? 0);
            if (sp.def.mode === 'tension_only' && forceN < 0) forceN = 0;
            if (sp.def.mode === 'compression_only' && forceN > 0) forceN = 0;
            forceN = Math.max(-50000, Math.min(50000, forceN));
            if (Math.abs(forceN) > 1e-9) {
              applyWorldForceAtPointM(sp.bodyB, dir.clone().multiplyScalar(-forceN), pBM);
              applyWorldForceAtPointM(sp.bodyA, dir.clone().multiplyScalar(forceN), pAM);
            }
            if (sub === MJ_STEPS - 1) {
              nextSprings.push({
                id: sp.def.id,
                aThreeMm: [pAM.x * 1000, pAM.y * 1000, pAM.z * 1000],
                bThreeMm: [pBM.x * 1000, pBM.y * 1000, pBM.z * 1000],
                forceN: Number(forceN.toFixed(3)),
                lengthMm: Number(lenMm.toFixed(2)),
              });
            }
          }

          if (sub === MJ_STEPS - 1) {
            lastActiveForces = nextForces;
            lastSpringTelemetry = nextSprings;
          }
        } else {
          lastActiveForces = [];
          lastSpringTelemetry = [];
        }

        const before = data.time;
        mj.mj_step(model,data);
        if (!(data.time>before)) throw Error('MuJoCo 积分发散，请检查装配、负载和驱动力矩。');
        sampleContacts();
      }
    }

    function snapshot() {
      // mj_step integrates qpos at the end of the step. Refresh the body
      // frames for that integrated state before sampling all welded parts.
      mj.mj_kinematics(model,data);
      for(const [pair,t] of recent) if(data.time-t>.2) recent.delete(pair);
      const poses = new Float32Array(members.length*7);
      const x = data.xpos, r = data.xquat, q = data.qpos, v = data.qvel;
      const rotation = new Quaternion(), offset = new Vector3(), center = new Vector3();
      for (const [i,m] of members.entries()) {
        const k = m.body*4;
        rotation.set(r[k+1],r[k+2],r[k+3],r[k]);
        offset.copy(m.pos).applyQuaternion(rotation).add(center.fromArray(x,m.body*3));
        offset.multiplyScalar(1000).toArray(poses,i*7);
        rotation.multiply(m.q).toArray(poses,i*7+3);
      }
      if (!poses.every(Number.isFinite)) throw Error('MuJoCo 返回无效位姿，请检查装配。');
      const actuators: SimActuatorTelemetry[] = motors.map((a,i)=>({
        actuatorId:a.def.actuatorId!, kind:a.config.kind,
        currentAngleDeg:q[a.pos]*DEG + (a.config.kind==='servo' && a.config.servoMode==='position'?90:0),
        targetAngleDeg:a.goal, targetRpm:a.target/RAD_S, currentRpm:v[a.vel]/RAD_S,
        torqueNm:data.actuator_force[i], stalled:a.stallTime>.22,
      }));
      const readings = axes.map(a=>{
        const linear = a.def.kind==='slider';
        return { id:a.def.id, label:a.def.label, linear, locked:!!data.eq_active[a.lock],
          position:q[a.pos]*(linear?1000:DEG), speed:v[a.vel]*(linear?1000:1/RAD_S) };
      });
      const cables=paths.map(path=>path.flatMap(i=>[0,1,2].map(j=>data.site_xpos[3*i+j]*1000)));
      return {
        poses,
        actuators,
        readings,
        cables,
        contacts:[...recent.keys()],
        ...(lastActiveForces.length ? { activeForces: lastActiveForces } : {}),
        ...(lastSpringTelemetry.length ? { springs: lastSpringTelemetry } : {}),
        grips:[],
      };
    }
    return {engine:'MuJoCo '+mj.mj_versionString(), nodeOrder:members.map(m=>m.nodeId), convex:model.ngeom-1,
      step, snapshot, lockJoint, setMotor, environment, dispose};
  } catch (e) {
    dispose();
    throw e;
  }
}
