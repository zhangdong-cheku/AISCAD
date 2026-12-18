import type { CadExampleTemplate } from './cadExamples';
import { BUILTIN_SCAD_PARTS } from './scadLibrary';

const base = BUILTIN_SCAD_PARTS.find(({ file }) => file === 'solid_box.scad')!;
const linkageTools = `
module lesson_link(a, b, z, width=6) {
  translate([0, 0, z]) hull() {
    translate(a) cylinder(h=2.4, d=width, $fn=32);
    translate(b) cylinder(h=2.4, d=width, $fn=32);
  }
}
module lesson_pin(at, h=13, d=3) {
  translate(at) cylinder(h=h, d=d, $fn=32);
}
`;

function mechanism(id: string, title: string, description: string, parameter: string, body: string,
  activities: string[], board: [number, number] = [110, 54]): CadExampleTemplate {
  const name = `lesson_${id.replaceAll('-', '_')}`;
  return {
    id: `mechanism-${id}`, title, description, subtitle: activities[0], badge: '常用机械结构', activities,
    design: {
      title, shapes: [], parts: [], script: null,
      placements: [
        { ...base, id: 'base', call: `solid_box(w=${board[0]}, d=${board[1]}, h=3);`,
          label: '教学底板', x: 0, y: 0, z: 1.5, color: '#475569', hole: false },
        { id: 'mechanism', file: `${name}.scad`, source: `module ${name}(${parameter}) {\n${body}\n}\n${linkageTools}`,
          call: `${name}(${parameter});`, label: title, x: 0, y: 0, z: 3, color: '#0ea5e9', hole: false },
      ],
    },
  };
}

