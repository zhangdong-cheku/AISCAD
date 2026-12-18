import { compound, cylinder, series, tau, type Pt } from './contactGeometry';
import {p, type TransmissionRig, X} from './transmissionRig';

const {sin,cos,PI,hypot} = Math;
const point=(x:number,r:number,a:number):Pt=>[x,r*cos(a),r*sin(a)];

// Sweep one pitch of each start. The identical sectors are also the
// convex collision cells. Repetition is expanded by OpenSCAD and MuJoCo.
function thread(name:string,core:Pt[][],steps:number,half:number,pitch:number,starts:number,
                profile:number[][],phase=0) {
  const pieces=series(starts,j=>series(steps,i=>[i-.0002,i+1.0002].flatMap(k=>{
    const u=k/steps-.5;
    return profile.map(([r,x])=>point((u+phase)*pitch+x,r,tau*(u+j)/starts));
  }))).flat();
  const src=compound(name,[...core,...pieces]);
  let start=-1;
  for(let i=0;i<=core.length;i++) start=src.indexOf('polyhedron(',start+1);
  return src.slice(0,start)+'for(t=[-'+half+':'+half+']) translate([t*'+pitch+',0,0]){\n'+
    src.slice(start).replace('\n    }','\n}\n    }');
}

const ballR=1.45, orbit=6.2, ballPitch=5, shaftR=5.92;

// One-turn internal return. The nut groove rises over the land and
// crosses a pitch. This function is used only to create the solids and
// to pack the balls initially. There is no motion path in the solver.
function groove(a:number){
  const u=a-PI;
  const t=Math.max(-1,Math.min(1,u/1.14));
  const s=(2+3*t-t*t*t)/4;
  const lift=1.52*(1+cos(t*PI))/2;
  return {x:ballPitch*(u/tau+.5-s),r:orbit+lift, lift};
}

function ballNut(){
  const segments=72;
  const cells=series(segments,i=>[-1,1].map(side=>[i-.001,i+1.001].flatMap(k=>{
    const a=k*tau/segments;
    const {x,r,lift}=groove(a);
    const top=r+ballR*Math.SQRT2+.032+.17*lift;
    const bottom=shaftR+.13;
    const edge=side*7.5;
    return [[x,top],[x+side*(top-bottom),bottom],[edge,bottom],[edge,10.7],[x,10.7]]
      .map(([xx,rr])=>point(xx,rr,a));
  }))).flat();
  for(let i=-14;i<14;i++) for(const s of [-1,1]) cells.push([i-.002,i+1.002].flatMap(k=>{
    const a=PI+k*tau/segments, {x,lift}=groove(a);
    return [shaftR+.14,8.8].flatMap(rad=>[1.56+.08*lift,3.2].map(w=>point(x+s*w,rad,a)));
  }));
  // A small bridge clears the screw major diameter and supports
  // unloaded balls as they cross the crest at the return.
  for(let i=-3;i<3;i++) cells.push([i-.002,i+1.002].flatMap(k=>{
    const a=PI+k*tau/segments;
    return [5.97,6.18-.018*k*k].flatMap(rad=>[-2.5,2.5].map(x=>point(x,rad,a)));
  }));
  return compound('rt_compound_ballnut',cells);
}

function balls(count:number){
  const n=1440;
  const path=series(n+1,i=>{
    const a=tau*i/n, {x,r}=groove(a);
    return point(x,r,a);
  });
  const lengths=[0];
  for(let i=1;i<=n;i++) lengths.push(lengths[i-1]+hypot(...path[i].map((v,j)=>v-path[i-1][j])));
  return series(count,i=>path[lengths.findIndex(l=>l>=i*lengths[n]/count)]);
}

export function ballScrewRig(r:TransmissionRig){
  const seat=orbit-ballR*Math.SQRT2-.018;
  const core=4.54;
  const flank=(radius:number)=>ballPitch/2-(radius-seat);
  const shaft=thread('rt_compound_ballshaft',[cylinder(core,86,0,64)],48,6,ballPitch,1,
    [[core-.02,-flank(core-.02)],[shaftR,-flank(shaftR)],[shaftR,flank(shaftR)],[core-.02,flank(core-.02)]],.5);
  r.add(
    p('bs_screw','rt_compound_ballshaft.scad','滚珠丝杠轴','rt_compound_ballshaft();',
      0,0,20,'#94a3b8',[0,0,0],shaft),
    p('bs_nut','rt_compound_ballnut.scad','内循环滚珠螺母','rt_compound_ballnut();',
      -10,0,20,'#2563eb',[0,0,0],ballNut())
  );
  r.motor('bs_screw',60,X,[-60,0,20],12,.1);
  Object.assign(r.sim.actuators.input,{stallTorqueNm:.016});
  r.slide('bs_nut',X,-2,21);
  r.sim.axialLoad={joint:r.sim.joints[r.sim.joints.length-1].id,newtons:1.2};
  r.sim.inspection={covers:['bs_nut'],enabled:true};
  r.sim.concaveIds=['bs_screw','bs_nut'];
  balls(13).forEach(([x,y,z],i)=>{
    const id='bead_'+i;
    r.add(p(id,'solid_sphere.scad','滚珠 '+(i+1),'solid_sphere(r='+ballR+');',
      -10+x,y,20+z,i===0?'#dc2626':'#f59e0b'));
    r.sim.concaveIds.push(id);
    r.free(id);
  });
}

