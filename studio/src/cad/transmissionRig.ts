import type { CadProjectDesign, ScadPlacement } from './model';
import { BUILTIN_SCAD_PARTS } from './scadLibrary';
import { ROBOT_TRANSMISSION_PARTS } from './robotTransmissionParts';
import { SIM_ACTUATOR_PARTS } from './simActuatorParts';
import { createDefaultMotorConfig, createDefaultSimCase, type SimJointDef } from './simCase';

type Point = [number, number, number];
type Board = [width: number, depth: number, centerX?: number];
export const X: Point = [1, 0, 0];
export const Y: Point = [0, 1, 0];
export const Z: Point = [0, 0, 1];

const parts = [...BUILTIN_SCAD_PARTS, ...ROBOT_TRANSMISSION_PARTS, ...SIM_ACTUATOR_PARTS];
const FRAME = 'base_plate';
const MOTOR = 'input';

// SCAD (X, Y, Z) -> workplane (X, Z, Y). Keep all lesson dimensions in CAD millimetres.
function world([x, y, z]: Point): Point {
  return [x, z, y];
}

export function p(
  id: string, file: string, label: string, call: string,
  x: number, y: number, z: number, color: string, [rx, ry, rz]: Point = [0, 0, 0],
  source = parts.find((part) => part.file === file)?.source
): ScadPlacement {
  if (!source) throw new Error(`Missing robot transmission part: ${file}`);
  return { id, file, label, source, call, x, y, z, rx, ry, rz, color, hole: false };
}

export function bearing(id: string, label: string, [x, y, z]: Point, bore: number, w = 7, height = z + 5) {
  return p(id, 'rt_bearing.scad', label,
    `rt_bearing(w=${w}, d=${bore + 9}, h=${height}, bore=${bore}, dz=${z - 3 - height/2});`,
    x, y, 3 + height/2, '#475569', [0, 0, 0],
    `module rt_bearing(w=7, d=18, h=20, bore=10, dz=0) {
  difference() {
    cube([w,d,h], center=true);
    translate([0,0,dz]) rotate([0,90,0]) cylinder(h=w+2,d=bore,center=true,$fn=32);
  }
}`);
}

export function shaftPin(id: string, label: string, x: number, y: number, h = 16, r = 2.3): ScadPlacement {
  return p(id, 'solid_cylinder.scad', label, `solid_cylinder(h=${h}, r=${r});`, x, y, 3 + h / 2, '#94a3b8');
}

/** Only constructs editable CAD parts and stored constraints. No per-lesson runtime. */
export class TransmissionRig {
  readonly sim = createDefaultSimCase();
  private lift = 0;
  private loose=new Set<string>();

  free(id:string){ this.loose.add(id); }

  constructor(private readonly board: Board, readonly placements: ScadPlacement[]) {
    const [w, d, x = 0] = board;
    placements.unshift(p(FRAME, 'solid_box.scad', '演示底板', `solid_box(w=${w}, d=${d}, h=3);`, x, 0, 1.5, '#64748b'));
    this.sim.autoConnect = false;
    this.sim.engine = 'mujoco';
    this.sim.concaveMode = 'convex';
    this.sim.groundedIds = [FRAME];
    this.sim.disabledCollisionPairs = [];
  }

  private part(id: string) {
    const part = this.placements.find((item) => item.id === id);
    if (!part) throw new Error(`Missing transmission part: ${id}`);
    return part;
  }

  add(...items: ScadPlacement[]) {
    this.placements.push(...items);
  }

  private joint(kind: SimJointDef['kind'], partA: string, partB: string, axis = Z, pivot?: Point, limits?: [number, number]) {
    const { x, y, z, label } = this.part(partB);
    this.sim.joints.push({
      id: `${kind}_${partA}_${partB}`, kind, partA, partB, label,
      ...(partA === MOTOR && { roleA: 'rotor' }),
      ...(partB === MOTOR && { roleB: 'stator' }),
      axisWorld: world(axis), anchorWorld: world(pivot ?? [x, y, z]),
      ...(limits && { limitsEnabled: true, limitMin: limits[0], limitMax: limits[1] }),
    });
  }

  weld(parent: string, ...children: string[]) {
    for (const child of children) this.joint('weld', parent, child);
  }

  hinge(child: string, axis = Z, pivot?: Point, parent = FRAME, damping?: number) {
    this.joint('hinge', parent, child, axis, pivot);
    if (damping !== undefined) this.sim.joints[this.sim.joints.length - 1].damping = damping;
  }

  ball(parent:string,child:string,pivot?:Point){
    this.joint('ball',parent,child,Z,pivot);
  }

  planar(child:string,axis:Point){
    this.hinge(child,axis);
    Object.assign(this.sim.joints[this.sim.joints.length-1],{planar:true,damping:1e-9});
  }

  spring(stiffness:number,springRef:number,damping:number){
    Object.assign(this.sim.joints[this.sim.joints.length-1],{stiffness,springRef,damping});
  }

