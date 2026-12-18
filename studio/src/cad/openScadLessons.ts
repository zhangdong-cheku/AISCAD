import { browserStorage, writeStoredJson } from '../engine/browserStorage';
import { normalizeCadDesign, type CadProjectDesign } from './model';

export const SCAD_TRACKS = [
  { id: 'shapes', number: '01', title: '几何与坐标', description: '从基本体出发，理解方向、位置和圆面精度。' },
  { id: 'csg', number: '02', title: '布尔与成形', description: '用差集、拉伸与旋转生成新形状。' },
  { id: 'parameters', number: '03', title: '参数化零件', description: '让重复特征、壁厚与配合间隙服从尺寸。' },
  { id: 'projects', number: '04', title: '工程实战', description: '把脚本变成可检查、可导出的设计。' },
] as const;

export type ScadTrackId = (typeof SCAD_TRACKS)[number]['id'];
export type ScadParameters = Record<string, number>;
interface Parameter {
  key: string;
  label: string;
  unit: string;
  initial: number;
  min: number;
  max: number;
  step: number;
}
export interface ScadLesson {
  id: string;
  number: string;
  track: ScadTrackId;
  title: string;
  goal: string;
  minutes: number;
  concepts: string[];
  parameters: Parameter[];
  steps: [string, string, string];
  observation: string;
  body: string;
}

const param = (key: string, label: string, initial: number, min: number, max: number, step = 1, unit = 'mm'): Parameter =>
  ({ key, label, initial, min, max, step, unit });

