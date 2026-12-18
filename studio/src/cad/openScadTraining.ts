import type { CadProjectDesign, ScadPlacement } from './model';

export interface ScadTraining {
  id: string;
  number: string;
  title: string;
  goal: string;
  expected: string;
  tool: 'circle' | 'axis';
  steps: readonly string[];
  shaftRadius: number;
}

export const SCAD_TRAINING: readonly ScadTraining[] = [
  {
    id: 'bore-measurement', number: 'T01', title: '孔径测量', tool: 'circle', shaftRadius: 6,
    goal: '在圆环内缘吸附三个顶点，读取实际孔径。',
    expected: '内孔直径 16 mm，半径 8 mm。',
    steps: ['保持俯视和「吸附网格顶点」开启。', '沿右侧圆座的内孔边缘，从靠材料的一侧依次点左、上、右三处，避开外缘和孔中央。', '核对直径与半径。结束测量后右击圆座，选择「打开编辑器」，将 bore 改为 9 mm，更新后再测一次。'],
  },
  {
    id: 'coaxial-mating', number: 'T02', title: '同轴配合', tool: 'axis', shaftRadius: 6,
    goal: '把分开的轴和带孔座沿同一轴线对齐。',
    expected: '预览中两圆心对齐。轴向偏移 −4 mm 时，轴底 Z 为 2 mm。',
    steps: ['先在左侧轴的顶面外缘选三个分散顶点，再在右侧圆座的孔内缘选三个分散顶点。', '保持「轴线同向」，将轴向偏移设为 −4 mm，检查绿色预览。', '应用配合，在属性面板核对轴的位置，再撤销一次比较。'],
  },
  {
    id: 'radial-clearance', number: 'T03', title: '配合间隙', tool: 'axis', shaftRadius: 7.75,
    goal: '比较轴外半径与孔内半径，区分单侧间隙和直径差。',
    expected: '单侧间隙 0.25 mm，直径差 0.50 mm。偏移 −4 mm 时无体积交叠。',
    steps: ['先选左轴顶面外缘的三个点，再选右侧孔内缘的三个点。', '读取「径向差（目标 − 移动）」，将它乘以 2 得到直径差。', '设轴向偏移 −4 mm，点击「检查两件干涉」核对结果。'],
  },
  {
    id: 'interference-check', number: 'T04', title: '干涉检查', tool: 'axis', shaftRadius: 8.5,
    goal: '对比同一对零件在分离和插入时的真实交叠体积。',
    expected: '偏移 +12 mm 时无交叠，偏移 +2 mm 时约有 206.8 mm³ 交叠。',
    steps: ['先选左轴外缘三个点，再选右侧孔内缘三个点，保持「轴线同向」。', '轴向偏移设为 12 mm，点击「检查两件干涉」，记录结果。', '将偏移改为 2 mm，再检查两件干涉，比较两次读数和径向差。'],
  },
];

export function findScadTraining(id: string | null): ScadTraining | undefined {
  return SCAD_TRAINING.find((item) => item.id === id);
}

export function createScadTrainingDesign(training: ScadTraining): CadProjectDesign {
  const ring: ScadPlacement = {
    id: 'ring', file: 'training_ring.scad', label: '带孔圆座',
    x: 22, y: 0, z: 0, color: '#1a9c91', hole: false,
    source: `module training_ring(bore=8, outer=13, height=16) {
  difference() {
    cylinder(h=height, r=outer, $fn=48);
    translate([0, 0, -0.1]) cylinder(h=height+0.2, r=bore, $fn=48);
  }
}`,
    call: 'training_ring();',
  };
  const shaft: ScadPlacement = {
    id: 'shaft', file: 'training_shaft.scad', label: '测量轴',
    x: -22, y: 0, z: 0, color: '#e88e34', hole: false,
    source: `module training_shaft(radius=${training.shaftRadius}, height=10) {
  cylinder(h=height, r=radius, $fn=48);
}`,
    call: 'training_shaft();',
  };
  return { title: `OpenSCAD 实训 ${training.number} · ${training.title}`,
    placements: [shaft, ring], parts: [], shapes: [], script: null };
}