  slide(child: string, axis: Point, min: number, max: number,parent=FRAME) {
    this.joint('slider', parent, child, axis, undefined, [min, max]);
  }

  clearance(part: string, ...others: string[]) {
    for (const other of others) this.sim.disabledCollisionPairs!.push([part, other]);
  }

  // Mount the N20 below the deck for a vertical shaft, or on a riser for a horizontal shaft.
  motor(load: string, targetRpm: number, axis: Point, [x, y, z]: Point, shaft: number, sineFreqHz?: number) {
    const rotation: Point = axis === Z ? [90, 0, 0] : axis === X ? [0, 0, -90] : [0, 0, 0];
    this.add(p(MOTOR, 'sim_electric_motor.scad', 'N20 输入电机',
      `sim_electric_motor(motor_preset="N20", shaft_len=${shaft});`, x, y, z, '#eab308', rotation));
    this.sim.actuators[MOTOR] = createDefaultMotorConfig({
      targetRpm, stallTorqueNm: 0.035,
      ...(sineFreqHz && { controlMode: 'sine', sineFreqHz }),
    });
    if (axis===Z && load!=='ecc_shaft') {
      const bore=load==='crank_bar'||load==='para_left'?3.6:5;
      const height= Math.min(shaft-5.5, this.part(load).z+2.5-3.5);
      this.add(p('adapter','rt_adapter.scad','电机轴套','rt_adapter(d='+bore+',h='+height+');',
        x,y,3.5+height/2,'#cbd5e1',[0,0,0],
        `module rt_adapter(d,h){difference(){
          cylinder(d=d,h=h,center=true,$fn=32);
          cylinder(d=3,h=h+1,center=true,$fn=32);
        }}`));
      this.weld(MOTOR,'adapter');
      this.weld('adapter',load);
    } else this.weld(MOTOR,load);
    if (axis === Z) {
      this.lift = 28;
      const plate = this.part(FRAME);
      const [w, d] = this.board;
      Object.assign(plate, {
        file: 'rt_motor_plate.scad',
        source: `module rt_motor_plate(w=100, d=60, cx=0, cy=0, stand=28) {
  difference() {
    cube([w,d,3], center=true);
    translate([cx,cy,0]) cylinder(d=6, h=5, center=true, $fn=32);
  }
  for (s=[-1,1]) translate([s*(w/2-4),0,-1.5-stand/2])
    cube([4,d-8,stand], center=true);
}`,
        call: `rt_motor_plate(w=${w}, d=${d}, cx=${x - plate.x}, cy=${y}, stand=${this.lift});`,
      });
    } else {
      const [w, d] = axis === X ? [20, 14] : [14, 20];
      this.add(p('motor_mount', 'solid_box.scad', '电机支座', `solid_box(w=${w}, d=${d}, h=${z - 8});`,
        x, y, (z - 2) / 2, '#475569'));
    }
  }

  vertical(load: string, rpm: number, options: { frequency?: number; pivot?: [number, number]; shaft?: number } = {}) {
    const { x, y } = this.part(load);
    const [cx, cy] = options.pivot ?? [x, y];
    this.motor(load, rpm, Z, [cx, cy, -14], options.shaft ?? 16, options.frequency);
  }

  /** A real offset paint dot, attached to a moving face, makes the angular speed readable. */
  dot(parent: string, dx: number, dz: number, dy = 0, color = '#f8fafc') {
    const { x, y, z, label } = this.part(parent);
    const id = `${parent}_mark`;
    this.add(p(id, 'solid_cylinder.scad', `${label} · 转角标记`, 'solid_cylinder(h=0.6, r=1.4);',
      x + dx, y + dy, z + dz + 0.3, color));
    this.weld(parent, id);
  }

  finish(title: string): CadProjectDesign {
    // The remaining placements are bearings, guides, housings or the stator on the fixed bench.
    const connected = new Set(this.sim.joints.map((j) => j.partB));
    for (const part of this.placements) {
      if (part.id !== FRAME && !this.loose.has(part.id) && !connected.has(part.id)) this.weld(FRAME, part.id);
      part.z += this.lift;
    }
    const mount=(id:string)=>{
      const {x,y,z}=this.part(id);
      return world([x,y,z]);
    };
    const rotation=(id:string):Point=>{
      const {rx,ry,rz}=this.part(id);
      return [rx??0,ry??0,rz??0];
    };
    for (const joint of this.sim.joints) {
      for (const eye of joint.tendon??[]) eye.point[1]+=this.lift;
      joint.anchorWorld[1] += this.lift;
      joint.mount={a:mount(joint.partA),b:mount(joint.partB),pivot:[...joint.anchorWorld],
        rotationA:rotation(joint.partA),rotationB:rotation(joint.partB)};
    }
    return { title, shapes: [], parts: [], script: null, placements: this.placements, simCase: this.sim };
  }
}

export function rig(title: string, board: Board, placements: ScadPlacement[], assemble: (r: TransmissionRig) => void) {
  const bench = new TransmissionRig(board, placements);
  assemble(bench);
  return bench.finish(title);
}
