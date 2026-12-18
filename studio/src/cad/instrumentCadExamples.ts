import type { CadExampleTemplate } from './cadExamples';
import type { ScadPlacement } from './model';
import { PRESET_SCAD_PARTS, parseModule, buildCall } from './scadLibrary';

function item(file:string,id:string,x:number,y:number,z=0,color='#0284c7',call?:string):ScadPlacement {
  const part = PRESET_SCAD_PARTS.find((p)=>p.file === file+'.scad')!;
  const parsed = parseModule(part.source)!;
  return {id,file:part.file,label:part.label,source:part.source,call:call ?? buildCall(parsed.name,parsed.params),
    x,y,z,color,hole:false,rx:0,ry:0,rz:0};
}
function example(id:string,title:string,badge:string,description:string,placements:ScadPlacement[]):CadExampleTemplate {
  return {id,title,badge,subtitle:description,description,design:{title,placements,parts:[],shapes:[],script:null}};
}
export const INSTRUMENT_CAD_EXAMPLES: CadExampleTemplate[] = [
  example('instrument-probe-station','双探头水质采集安装套件','水质与探头',
    '开口探头夹座、保护套杯和渐缩转接管的分件布局，配套 pH 与浊度采集实例。按探头实测尺寸调整孔径。',[
      item('dual_probe_clamp','clamp',0,0),item('probe_storage_cap','cap1',-18,42,0,'#0d9488'),
      item('probe_storage_cap','cap2',18,42,0,'#0d9488'),item('hose_reducer','hose',54,0,0,'#64748b'),
    ]),
  example('instrument-optical-bench','接近与光电检测实验夹具','检测与夹具',
    '槽型光电支架、可调电机板与手调旋钮的分件布局，可在插入零件时调整通光孔和固定间距。',[
      item('optical_sensor_fork','fork',0,0),item('adjustable_motor_plate','plate',0,64,0,'#64748b'),
      item('hand_knob','knob',60,0,0,'#f59e0b'),
    ]),
  example('instrument-interface-kit','USB 电源与开关接口面框','接口安装',
    'USB-C 面框、圆孔电源座和翘板开关面框，分别调整开口尺寸和板厚，作为外壳接口设计的起点。',[
      item('usb_panel_bezel','usb',-46,0),item('dc_jack_mount','dc',0,0,0,'#64748b'),
      item('rocker_switch_frame','switch',48,0,0,'#f59e0b'),
    ]),
  example('instrument-rail-tray','导轨限位与电路板抽拉安装','电控与安装',
    '双侧插板导向条、端部限位块与 IMU 安装板的展开布局，练习板厚余量、导轨宽度和固定孔参数。',[
      item('pcb_edge_guide','rail1',0,-25),item('pcb_edge_guide','rail2',0,25),
      item('din_rail_end_stop','stop1',-64,0,0,'#64748b'),item('din_rail_end_stop','stop2',64,0,0,'#64748b'),
      item('imu_mount_plate','board',0,0,18,'#10b981'),
    ]),
  example('instrument-light-station','光照与加速度测量安装套件','光照与姿态',
    '光照遮光筒、IMU 安装板和扎带固定座，配套 OPT3001 与 LIS3DH 实例，查看采光窗口与安装孔。',[
      item('light_sensor_hood','hood',-30,0),item('imu_mount_plate','imu',27,0,0,'#10b981'),
      item('cable_tie_base','tie',0,42,0,'#64748b'),
    ]),
  example('instrument-uv-controller','遮光执行器与控制接口套件','传感与执行',
    '光照遮光筒、舵机支架、USB 面框和线束夹的展开布局，配套紫外模拟输入与遮光舵机实验。',[
      item('light_sensor_hood','hood',-42,0),item('servo_mount','servo',24,0,0,'#64748b'),
      item('usb_panel_bezel','usb',-40,48),item('strain_relief_clamp','wire',24,48,0,'#10b981'),
    ]),
];
