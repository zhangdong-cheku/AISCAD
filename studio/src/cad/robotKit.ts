import type { ScadPartFile } from './scadLibrary';
import type { CadProjectDesign, ScadPlacement } from './model';
import { createDefaultMotorConfig, createDefaultSimCase, type SimCase, type SimJointDef, type SimTransmissionDef } from './simCase';

// 0.8 mm module, 20° involute flanks, 0.08 mm backlash per side.
// Gear bodies have independent shafts with running clearances in both covers.
function reducer(motor: boolean): ScadPartFile {
  const name = motor ? 'kit_gearmotor' : 'kit_gearbox';
  const teeth = motor ? 10 : 14;
  const ratio = motor ? 3 : 2;
  const spacing = (teeth + teeth * ratio) * .4;
  return {
    file: name + '.scad', icon:'gear', category: motor ? 'actuator' : 'robot_drive',
    label: motor ? '带壳减速电机 3∶1' : '带壳齿轮减速器 2∶1',
    summary: '完整减速器，含箱体、螺钉、轴套、齿轮副与输入输出轴。调高上盖观察内部，改变输入角度观察减速。' + (motor ? ' 支持仿真驱动。' : ''),
    source: `module ${name}(shaft_len=10, cover_lift=0, input_angle=0) {
  $fn=40;
  role=${motor ? 'is_undef($sim_part) ? "all" : $sim_part' : '"all"'};
  lift=max(0,cover_lift);
  span=${spacing};
  pins=[[-13,-13],[-13,13],[25,-13],[25,13]];
  function inv(a)=tan(a)*180/PI-a;
  function polar(r,a)=[r*cos(a),r*sin(a)];
  module gear(n) {
    p=0.4*n; b=p*cos(20); root=p-1; tip=p+0.8;
    function pt(i,side)=let(r=max(root,b)+(tip-max(root,b))*i/6,
      a=90/n+inv(20)-inv(acos(b/r))-0.08/p*180/PI) polar(r,side*a);
    linear_extrude(height=6,convexity=8)
      union() {
        circle(r=root,$fn=4*n);
        for(k=[0:n-1]) rotate(k*360/n)
          polygon(concat([polar(root-0.35,-90/n)],[for(i=[0:6]) pt(i,-1)],
            [for(i=[6:-1:0]) pt(i,1)],[polar(root-0.35,90/n)]));
      }
  }
  module shell(z,h,inset=0) {
    translate([0,0,z]) hull() for(p=pins)
      translate(p) cylinder(h=h,r=3-inset);
  }
  module bores() {
    for(x=[0,span]) translate([x,0,-3]) cylinder(r=x==0?2.75:2.2,h=22);
    for(p=pins) translate([p[0],p[1],-1]) cylinder(h=18,r=1.15);
  }
  if(role!="rotor") {
    color("#147989") difference() {
      union() {
        difference(){shell(0,11); shell(2.5,11,2);}
        for(p=pins) translate(p) cylinder(r=2.45,h=11);
        for(x=[0,span]) translate([x,0,-1]) cylinder(r=3.6,h=4.5);
      }
      bores();
    }
    translate([0,0,lift]) {
      color("#2ab3b0") difference() {
        union(){
          shell(11,3);
          for(x=[0,span]) translate([x,0,10]) cylinder(h=6,r=3.6);
        }
        bores();
      }
      color("#52667a") for(p=pins) translate(p) {
        cylinder(r=1,h=14.5); translate([0,0,14]) cylinder(h=1.4,r=1.85,$fn=6);
      }
    }
    ${motor ? 'color("#667989") translate([span,0,-20]) cylinder(h=19,r=9);' : ''}
    color("#f4a125") translate([span,0,0]) rotate([0,0,input_angle]) {
      translate([0,0,-${motor ? 3 : 12}]) cylinder(r=2,h=${motor ? 18 : 27});
      translate([0,0,3.75]) gear(${teeth});
    }
  }
  if(role!="stator") color("#d4e2e8") rotate([0,0,-input_angle/${ratio}]) {
    translate([0,0,3.75]) rotate([0,0,180/${teeth*ratio}]) gear(${teeth*ratio});
    difference() {
      translate([0,0,-0.5]) cylinder(r=2.5,h=16.5+min(32,max(4,shaft_len)));
      translate([-3,1.9,16]) cube([6,2,34]);
    }
  }
}`,
  };
}