export const SCAD_LESSONS: readonly ScadLesson[] = [
  {
    id: 'first-solid', number: '00', track: 'shapes', title: '第一个实体', minutes: 4,
    goal: '从一个有尺寸的盒形开始，找出 X、Y 和 Z 分别控制的方向。',
    concepts: ['cube()', '向量尺寸', 'Z 轴'],
    parameters: [param('width', '宽度 X', 32, 16, 60), param('height', '高度 Z', 12, 4, 32)],
    steps: ['渲染初始实体，检查 X × Y × Z 为 32 × 24 × 12 mm。', '把高度设为 18 mm，重新渲染并确认只有 Z 改变。', '在工作台打开总脚本，将 depth 改为 30，再渲染核对。'],
    observation: '包围盒的三项尺寸来自实际导出的网格。cube() 默认从原点向正轴生长。',
    body: `depth = 24;
cube([width, depth, height]);`,
  },
  {
    id: 'transforms', number: '01', track: 'shapes', title: '移动和旋转', minutes: 6,
    goal: '把同一个基本体复制到另一位置，观察变换对局部坐标的影响。',
    concepts: ['translate()', 'rotate()', '局部原点'],
    parameters: [param('offset', '第二块 X 位置', 30, 26, 60), param('angle', '绕 Z 轴转角', 35, 0, 90, 5, '°')],
    steps: ['先生成模型，从顶视比较两个矩形的方向。', '把角度设为 90°，确认长边转向 Y，块中心仍在原来的 X 位置。', '进入总脚本交换 translate 与 rotate 的顺序，观察位置为什么也变了。'],
    observation: '变换从最靠近几何的那一层先执行。这里先绕局部原点旋转，再移动。',
    body: `translate([0, 0, 4]) cube([24, 12, 8], center=true);
translate([offset, 0, 4]) rotate([0, 0, angle])
    cube([24, 12, 8], center=true);`,
  },
  {
    id: 'circle-resolution', number: '02', track: 'shapes', title: '圆柱的面数', minutes: 5,
    goal: '比较同一外径下，面数如何改变圆柱轮廓和网格三角数。',
    concepts: ['cylinder()', '$fn', '三角网格'],
    parameters: [param('diameter', '直径', 26, 14, 42), param('facets', '圆周分段', 24, 6, 64, 2, '段')],
    steps: ['以默认分段渲染，记录三角形数量。', '将分段改成 6，观察圆柱成为六棱柱。', '再设为 48，比较轮廓和三角数的变化。'],
    observation: '同一直径定义的是顶点所在圆。低分段时，某些轴上的网格外接尺寸会比直径小。',
    body: `cylinder(h=14, d=diameter, $fn=facets);`,
  },
  {
    id: 'through-hole', number: '03', track: 'csg', title: '布尔差集与通孔', minutes: 7,
    goal: '用穿透底板的圆柱挖出通孔，并观察边界重合对建模的影响。',
    concepts: ['difference()', '贯穿孔', '布尔余量'],
    parameters: [param('hole_d', '孔径', 8, 3, 20, 0.5), param('thickness', '底板厚度', 6, 2, 14)],
    steps: ['渲染默认底板，从顶视和底部确认开口贯通。', '将孔径改为 12 mm，比较孔变大后底板包围盒是否变化。', '进入工作台，把切削圆柱的高度改成底板厚度的一半，对比盲孔。'],
    observation: '差集的第一项是保留的实体，其余几何是切削体。上下各留少量余量可以避开共面边界。',
    body: `$fn = 48;
overlap = 0.1;
difference() {
    translate([-19, -14, 0]) cube([38, 28, thickness]);
    translate([0, 0, -overlap])
        cylinder(h=thickness + 2*overlap, d=hole_d);
}`,
  },
  {
    id: 'linear-extrusion', number: '04', track: 'csg', title: '从轮廓拉伸成型', minutes: 7,
    goal: '用两个圆的凸包构造胶囊轮廓，再拉伸并比较扭转。',
    concepts: ['hull()', 'linear_extrude()', 'twist'],
    parameters: [param('height', '拉伸高度', 14, 6, 30), param('twist', '顶部扭转', 0, 0, 90, 15, '°')],
    steps: ['以零扭转渲染，查看上下两个相同的轮廓。', '把扭转设为 45°，从侧面观察中间截面。', '在总脚本将两圆的中心距由 18 改为 22，核对底面变长。'],
    observation: '拉伸的输入是二维形状。扭转发生在不同 Z 高度的截面之间。',
    body: `$fn = 32;
linear_extrude(height=height, twist=twist, slices=18)
    hull() {
        translate([-9, 0]) circle(r=5);
        translate([ 9, 0]) circle(r=5);
    }`,
  },
  {
    id: 'revolve-profile', number: '05', track: 'csg', title: '旋转截面的带轮', minutes: 8,
    goal: '把径向截面绕轴扫成带轮，让轴孔和 V 槽由截面直接定义。',
    concepts: ['polygon()', 'rotate_extrude()', '径向截面'],
    parameters: [param('bore', '轴孔直径', 6, 4, 14, 0.5), param('rim', '外缘半径', 17, 13, 25)],
    steps: ['渲染后用侧视查看中间的 V 槽。', '把轴孔改到 10 mm，验证外缘半径保持不变。', '在源码中找到 rim-4，将 4 改为 2 并比较槽深。'],
    observation: '二维截面的 X 对应半径，Y 对应模型高度。截面从 bore/2 开始，旋转后留下中心孔。',
    body: `$fn = 64;
rotate_extrude()
    polygon([[bore/2,0], [rim,0], [rim,3], [rim-4,7],
             [rim,11], [rim,14], [bore/2,14]]);`,
  },
  {
    id: 'module-pattern', number: '06', track: 'parameters', title: '模块与孔位阵列', minutes: 8,
    goal: '用一个模块定义沉台孔，由 for 循环改变孔数和板长。',
    concepts: ['module', 'for', '等距阵列'],
    parameters: [param('count', '孔数', 4, 2, 7, 1, '个'), param('pitch', '孔中心距', 11, 9, 16)],
    steps: ['找到孔模块和调用它的 for 循环，渲染四孔底板。', '改为六孔，检查最后两个孔和增加的板长。', '增大中心距，观察末孔到板边的余量仍由同一表达式控制。'],
    observation: 'for 循环生成几何实例。板长与孔数和中心距共用变量，避免手改多处尺寸。',
    body: `$fn = 32;
length = 16 + (count-1)*pitch;
module recessed_hole() {
    translate([0,0,-0.1]) cylinder(h=6.2, d=3.3);
    translate([0,0,4]) cylinder(h=2.1, d=6.2);
}
difference() {
    cube([length, 18, 6]);
    for (i=[0:count-1]) translate([8+i*pitch, 9, 0]) recessed_hole();
}`,
  },
  {
    id: 'rounded-tray', number: '07', track: 'parameters', title: '圆角托盘与壁厚', minutes: 8,
    goal: '用内外轮廓控制托盘的外形、侧壁和底厚。',
    concepts: ['hull()', '同心圆角', '壁厚与底厚'],
    parameters: [param('wall', '侧壁厚度', 2.4, 1.2, 4.2, 0.2), param('floor_h', '底厚', 2, 1, 5, 0.5)],
    steps: ['先渲染并确认托盘顶部开口、底部闭合。', '增加侧壁厚度，对比外尺寸和内腔大小。', '增加底厚，观察可用内腔深度的变化。'],
    observation: '让内侧圆角半径随壁厚变化，可以使圆弧处的内外边界保持同心。',
    body: `$fn = 28;
module outline(w,d,r) {
    hull() for (x=[r,w-r], y=[r,d-r]) translate([x,y]) circle(r=r);
}
difference() {
    linear_extrude(13) outline(48,34,6);
    translate([wall,wall,floor_h]) linear_extrude(13)
        outline(48-2*wall,34-2*wall,6-wall);
}`,
  },
  {
    id: 'fit-gauge', number: '08', track: 'parameters', title: '轴与孔的配合试块', minutes: 8,
    goal: '区分轴直径、孔直径与单侧间隙，给试配留出可修改的余量。',
    concepts: ['单侧间隙', '配合试块', '尺寸校准'],
    parameters: [param('shaft', '轴直径', 6, 4, 10, 0.5), param('clearance', '单侧间隙', 0.25, 0.1, 0.6, 0.05)],
    steps: ['生成模型，找出左边的孔试块和右边的独立试轴。', '预测默认孔径，再用源码中的表达式核对 6.5 mm。', '把单侧间隙增到 0.4 mm，比较两件几何并导出试配模型。'],
    observation: '孔径等于轴径加两倍单侧间隙。具体可打印间隙要以材料和设备的实测为准。',
    body: `$fn = 64;
hole = shaft + 2*clearance;
difference() {
    cube([22, 22, 7]);
    translate([11,11,-0.1]) cylinder(h=7.2, d=hole);
}
translate([36,11,0]) cylinder(h=14, d=shaft);`,
  },
  {
    id: 'angle-bracket', number: '09', track: 'projects', title: 'L 形安装支架', minutes: 10,
    goal: '把底板和立板合成一个实体，在两个不同方向开安装孔。',
    concepts: ['union()', '垂直孔轴', '安装面'],
    parameters: [param('thickness', '板厚', 4, 3, 7, 0.5), param('height', '立板高度', 26, 20, 40)],
    steps: ['渲染支架，从侧视确认两片板互相连接。', '比较底板孔和立板孔的轴向，在脚本中找到改变孔轴的旋转。', '增加立板高度，确认上方安装孔跟随高度变化并导出 STL。'],
    observation: '圆柱的默认轴是 Z。绕 X 轴旋转 −90° 后，它可以从前往后穿透立板。',
    body: `$fn = 40;
difference() {
    union() {
        cube([44,34,thickness]);
        cube([44,thickness,height]);
    }
    for (x=[12,32]) translate([x,22,-0.1]) cylinder(h=thickness+0.2,d=4.2);
    translate([22,-0.1,height-8]) rotate([-90,0,0])
        cylinder(h=thickness+0.2,d=4.2);
}`,
  },
  {
    id: 'pcb-tray', number: '10', track: 'projects', title: 'PCB 托架', minutes: 11,
    goal: '用实测孔中心距放置四根支撑柱，给 PCB 底部留出净空。',
    concepts: ['孔中心距', '支撑柱', '对称参数'],
    parameters: [param('pitch_x', '左右孔距', 36, 22, 64), param('pitch_y', '前后孔距', 22, 14, 46), param('stand', '板下净空', 7, 4, 15)],
    steps: ['生成托架，确认四根支撑柱和通孔的位置。', '改变左右孔距，核对左右两列都在对称移动。', '进入工作台，用实际 PCB 的孔距调整参数，检查板边和接口是否有空间。'],
    observation: '这里的默认孔距只是练习尺寸。选用哪块 PCB，就测量哪块板的孔中心距。',
    body: `$fn = 40;
base = 2.5;
module corners() {
    for (x=[-pitch_x/2,pitch_x/2], y=[-pitch_y/2,pitch_y/2])
        translate([x,y,0]) children();
}
difference() {
    union() {
        translate([-(pitch_x+14)/2,-(pitch_y+14)/2,0])
            cube([pitch_x+14,pitch_y+14,base]);
        corners() cylinder(h=base+stand,d=8);
    }
    corners() translate([0,0,-0.1]) cylinder(h=base+stand+0.2,d=3.3);
}`,
  },
  {
    id: 'enclosure', number: '11', track: 'projects', title: '盒体和定位盖', minutes: 14,
    goal: '做一组可分开打印的盒体和盖子，让定位唇尺寸随壁厚与间隙联动。',
    concepts: ['装配净空', '定位唇', '多实体导出'],
    parameters: [param('width', '盒外宽', 48, 36, 70), param('wall', '壁厚', 2.4, 1.6, 4, 0.2), param('gap', '定位唇单侧间隙', 0.3, 0.15, 0.65, 0.05)],
    steps: ['渲染盒体和盖子，查看侧面的接口开窗和盖子的定位唇。', '增加壁厚，再比较盒内宽和定位唇的联动变化。', '在工作台核对两件实体后导出 STL。装配时把盖子的定位唇朝向盒内。'],
    observation: '盖上的定位唇与盒内壁每侧相差 gap。两件按平放姿态输出，可在切片器里分别摆放。',
    body: `depth = 34;
height = 20;
floor_h = 2.4;
lip = 1.6;
lid_h = 2.6;
inset = wall + gap;
inner_w = width-2*inset;
inner_d = depth-2*inset;
module case_base() {
    difference() {
        cube([width,depth,height]);
        translate([wall,wall,floor_h]) cube([width-2*wall,depth-2*wall,height]);
        translate([width/2-6,-0.1,5]) cube([12,wall+0.2,7]);
    }
}
module case_lid() {
    union() {
        cube([width,depth,lid_h]);
        translate([inset,inset,lid_h-0.1]) difference() {
            cube([inner_w,inner_d,3.1]);
            translate([lip,lip,-0.1]) cube([inner_w-2*lip,inner_d-2*lip,3.3]);
        }
    }
}
case_base();
translate([width+12,0,0]) case_lid();`,
  },
];

