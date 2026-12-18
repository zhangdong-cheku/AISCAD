import type { CadExampleTemplate } from './cadExamples';
import type { ScadPlacement } from './model';
import { PRESET_SCAD_PARTS, parseModule, buildCall } from './scadLibrary';

function item(file: string, id: string, x: number, y: number, z: number, color = '#0284c7',
  call?: string, rotate: [number, number, number] = [0, 0, 0]): ScadPlacement {
  const part = PRESET_SCAD_PARTS.find((p) => p.file === file + '.scad');
  if (!part) throw new Error('Missing practical CAD part: ' + file);
  const parsed = parseModule(part.source)!;
  return { id, file: part.file, label: part.label, source: part.source,
    call: call ?? buildCall(parsed.name, parsed.params), x, y, z, color, hole: false,
    rx: rotate[0], ry: rotate[1], rz: rotate[2] };
}
function example(id: string, title: string, badge: string, description: string, placements: ScadPlacement[]): CadExampleTemplate {
  return { id, title, subtitle: description, badge, description,
    design: { title, placements, shapes: [], parts: [], script: null } };
}

export const PRACTICAL_CAD_EXAMPLES: CadExampleTemplate[] = [
  example('cooling-airflow-station', '风扇风道与控制板散热架', '散热与安装',
    '防护网、渐缩风道、洞洞板安装框与四个缓冲脚垫的分层装配，可分别调整孔距和风道尺寸。', [
      item('perfboard_frame', 'frame', 0, 0, 10, '#334155'),
      item('fan_duct_40', 'duct', 0, 0, 19, '#0ea5e9'),
      item('fan_guard_40', 'guard', 0, 0, 53, '#cbd5e1'),
      ...[-1, 1].flatMap((x) => [-1, 1].map((y) => item('bumper_foot', 'foot' + x + y, x * 29, y * 19, 0, '#475569'))),
    ]),
  example('cable-chain-routing', '拖链与线束走线组件', '线束管理',
    '四节开放拖链、双端固定座与鞍形管夹，演示重复零件组合和线束空间布局。', [
      ...[0, 1, 2, 3].map((i) => item('cable_chain_link', 'link' + i, 0, i * 24, 0, i % 2 ? '#0ea5e9' : '#334155')),
      item('drag_chain_anchor', 'anchor1', 0, -24, 0, '#94a3b8'),
      item('drag_chain_anchor', 'anchor2', 0, 96, 0, '#94a3b8'),
      item('hose_saddle', 'clip1', 38, 12, 0, '#10b981'),
      item('hose_saddle', 'clip2', 38, 60, 0, '#10b981'),
    ]),
  example('dovetail-motion-stage', '燕尾滑台与同步带夹紧组件', '直线运动',
    '燕尾导轨配合带间隙滑台、同步带压板及槽螺母，方便调整滑动行程与装配间隙。', [
      item('dovetail_rail', 'rail', 0, 0, 0, '#64748b'),
      item('dovetail_carriage', 'carriage', 8, 0, 3, '#0284c7'),
      item('belt_clamp', 'clamp', 8, 0, 22, '#f59e0b'),
      item('t_slot_nut', 'nut1', -30, 25, 0, '#94a3b8'),
      item('t_slot_nut', 'nut2', 30, 25, 0, '#94a3b8'),
    ]),
  example('shaft-encoder-support', '光轴支撑与编码反馈组件', '轴系传动',
    '双光轴座、柔性联轴器、同步带惰轮和光电编码盘的轴系布置，适合学习孔径与轴线对齐。', [
      item('shaft_pillow_block', 'support1', 0, -30, 0, '#334155'),
      item('shaft_pillow_block', 'support2', 0, 30, 0, '#334155'),
      item('flexible_shaft_coupler', 'coupler', 0, -14, 20.8, '#0ea5e9', undefined, [90, 0, 0]),
      item('timing_idler', 'idler', 0, 22, 20.8, '#f59e0b', undefined, [90, 0, 0]),
      item('motor_encoder_disk', 'encoder', 0, 51, 20.8, '#64748b', undefined, [90, 0, 0]),
    ]),
  example('hinged-service-panel', '可拆合页接线检修面板', '面板与合页',
    '两片接口面板、铰接叶片和销轴的展开布局，便于检查接口窗口、安装孔与合页尺寸。', [
      item('connector_panel', 'panel1', 0, -27, 0, '#334155'),
      item('connector_panel', 'panel2', 0, 27, 0, '#0284c7'),
      item('snap_hinge_leaf', 'leaf1', 0, 0, 5, '#94a3b8'),
      item('snap_hinge_leaf', 'leaf2', 0, 0, 5, '#64748b', 'snap_hinge_leaf(w=24,d=24,t=3,barrel_d=10,pin_d=3.2);', [0, 0, 180]),
      item('hinge_pin', 'pin', -21, 0, 10, '#f59e0b', undefined, [0, 90, 0]),
    ]),
  example('din-electronics-mount', 'DIN 导轨控制板安装组件', '电控安装',
    '导轨卡座、洞洞板安装框、接线面板和线束夹的组合布局，可作为小型控制箱的结构起点。', [
      item('din_rail_clip', 'clip', 0, 0, 0, '#334155'),
      item('perfboard_frame', 'pcb', 0, 0, 16, '#10b981'),
      item('connector_panel', 'ports', 0, 40, 0, '#0284c7'),
      item('hose_saddle', 'hose', 0, -38, 0, '#94a3b8'),
    ]),
  example('sensor-ball-head-fixture', '球头传感器调向安装座', '传感器结构',
    '球头夹持座、安装框与缓冲脚垫的参数化布局，可用于调整传感器安装方向和固定空间。', [
      item('perfboard_frame', 'base', 0, 0, 10, '#334155'),
      item('ball_joint_socket', 'socket', 0, 0, 14, '#0ea5e9'),
      item('sensor_bracket', 'bracket', 30, 0, 14, '#10b981'),
      ...[-1, 1].flatMap((x) => [-1, 1].map((y) => item('bumper_foot', 'pad' + x + y, x * 29, y * 19, 0, '#64748b'))),
    ]),
];