export type Axis = 'X'|'Y'|'Z';
export const SOURCE_X=-75, DEST_X=75, ROW=40, HOME=84, SIDE=24, PAD=46;
export const CARGO=['#fb8125','#9862db'];
export const MOTOR_COLORS={X:'#1881c8',Y:'#139785',Z:'#f2ad2b'};
export const stages = [
  ['铺好工作台','左边放两个小方块，右边的绿框是它们的目的地。'],
  ['搭起机架','四根立柱撑起两条长轨道。拖动画面，从侧面看看。'],
  ['装上滑台','横梁沿 Y 轴前后走，滑台沿 X 轴左右走。'],
  ['装三台减速电机','蓝色管左右，绿色管前后，黄色管升降。'],
  ['接上磁吸头','吸头对准橙块。降到 24 毫米，再打开磁铁。'],
];

type Vec = [number,number,number];
type Primitive = {p: Vec; size: Vec; color:string; round?:boolean};
export type KitItem = {part:ScadPartFile; stage:number; p:Vec; shapes:Primitive[]; motor?:Axis; rx?:number; cargo?:number};
const box=(color:string,p:Vec,...size:Vec):Primitive=>({p,color,size});
const rod=(color:string,p:Vec,r:number,h:number):Primitive=>({p,color,size:[r,r,h],round:true});
const dark='#264563', blue='#3c7098', silver='#bdd3df', white='#f9fcff';
function piece(name:string,label:string,stage:number,p:Vec,shapes:Primitive[],cargo?:number):KitItem {
  const source=`module kit_${name}() {\n`+shapes.map(({p,size,color,round})=>
    `  color("${color}") translate([${p}]) `+(round ? `cylinder(r=${size[0]},h=${size[2]},center=true,$fn=32);` : `cube([${size}],center=true);`)
  ).join('\n')+'\n}';
  return {stage,p,shapes,cargo,part:{file:`kit_${name}.scad`,label,source,category:'robot_drive',icon:cargo!=null?'rounded-box':'bracket',summary:'搬运机器人套件 / '+label}};
}
const table = piece('bench','搬运工作台',1,[0,0,0],[
  box(dark,[0,0,-6],296,204,10),box('#e0eef4',[0,0,-1.5],290,198,3),
  ...[-1,1].flatMap(sign=>[-1,1].flatMap(row=>{
    const x=sign*DEST_X,y=ROW*row,color=sign>0?'#00ab78':'#708da8';
    return [box(sign>0?'#acf1cf':'#cbdde9',[x,y,.05],PAD,PAD,.1),
      ...[-1,1].flatMap(s=>[box(color,[x+s*(PAD/2-1),y,.15],2,PAD,.2),box(color,[x,y+s*(PAD/2-1),.15],PAD,2,.2)])];
  })),
]);
const frame=piece('frame','双轨龙门架',2,[0,0,0],[-121,121].flatMap(x=>[
  ...[-84,84].flatMap(y=>[box(dark,[x,y,6],26,24,12),box(blue,[x,y,72],14,14,128),
    box(silver,[x,y-7,73],5,1,120),box(dark,[x,y,132],20,20,12)]),
  box(blue,[x,0,145],16,194,14),box(silver,[x,0,154],8,190,5)
]));
const bridge=piece('bridge','Y 轴移动横梁',3,[0,-ROW+18,0],[
  ...[-121,121].map(x=>box(dark,[x,0,161],24,30,10)),
  box(blue,[0,0,173],262,15,16),box(silver,[0,-8,173],252,3,6),
  box(white,[0,0,182],242,6,3)
]);
const carriage=piece('slide','X 轴滑台',3,[SOURCE_X,-ROW,0],[
  box(dark,[0,5,167],38,13,38),box(white,[0,16,188],38,28,9),box(blue,[0,0,151],28,24,7)
]);
const gearMotor=reducer(true);
const motor=(axis:Axis,p:Vec,rx:number):KitItem=>({part:gearMotor,p,rx,stage:4,motor:axis,shapes:[]});
export const KIT:KitItem[]=[table,frame,bridge,carriage,
  motor('Y',[-121,78,176],180),motor('X',[111,-ROW+18,201],180),
  motor('Z',[SOURCE_X,-ROW-22,170],-90),
  piece('magnet','伸缩式电磁吸头',5,[SOURCE_X,-ROW,HOME],[
    box(silver,[0,0,74],9,10,124),box(dark,[0,-5,74],4,1,112),
    rod(blue,[0,0,17],8,8),rod('#ffb32d',[0,0,10],13,10),rod(dark,[0,0,2.5],14,5)
  ]),
  ...CARGO.map((color,i)=>piece('cube'+i,i?'紫色磁性方块':'橙色磁性方块',1,[SOURCE_X,i?ROW:-ROW,SIDE/2],[
    box(color,[0,0,-1],SIDE,SIDE,SIDE-2),box('#adbfc9',[0,0,11],20,20,2),
    box(white,[0,-12,0],14,.3,5),box(color,[0,-12.2,0],8,.2,2)
  ],i)),
  ...[ROW,-ROW].map(y=>piece('target','目标框',1,[DEST_X,y,0],[-1,1].flatMap(sign=>[
    box('#0dba7c',[sign*(PAD/2-1),0,.3],2,PAD,.6),
    box('#0dba7c',[0,sign*(PAD/2-1),.3],PAD,2,.6)
  ])))
];
export const ROBOT_PARTS=[reducer(false),gearMotor,...new Map(KIT.filter(t=>!t.motor).map(t=>[t.part.file,t.part])).values()];

