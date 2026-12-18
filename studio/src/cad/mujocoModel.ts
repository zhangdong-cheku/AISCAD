import { Quaternion, Vector3 } from 'three';
import type { SimPartMaterial } from './simCase';
import type { SimResolvedJoint, SimResolvedTransmission, SimRigidCluster } from './simGraphBuilder';

// All inputs are in the Three.js Y-up world. Use SI in MuJoCo, including
// torques, slider limits, screw leads, geometry and gravity.
const M = 0.001;
export const MJ_STEPS = 8; // per 1/240 s worker substep
export const MJ_DT = 1 / (240 * MJ_STEPS);
const vec = (v: number[]) => new Vector3().fromArray(v);
const xyz = (v: Vector3) => v.toArray().join(' ');
const stiff = 'solref="0.0012 1" solimp="0.9999 0.9999 0.001"';

// A single convex hull fills every tooth gap. Partition the actual CAD
// vertices at each root into a core and one convex flank pair per tooth.
// The compound has no ratio constraint. Moving the axes apart breaks contact.
function hulls(m: SimRigidCluster['members'][number]) {
  const {verticesMm:v} = m.geom;
  if (!m.toothProfile) return [v];
  const {rack, teeth, mod} = m.toothProfile;
  const groups = Array.from({length:teeth+1},()=>[] as number[]);
  const root = (teeth/2-1.18)*mod;
  for (let i=0;i<v.length;i+=3) {
    const x=v[i], y=v[i+1], z=v[i+2];
    const radial = rack ? z : Math.hypot(x,z)-root;
    if (radial<=.01) groups[0].push(x,y,z);
    if (radial<-.06) continue;
    const phase = rack ? x/(Math.PI*mod)+(teeth-1)/2 : Math.atan2(z,x)*teeth/(2*Math.PI);
    // Leave the valley between adjacent flanks open to the mating tip.
    const pressure = 24*Math.PI/180;
    const halfWidth = rack ? .44 : .25 + (Math.tan(pressure)-pressure)*teeth/(2*Math.PI);
    if (Math.abs(phase-Math.round(phase)) > halfWidth) continue;
    const tooth = (Math.round(phase)+teeth)%teeth;
    if (tooth>=0 && tooth<teeth) groups[tooth+1].push(x,y,z);
  }
  if (groups.some(g=>g.length<12)) throw Error('齿形分解失败，请核对齿数、模数和齿根 · '+m.label);
  return groups;
}

type Body = {
  cluster: SimRigidCluster;
  name: string;
  origin: Vector3;
  parent?: Body;
  joint?: SimResolvedJoint;
};

/** Build MJCF from the welded CAD graph. XML identifiers are generated
 * internally, never copied from project names, labels or source text. */
