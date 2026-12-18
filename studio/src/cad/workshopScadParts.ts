import type { ScadPartFile } from './scadLibrary';

function part(file: string, label: string, category: ScadPartFile['category'], icon: ScadPartFile['icon'],
  dimsHint: string, summary: string, source: string): ScadPartFile {
  return { file: file + '.scad', label, category, icon, dimsHint, summary, defaultZ: 0,
    source: '// 单位 mm，所有装配与孔径尺寸均可按需要修改。\n' + source };
}
export const WORKSHOP_SCAD_PARTS: ScadPartFile[] = [
  part('cable_tie_base','扎带固定底座','wiring','plate','24×24×5 mm','双向穿带槽、减重腔和四角螺钉孔。',
    `module cable_tie_base(w=24,d=24,h=5,slot_w=4,bolt_d=3.2) {
      difference() {
        translate([0,0,h/2]) cube([w,d,h],center=true);
        translate([0,0,h*.58]) cube([w+2,slot_w,h*.42],center=true);
        translate([0,0,h*.58]) cube([slot_w,d+2,h*.42],center=true);
        for(x=[-w/2+4,w/2-4]) for(y=[-d/2+4,d/2-4]) translate([x,y,-1]) cylinder(d=bolt_d,h=h+2,$fn=24);
      }
    }`),
  part('panel_grommet','开口护线圈','wiring','washer','Ø24×10 mm','穿板护线环，带限位法兰与可调开口。',
    `module panel_grommet(d=24,bore=12,h=10,flange=3,slit=1) {
      difference() {
        union() { cylinder(d=d,h=2,$fn=48); cylinder(d=d-flange*2,h=h,$fn=48); }
        translate([0,0,-1]) cylinder(d=bore,h=h+2,$fn=48);
        translate([d/2,0,h/2]) cube([d,slit,h+2],center=true);
      }
    }`),
  part('strain_relief_clamp','线束应力释放夹','wiring','bracket','36×18×14 mm','半圆压线通道、平底座和两侧固定孔。',
    `module strain_relief_clamp(w=36,d=18,h=14,cable_d=8,t=3) {
      difference() {
        union() { translate([0,0,t/2]) cube([w,d,t],center=true); translate([0,0,h/2]) cube([cable_d+8,d,h],center=true); }
        translate([0,0,t+cable_d/2]) rotate([90,0,0]) cylinder(d=cable_d,h=d+2,center=true,$fn=32);
        for(x=[-w/2+4,w/2-4]) translate([x,0,-1]) cylinder(d=3.4,h=t+2,$fn=24);
      }
    }`),
  part('slotted_wire_duct','开槽走线槽','wiring','bracket','80×24×16 mm','带底部螺孔、两侧出线槽的开放线槽。',
    `module slotted_wire_duct(l=80,w=24,h=16,wall=2,slot_pitch=10) {
      difference() {
        translate([0,0,h/2]) cube([l,w,h],center=true);
        translate([0,0,h/2+wall]) cube([l+2,w-wall*2,h],center=true);
        for(x=[-l/2+slot_pitch:slot_pitch:l/2-slot_pitch]) for(s=[-1,1])
          translate([x,s*w/2,h*.72]) cube([3,wall*3,h*.7],center=true);
        for(x=[-l/3,l/3]) translate([x,0,-1]) cylinder(d=3.4,h=wall+2,$fn=24);
      }
    }`),
  part('wire_duct_lid','走线槽扣盖','wiring','plate','80×28×5 mm','盖板与双侧下沉边，配套开槽线槽。',
    `module wire_duct_lid(l=80,w=28,t=2,lip_h=3,wall=2) {
      union() {
        translate([0,0,lip_h+t/2]) cube([l,w,t],center=true);
        for(s=[-1,1]) translate([0,s*(w/2-wall/2),lip_h/2]) cube([l,wall,lip_h],center=true);
      }
    }`),
  part('honeycomb_vent_panel','蜂窝通风面板','enclosure','plate','80×60×3 mm','规则六边形通风孔与四角安装孔。',
    `module honeycomb_vent_panel(w=80,d=60,t=3,pitch=10,bolt_d=3.4) {
      difference() {
        translate([0,0,t/2]) cube([w,d,t],center=true);
        for(row=[-floor((d-16)/pitch/1.73):floor((d-16)/pitch/1.73)])
          for(col=[-floor((w-16)/pitch/2):floor((w-16)/pitch/2)])
            translate([col*pitch+(abs(row)%2)*pitch/2,row*pitch*.866,-1]) cylinder(r=pitch*.34,h=t+2,$fn=6);
        for(x=[-w/2+5,w/2-5]) for(y=[-d/2+5,d/2-5]) translate([x,y,-1]) cylinder(d=bolt_d,h=t+2,$fn=24);
      }
    }`),
  part('ventilated_project_box','通风控制器底壳','enclosure','rounded-box','80×55×28 mm','开放底壳、侧面风孔、四角螺柱与安装通孔。',
    `module ventilated_project_box(w=80,d=55,h=28,wall=2.4,boss_d=7) {
      difference() {
        union() {
          difference() { translate([0,0,h/2]) cube([w,d,h],center=true); translate([0,0,h/2+wall]) cube([w-wall*2,d-wall*2,h],center=true); }
          for(x=[-w/2+7,w/2-7]) for(y=[-d/2+7,d/2-7]) translate([x,y,0]) cylinder(d=boss_d,h=h-3,$fn=24);
        }
        for(x=[-w/2+7,w/2-7]) for(y=[-d/2+7,d/2-7]) translate([x,y,-1]) cylinder(d=2.8,h=h+2,$fn=24);
        for(x=[-20:8:20]) for(s=[-1,1]) translate([x,s*d/2,h*.6]) cube([3,wall*3,h*.4],center=true);
      }
    }`),
  part('project_box_lid','控制器止口顶盖','enclosure','plate','80×55×6 mm','配套通风控制器底壳，带止口框与安装孔。',
    `module project_box_lid(w=80,d=55,t=2.4,lip_h=3.6,wall=2.4,gap=.4) {
      difference() {
        union() {
          translate([0,0,lip_h+t/2]) cube([w,d,t],center=true);
          difference() {
            translate([0,0,lip_h/2]) cube([w-wall*2-gap,d-wall*2-gap,lip_h],center=true);
            translate([0,0,lip_h/2]) cube([w-wall*4-gap,d-wall*4-gap,lip_h+2],center=true);
          }
        }
        for(x=[-w/2+7,w/2-7]) for(y=[-d/2+7,d/2-7]) translate([x,y,-1]) cylinder(d=3.4,h=lip_h+t+2,$fn=24);
      }
    }`),
  part('terminal_guard','接线端子防护罩','enclosure','rounded-box','48×24×18 mm','开放底部、端部出线口与顶部观察槽。',
    `module terminal_guard(w=48,d=24,h=18,wall=2.4) {
      difference() {
        translate([0,0,h/2]) cube([w,d,h],center=true);
        translate([0,0,h/2-wall]) cube([w-wall*2,d-wall*2,h],center=true);
        for(s=[-1,1]) translate([s*w/2,0,4]) cube([wall*3,d*.6,10],center=true);
        for(x=[-w/3:6:w/3]) translate([x,0,h]) cube([2,d*.55,wall*3],center=true);
      }
    }`),
  part('sensor_sunshade','传感器百叶遮阳架','sensor','sensor','60×40×28 mm','多层遮阳百叶、四角连接柱与安装孔。',
    `module sensor_sunshade(w=60,d=40,h=28,layers=5,t=2) {
      difference() {
        union() {
          for(i=[0:layers-1]) translate([0,0,i*(h-t)/max(1,layers-1)+t/2]) cube([w,d,t],center=true);
          for(x=[-w/2+5,w/2-5]) for(y=[-d/2+5,d/2-5]) translate([x,y,0]) cylinder(d=6,h=h,$fn=24);
        }
        for(x=[-w/2+5,w/2-5]) for(y=[-d/2+5,d/2-5]) translate([x,y,-1]) cylinder(d=3.2,h=h+2,$fn=24);
      }
    }`),
  part('micro_sd_case','小型存储模块托壳','mcu','rounded-box','40×30×8 mm','开放模块安装托壳和插卡窗口，模块尺寸可调。',
    `module micro_sd_case(w=40,d=30,h=8,wall=2,slot_w=22) {
      difference() {
        translate([0,0,h/2]) cube([w,d,h],center=true);
        translate([0,0,h/2+wall]) cube([w-wall*2,d-wall*2,h],center=true);
        translate([0,d/2,h*.6]) cube([slot_w,wall*3,3],center=true);
        for(x=[-w/2+5,w/2-5]) translate([x,0,-1]) cylinder(d=2.8,h=h+2,$fn=24);
      }
    }`),
  part('adjustable_motor_plate','可调孔距电机安装板','actuator','plate','80×60×4 mm','四组长圆孔及中心轴孔，适应不同安装孔距。',
    `module adjustable_motor_plate(w=80,d=60,t=4,slot_l=24,slot_d=4.3,shaft_d=22) {
      difference() {
        translate([0,0,t/2]) cube([w,d,t],center=true);
        translate([0,0,-1]) cylinder(d=shaft_d,h=t+2,$fn=40);
        for(x=[-w*.3,w*.3]) for(y=[-d*.3,d*.3]) hull() {
          translate([x-slot_l/2,y,-1]) cylinder(d=slot_d,h=t+2,$fn=24);
          translate([x+slot_l/2,y,-1]) cylinder(d=slot_d,h=t+2,$fn=24);
        }
      }
    }`),
  part('timing_pulley','齿形同步轮参考件','drive','gear','Ø28×16 mm','可调齿数、齿深、挡边和轴孔的同步轮参考模型。',
    `module timing_pulley(r=12,h=16,teeth=20,tooth_depth=.7,bore=5,flange=2) {
      difference() {
        union() {
          linear_extrude(height=h) polygon([for(i=[0:teeth*4-1]) let(a=i*360/(teeth*4),rr=r+((i%4==1||i%4==2)?tooth_depth:-tooth_depth)) [rr*cos(a),rr*sin(a)]]);
          cylinder(r=r+flange,h=1.5,$fn=64);
          translate([0,0,h-1.5]) cylinder(r=r+flange,h=1.5,$fn=64);
        }
        translate([0,0,-1]) cylinder(d=bore,h=h+2,$fn=32);
      }
    }`),
  part('linear_guide_rod','直线导向光轴','drive','tube','80×8×8 mm','圆形截面导杆，长度和直径均可调整。',
    `module linear_guide_rod(l=80,d=8) { translate([0,0,d/2]) rotate([0,90,0]) cylinder(d=d,h=l,center=true,$fn=48); }`),
  part('leadscrew_flange_nut','丝杆法兰螺母座','drive','bearing','Ø22×18 mm','法兰孔阵列与中心配合孔；不含螺纹牙型。',
    `module leadscrew_flange_nut(d=22,h=18,bore=8.4,flange_t=4,body_d=13) {
      difference() {
        union() { cylinder(d=d,h=flange_t,$fn=48); cylinder(d=body_d,h=h,$fn=32); }
        translate([0,0,-1]) cylinder(d=bore,h=h+2,$fn=40);
        for(a=[0:90:270]) rotate([0,0,a]) translate([d*.37,0,-1]) cylinder(d=2.8,h=flange_t+2,$fn=24);
      }
    }`),
  part('caster_ball_mount','万向滚珠安装杯','actuator','bearing','40×32×19 mm','带球形容纳腔、底座与安装孔的滚珠安装杯。',
    `module caster_ball_mount(w=40,d=32,h=19,ball_d=20,t=3) {
      difference() {
        union() { translate([0,0,t/2]) cube([w,d,t],center=true); cylinder(d=ball_d+9,h=h,$fn=48); }
        translate([0,0,h-4]) sphere(d=ball_d,$fn=48);
        translate([0,0,h+5]) cylinder(d=ball_d*.8,h=18,center=true,$fn=40);
        for(x=[-w/2+4,w/2-4]) for(y=[-d/2+4,d/2-4]) translate([x,y,-1]) cylinder(d=3.4,h=t+2,$fn=24);
      }
    }`),
];