// Keep IDs stable across the build. The two blocks are present even at stage 1.
function kitPlacements(stage:number):ScadPlacement[] {
  return KIT.map(({part,p:[x,y,z],rx,motor},i)=>({
    id:'gantry_'+i, file:part.file,label:i===10?'橙块目标框':i===11?'紫块目标框':motor?motor+' 轴减速电机':part.label,source:part.source,
    call:part.file.slice(0,-5)+'();', x,y,z,rx:rx||0,ry:0,rz:0,hole:false,
    color:i===0?'#c8d8e4':i===1?'#557690':i===2?'#467dae':motor?MOTOR_COLORS[motor]:KIT[i].shapes[0].color,
  })).filter((_,i)=>KIT[i].stage<=stage);
}

// The workplane uses Three.js Y up, so CAD X/Y/Z map to X/Z/Y.
// Each motor drives a prismatic joint with 60 mm travel per output revolution.
const id=(i:number)=>'gantry_'+i;
const axes: {name:Axis; parent:number; child:number; motor:number; axis:Vec; shaft:Vec; limits:VecPair}[]=[
  {name:'Y',parent:1,child:2,motor:4,axis:[0,0,1],shaft:[0,-1,0],limits:[-20,100]},
  {name:'X',parent:2,child:3,motor:5,axis:[1,0,0],shaft:[0,-1,0],limits:[-15,165]},
  {name:'Z',parent:3,child:7,motor:6,axis:[0,1,0],shaft:[0,0,1],limits:[-60,14]},
];
type VecPair=[number,number];
const worldPoint=([x,y,z]:Vec):Vec=>[x,z,y];