export function findScadLesson(id: string | null): ScadLesson | undefined {
  return SCAD_LESSONS.find((lesson) => lesson.id === id);
}

export function normalizeScadParameters(lesson: ScadLesson, raw?: ScadParameters): ScadParameters {
  return Object.fromEntries(lesson.parameters.map((p) => {
    const input = raw?.[p.key];
    const value = typeof input === 'number' && Number.isFinite(input) ? input : p.initial;
    const clamped = Math.max(p.min, Math.min(p.max, value));
    const stepped = p.min + Math.round((clamped - p.min) / p.step) * p.step;
    return [p.key, Number(stepped.toFixed(5))];
  }));
}

export function scadLessonSource(lesson: ScadLesson, values?: ScadParameters): string {
  const numbers = normalizeScadParameters(lesson, values);
  const parameters = lesson.parameters.map((p) => `${p.key} = ${numbers[p.key]};  // ${p.label}`).join('\n');
  return `// OpenSCAD 实验 ${lesson.number} · ${lesson.title}\n${parameters}\n\n${lesson.body}\n`;
}

const draftKey = (id: string) => `openwokwi:openscad-lab-draft:${id}`;

export function readScadLabDraft(id: string): CadProjectDesign | null {
  try {
    const value = browserStorage().getItem(draftKey(id));
    return value ? normalizeCadDesign(JSON.parse(value)) : null;
  } catch { return null; }
}

export function writeScadLabDraft(id: string, design: CadProjectDesign): void {
  writeStoredJson(draftKey(id), design);
}