export const MECHANISM_CAD_EXAMPLES: CadExampleTemplate[] = [
  mechanism('slider-crank', '曲柄滑块机构', '曲柄转动带着连杆摆动，滑块沿两条导轨往复。', 'angle=35', `
  crank = [-34, 0];
  a = crank + 14 * [cos(angle), sin(angle)];
  b = [a.x + sqrt(pow(42, 2) - pow(a.y, 2)), 0];
  lesson_link(crank, a, 6, 9);
  lesson_link(a, b, 9);
  lesson_pin(crank);
  lesson_pin(a, 12);
  for (y=[-9, 9]) translate([9, y, 2]) cube([72, 3, 4], center=true);
  translate([b.x, b.y, 4]) cube([13, 14, 5], center=true);
  lesson_pin(b, 12);`, [
    '双击机构，将 angle 改为 0°、90°、180°，比较滑块位置。',
    '用测距工具核对滑块在两个极限位置之间相差约 28 mm。',
  ]),
  mechanism('four-bar', '曲柄摇杆四杆机构', '由固定机架、曲柄、连架杆和摇杆组成。主动曲柄整周转动，末端摇杆往复摆动。', 'angle=55', `
  a = [-25, -9];
  d = [25, -9];
  b = a + 12 * [cos(angle), sin(angle)];
  e = (d-b) / norm(d-b);
  side = [-e.y, e.x];
  along = (pow(45, 2) - pow(32, 2) + pow(norm(d-b), 2)) / (2 * norm(d-b));
  c = b + e * along + side * sqrt(pow(45, 2) - pow(along, 2));
  lesson_link(a, d, .1, 9);
  lesson_link(a, b, 5, 8);
  lesson_link(b, c, 8);
  lesson_link(c, d, 5, 8);
  for (p=[a,b,c,d]) lesson_pin(p, 12);`, [
    '俯视找出机架上的两个固定铰点。',
    '依次改变 angle，观察连架杆和摇杆如何跟随曲柄。',
  ], [88, 76]),
  mechanism('scissor-lift', '剪叉升降平台', '交叉连杆通过中间铰点转动，底部滚轮水平移动时，平台垂直升降。', 'angle=35', `
  theta = min(72, max(14, angle));
  span = 60 * cos(theta);
  rise = 60 * sin(theta);
  for (y=[-16,16]) {
    translate([0,y,4]) rotate([90,0,0]) {
      lesson_link([-30,0], [-30+span,rise], 0, 5);
      lesson_link([-30+span,0], [-30,rise], 2.6, 5);
      translate([-30+span/2,rise/2,-.8]) cylinder(h=7,d=3,$fn=24);
      for (p=[[-30,0],[-30+span,0],[-30,rise],[-30+span,rise]]) {
        translate([p.x,p.y,-.6]) cylinder(h=6,d=5,$fn=24);
      }
    }
    translate([0,y,1.5]) cube([67,8,3],center=true);
  }
  translate([0,0,7+rise]) cube([82,43,4],center=true);`, [
    '切到正视，分别输入 angle=20 和 angle=55。',
    '测量台面高度，比较升高时铰点间的水平距离。',
  ]),
  mechanism('eccentric-cam', '偏心凸轮与滚子从动件', '偏心圆盘的转轴与圆心错开，可推动滚子从动件沿直线移动。', 'angle=45', `
  eccentricity = 7;
  axis = [-22, 0];
  disc = axis + eccentricity * [cos(angle), sin(angle)];
  follower = [disc.x + sqrt(pow(22, 2)-pow(disc.y, 2)), 0];
  translate([disc.x,disc.y,5]) cylinder(h=5, r=17, $fn=72);
  lesson_pin(axis, 14, 5);
  translate([follower.x,0,5]) cylinder(h=5, r=5, $fn=40);
  translate([follower.x+17,0,7.5]) cube([24,4,5],center=true);
  for (y=[-6,6]) translate([32,y,6]) cube([26,4,12],center=true);`, [
    '移动 angle，观察从动件何时最接近凸轮的转轴。',
    '比较 angle=0 和 angle=180，用测距验证 14 mm 理论行程。',
  ]),
  mechanism('belt-drive', '双轮开式带传动', '开式皮带连接两只平行轴带轮，两轮同向旋转。直径比决定理想转速比。', 'driven_r=15', `
  r1 = 10;
  r2 = min(23, max(5, driven_r));
  shafts = [[-32,0],[32,0]];
  radii = [r1, r2];
  for (i=[0,1]) {
    p = shafts[i]; r = radii[i];
    lesson_pin(p, 14, 5);
    translate([p.x,p.y,4]) cylinder(h=2,r=r+2,$fn=64);
    translate([p.x,p.y,6]) cylinder(h=5,r=r,$fn=64);
    translate([p.x,p.y,11]) cylinder(h=2,r=r+2,$fn=64);
  }
  translate([0,0,6.5]) linear_extrude(height=4) difference() {
    hull() for (i=[0,1]) translate(shafts[i]) circle(r=radii[i]+1.6,$fn=64);
    hull() for (i=[0,1]) translate(shafts[i]) circle(r=radii[i],$fn=64);
  }`, [
    '俯视比较两只带轮。用两圆直径估算从动轮转速。',
    '把 driven_r 改成 20 mm，观察皮带如何适应更大的从动轮。',
  ], [116, 56]),
  mechanism('geneva-index', '四槽槽轮间歇分度机构', '主动圆盘上的销每转一圈进入一条径向槽，带动四槽轮分度 90°。', 'angle=0', `
  a = [-28,0]; b = [23,0];
  t = angle - 360 * floor((angle + 180) / 360);
  pin_r = norm(b-a) / sqrt(2);
  slot_angle = atan2(pin_r * sin(t), pin_r * cos(t) - norm(b-a));
  orientation = t < -45 ? 45 : t > 45 ? -45 : t < 0 ? slot_angle + 180 : slot_angle - 180;
  translate([a.x,a.y,2]) cylinder(h=4,r=38,$fn=96);
  translate([a.x+pin_r*cos(t),a.y+pin_r*sin(t),5]) cylinder(h=8,r=2.4,$fn=32);
  lesson_pin(a, 10, 5); lesson_pin(b, 12, 5);
  translate([b.x,b.y,7]) rotate([0,0,orientation]) difference() {
    cylinder(h=4,r=34,$fn=96);
    for (i=[0:3]) rotate([0,0,i*90]) translate([-(34+13)/2,0,2]) cube([23,5.4,6],center=true);
  }`, [
    '将 angle 调到 -45°、0° 和 45°，观察销进入、推动和退出径向槽。',
    '比较 angle=60 和 angle=120，观察销脱离后槽轮停留。',
  ], [150, 83]),
];
