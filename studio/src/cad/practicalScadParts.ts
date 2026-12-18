import type { ScadPartFile } from './scadLibrary';

function part(file: string, label: string, category: ScadPartFile['category'], icon: ScadPartFile['icon'],
  dimsHint: string, summary: string, source: string, defaultZ = 0): ScadPartFile {
  return { file: file + '.scad', label, category, icon, dimsHint, summary, defaultZ,
    source: '// 单位 mm；参数为可编辑的设计初值，装配间隙可在参数面板调整。\n' + source };
}

export const PRACTICAL_SCAD_PARTS: ScadPartFile[] = [
  part('din_rail_clip', 'DIN 导轨卡座', 'struct', 'bracket', '44×26×12 mm', '双侧卡唇、安装长孔与中部减重腔，可调整导轨宽度。',
    `module din_rail_clip(w=44, d=26, h=12, wall=3, rail_w=35, bolt_d=3.4) {
      difference() {
        union() {
          translate([0,0,wall/2]) cube([w,d,wall],center=true);
          for(s=[-1,1]) translate([s*(rail_w/2+wall/2),0,h/2]) cube([wall,d,h],center=true);
          for(s=[-1,1]) translate([s*(rail_w/2-1),0,h-wall/2]) cube([wall+2,d,wall],center=true);
        }
        for(y=[-d/3,d/3]) translate([0,y,-1]) cylinder(d=bolt_d,h=wall+2,$fn=24);
      }
    }`),
  part('cable_chain_link', '拖链链节', 'struct', 'bracket', '24×20×16 mm', '开放穿线通道、铰接侧耳及转轴孔，适合组合拖链。',
    `module cable_chain_link(w=24, pitch=20, h=16, wall=2.4, pin_d=3.2) {
      difference() {
        union() {
          translate([0,0,wall/2]) cube([w,pitch,wall],center=true);
          for(s=[-1,1]) translate([s*(w/2-wall/2),0,h/2]) cube([wall,pitch,h],center=true);
          for(s=[-1,1]) for(y=[-pitch/2,pitch/2]) translate([s*(w/2-wall/2),y,h*.6])
            rotate([0,90,0]) cylinder(d=8,h=wall,center=true,$fn=24);
        }
        for(y=[-pitch/2,pitch/2]) translate([0,y,h*.6]) rotate([0,90,0]) cylinder(d=pin_d,h=w+4,center=true,$fn=24);
      }
    }`),
  part('drag_chain_anchor', '拖链端部固定座', 'struct', 'bracket', '38×24×18 mm', '带四个螺钉孔和双耳轴孔的拖链端部安装座。',
    `module drag_chain_anchor(w=38,d=24,h=18,t=3,bolt_d=3.4) {
      difference() {
        union() {
          translate([0,0,t/2]) cube([w,d,t],center=true);
          for(s=[-1,1]) translate([s*12,0,h/2]) cube([t,12,h],center=true);
        }
        for(x=[-w/2+5,w/2-5]) for(y=[-d/2+5,d/2-5]) translate([x,y,-1]) cylinder(d=bolt_d,h=t+2,$fn=24);
        translate([0,0,h-5]) rotate([0,90,0]) cylinder(d=3.2,h=w,center=true,$fn=24);
      }
    }`),
  part('fan_guard_40', '40mm 风扇防护网', 'struct', 'plate', '44×44×3 mm', '圆环、十字支撑和四角安装孔；孔距可调。',
    `module fan_guard_40(w=44,t=3,spacing=32,bolt_d=3.4,rib=2) {
      difference() {
        union() {
          difference() { cube([w,w,t],center=true); cylinder(d=w-8,h=t+2,center=true,$fn=48); }
          for(r=[7,13,18]) difference() { cylinder(r=r,h=t,center=true,$fn=48); cylinder(r=max(.5,r-rib),h=t+2,center=true,$fn=48); }
          cube([w,rib,t],center=true); cube([rib,w,t],center=true);
        }
        for(x=[-spacing/2,spacing/2]) for(y=[-spacing/2,spacing/2]) translate([x,y,0]) cylinder(d=bolt_d,h=t+2,center=true,$fn=24);
      }
    }`, 1.5),
  part('fan_duct_40', '风扇渐缩风道', 'struct', 'tube', '44×44×32 mm', '方形法兰、渐缩圆风道和贯穿通风腔。',
    `module fan_duct_40(w=44,h=32,outlet=24,wall=2.4,spacing=32) {
      difference() {
        union() { translate([0,0,wall/2]) cube([w,w,wall],center=true); cylinder(d1=w-4,d2=outlet+wall*2,h=h,$fn=48); }
        translate([0,0,-1]) cylinder(d1=w-4-wall*2,d2=outlet,h=h+2,$fn=48);
        for(x=[-spacing/2,spacing/2]) for(y=[-spacing/2,spacing/2]) translate([x,y,-1]) cylinder(d=3.4,h=wall+2,$fn=24);
      }
    }`),
  part('snap_hinge_leaf', '双耳合页叶片', 'hardware', 'bracket', '36×24×12 mm', '安装叶片与双耳铰链，配套销轴可组成可拆合页。',
    `module snap_hinge_leaf(w=36,d=24,t=3,barrel_d=10,pin_d=3.2) {
      difference() {
        union() {
          translate([0,d/2,t/2]) cube([w,d,t],center=true);
          for(x=[-w/3,w/3]) translate([x,0,barrel_d/2]) rotate([0,90,0]) cylinder(d=barrel_d,h=w/4,center=true,$fn=32);
        }
        translate([0,0,barrel_d/2]) rotate([0,90,0]) cylinder(d=pin_d,h=w+4,center=true,$fn=24);
        for(x=[-w/3,w/3]) translate([x,d*.7,-1]) cylinder(d=3.4,h=t+2,$fn=24);
      }
    }`),
  part('hinge_pin', '合页销轴', 'hardware', 'fastener', 'Ø3×42 mm', '带限位帽的可调长销轴。',
    `module hinge_pin(d=3,l=42,head_d=7,head_h=2) { union() { cylinder(d=d,h=l,$fn=32); translate([0,0,l]) cylinder(d=head_d,h=head_h,$fn=32); } }`),
  part('dovetail_rail', '燕尾导轨', 'drive', 'plate', '90×24×12 mm', '梯形导轨、底板和两端安装孔。',
    `module dovetail_rail(l=90,w=24,h=12,base_t=3,top_w=18,neck_w=12) {
      difference() {
        union() {
          translate([0,0,base_t/2]) cube([l,w,base_t],center=true);
          rotate([90,0,90]) linear_extrude(height=l,center=true) polygon([[-neck_w/2,base_t],[neck_w/2,base_t],[top_w/2,h],[-top_w/2,h]]);
        }
        for(x=[-l/2+7,l/2-7]) translate([x,0,-1]) cylinder(d=3.4,h=h+2,$fn=24);
      }
    }`),
  part('dovetail_carriage', '燕尾滑台', 'drive', 'bracket', '32×30×18 mm', '带贯通燕尾槽、可调间隙和顶面安装孔的滑块。',
    `module dovetail_carriage(l=32,w=30,h=18,top_w=18,neck_w=12,gap=.35) {
      difference() {
        translate([0,0,h/2]) cube([l,w,h],center=true);
        rotate([90,0,90]) linear_extrude(height=l+2,center=true) polygon([[-neck_w/2-gap,-1],[neck_w/2+gap,-1],[top_w/2+gap,12],[-top_w/2-gap,12]]);
        for(x=[-l/3,l/3]) translate([x,0,10]) cylinder(d=3.4,h=h,$fn=24);
      }
    }`),
  part('shaft_pillow_block', '光轴支撑轴承座', 'drive', 'bearing', '40×18×32 mm', '安装底座、贯穿轴孔和夹紧开缝。',
    `module shaft_pillow_block(w=40,d=18,h=32,shaft_d=8,wall=4) {
      difference() {
        union() {
          translate([0,0,wall/2]) cube([w,d,wall],center=true);
          translate([0,0,h/2]) cube([shaft_d+wall*3,d,h],center=true);
        }
        translate([0,0,h*.65]) rotate([90,0,0]) cylinder(d=shaft_d,h=d+2,center=true,$fn=40);
        translate([0,0,h]) cube([1,d+2,h*.7],center=true);
        for(x=[-w/2+5,w/2-5]) translate([x,0,-1]) cylinder(d=3.4,h=wall+2,$fn=24);
      }
    }`),
  part('flexible_shaft_coupler', '开槽柔性联轴器', 'drive', 'tube', 'Ø20×28 mm', '双孔径轴孔、交替柔性切槽与顶丝孔。',
    `module flexible_shaft_coupler(d=20,h=28,bore_a=5,bore_b=8,slot=.9) {
      difference() {
        cylinder(d=d,h=h,$fn=48);
        translate([0,0,-1]) cylinder(d=bore_a,h=h/2+2,$fn=32);
        translate([0,0,h/2]) cylinder(d=bore_b,h=h/2+1,$fn=32);
        for(i=[0:3]) translate([0,0,8+i*3]) rotate([0,0,i*90]) translate([d/4,0,0]) cube([d,d,slot],center=true);
        for(z=[4,h-4]) translate([0,0,z]) rotate([0,90,0]) cylinder(d=3,h=d,$fn=24);
      }
    }`),
  part('timing_idler', '同步带惰轮', 'drive', 'bearing', 'Ø22×12 mm', '双挡边、中心轴承孔和减重孔的惰轮。',
    `module timing_idler(d=18,h=12,bore=5,flange=2) {
      difference() {
        union() { cylinder(d=d,h=h,$fn=48); cylinder(d=d+flange*2,h=1.5,$fn=48); translate([0,0,h-1.5]) cylinder(d=d+flange*2,h=1.5,$fn=48); }
        translate([0,0,-1]) cylinder(d=bore,h=h+2,$fn=32);
        for(a=[0:60:300]) rotate([0,0,a]) translate([d*.3,0,-1]) cylinder(d=2,h=h+2,$fn=16);
      }
    }`),
  part('belt_clamp', '同步带齿形压板', 'drive', 'plate', '30×16×6 mm', '底面带齿槽、两侧安装孔，齿距和带宽可调。',
    `module belt_clamp(l=30,w=16,h=6,pitch=2,belt_w=6) {
      difference() {
        translate([0,0,h/2]) cube([l,w,h],center=true);
        for(x=[-l/2+pitch:pitch:l/2-pitch]) translate([x,0,0]) cube([pitch*.5,belt_w,2],center=true);
        for(x=[-l/3,l/3]) for(y=[-w/2+3,w/2-3]) translate([x,y,-1]) cylinder(d=3.2,h=h+2,$fn=24);
      }
    }`),
  part('hose_saddle', '软管鞍形固定夹', 'struct', 'bracket', '34×14×18 mm', '半圆夹持槽、两翼螺钉孔，用于软管或线束。',
    `module hose_saddle(tube_d=12,wall=3,w=34,d=14) {
      difference() {
        union() { translate([0,0,wall/2]) cube([w,d,wall],center=true); rotate([90,0,0]) cylinder(d=tube_d+wall*2,h=d,center=true,$fn=40); }
        rotate([90,0,0]) cylinder(d=tube_d,h=d+2,center=true,$fn=40);
        translate([0,0,-20]) cube([w+2,d+2,40],center=true);
        for(x=[-w/2+4,w/2-4]) translate([x,0,-1]) cylinder(d=3.4,h=wall+2,$fn=24);
      }
    }`),
  part('perfboard_frame', '洞洞板安装框', 'mcu', 'plate', '70×50×8 mm', '开放底部、安装立柱和四角螺钉孔，便于接线。',
    `module perfboard_frame(w=70,d=50,h=8,wall=3,spacing_x=58,spacing_y=38) {
      difference() {
        union() {
          difference() { translate([0,0,wall/2]) cube([w,d,wall],center=true); translate([0,0,wall/2]) cube([w-wall*4,d-wall*4,wall+2],center=true); }
          for(x=[-spacing_x/2,spacing_x/2]) for(y=[-spacing_y/2,spacing_y/2]) translate([x,y,0]) cylinder(d=7,h=h,$fn=24);
        }
        for(x=[-spacing_x/2,spacing_x/2]) for(y=[-spacing_y/2,spacing_y/2]) translate([x,y,-1]) cylinder(d=2.8,h=h+2,$fn=24);
      }
    }`),
  part('connector_panel', '接线端子安装面板', 'struct', 'plate', '80×32×4 mm', '矩形接口窗口、线束孔和四角螺钉孔。',
    `module connector_panel(w=80,d=32,t=4,port_w=18,port_h=10,count=3) {
      difference() {
        translate([0,0,t/2]) cube([w,d,t],center=true);
        for(i=[0:count-1]) translate([(i-(count-1)/2)*(port_w+5),0,t/2]) cube([port_w,port_h,t+2],center=true);
        for(x=[-w/2+4,w/2-4]) for(y=[-d/2+4,d/2-4]) translate([x,y,-1]) cylinder(d=3.4,h=t+2,$fn=24);
      }
    }`),
  part('t_slot_nut', '型材 T 槽螺母', 'hardware', 'fastener', '16×8×5 mm', '梯形截面与中心螺钉孔；槽宽和螺纹底孔可调。',
    `module t_slot_nut(l=16,w=8,h=5,bolt_d=3.4) {
      difference() {
        rotate([90,0,0]) linear_extrude(height=w,center=true) polygon([[-l/2,0],[l/2,0],[l/2-2,h],[-l/2+2,h]]);
        translate([0,0,-1]) cylinder(d=bolt_d,h=h+2,$fn=24);
      }
    }`),
  part('ball_joint_socket', '球头夹持座', 'struct', 'bearing', 'Ø26×24 mm', '球形内腔、颈部开口和侧面收紧缝。',
    `module ball_joint_socket(ball_d=18,wall=3,gap=.4,base_d=30) {
      difference() {
        union() { cylinder(d=base_d,h=4,$fn=40); translate([0,0,13]) sphere(d=ball_d+wall*2,$fn=40); }
        translate([0,0,13]) sphere(d=ball_d+gap,$fn=40);
        translate([0,0,22]) cylinder(d=ball_d*.65,h=20,center=true,$fn=32);
        translate([0,0,18]) cube([1,base_d+2,24],center=true);
      }
    }`),
  part('motor_encoder_disk', '电机光电编码盘', 'sensor', 'washer', 'Ø40×2 mm', '径向透光槽与轴孔，槽数和占空比可调。',
    `module motor_encoder_disk(d=40,t=2,slots=20,shaft_d=5) {
      difference() {
        cylinder(d=d,h=t,$fn=80);
        translate([0,0,-1]) cylinder(d=shaft_d,h=t+2,$fn=32);
        for(i=[0:slots-1]) rotate([0,0,i*360/slots]) translate([d*.35,0,t/2]) cube([d*.2,1.7,t+2],center=true);
      }
    }`),
  part('bumper_foot', '缓冲防滑脚垫', 'struct', 'foot', 'Ø20×10 mm', '阶梯脚垫、安装通孔和螺钉沉孔。',
    `module bumper_foot(d=20,h=10,bolt_d=3.4,head_d=7) {
      difference() {
        union() { cylinder(d=d,h=h*.65,$fn=40); translate([0,0,h*.65]) cylinder(d1=d,d2=d*.7,h=h*.35,$fn=40); }
        translate([0,0,-1]) cylinder(d=bolt_d,h=h+2,$fn=24);
        translate([0,0,h*.55]) cylinder(d=head_d,h=h,$fn=32);
      }
    }`),
];