// Editable timeline keyframes [seconds, RPM] or [seconds, magnet switch].
// Symmetric 0.10 s ramps limit acceleration. No keyframe writes a part pose.
const single:Record<number,VecPair[]>={
  4:[[0,0],[5.1,0],[5.2,80],[6.1,80],[6.2,0]],
  5:[[0,0],[2.9,0],[3,75],[4.9,75],[5,0]],
  6:[[0,0],[.1,0],[.2,-60],[1.1,-60],[1.2,0],[1.6,0],[1.7,60],[2.6,60],[2.7,0],
     [6.5,0],[6.6,-60],[7.4,-60],[7.5,0],[7.9,0],[8,60],[8.8,60],[8.9,0]],
  7:[[0,0],[1.3,0],[1.35,1],[7.65,1],[7.7,0]],
};
const second:Record<number,VecPair[]>={
  4:[[16.3,0],[16.4,-80],[17.3,-80],[17.4,0]],
  5:[[9.1,0],[9.2,-75],[11.1,-75],[11.2,0],[14.1,0],[14.2,75],[16.1,75],[16.2,0]],
  6:[[11.3,0],[11.4,-60],[12.3,-60],[12.4,0],[12.8,0],[12.9,60],[13.8,60],[13.9,0],
     [17.7,0],[17.8,-60],[18.6,-60],[18.7,0],[19.1,0],[19.2,60],[20,60],[20.1,0]],
  7:[[12.5,0],[12.55,1],[18.85,1],[18.9,0]],
};
function assembly(lesson:1|2,stage:number):SimCase {
  const joints:SimJointDef[]=[], transmissions:SimTransmissionDef[]=[];
  const sim:SimCase={...createDefaultSimCase(),autoConnect:false,groundEnabled:false,concaveMode:'convex',
    groundedIds:[0,1,10,11].filter(n=>KIT[n].stage<=stage).map(id),joints,transmissions};
  for(const {name,parent,child,motor,axis,shaft,limits} of axes){
    if(stage>=KIT[child].stage)joints.push({
      id:'guide_'+name,kind:'slider',label:name+' 轴导轨',partA:id(parent),partB:id(child),
      anchorWorld:worldPoint(KIT[child].p),axisWorld:axis,limitsEnabled:true,limitMin:limits[0],limitMax:limits[1]
    });
    if(stage<4)continue;
    joints.push({id:'mount_'+name,kind:'weld',label:name+' 轴电机座',partA:id(parent),
      partB:id(motor),roleB:'stator',anchorWorld:worldPoint(KIT[motor].p),axisWorld:shaft});
    sim.actuators[id(motor)]=createDefaultMotorConfig({targetRpm:0,stallTorqueNm:0.6});
    if(stage>=KIT[child].stage)transmissions.push({
      id:'drive_'+name,kind:'rack_pinion',label:name+' 轴 · 60 mm/转',partA:id(motor),roleA:'rotor',partB:id(child),
      ratio:60/(2*Math.PI),axisAWorld:shaft,axisBWorld:axis,disablePairCollision:true,drive:{mode:'servo'}
    });
  }
  // Convex hulls fill the open gantry and guide slots. Exclude those internal
  // overlaps, retaining contact between the tip, payloads and work surface.
  const members=[1,2,3,4,5,6,7].filter(n=>KIT[n].stage<=stage);
  sim.disabledCollisionPairs=members.flatMap((n,i)=>[
    ...members.slice(i+1),...(n===1?[8,9]:[])
  ].map(m=>[id(n),id(m)] as [string,string]));
  if(stage===stages.length){
    sim.grippers=[{toolId:id(7),gapMm:2.5,toleranceMm:6,targets:(lesson===1?[8]:[8,9]).map(n=>({partId:id(n),goalId:id(n+2)}))}];
    sim.timeline={enabled:true,loop:false,durationSec:lesson===1?9.5:20.7,
      tracks:[4,5,6,7].map(n=>({actuatorId:id(n),keyframes:[...single[n],...(lesson===2?second[n]:[])].map(([timeSec,value])=>({timeSec,value}))}))};
  }
  return sim;
}
const titles=['三轴搬运机器人 · 单块搬运','三轴搬运机器人 · 连续分拣'];
export function robotDesign(lesson:1|2=1,stage=stages.length):CadProjectDesign {
  return {title:titles[lesson-1],script:null,parts:[],shapes:[],
    placements:kitPlacements(stage),simCase:assembly(lesson,stage)};
}
export function robotLesson(design:CadProjectDesign):1|2 {
  return design.title===titles[1] || (design.simCase?.grippers?.[0]?.targets.length??0)>1 ? 2 : 1;
}
export function robotBuildStage(placements:readonly ScadPlacement[]):number {
  const byId=new Map(placements.map(p=>[p.id,p.file]));
  if(byId.size!==placements.length)return 0;
  return stages.findIndex((_,i)=>{
    const parts=kitPlacements(i+1);
    return placements.length===parts.length && parts.every(p=>byId.get(p.id)===p.file);
  })+1;
}

// Old projects keep their editable CAD placements. Never evaluate their program.
export function migrateRobot(d:CadProjectDesign):CadProjectDesign {
  const legacy=d.simCase?.robotProgram;
  if(!legacy)return d;
  const existing=new Map(d.placements.map(p=>[p.id,p]));
  const stage=stages.findIndex((_,i)=>{
    const parts=kitPlacements(i+1).filter(p=>p.file!=='kit_target.scad');
    return parts.length===existing.size && parts.every(p=>existing.get(p.id)?.file===p.file);
  })+1;
  if(!stage)return d;
  const next=robotDesign((legacy.match(/magnet\s*\(\s*true/g)?.length??0)>1?2:1,stage);
  return {...d,title:next.title,placements:next.placements.map(p=>existing.get(p.id)??p),simCase:next.simCase};
}
