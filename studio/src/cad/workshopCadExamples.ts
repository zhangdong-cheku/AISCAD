import type { CadExampleTemplate } from './cadExamples';
import type { ScadPlacement } from './model';
import { PRESET_SCAD_PARTS, parseModule, buildCall } from './scadLibrary';

function item(file: string, id: string, x: number, y: number, z: number, color = '#0284c7',
  call?: string, rotation: [number,number,number] = [0,0,0]): ScadPlacement {
  const part = PRESET_SCAD_PARTS.find((p) => p.file === file + '.scad')!;
  const parsed = parseModule(part.source)!;
  return { id, file: part.file, label: part.label, source: part.source, call: call ?? buildCall(parsed.name,parsed.params),
    x,y,z,color,hole:false,rx:rotation[0],ry:rotation[1],rz:rotation[2] };
}
function example(id: string, title: string, badge: string, description: string, placements: ScadPlacement[]): CadExampleTemplate {
  return { id,title,badge,subtitle:description,description,design:{ title,placements,shapes:[],parts:[],script:null } };
}
export const WORKSHOP_CAD_EXAMPLES: CadExampleTemplate[] = [
  example('workshop-weather-box','环境采集器通风机壳','采集与机壳',
    '通风底壳、止口顶盖、传感器遮阳百叶与存储模块托壳的展开布局，可分别调节板厚、孔径和间隙。',[
      item('ventilated_project_box','base',0,0,0,'#334155'),
      item('project_box_lid','lid',0,0,42,'#0ea5e9'),
      item('sensor_sunshade','shade',76,0,0,'#94a3b8'),
      item('micro_sd_case','storage',0,-52,0,'#10b981'),
    ]),
  example('workshop-cable-routing','线槽与穿板护线组件','线束管理',
    '开槽走线槽与扣盖、扎带底座、护线圈和应力释放夹，用于学习线束固定与穿板空间。',[
      item('slotted_wire_duct','duct',0,0,0,'#64748b'),
      item('wire_duct_lid','lid',0,0,28,'#cbd5e1'),
      item('cable_tie_base','tie1',-26,36,0,'#0284c7'),
      item('cable_tie_base','tie2',26,36,0,'#0284c7'),
      item('panel_grommet','grommet',0,-34,0,'#334155'),
      item('strain_relief_clamp','clamp',0,66,0,'#10b981'),
    ]),
  example('workshop-belt-axis','同步轮与导向轴机构','直线传动',
    '两只齿形同步轮、导向光轴、法兰螺母座与长孔电机板的结构布置，展示孔径、齿数和行程参数。',[
      item('adjustable_motor_plate','plate',0,0,0,'#334155'),
      item('timing_pulley','pulley1',-24,0,5,'#0284c7'),
      item('timing_pulley','pulley2',24,0,5,'#0ea5e9'),
      item('linear_guide_rod','rod',0,44,0,'#94a3b8'),
      item('leadscrew_flange_nut','nut',0,44,4,'#d4a641',undefined,[0,90,0]),
    ]),
  example('workshop-sensor-housing','百叶式温湿度探头安装架','传感器结构',
    '百叶遮阳架、蜂窝底板、护线圈和扎带固定座，可作为温湿度采集器结构的建模起点。',[
      item('honeycomb_vent_panel','panel',0,0,0,'#64748b'),
      item('sensor_sunshade','shade',0,0,4,'#cbd5e1'),
      item('panel_grommet','wire',56,0,0,'#334155'),
      item('cable_tie_base','tie',-56,0,0,'#0ea5e9'),
    ]),
  example('workshop-mobile-base','滚珠支撑小车底盘','移动底盘',
    '双电机长孔板、滚珠安装杯和线束夹的移动底盘布局，便于调整轴距、安装孔距及走线。',[
      item('adjustable_motor_plate','chassis',0,0,22,'#334155','adjustable_motor_plate(w=110,d=80,t=4,slot_l=24,slot_d=4.3,shaft_d=22);'),
      item('caster_ball_mount','caster1',-32,0,0,'#0ea5e9'),
      item('caster_ball_mount','caster2',32,0,0,'#0ea5e9'),
      item('strain_relief_clamp','clamp',0,30,26,'#10b981'),
      item('cable_tie_base','tie',0,-27,26,'#64748b'),
    ]),
  example('workshop-terminal-enclosure','接线防护与通风面板总成','电控安装',
    '蜂窝通风板、端子防护罩、模块托壳与穿线护圈的分区布局，检查接口与固定空间。',[
      item('honeycomb_vent_panel','panel',0,0,0,'#334155'),
      item('terminal_guard','guard',0,0,4,'#f59e0b'),
      item('micro_sd_case','storage',64,0,0,'#0ea5e9'),
      item('panel_grommet','grommet',0,-50,0,'#64748b'),
    ]),
];
