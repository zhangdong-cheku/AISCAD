import type { ScadPartFile } from './scadLibrary';

function part(file:string,label:string,category:ScadPartFile['category'],icon:ScadPartFile['icon'],dimsHint:string,summary:string,source:string):ScadPartFile {
  return {file:file+'.scad',label,category,icon,dimsHint,summary,defaultZ:0,
    source:'// 单位 mm；参数为设计初值，按实际器件尺寸与打印间隙调整。\n'+source};
}
export const INSTRUMENT_SCAD_PARTS: ScadPartFile[] = [
  part('dual_probe_clamp','双探头开口夹座','sensor','sensor','60×26×18 mm','双圆孔、径向开缝和两端固定孔，适合已确认直径的水质探头。',
    `module dual_probe_clamp(w=60,d=26,h=18,probe_d=12,pitch=28,slit=1.2) {
      difference() {
        translate([0,0,h/2]) cube([w,d,h],center=true);
        for(x=[-pitch/2,pitch/2]) {
          translate([x,0,-1]) cylinder(d=probe_d,h=h+2,$fn=48);
          translate([x,-d/4,h/2]) cube([slit,d/2+1,h+2],center=true);
        }
        for(x=[-w/2+5,w/2-5]) translate([x,0,-1]) cylinder(d=3.4,h=h+2,$fn=24);
      }
    }`),
  part('probe_storage_cap','探头保护套杯','sensor','tube','Ø18×26 mm','封底开口套杯，内径、底厚与深度可调；不声明密封或耐化学性。',
    `module probe_storage_cap(d=18,h=26,wall=2,bottom=3) {
      difference() { cylinder(d=d,h=h,$fn=48); translate([0,0,bottom]) cylinder(d=d-wall*2,h=h,$fn=48); }
    }`),
  part('imu_mount_plate','IMU 四孔安装板','mcu','plate','36×32×5 mm','四个小孔、中央走线槽和两端固定孔，可调整模块孔距。',
    `module imu_mount_plate(w=36,d=32,t=5,pitch=20,bolt_d=2.4) {
      difference() {
        translate([0,0,t/2]) cube([w,d,t],center=true);
        for(x=[-pitch/2,pitch/2]) for(y=[-pitch/2,pitch/2]) translate([x,y,-1]) cylinder(d=bolt_d,h=t+2,$fn=24);
        translate([0,0,t/2]) cube([12,5,t+2],center=true);
        for(x=[-w/2+3.5,w/2-3.5]) translate([x,0,-1]) cylinder(d=3.2,h=t+2,$fn=24);
      }
    }`),
  part('light_sensor_hood','光照模块遮光筒','sensor','sensor','42×28×22 mm','矩形遮光筒、底部采光孔及两翼安装孔，避免侧向入光。',
    `module light_sensor_hood(w=32,d=28,h=22,wall=2.4,window=14) {
      difference() {
        union() { translate([0,0,h/2]) cube([w,d,h],center=true); translate([0,0,wall/2]) cube([w+10,d,wall],center=true); }
        translate([0,0,h/2+wall]) cube([w-wall*2,d-wall*2,h],center=true);
        translate([0,0,-1]) cylinder(d=window,h=wall+2,$fn=40);
        for(x=[-w/2-2.5,w/2+2.5]) translate([x,0,-1]) cylinder(d=2.8,h=wall+2,$fn=24);
      }
    }`),
  part('usb_panel_bezel','USB-C 穿板接口面框','interface','plate','34×20×7 mm','圆端接口窗口、背部定位台和固定孔；窗口留量可调。',
    `module usb_panel_bezel(w=34,d=20,h=7,slot_w=11,slot_h=5,t=2.4) {
      difference() {
        union() { translate([0,0,t/2]) cube([w,d,t],center=true); translate([0,0,h/2]) cube([slot_w+6,slot_h+6,h],center=true); }
        hull() { for(x=[-(slot_w-slot_h)/2,(slot_w-slot_h)/2]) translate([x,0,-1]) cylinder(d=slot_h,h=h+2,$fn=32); }
        for(x=[-w/2+4,w/2-4]) translate([x,0,-1]) cylinder(d=3.2,h=h+2,$fn=24);
      }
    }`),
  part('dc_jack_mount','DC 圆孔插座安装座','interface','plate','34×26×12 mm','圆孔接口、加高环与两侧固定孔，不包含电连接件。',
    `module dc_jack_mount(w=34,d=26,h=12,bore=8.2,t=3) {
      difference() {
        union() { translate([0,0,t/2]) cube([w,d,t],center=true); cylinder(d=bore+7,h=h,$fn=48); }
        translate([0,0,-1]) cylinder(d=bore,h=h+2,$fn=40);
        for(x=[-w/2+4,w/2-4]) translate([x,0,-1]) cylinder(d=3.4,h=t+2,$fn=24);
      }
    }`),
  part('rocker_switch_frame','翘板开关矩形面框','interface','plate','38×30×8 mm','带背部定位边的矩形开关面框，开孔宽深可按实物调整。',
    `module rocker_switch_frame(w=38,d=30,h=8,opening_w=22,opening_d=14,t=2.5) {
      difference() {
        union() { translate([0,0,t/2]) cube([w,d,t],center=true); translate([0,0,h/2]) cube([opening_w+5,opening_d+5,h],center=true); }
        translate([0,0,h/2]) cube([opening_w,opening_d,h+2],center=true);
        for(x=[-w/2+4,w/2-4]) translate([x,0,-1]) cylinder(d=3.2,h=t+2,$fn=24);
      }
    }`),
  part('din_rail_end_stop','DIN 导轨端部限位块','struct','bracket','44×20×15 mm','底部导轨让位槽、顶面锁紧孔与双侧固定孔。',
    `module din_rail_end_stop(w=44,d=20,h=15,rail_w=35,groove_h=7) {
      difference() {
        translate([0,0,h/2]) cube([w,d,h],center=true);
        translate([0,0,(groove_h-1)/2]) cube([rail_w,d+2,groove_h+1],center=true);
        translate([0,0,-1]) cylinder(d=3.4,h=h+2,$fn=24);
        for(x=[-w/2+2.2,w/2-2.2]) translate([x,0,-1]) cylinder(d=2.4,h=h+2,$fn=24);
      }
    }`),
  part('pcb_edge_guide','电路板插槽导向条','mcu','bracket','70×14×12 mm','带插板槽的导向条和四个固定孔，适合模块抽拉安装。',
    `module pcb_edge_guide(l=70,w=14,h=12,slot_w=2.2,bottom=4) {
      difference() {
        translate([0,0,h/2]) cube([l,w,h],center=true);
        translate([0,0,h/2+bottom]) cube([l+2,slot_w,h],center=true);
        for(x=[-l/2+8,l/2-8]) for(y=[-w/2+3,w/2-3]) translate([x,y,-1]) cylinder(d=2.8,h=h+2,$fn=24);
      }
    }`),
  part('hand_knob','滚花手调旋钮','hardware','gear','Ø32×16 mm','周向圆齿握持、轴孔和顶丝孔，作为手动调节参考件。',
    `module hand_knob(d=28,h=16,bore=6.2,lobes=16) {
      difference() {
        union() {
          cylinder(d=d,h=h,$fn=64);
          for(a=[0:360/lobes:359]) rotate([0,0,a]) translate([d/2-.5,0,0]) cylinder(d=5,h=h,$fn=16);
        }
        translate([0,0,3]) cylinder(d=bore,h=h,$fn=32);
        translate([0,0,h*.6]) rotate([0,90,0]) cylinder(d=2.8,h=d,$fn=24);
      }
    }`),
  part('hose_reducer','软管渐缩转接管','wiring','tube','Ø28×34 mm','直通锥形内腔与端部挡边；不声明承压或防漏能力。',
    `module hose_reducer(d=20,outlet=12,h=34,wall=2,flange=4) {
      difference() {
        union() { cylinder(d1=d+wall*2,d2=outlet+wall*2,h=h,$fn=64); cylinder(d=d+wall*2+flange,h=3,$fn=64); }
        translate([0,0,-.1]) cylinder(d1=d+.02,d2=outlet-.02,h=h+.2,$fn=64);
      }
    }`),
  part('optical_sensor_fork','槽型光电传感器支架','sensor','sensor','48×26×32 mm','双侧传感器安装耳、横向对射孔和底部固定孔。',
    `module optical_sensor_fork(w=48,d=26,h=32,wall=5,beam_d=8) {
      difference() {
        union() { translate([0,0,wall/2]) cube([w,d,wall],center=true); for(s=[-1,1]) translate([s*(w-wall)/2,0,h/2]) cube([wall,d,h],center=true); }
        translate([0,0,h*.65]) rotate([0,90,0]) cylinder(d=beam_d,h=w+2,center=true,$fn=40);
        for(x=[-w/4,w/4]) translate([x,0,-1]) cylinder(d=3.4,h=wall+2,$fn=24);
      }
    }`),
];