// A four-start screw and four-start nut use the same pitch as each
// single-start roller. No velocity relationship is sent to the engine.
export function rollerScrewRig(r:TransmissionRig,spur:string,ring:string,sleeve:string){
  const pitch=1.6, start=-4*pitch, z=19;
  const profile=(radius:number,sign=1)=>[
    [radius-.50*sign,-.666],[radius+.37*sign,-.101],
    [radius+.37*sign,.101],[radius-.50*sign,.666],
  ];
  const shaft=thread('rt_compound_main',[cylinder(5.55,78,0,48)],8,7,pitch,4,profile(6));
  const tube=series(56,i=>[i-.001,i+1.001].flatMap(k=>[12.45,14.3].flatMap(rad=>
    [-9,9].map(x=>point(x,rad,k*tau/56)))));
  const outer=thread('rt_compound_outer',tube,14,4,pitch,4,profile(12,-1),.5);
  // The journal ends lie in unthreaded sections, clear of the input shaft.
  const rolls=series(2,i=>thread('rt_compound_roll'+i,
    [cylinder(2.55,10,0,36),cylinder(1.45,38,-7.5)],18,2,pitch,1,profile(3),i*.5));
  const support=`module rt_journal_plate() {
    difference(){
      cylinder(r=11.5,h=1.8,center=true,$fn=72);
      cylinder(r=6.8,h=3,center=true,$fn=48);
      for(i=[0:5]) rotate([0,0,60*i]) translate([0,9,0])
        cylinder(r=1.5,h=3,center=true,$fn=24);
    }
  }`;
  const ringWithPhase=ring.replace('linear_extrude(height=h','rotate([0,0,180/teeth]) linear_extrude(height=h');
  r.add(
    p('rs_screw','rt_compound_main.scad','四头主丝杠','rt_compound_main();',0,0,z,'#f59e0b',[0,0,0],shaft),
    p('rs_nut','rt_compound_outer.scad','四头内螺纹螺母','rt_compound_outer();',start,0,z,'#2563eb',[0,0,0],outer),
    p('rs_ring','rt_internal.scad','同步内齿圈','rt_internal(teeth=48,mod=0.5,h=3.4,wall=1.7);',start-24,0,z,'#475569',[0,90,0],ringWithPhase),
    p('rs_shell','rt_roller_ring.scad','螺母连接套','rt_roller_ring(r=15,bore=13.7,h=17);',start-16,0,z,'#475569',[0,90,0],sleeve),
    p('rs_carrier','rt_journal_plate.scad','六孔滚柱保持架','rt_journal_plate();',start+10,0,z,'#22c55e',[0,90,0],support)
  );
  r.motor('rs_screw',60,X,[-56,0,z],12,.16);
  r.weld('rs_nut','rs_ring','rs_shell');
  r.slide('rs_nut',X,-1,14);
  r.sim.axialLoad={joint:r.sim.joints[r.sim.joints.length-1].id,newtons:1.2};
  r.hinge('rs_carrier',X,undefined,'rs_nut',1e-7);
  r.sim.inspection={covers:['rs_nut','rs_shell'],enabled:true};
  r.sim.concaveIds=['rs_screw','rs_nut','rs_ring','rs_shell','rs_carrier'];
  for(let i=0;i<6;i++){
    const a=tau*i/6,y=9*cos(a),h=z+9*sin(a),id='rs_r'+(i+1);
    const module='rt_compound_roll'+(i%2);
    r.add(
      p(id,module+'.scad','单头滚柱 '+(i+1),module+'();',start,y,h,i===0?'#e11d48':'#0ea5e9',[0,0,0],rolls[i%2]),
      p(id+'_end','rt_spur_gear.scad','滚柱端齿 '+(i+1),'rt_spur_gear(teeth=12,mod=0.5,thickness=2.5,bore=2.9);',
        start-24,y,h,'#10b981',[0,90,0],spur)
    );
    r.weld(id,id+'_end');
    r.hinge(id,X,undefined,'rs_carrier',1e-8);
    // Journal permits float. The cage cannot bypass the outer thread
    // and pull the nut by the hinge when the roller flanks separate.
    r.sim.joints[r.sim.joints.length-1].axialFloatMm=.65;
    r.sim.concaveIds.push(id,id+'_end');
  }
}
