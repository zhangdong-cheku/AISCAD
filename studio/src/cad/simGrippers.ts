import RAPIER from '@dimforge/rapier3d-compat';
import { evaluateTimelineTrack, type SimGripperDef, type SimTimelineDef } from './simCase';
import type { SimGripTelemetry } from './simProtocol';

interface Bounds {
  body:RAPIER.RigidBody;
  center:RAPIER.Vector;
  hx:number;
  hy:number;
  hz:number;
}
interface Tool {
  spec:SimGripperDef;
  state:SimGripTelemetry;
  joint?:RAPIER.ImpulseJoint;
  initialHeight:Map<string,number>;
  settled:Map<string,number>;
  lifted:Set<string>;
}

// The joint preserves the *current* relative pose. The payload never snaps
// to a scripted location, and retains its momentum on release.
function attach(world:RAPIER.World,a:RAPIER.RigidBody,b:RAPIER.RigidBody){
  const qa=a.rotation(),q=b.rotation();
  const {x,y,z,w}={x:-qa.x,y:-qa.y,z:-qa.z,w:qa.w};
  const relative={
    x:w*q.x+x*q.w+y*q.z-z*q.y, y:w*q.y-x*q.z+y*q.w+z*q.x,
    z:w*q.z+x*q.y-y*q.x+z*q.w, w:w*q.w-x*q.x-y*q.y-z*q.z
  };
  const p=a.translation(),t=b.translation();
  const u=t.x-p.x,v=t.y-p.y,r=t.z-p.z;
  const dx=2*(y*r-z*v),dy=2*(z*u-x*r),dz=2*(x*v-y*u);
  const offset={x:u+w*dx+y*dz-z*dy,y:v+w*dy+z*dx-x*dz,z:r+w*dz+x*dy-y*dx};
  const joint=world.createImpulseJoint(RAPIER.JointData.fixed(offset,relative,
    {x:0,y:0,z:0},{x:0,y:0,z:0,w:1}),a,b,true);
  joint.setContactsEnabled(false);
  return joint;
}

/** Generic vertical pick-up tool. Bounds in mm, solver velocities in cm/s. */
export class MagneticGrippers {
  private tools:Tool[];
  constructor(private world:RAPIER.World,specs:SimGripperDef[],private bounds:(id:string)=>Bounds|undefined){
    this.tools=specs.map(spec=>({
      spec,state:{toolId:spec.toolId,powered:false,tipMm:[0,0,0],delivered:[]},
      initialHeight:new Map(spec.targets.map(t=>[t.partId,bounds(t.partId)?.center.y??0])),
      lifted:new Set(),settled:new Map()
    }));
  }

  step(timeline:SimTimelineDef|undefined,time:number,dt:number){
    for(const tool of this.tools){
      const {spec,state}=tool;
      const head=this.bounds(spec.toolId);
      if(!head)continue;
      const track=timeline?.enabled && timeline.tracks.find(t=>t.actuatorId===spec.toolId);
      const t=timeline?.loop && timeline.durationSec>0 ? time%timeline.durationSec : time;
      state.powered=!!track && (evaluateTimelineTrack(track,t)??0)>=.5;
      const bottom=head.center.y-head.hy;
      state.tipMm=[head.center.x,bottom,head.center.z];
      if(!state.powered && tool.joint){
        this.world.removeImpulseJoint(tool.joint,true);
        tool.joint=undefined;
        state.heldId=undefined;
      }
      state.delivered=[];
      for(const {partId,goalId} of spec.targets){
        const part=this.bounds(partId);
        if(!part || !part.body.isDynamic() || part.body===head.body)continue;
        const c=part.center, gap=bottom-c.y-part.hy;
        if(state.powered && !tool.joint && gap>=-1 && gap<=spec.gapMm &&
          Math.hypot(head.center.x-c.x,head.center.z-c.z)<=spec.toleranceMm &&
          !this.tools.some(other=>other.state.heldId===partId)){
          tool.joint=attach(this.world,head.body,part.body);
          state.heldId=partId;
        }
        if(state.heldId===partId && c.y>(tool.initialHeight.get(partId)??0)+5)tool.lifted.add(partId);
        if(!goalId || !tool.lifted.has(partId))continue;
        const goal=this.bounds(goalId);
        if(!goal)continue;
        const speed=part.body.linvel();
        const inside=state.heldId!==partId && Math.abs(c.x-goal.center.x)+part.hx<=goal.hx &&
          Math.abs(c.z-goal.center.z)+part.hz<=goal.hz &&
          Math.abs(c.y-part.hy-goal.center.y-goal.hy)<=2 &&
          Math.hypot(speed.x,speed.y,speed.z)<.5;
        const elapsed=inside?(tool.settled.get(partId)??0)+dt:0;
        tool.settled.set(partId,elapsed);
        if(elapsed>=.3)state.delivered.push(partId);
      }
    }
  }
  snapshot(){ return this.tools.map(tool=>({...tool.state})); }
}