export function buildMujocoModel(
  clusters: SimRigidCluster[],
  joints: SimResolvedJoint[],
  transmissions: SimResolvedTransmission[],
  partMaterials?: Record<string, SimPartMaterial>
) {
  const nodes = new Map<string, Body>();
  const bodies = new Map<string, Body>();
  const meshNames = new Map<string,string>();
  const assets: string[] = [], motors: string[] = [], equalities: string[] = [], tendons: string[] = [];
  const excluded = new Set<string>();
  const exclude = (a?: Body, b?: Body) => {
    if (a && b && a !== b) excluded.add([a.name, b.name].sort().join(' '));
  };
  const members = clusters.flatMap((cluster, i) => {
    const body: Body = {cluster, name:'b'+i, origin:vec(cluster.originWorldMm).multiplyScalar(M)};
    bodies.set(cluster.clusterId, body);
    const initial = new Quaternion().fromArray(cluster.rotWorldQuat);
    return cluster.members.map(m => {
      nodes.set(m.nodeId, body);
      const pos = vec(m.localOffsetMm).applyQuaternion(initial).multiplyScalar(M);
      const q = initial.clone().multiply(new Quaternion().fromArray(m.localQuat));
      return {body, m, pos, q};
    });
  });

  // Prefer the motor and slide axes as generalized coordinates. A closing
  // hinge is represented by two coincident points along its axis.
  const order = (j: SimResolvedJoint) => j.actuatorId || j.planar ? 0 : j.kind==='slider' ? 1 : 2;
  for (const j of [...joints].sort((a,b) => order(a)-order(b))) {
    const parent = nodes.get(j.nodeA);
    const child = nodes.get(j.nodeB);
    if (!child || (!parent && j.nodeA !== '__ground__')) throw Error('运动副缺少刚体 · '+j.label);
    exclude(parent, child);
    if (!child.joint && !child.cluster.grounded) {
      child.parent = parent;
      child.joint = j;
    } else {
      if (j.kind !== 'hinge' && j.kind !== 'ball') throw Error('请检查重复的驱动或滑轨 · '+j.label);
      const anchor = vec(j.anchorWorldMm).multiplyScalar(M).sub(child.origin);
      for (const offset of j.kind === 'ball' ? [0] : [-0.01, 0.01]) {
        const point = anchor.clone().addScaledVector(vec(j.axisWorld), offset);
        equalities.push(`<connect body1="${child.name}" body2="${parent?.name ?? 'world'}" anchor="${xyz(point)}" ${child.joint?.planar || parent?.joint?.planar ? 'solref=".0015 1" solimp=".9999 .9999 .001"':stiff}/>`);
      }
    }
  }

  const owners=['ground'];
  // Spatial tendons are unilateral. MuJoCo differentiates the changing
  // path through the eyes, including the moment arm on every phalanx.
  const sites=new Map<Body,string[]>();
  const cables:string[][]=[];
  for(const {tendon} of joints){
    if (!tendon || tendon.length<2 || tendon.some(t=>!nodes.has(t.part))) continue;
    const names:string[]=[];
    let length=0;
    for(const [i,t] of tendon.entries()){
      const b=nodes.get(t.part)!;
      const name='eye'+cables.length+'_'+i;
      const local=vec(t.point).multiplyScalar(M).sub(b.origin);
      if(i) length+=vec(t.point).distanceTo(vec(tendon[i-1].point))*M;
      const list=sites.get(b)??[];
      list.push(`<site name="${name}" pos="${xyz(local)}" size=".0005"/>`);
      sites.set(b,list);
      names.push(name);
    }
    cables.push(names);
    tendons.push(`<spatial limited="true" range="0 ${length+.00012}" solreflimit=".0013 1" solimplimit=".999 .999 .001">
      ${names.map(s=>'<site site="'+s+'"/>').join('')}
    </spatial>`);
  }
  const rolling=joints.some(j=>j.axialLoadN!==undefined);
  const linked=joints.some(j=>j.link);
  // Compliant radial guides and long chains need a less abrupt brake
  // than an axially loaded rigid screw or worm.
  const compliant=linked || joints.some(j=>j.kind==='slider' && j.stiffness);
  const brake=compliant?'solref=".003 1" solimp=".995 .999 .001"':stiff;
  const contact=compliant?`solref="${linked ? .003 : .0016} 1" solimp=".99 .999 .001"`
    :'solref=".0012 1" solimp=".999 .9999 .001"';
  const axes: Body[] = [];
  const drives: Body[] = [];
  const visited = new Set<Body>();
  function bodyXml(b: Body): string {
    visited.add(b);
    const {parent, joint:j, name, origin, cluster} = b;
    const local = parent ? origin.clone().sub(parent.origin) : origin;
    let xml = `<body name="${name}" pos="${xyz(local)}">`;
    xml += (sites.get(b)??[]).join('');
    if (j) {
      if (j.kind==='ball') xml += `<joint type="ball" pos="${xyz(vec(j.anchorWorldMm).multiplyScalar(M).sub(origin))}"/>`;
      else {
        const slide = j.kind==='slider';
        const scale = slide ? M : 1;
        const range = j.limitsEnabled ? `range="${j.limitMin*scale} ${j.limitMax*scale}"` : '';
        const pivot = vec(j.anchorWorldMm).multiplyScalar(M).sub(origin);
        const damping = j.damping ?? (slide ? 0.005 : 1e-7);
        if(j.axialFloatMm && j.kind==='hinge'){
          const d=j.axialFloatMm*M;
          xml += `<joint type="slide" axis="${j.axisWorld.join(' ')}" range="-${d} ${d}" damping=".002" solreflimit=".0015 1"/>`;
        }
        if(j.planar) {
          const normal=vec(j.axisWorld);
          const u=new Vector3(0,0,1).cross(normal).normalize();
          const v=normal.clone().cross(u);
          xml += `<joint type="slide" damping=".0001" axis="${xyz(u)}"/><joint type="slide" damping=".0001" axis="${xyz(v)}"/>`;
        }
        // Reflected inertia of a small geared input shaft in kg·m².
        xml += `<joint name="j${name}" type="${slide?'slide':'hinge'}" pos="${xyz(pivot)}" axis="${j.axisWorld.join(' ')}"
          frictionloss="${Math.max(0,j.axialLoadN??0)}" solreffriction=".0013 1" solimpfriction=".999 .999 .001" damping="${damping}" stiffness="${j.stiffness??0}" springref="${j.springRef??0}" armature="${j.actuatorId ? 0.000025 : j.link ? 8e-9 : j.planar ? 1e-9 : 0}" ${range}
          solreflimit="0.0012 1" solimplimit="0.9999 0.9999 0.001"/>`;
        if (j.actuatorId) {
          drives.push(b);
          motors.push(`<velocity joint="j${name}" kv="1" forcerange="-1 1"/>`);
        } else if (!j.planar && !j.link && !(slide && j.stiffness)) {
          axes.push(b);
          equalities.push(`<joint name="lock${name}" active="false" joint1="j${name}" ${brake}/>`);
        }
      }
    } else if (!cluster.grounded) xml += '<freejoint/>';

    for (const {m,pos,q,body} of members) {
      if (body !== b) continue;
      if(m.sphereRadius){
        owners.push(m.nodeId);
        xml+=`<geom type="sphere" size="${m.sphereRadius*M}" pos="${xyz(pos)}" density="7800" friction=".012 .00001 .000001"/>`;
        continue;
      }
      const pieces = m.pieces ?? hulls(m);
      for (const [i,vertices] of pieces.entries()) {
        owners.push(m.nodeId);
        const key = m.geom.meshHash+'_'+pieces.length+'_'+i;
        let mesh = meshNames.get(key);
        if (!mesh) {
          mesh = 'm'+meshNames.size;
          meshNames.set(key, mesh);
          assets.push(`<mesh name="${mesh}" scale=".001 .001 .001" inertia="convex" vertex="${vertices.join(' ')}"/>`);
        }
        // Use STL volume for complete parts, hull volume for individual teeth.
        const customMat = partMaterials?.[m.placementId];
        const densityKgM3 = customMat ? customMat.densityGcm3 * 1000 : rolling ? 3200 : 1250;
        const fricVal = customMat ? customMat.friction : rolling ? 0.12 : 0.035;
        const material =
          m.toothProfile || m.pieces
            ? `density="${densityKgM3}" friction="${fricVal} .00005 .00001" condim="3"`
            : customMat
              ? `mass="${Math.max(1e-6, m.geom.volumeMm3 * customMat.densityGcm3 * 1e-6)}" friction="${fricVal} .00005 .00001"`
              : `mass="${Math.max(1e-6, m.geom.volumeMm3 * 1.25e-6)}"`;
        xml += `<geom type="mesh" mesh="${mesh}" ${material} pos="${xyz(pos)}" quat="${q.w} ${q.x} ${q.y} ${q.z}"/>`;
      }
    }
    for (const other of cluster.excludeContactsWith ?? []) exclude(b, bodies.get(other));
    for (const child of bodies.values()) if (child.parent === b) xml += bodyXml(child);
    return xml+'</body>';
  }
  const tree = [...bodies.values()].filter(b=>!b.parent).map(bodyXml).join('');
  if (visited.size !== bodies.size) throw Error('装配存在没有机架的闭环，请检查运动副。');

  for (const tr of transmissions) {
    const a = bodies.get(tr.clusterA), b = bodies.get(tr.clusterB);
    const ref = tr.mix && bodies.get(tr.mix.cluster);
    const linear = tr.kind==='lead_screw' || tr.kind==='rack_pinion';
    if (!a?.joint || !b?.joint || a.joint.kind==='slider' || (b.joint.kind==='slider') !== linear ||
        (tr.mix && !ref?.joint) || tr.drive) {
      throw Error('请检查传动轴、滑轨和双向约束 · '+tr.label);
    }
    if (tr.disablePairCollision) exclude(a,b);
    const dirA = vec(a.joint.axisWorld).dot(vec(tr.axisAWorld));
    const dirB = vec(b.joint.axisWorld).dot(vec(tr.axisBWorld));
    if (Math.abs(dirA)<0.999 || Math.abs(dirB)<0.999) throw Error('传动轴与运动副方向不一致 · '+tr.label);
    const k = tr.ratio * Math.sign(dirA*dirB) * (linear ? M : 1);
    // Use tendon length for sliders so the solver uses the lead-scaled
    // inertia when constraining metres against radians.
    if (linear || tr.mix || tr.kind==='belt') {
      // Fixed tendons operate on relative joint coordinates. MuJoCo
      // distributes constraint forces to every participating joint.
      const name = 't'+tendons.length;
      const limit = tr.tensionOnly ? 'limited="true" range="-10 0" solreflimit=".0012 1" solimplimit=".9999 .9999 .001"' : '';
      tendons.push(`<fixed name="${name}" ${limit}>
        <joint joint="j${a.name}" coef="${k}"/><joint joint="j${b.name}" coef="-1"/>
        ${ref && tr.mix ? `<joint joint="j${ref.name}" coef="${tr.mix.ratio}"/>` : ''}
      </fixed>`);
      if (!tr.tensionOnly) equalities.push(`<tendon tendon1="${name}" ${stiff}/>`);
    } else {
      equalities.push(`<joint joint1="j${b.name}" joint2="j${a.name}" polycoef="0 ${k} 0 0 0" ${stiff}/>`);
    }
  }
  // Prune only provably disjoint coaxial pairs. A rotating threaded
  // shaft fits inside a cylinder about its fixed bearing. Translation of
  // the nut along that axis cannot close a radial gap. Each convex cell
  // of the nut needs its own separating plane outside that cylinder.
  // Re-evaluate after every CAD edit. Balls and rollers are never culled.
  if(rolling) for(const shaft of drives){
    if(!shaft.parent?.cluster.grounded) continue;
    const axis=vec(shaft.joint!.axisWorld).normalize();
    const base=vec(shaft.joint!.anchorWorldMm).multiplyScalar(M);
    function radialCells(b:Body){
      const result:Vector3[][]=[];
      for(const {body,m,pos,q} of members){
        if(body!==b) continue;
        if(m.sphereRadius) return [];
        for(const vertices of m.pieces??hulls(m)){
          const points:Vector3[]=[];
          for(let i=0;i<vertices.length;i+=3){
            const d=new Vector3().fromArray(vertices,i).multiplyScalar(M).applyQuaternion(q)
              .add(pos).add(b.origin).sub(base);
            points.push(d.addScaledVector(axis,-d.dot(axis)));
          }
          result.push(points);
        }
      }
      return result;
    }
    const inner=radialCells(shaft);
    if(!inner.length) continue;
    let radius=0;
    for(const points of inner) for(const p of points) radius=Math.max(radius,p.length());
    for(const slide of axes){
      const j=slide.joint!;
      if(j.kind!=='slider'||j.axialLoadN===undefined||!slide.parent?.cluster.grounded||
          vec(j.axisWorld).cross(axis).length()>1e-10) continue;
      const outer=radialCells(slide);
      if(outer.length && outer.every(points=>{
        const normal=points.reduce((sum,p)=>sum.add(p),new Vector3()).normalize();
        return points.every(p=>normal.dot(p)>radius+.005*M);
      })) exclude(shaft,slide);
    }
  }
  const pairs = [...excluded].map(key => {
    const [a,b] = key.split(' ');
    return `<exclude body1="${a}" body2="${b}"/>`;
  });
  const xml = `<mujoco>
    <compiler angle="radian" autolimits="true" usethread="false"/>
    <option timestep="${MJ_DT}" integrator="${linked?'implicit':'implicitfast'}" gravity="0 -9.81 0" solver="Newton" ${rolling?'cone="elliptic" impratio="3"':''} iterations="60" tolerance="1e-12"/>
    <size memory="24M"/>
    <default><geom friction=".035 .00005 .00001" ${contact}/></default>
    <asset>${assets.join('')}</asset>
    <worldbody><geom name="ground" type="plane" size="0 0 .001" quat="1 -1 0 0"/>${tree}</worldbody>
    <contact>${pairs.join('')}</contact>
    <tendon>${tendons.join('')}</tendon>
    <equality>${equalities.join('')}</equality>
    <actuator>${motors.join('')}</actuator>
  </mujoco>`;
  return {xml,rolling,cables,owners,members,drives,axes};
}
