import {ballScrewRig,rollerScrewRig} from './screwRaces';
import {drumSource,ropeLink,flexTooth,pulley, linkGeometry, screw, internalThread, tau, series, bevel, ringSource,cycloidSource} from './contactGeometry';
import type { CadExampleTemplate } from './cadExamples';
import { type TransmissionRig, bearing, p, rig, shaftPin, X, Y, Z } from './transmissionRig';

// Sample conjugate 24° involute flanks down to the base circle. The
// small root relief and flank clearance allow contact across reversals.
const spur = `module rt_spur_gear(teeth=16, mod=2, thickness=8, bore=5) {
  pitch=teeth*mod/2;
  base=pitch*cos(24);
  root=pitch-1.18*mod;
  tip=pitch+0.85*mod;
  function inv(a)=tan(a)*180/PI-a;
  function flank(r,s)=let(a=s*(90/teeth-0.025/pitch*180/PI+inv(24)-inv(acos(min(1,base/r)))))
    [r*cos(a),r*sin(a)];
  start=max(root,base);
  difference(){
    union(){
      cylinder(r=root,h=thickness,center=true,$fn=teeth*8);
      for(i=[0:teeth-1]) rotate([0,0,i*360/teeth])
        linear_extrude(height=thickness,center=true)
          polygon(concat([flank(root-0.15,-1)],
            [for (n=[0:10]) flank(start+(tip-start)*n/10,-1)],
            [for (n=[10:-1:0]) flank(start+(tip-start)*n/10,1)],
            [flank(root-0.15,1)]));
      cylinder(r=min(root,bore/2+3),h=thickness,center=true,$fn=32);
    }
    cylinder(d=bore,h=thickness+4,center=true,$fn=32);
  }
}`;

const rack = `module rt_gear_rack(teeth=14, mod=2, width=8, base_h=6) {
  pitch=PI*mod;
  h=2.03*mod;
  a=pitch/4-0.025+(1.18*mod+0.1)*tan(24);
  b=pitch/4-0.025-0.85*mod*tan(24);
  translate([0,-base_h/2,0]) cube([teeth*pitch,base_h,width],center=true);
  for(i=[0:teeth-1]) translate([(i+0.5-teeth/2)*pitch,0,0])
    linear_extrude(height=width,center=true) polygon([[-a,-0.1],[a,-0.1],[b,h],[-b,h]]);
}`;

const rollerRing = `module rt_roller_ring(r=14, bore=7, h=3) {
  difference() {
    cylinder(r=r,h=h,center=true,$fn=48);
    cylinder(r=bore,h=h+2,center=true,$fn=48);
  }
}`;

function loopDrive(r:TransmissionRig,belt:boolean) {
  const [n,m,k,pitch,h]=belt?[16,26,12,4.7,3]:[12,18,8,7.2,2];
  const radius=(count:number)=>pitch/(2*Math.sin(Math.PI/count));
  const a=radius(n), b=radius(m), d=Math.sqrt((k*pitch)**2-(a-b)**2);
  const name=belt?'belt':'chain', label=belt?'同步带':'链', pulleyName=belt?'pulley':'sprocket';
  const left=pulleyName+'_1',right=pulleyName+'_2';
  r.add(shaftPin(name+'_s2','从动轴',d/2,0,16,2.4));
  for(const [id,x,z,color] of [[left,-d/2,n,belt?'#3b82f6':'#ef4444'],[right,d/2,m,belt?'#f59e0b':'#10b981']] as const) {
    const module='rt_compound_'+id;
    r.add(p(id,module+'.scad',(id===left?'主动':'从动')+label+'轮 (Z'+z+')',module+'();',
      x,0,11,color,[0,0,90],pulley(module,z,pitch,h)));
    r.dot(id,id===left?7:13,h);
  }
  r.vertical(left,belt?39:36);
  r.hinge(right,Z,undefined,'base_plate',.000012);
  Object.assign(r.sim.actuators.input,{stallTorqueNm:.012});
  r.sim.concaveIds=[left,right];
  const path=[
    ...series(k,i=>[-d/2+d*i/k,a+(b-a)*i/k]),
    ...series(m/2,i=>[d/2+b*Math.sin(tau*i/m),b*Math.cos(tau*i/m)]),
    ...series(k,i=>[d/2-d*i/k,-b+(b-a)*i/k]),
    ...series(n/2,i=>[-d/2-a*Math.sin(tau*i/n),-a*Math.cos(tau*i/n)]),
  ];
  const id=(i:number)=>i?name+'_'+i:name;
  const source=linkGeometry(pitch,h,belt);
  path.forEach(([x,y],i)=>{
    const [u,v]=path[(i+1)%path.length];
    r.add(p(id(i),'rt_compound_link.scad',label+'节 '+(i+1),'rt_compound_link();',x,y,11,
      belt?'#1e293b':i%2?'#475569':'#94a3b8',[0,0,Math.atan2(v-y,u-x)*360/tau],source));
    if(i===0) r.planar(id(i),Z);
    else r.hinge(id(i),Z,[x,y,11],id(i-1),1e-9);
    r.sim.joints[r.sim.joints.length-1].link=true;
    r.sim.concaveIds.push(id(i));
  });
  r.ball(id(path.length-1),id(0));
}

/** Editable assemblies for 「机器人怎么动起来？｜机械传动 20 讲」. */
export const TRANSMISSION_CAD_EXAMPLES: CadExampleTemplate[] = [
  {
    id: 'rt-01-spur-gear',
    title: '01 直齿轮',
    lessonUrl: '/lessons/transmission/lesson-01.html',
    subtitle: '谁转得更快？ · 主动小齿轮 (Z12) + 从动大齿轮 (Z24)',
    badge: '机器人传动',
    description: '两个平行轴外啮合直齿轮，小齿轮转得快、大齿轮转得慢，且两者转动方向相反（1:2 减速增扭）。',
    activities: [
      '在物理仿真中运行。小齿轮每转两圈，大齿轮上的白点反向转一圈。',
      '盯住红色小齿轮，再看绿色大齿轮，比较两轮齿数与转速比。',
      '复位后将从动轮、从动轴和白点沿 X 轴一起移开 10 毫米。重新启动，观察从动轮转速。',
    ],
    design: rig('01 直齿轮传动', [106, 62], [
      shaftPin('shaft_2', '从动轴', 18, 0, 16, 2.4),
      p('pinion', 'rt_spur_gear.scad', '主动小齿轮 (Z12)', 'rt_spur_gear(teeth=12, mod=2.0, thickness=8, bore=5);', -18, 0, 9, '#ef4444', [0,0,0], spur),
      p('gear', 'rt_spur_gear.scad', '从动大齿轮 (Z24)', 'rt_spur_gear(teeth=24, mod=2.0, thickness=8, bore=5);', 18, 0, 9, '#22c55e', [0, 0, 7.5], spur),
    ], (r) => {
      r.vertical('pinion', 36);
      r.hinge('gear',Z,undefined,'base_plate',.000025);
      r.sim.concaveIds = ['pinion','gear'];
      r.dot('pinion', 7, 4);
      r.dot('gear', 17, 4);
    }),
  },
  {
    id: 'rt-02-bevel-gear',
    title: '02 锥齿轮',
    lessonUrl: '/lessons/transmission/lesson-02.html',
    subtitle: '转动怎样拐弯？ · 90° 正交主从锥齿轮副',
    badge: '机器人传动',
    description: '两根相互垂直的转轴通过 锥面轮齿啮合，把水平转动顺畅拐弯 90° 传递到竖直轴。',
    activities: [
      '在物理仿真中运行。输入轴每转 10 圈，竖直轴上的大轮转 7 圈。',
      '比较竖直从动锥齿轮与水平主动锥齿轮的轴线方向。',
      '两根轴靠锥齿面接触传力，锁止大轮后观察输入轴转速和扭矩。',
    ],
    design: rig('02 锥齿轮传动', [122, 64, -12], [
      shaftPin('shaft_v', '竖直输出轴', 0, 0, 26, 2.4),
      bearing('bevel_support', '输入轴支承座', [-35, 0, 26], 5),
      p('shaft_h', 'solid_cylinder.scad', '水平输入轴', 'solid_cylinder(h=34, r=2.4);', -24, 0, 26, '#94a3b8', [0, 90, 0]),
      p('bevel_big', 'rt_compound_big.scad', '下方大锥齿轮', 'rt_compound_big();', 0, 0, 12, '#22c55e',[0,0,0],bevel('rt_compound_big',20,14,2,.5,5)),
      p('bevel_small', 'rt_compound_small.scad', '侧面小锥齿轮', 'rt_compound_small();', -20, 0, 26, '#ef4444', [0, 90, 0],bevel('rt_compound_small',14,20,2,0,5)),
    ], (r) => {
      r.motor('shaft_h', 28, X, [-56, 0, 26], 10);
      r.weld('shaft_h', 'bevel_small');
      r.hinge('bevel_big',Z,undefined,'base_plate',.000025);
      r.sim.concaveIds=['bevel_big','bevel_small'];
    }),
  },
  {
    id: 'rt-03-worm-gear',
    title: '03 蜗轮蜗杆',
    lessonUrl: '/lessons/transmission/lesson-03.html',
    subtitle: '谁在慢慢挪动？ · 蓝色螺旋蜗杆 + 橙色蜗轮',
    badge: '机器人传动',
    description: '蓝色蜗杆沿自身轴线旋转，螺旋齿不断推动橙色蜗轮慢速转动，按单头蜗杆与 20 齿蜗轮的速比降速。',
    activities: [
      '在物理仿真中改变输入转速，数一数蜗轮上的白点转一圈时蜗杆转了几圈。',
      '观察蓝色蜗杆每转一圈，橙色蜗轮仅前进一个齿距。',
      '观察螺旋齿如何推动薄齿轮。本例简化了蜗轮齿宽，不能据此判断自锁。',
    ],
    design: rig('03 蜗轮蜗杆传动', [106, 66, -7], [
      shaftPin('worm_wheel_shaft', '蜗轮输出轴', 0, -6, 22, 2.8),
      p('worm_wheel', 'rt_spur_gear.scad', '橙色蜗轮', 'rt_spur_gear(teeth=20, mod=2, thickness=2.5, bore=6);', 0, -6, 12, '#f97316',[0,0,9],spur),
      p('worm_shaft','rt_compound_thread.scad','蓝色螺旋蜗杆','rt_compound_thread();',0,19,12,'#3b82f6',[0,0,0],screw(6.55,49,tau,true)),
      bearing('support_l', '左支承座', [-25, 19, 12], 9.5, 5),
      bearing('support_r', '右支承座', [25, 19, 12], 9.5, 5),
    ], (r) => {
      r.motor('worm_shaft', 110, X, [-42, 19, 12], 12);
      r.hinge('worm_wheel',Z,undefined,'base_plate',.00005);
      r.sim.concaveIds=['worm_wheel','worm_shaft'];
      r.dot('worm_wheel', 13, 1.25);
    }),
  },
  {
    id: 'rt-04-universal-joint',
    title: '04 万向节',
    lessonUrl: '/lessons/transmission/lesson-04.html',
    subtitle: '轴弯了吗？ · 红输入/输出叉头 + 绿色十字轴',
    badge: '机器人传动',
    description: '两段直轴不在一条直线上时，通过中间绿色十字轴相对两端红色叉头摆动，仍能持续传递旋转动力。',
    activities: [
      '在物理仿真中慢速运行，观察十字轴绕两条正交铰链轴线摆动。',
      '两轴夹角为 25°，比较输入与输出叉头瞬时转速的变化。',
      '观察十字轴如何同时与两个正交叉头铰接。',
    ],
    design: rig('04 万向节传动', [116, 52, -8], [
      p('yoke_in', 'rt_universal_yoke.scad', '主动叉头', 'rt_universal_yoke(shaft_r=4.2, yoke_w=16, length=26);', -9, 0, 15, '#ef4444'),
      p('spider', 'rt_universal_spider.scad', '中间十字轴', 'rt_universal_spider(span=18, pin_r=2.4);', 0, 0, 15, '#22c55e'),
      p('yoke_out', 'rt_universal_yoke.scad', '从动叉头 (偏转25°)', 'rt_universal_yoke(shaft_r=4.2, yoke_w=16, length=26);', 9 * Math.cos(25 * Math.PI / 180), 9 * Math.sin(25 * Math.PI / 180), 15, '#ef4444', [90, 0, 205]),
    ], (r) => {
      const a = 25 * Math.PI / 180;
      const center: [number, number, number] = [0, 0, 15];
      r.motor('yoke_in', 24, X, [-48, 0, 15], 12);
      r.hinge('spider', Y, center, 'yoke_in');
      r.hinge('yoke_out', Z, center, 'spider');
      r.hinge('yoke_out', [Math.cos(a), Math.sin(a), 0], center);
      r.clearance('yoke_in', 'yoke_out');
    }),
  },
  {
    id: 'rt-05-timing-belt',
    title: '05 同步带传动',
    lessonUrl: '/lessons/transmission/lesson-05.html',
    subtitle: '两轮怎么转？ · 双同步带轮 + 闭合同步带',
    badge: '机器人传动',
    description: '开式闭合同步带套在两只平行带轮上，两轮同向旋转，带齿与轮齿配合传递动力。',
    activities: [
      '在物理仿真中观察两轮白点，转速比为 16/26。带体由铰接带节组成，带齿接触轮齿时传力。',
      '比较左右同步带轮半径与齿数，计算传动比。',
      '同步带未交叉时，两只带轮旋转方向相同。',
    ],
    design: rig('05 同步带传动', [112, 58], [], r=>loopDrive(r,true)),
  },
  {
    id: 'rt-06-chain-drive',
    title: '06 链传动',
    lessonUrl: '/lessons/transmission/lesson-06.html',
    subtitle: '链条怎样拉？ · 双滚子链轮 + 闭合滚子链条',
    badge: '机器人传动',
    description: '链轮齿依次咬入闭合滚子链条的链节空隙，适合长中心距、大扭矩的机器人底盘与搬运机构传动。',
    activities: [
      '在物理仿真中观察链轮白点，主动轮转 3 圈时从动轮转 2 圈。观察滚子依次进入和退出齿槽。',
      '对比链传动与带传动：链轮尖齿如何啮合滚子链节？',
      '观察大小链轮不同齿数带来的增速/减速效果。',
    ],
    design: rig('06 链传动', [112, 58], [], r=>loopDrive(r,false)),
  },
  {
    id: 'rt-07-winch-drum',
    title: '07 卷筒与绳索',
    lessonUrl: '/lessons/transmission/lesson-07.html',
    subtitle: '水桶怎么升？ · 绕绳卷筒 + 摇柄 + 棘轮 + 悬吊桶',
    badge: '机器人传动',
    description: '卷筒驱动绳索升降。铰接绳段绕过卷筒表面，绳端与吊桶相连。',
    activities: [
      '电机每 2 秒换向，卷筒每转一弧度收放约 12 毫米绳索。负载会影响回程位置。',
      '在高级设置中选择自由惯性滑行，水桶升高后取消通电，观察重物反拖卷筒。',
      '本例允许反转放绳，红色棘轮随轴旋转，止动爪未接合。',
    ],
    design: rig('07 卷筒与绳索', [106, 56, -6], [
      bearing('pillar_l', '左支架立柱', [-17, 0, 52], 6.4, 5),
      bearing('pillar_r', '右支架立柱', [17, 0, 52], 6.6, 5),
      p('drum_hub', 'solid_cylinder.scad', '卷筒输入轴套', 'solid_cylinder(h=14, r=3);', -18, 0, 52, '#cbd5e1', [0, 90, 0]),
      p('drum','rt_compound_drum.scad','绕绳卷筒与摇柄','rt_compound_drum();',0,0,52,'#f59e0b',[0,0,0],drumSource()),
      p('ratchet', 'rt_ratchet_pawl.scad', '止动棘轮', 'rt_ratchet_pawl(teeth=12, r=12, thickness=4.5);', -21, 0, 52, '#ef4444'),
      p('bucket', 'solid_cylinder.scad', '悬吊重物桶', 'solid_cylinder(h=13, r=7.5);', 0, 12, 10, '#0ea5e9'),
    ], (r) => {
      r.motor('drum_hub', -10, X, [-42, 0, 52], 10, 0.25);
      r.weld('drum_hub','drum','ratchet');
      r.slide('bucket', Z, -1, 18);
      r.sim.concaveIds=['drum'];
      const n=16, length=35.5/n;
      const rope=ropeLink(length);
      for(let i=0;i<n;i++){
        const id='rope_'+i;
        r.add(p(id,'rt_compound_rope.scad','绳段 '+(i+1),'rt_compound_rope();',0,12,52-i*length,'#cbd5e1',[0,0,0],rope));
        r.planar(id,X);
        r.ball(i?'rope_'+(i-1):'drum',id);
        r.sim.concaveIds.push(id);
      }
      r.ball('rope_'+(n-1),'bucket',[0,12,16.5]);
    }),
  },
  {
    id: 'rt-08-tendon-finger',
    title: '08 腱绳传动',
    lessonUrl: '/lessons/transmission/lesson-08.html',
    subtitle: '手指怎样抱住小球？ · 灵巧手掌 + 三指节腱绳弯曲抓握',
    badge: '机器人传动',
    description: '仿生机器人灵巧手将驱动电机放在掌后，通过细绳穿过指节内侧导槽拉紧，使三节手指依次弯曲抓握目标小球。',
    activities: [
      '在物理仿真中运行。电机驱动卷线轮，通过导向孔收紧腱绳，指关节受拉弯曲。',
      '试着锁住中间指节，观察其余指节如何分担位移。放绳后由弹簧复位。',
      '观察手指内侧的橙色腱绳与目标小球的接触位置。',
    ],
    design: rig('08 腱绳传动灵巧手', [96, 104], [
      p('palm', 'solid_box.scad', '仿生手掌座', 'solid_box(w=24, d=44, h=34);', -24, 0, 20, '#334155'),
      p('ball', 'solid_sphere.scad', '被抓握小球', 'solid_sphere(r=12);', 17, 0, 16, '#eab308'),
      p('spool', 'solid_cylinder.scad', '腱绳卷线轮', 'solid_cylinder(h=3, r=5);', -12, -23.5, 37, '#fb923c', [90, 0, 0]),
      p('knuckle', 'solid_cylinder.scad', '掌指驱动轴', 'solid_cylinder(h=44, r=1.6);', -12, 0, 37, '#cbd5e1', [90, 0, 0]),
    ], (r) => {
      r.motor('spool', -11.5, Y, [-12, -38, 37], 4, 0.25);
      r.hinge('knuckle',Y);
      r.spring(.028,.075,.00013);
      for (const [index, y] of [-14, 0, 14].entries()) {
        const tendon:NonNullable<typeof r.sim.joints[number]['tendon']>=[
          {part:'spool',point:[-9.23,34.23,-25]},
          {part:'palm',point:[-3,34.55,-25]},
          {part:'palm',point:[-19,33.2,-25]},
          {part:'palm',point:[-19,33.2,y]},
        ];
        let parent = 'knuckle';
        let x = -12;
        for (const [j, length] of [22, 16, 14].entries()) {
          const id = 'finger_' + (index + 1) + '_' + (j + 1);
          r.add(p(id, 'rt_tendon_link.scad', '第 ' + (index + 1) + ' 指 · 指节 ' + (j + 1),
            `rt_tendon_link(length=${length});`, x, y, 37, index === 1 ? '#0284c7' : '#38bdf8', [0, 0, 0],
            `module rt_tendon_link(length=18) {
        difference() {
          hull() for (x=[0,length])
            translate([x,0,0]) rotate([90,0,0]) cylinder(h=8,r=3.6,center=true,$fn=24);
          rotate([90,0,0]) cylinder(h=10,r=1.8,center=true,$fn=20);
          for (s=[-1,1]) translate([0,s*3.1,0]) cube([9,2.5,9],center=true);
          translate([length,0,0]) cube([9,4.2,9],center=true);
        }
        translate([length,0,0]) rotate([90,0,0]) cylinder(h=10,r=1.6,center=true,$fn=20);
      }`));
          const cord = id + '_tendon';
          r.add(p(cord, 'solid_cylinder.scad', '腱绳 · ' + (index + 1) + ' 指 ' + (j + 1) + ' 节',
            `solid_cylinder(h=${length-9}, r=0.55);`, x + length / 2, y, 33.2, '#fb923c', [0, 90, 0]));
          r.weld(id, cord);
          tendon.push({part:cord,point:[x+4.5,33.2,y]}, {part:cord,point:[x+length-4.5,33.2,y]});
          if (!j) r.weld(parent, id);
          else {
            r.hinge(id, Y, [x, y, 37], parent);
            r.spring(j===1 ? .0021 : .00165,j===1 ? .14 : .04,.00004);
            if(j===2) r.sim.joints[r.sim.joints.length-1].tendon=tendon;
          }
          x += length;
          parent = id;
        }
      }
    }),
  },
  {
    id: 'rt-09-rack-pinion',
    title: '09 齿轮齿条',
    lessonUrl: '/lessons/transmission/lesson-09.html',
    subtitle: '谁在走直线？ · 红色旋转齿轮 + 绿色直线齿条',
    badge: '机器人传动',
    description: '红色小齿轮原地旋转，轮齿推动绿色齿条沿导轨做精准直线往复运动，广泛用于舵机推杆与转向机构。',
    activities: [
      '在物理仿真中运行，齿条沿导轨往返约 28 毫米。检查转向与齿条移动方向的关系。',
      '观察红色小齿轮中心保持不动，而绿色齿条沿 X 轴直线滑动。',
      '思考齿轮每旋转一圈，齿条前进的直线距离是多少（π·m·Z）。',
    ],
    design: rig('09 齿轮齿条传动', [124, 64], [
      p('pinion', 'rt_spur_gear.scad', '红色旋转齿轮', 'rt_spur_gear(teeth=14, mod=2.0, thickness=8, bore=5);', 0, 12, 9, '#ef4444', [0,0,180/14], spur),
      p('rack', 'rt_gear_rack.scad', '绿色直线齿条', 'rt_gear_rack(teeth=14, mod=2.0, width=8, base_h=6);', -4*Math.PI, -4.36, 9, '#22c55e', [0,0,0], rack),
      p('rail', 'solid_box.scad', '齿条直线导轨', 'solid_box(w=96, d=4, h=8);', 0, -12.5, 7, '#475569'),
    ], (r) => {
      r.vertical('pinion', -15, { frequency: 0.25 });
      r.slide('rack', X, -1, 29);
      r.sim.concaveIds = ['pinion','rack'];
      r.dot('pinion', 8, 4);
    }),
  },
  {
    id: 'rt-10-lead-screw',
    title: '10 滑动丝杠',
    lessonUrl: '/lessons/transmission/lesson-10.html',
    subtitle: '螺母往哪儿走？ · 梯形螺纹丝杠 + 红色滑动螺母',
    badge: '机器人传动',
    description: '丝杠旋转时，梯形螺纹引导红色滑动螺母沿轴向平移，一侧丝杠露长变短、另一侧相应变长。',
    activities: [
      '在物理仿真中运行，丝杠每转一圈，螺母前进 4 毫米。电机周期换向。',
      '暂停观察红色滑动螺母，比较两端露出的丝杠长度。',
      '滑动丝杠结构简单且易自锁，常见于 3D 打印机 Z 轴。',
    ],
    design: rig('10 滑动丝杠传动', [132, 48, -12], [
      bearing('block_l', '左轴承座', [-41, 0, 17], 8.3),
      bearing('block_r', '右轴承座', [41, 0, 17], 8.3),
      p('screw','rt_compound_thread.scad','梯形滑动丝杠','rt_compound_thread();',0,0,17,'#94a3b8',[0,0,0],screw(5,84,4)),
      p('nut','rt_roller_ring.scad','红色滑动螺母','rt_roller_ring(r=10, bore=5.45, h=14);',-10,0,17,'#ef4444',[0,90,0],rollerRing),
      p('thread','rt_compound_nut.scad','螺母内螺纹','rt_compound_nut();',-10,0,17,'#f97316',[0,0,0],internalThread),
    ], (r) => {
      r.motor('screw', 140, X, [-59, 0, 17], 12, 0.15);
      r.slide('nut', X, -1, 27);
      r.weld('nut','thread');
      r.sim.concaveIds=['screw','nut','thread'];
    }),
  },
  {
    id: 'rt-11-ball-screw',
    title: '11 滚珠丝杠',
    lessonUrl: '/lessons/transmission/lesson-11.html',
    subtitle: '钢珠如何回流？ · 单圈内循环螺母与 13 颗滚珠',
    badge: '机器人传动',
    description: '丝杠旋转，滚珠在螺杆和螺母的滚道之间传力。回珠槽把滚珠引过螺纹牙顶，送回同一圈滚道。',
    activities: [
      '直接点「开始仿真」。追踪红色滚珠，观察它越过牙顶，白色标线随滚珠自转。',
      '改变轴向阻力，对比输入扭矩。每转一圈的理论进给为 5 毫米。',
      '锁止螺母，观察扭矩上升，再释放。换向时会先走过间隙。',
    ],
    design: rig('11 滚珠丝杠传动', [134, 52, -12], [
      bearing('bs_l', '左端固定座', [-42, 0, 20], 9.2),
      bearing('bs_r', '右端支承座', [42, 0, 20], 9.2),
    ], ballScrewRig),
  },
  {
    id: 'rt-12-roller-screw',
    title: '12 行星滚柱丝杠',
    lessonUrl: '/lessons/transmission/lesson-12.html',
    subtitle: '滚柱在绕谁转？ · 中心丝杠 + 6 根行星螺纹滚柱',
    badge: '机器人传动',
    description: '四头主丝杠通过六根单头螺纹滚柱推动内螺纹螺母。滚柱端齿与同步内齿圈啮合，保持架支承滚柱轴。',
    activities: [
      '点「开始仿真」，追踪红色滚柱的公转和自转。滚柱转速以保持架为参照。',
      '打开受力接触清单，检查滚柱与主丝杠、螺母两侧的接触。',
      '螺距 1.6 毫米，四头螺纹的理论导程为 6.4 毫米。提高阻力，观察扭矩和实际进给。',
    ],
    design: rig('12 行星滚柱丝杠', [126, 58, -12], [
      bearing('rs_support_l','左轴承座',[-37.5,0,19],11.3,4),
      bearing('rs_support_r','右轴承座',[37.5,0,19],11.3,4),
    ], r=>rollerScrewRig(r,spur,ringSource,rollerRing)),
  },
  {
    id: 'rt-13-slider-crank',
    title: '13 曲柄滑块机构',
    lessonUrl: '/lessons/transmission/lesson-13.html',
    subtitle: '滑块怎样动？ · 红色曲柄盘 + 绿色连杆 + 蓝色导轨滑块',
    badge: '机器人传动',
    description: '红色曲柄盘旋转一周，通过绿色连杆推动蓝色滑块沿导轨完成一次直线往复运动，实现旋转与往复直线的相互转换。',
    activities: [
      '在物理仿真中运行，用单步功能检查滑块两个极限位置之间的距离，理论行程为 22 毫米。',
      '观察红色曲柄盘、绿色连杆与蓝色滑块三者的铰接关系。',
      '滑块往复行程等于曲柄偏心半径的 2 倍。',
    ],
    design: rig('13 曲柄滑块机构', [112, 52], [
      p('crank', 'rt_crank_disc.scad', '红色曲柄盘', 'rt_crank_disc(r=15, pin_offset=11, h=5);', -32, 0, 6.5, '#ef4444'),
      p('rod', 'rt_linkage_bar.scad', '绿色连杆', 'rt_linkage_bar(length=44, width=7, thickness=4, hole_d=5.4);', 1, 0, 12, '#22c55e'),
      p('slider', 'solid_box.scad', '蓝色滑块', 'solid_box(w=16, d=14, h=6);', 23, 0, 7, '#3b82f6'),
      p('rail_1', 'solid_box.scad', '上导轨条', 'solid_box(w=52, d=3.5, h=6);', 12, 9.5, 6, '#475569'),
      p('rail_2', 'solid_box.scad', '下导轨条', 'solid_box(w=52, d=3.5, h=6);', 12, -9.5, 6, '#475569'),
      p('slider_pin', 'solid_cylinder.scad', '滑块铰销', 'solid_cylinder(h=7, r=2.5);', 23, 0, 11.5, '#94a3b8'),
    ], (r) => {
      r.vertical('crank', 30);
      r.hinge('rod', Z, [-21, 0, 12], 'crank');
      r.hinge('slider', Z, [23, 0, 12], 'rod');
      r.slide('slider', X, -23, 1);
      r.weld('slider', 'slider_pin');
    }),
  },
  {
    id: 'rt-14-crank-rocker',
    title: '14 曲柄摇杆机构',
    lessonUrl: '/lessons/transmission/lesson-14.html',
    subtitle: '谁会折返？ · 蓝机架 + 红曲柄 + 绿连杆 + 黄摇杆',
    badge: '机器人传动',
    description: '经典铰链四杆机构：蓝色底杆固定不动，红色短曲柄做整周旋转，通过绿色连杆带动黄色摇杆在一定角度内往复折返摆动。',
    activities: [
      '在物理仿真中运行，观察四个铰点围成的闭环。只有红色曲柄与电机固连。',
      '区分四根杆件：机架（蓝）、主动曲柄（红）、连杆（绿）、摇杆（黄）。',
      '观察曲柄整周转动如何转化为末端摇杆的摆动动作。',
    ],
    design: rig('14 曲柄摇杆四杆机构', [110, 76], [
      p('frame_bar', 'rt_linkage_bar.scad', '蓝色固定机架', 'rt_linkage_bar(length=54, width=9, thickness=4, hole_d=3.8);', 0, -14, 5, '#3b82f6'),
      p('crank_bar', 'rt_linkage_bar.scad', '红色主动曲柄', 'rt_linkage_bar(length=18, width=7, thickness=4, hole_d=3.6);', -27, -5, 9.5, '#ef4444', [0, 0, 90]),
      p('coupler_bar', 'rt_linkage_bar.scad', '绿色连杆', 'rt_linkage_bar(length=55.785303, width=7, thickness=4, hole_d=3.6);', 0, 11, 14, '#22c55e', [0, 0, 14.534455]),
      p('rocker_bar', 'rt_linkage_bar.scad', '黄色摆动摇杆', 'rt_linkage_bar(length=32, width=8, thickness=4, hole_d=3.6);', 27, 2, 9.5, '#eab308', [0, 0, 90]),
      shaftPin('pin_d', '固定铰点 D', 27, -14, 8.5, 1.7),
      p('pin_b', 'solid_cylinder.scad', '铰销 B', 'solid_cylinder(h=9, r=1.7);', -27, 4, 12, '#94a3b8'),
      p('pin_c', 'solid_cylinder.scad', '铰销 C', 'solid_cylinder(h=9, r=1.7);', 27, 18, 12, '#94a3b8'),
    ], (r) => {
      r.vertical('crank_bar', 24, { pivot: [-27, -14] });
      r.hinge('coupler_bar', Z, [-27, 4, 12], 'crank_bar');
      r.hinge('rocker_bar', Z, [27, 18, 12], 'coupler_bar');
      r.hinge('rocker_bar', Z, [27, -14, 9.5]);
      r.weld('coupler_bar', 'pin_b', 'pin_c');
      r.clearance('coupler_bar', 'frame_bar');
    }),
  },
  {
    id: 'rt-15-parallelogram-linkage',
    title: '15 平行四边形连杆机构',
    lessonUrl: '/lessons/transmission/lesson-15.html',
    subtitle: '上边会歪吗？ · 等长双摆杆 + 始终保持水平的顶部横杆',
    badge: '机器人传动',
    description: '左右两根等长平行短杆同步摆动，使顶部蓝色横杆在沿圆弧平移的过程中始终与底边保持平行，常用于机械臂平行夹爪与升降架。',
    activities: [
      '在物理仿真中运行。观察电机换向时，四个铰链如何保持顶部横杆的方向。',
      '观察左右两根绿色短杆长度相等且角度一致。',
      '思考为何顶部横杆左右摆动时始终不发生倾斜。',
    ],
    design: rig('15 平行四边形连杆机构', [104, 62], [
      p('para_base', 'rt_linkage_bar.scad', '底部固定杆', 'rt_linkage_bar(length=52, width=9, thickness=4, hole_d=3.6);', 0, -15, 5, '#475569'),
      p('para_left', 'rt_linkage_bar.scad', '左侧平行短杆', 'rt_linkage_bar(length=30, width=7, thickness=4, hole_d=3.6);', -18.5, -2.0095, 9.5, '#22c55e', [0, 0, 60]),
      p('para_right', 'rt_linkage_bar.scad', '右侧平行短杆', 'rt_linkage_bar(length=30, width=7, thickness=4, hole_d=3.6);', 33.5, -2.0095, 9.5, '#22c55e', [0, 0, 60]),
      p('para_top', 'rt_linkage_bar.scad', '顶部平行横杆', 'rt_linkage_bar(length=52, width=9, thickness=4, hole_d=3.6);', 15, 10.981, 14, '#0ea5e9'),
      shaftPin('para_p2', '右底铰轴', 26, -15, 13, 1.7),
      p('para_b', 'solid_cylinder.scad', '左上铰销', 'solid_cylinder(h=10, r=1.7);', -11, 10.981, 12, '#94a3b8'),
      p('para_c', 'solid_cylinder.scad', '右上铰销', 'solid_cylinder(h=10, r=1.7);', 41, 10.981, 12, '#94a3b8'),
    ], (r) => {
      r.vertical('para_left', -7.85, { frequency: 0.25, pivot: [-26, -15] });
      r.hinge('para_top', Z, [-11, 10.981, 12], 'para_left');
      r.hinge('para_right', Z, [41, 10.981, 12], 'para_top');
      r.hinge('para_right', Z, [26, -15, 9.5]);
      r.weld('para_top', 'para_b', 'para_c');
    }),
  },
  {
    id: 'rt-16-cam-mechanism',
    title: '16 凸轮机构',
    lessonUrl: '/lessons/transmission/lesson-16.html',
    subtitle: '谁先被顶起？ · 双相位桃形凸轮轴 + 两根橙色推杆',
    badge: '机器人传动',
    description: '两只相位错开 180° 的灰色桃形凸轮装在同一根转轴上，旋转时轮流顶推上方两根橙色从动推杆，实现精确的时序往复控制。',
    activities: [
      '在物理仿真中打开重力并运行。凸轮依靠接触推高推杆，推杆靠自重回落。',
      '比较前后两只凸轮尖端的朝向差异（相位差 180°）。',
      '观察凸轮尖端顶到推杆时，两根推杆呈现一高一低交替运动。',
    ],
    design: rig('16 双相位凸轮机构', [118, 62, -10], [
      p('cam_shaft', 'solid_cylinder.scad', '共用凸轮轴', 'solid_cylinder(h=66, r=2.4);', 0, 0, 26, '#94a3b8', [0, 90, 0]),
      p('cam_1', 'rt_cam_lobe.scad', '左桃形凸轮 (0°)', 'rt_cam_lobe(base_r=11, lift=14, thickness=7, bore=5);', -16, 0, 26, '#64748b', [0, 90, 0]),
      p('cam_2', 'rt_cam_lobe.scad', '右桃形凸轮 (180°)', 'rt_cam_lobe(base_r=11, lift=14, thickness=7, bore=5);', 16, 0, 26, '#64748b', [0, -90, 0]),
      p('rod_1', 'solid_cylinder.scad', '左橙色推杆 (低位)', 'solid_cylinder(h=24, r=3.2);', -16, 0, 49.1, '#f97316'),
      p('rod_2', 'solid_cylinder.scad', '右橙色推杆 (高位)', 'solid_cylinder(h=24, r=3.2);', 16, 0, 57, '#f97316'),
      p('guide_blk', 'rt_guide.scad', '推杆导向座', 'rt_guide(span=32, bore=6.8);', 0, 0, 52, '#334155',
        [0, 0, 0], `module rt_guide(span=32, bore=6.8) {
          difference() {
            cube([span+24,14,8],center=true);
            for (s=[-1,1]) translate([s*span/2,0,0]) cylinder(h=10,d=bore,center=true,$fn=32);
          }
        }`),
      bearing('cam_support_l', '左导向架', [-26, 0, 26], 5, 4, 45),
      bearing('cam_support_r', '右导向架', [26, 0, 26], 5, 4, 45),
    ], (r) => {
      r.motor('cam_shaft', 25, X, [-51, 0, 26], 12);
      r.weld('cam_shaft', 'cam_1', 'cam_2');
      r.slide('rod_1', Z, -1, 11);
      r.slide('rod_2', Z, -9, 3);
    }),
  },
  {
    id: 'rt-17-planetary-gear',
    title: '17 行星齿轮传动',
    lessonUrl: '/lessons/transmission/lesson-17.html',
    subtitle: '找一颗行星 · 黄太阳轮 + 3 颗蓝行星轮 + 红固定内齿圈',
    badge: '机器人传动',
    description: '中心黄色太阳轮驱动 3 颗蓝色行星轮在红色固定内齿圈内一边自转、一边公转，结构紧凑、承载强、减速比高。',
    activities: [
      '在物理仿真中运行，固定内齿圈后，太阳轮每转 4 圈，行星架同向转 1 圈。',
      '找出太阳轮（黄）、行星轮（蓝）与固定内齿圈（红）。',
      '3 颗行星轮共同分担扭矩，大幅提升机器人关节承载力。',
    ],
    design: rig('17 行星齿轮传动', [88, 88], [
      p('ring', 'rt_internal.scad', '红色固定内齿圈 (Z36)', 'rt_internal(teeth=36, mod=1.6, wall=4.5, h=9);', 0, 0, 8, '#ef4444',[0,0,0],ringSource),
      p('sun', 'rt_spur_gear.scad', '黄色中心太阳轮 (Z12)', 'rt_spur_gear(teeth=12, mod=1.6, thickness=9, bore=5);', 0, 0, 8, '#eab308',[0,0,0],spur),
      p('planet_1', 'rt_spur_gear.scad', '蓝色行星轮 #1 (Z12)', 'rt_spur_gear(teeth=12, mod=1.6, thickness=9, bore=4);', 19.2, 0, 8, '#3b82f6', [0, 0, 15],spur),
      p('planet_2', 'rt_spur_gear.scad', '蓝色行星轮 #2 (Z12)', 'rt_spur_gear(teeth=12, mod=1.6, thickness=9, bore=4);', -9.6, 16.628, 8, '#3b82f6', [0, 0, 15],spur),
      p('planet_3', 'rt_spur_gear.scad', '蓝色行星轮 #3 (Z12)', 'rt_spur_gear(teeth=12, mod=1.6, thickness=9, bore=4);', -9.6, -16.628, 8, '#3b82f6', [0, 0, 15],spur),
      p('carrier', 'rt_planet_carrier.scad', '三臂行星架', 'rt_planet_carrier(radius=19.2);', 0, 0, 15, '#22c55e',
        [0, 0, 0], `module rt_planet_carrier(radius=19.2) {
        for (a=[0,120,240]) rotate([0,0,a]) {
          hull() for (x=[0,radius]) translate([x,0,0]) cylinder(h=3,r=3,center=true,$fn=24);
          translate([radius,0,-6]) cylinder(h=11,r=1.9,center=true,$fn=24);
        }
      }`),
    ], (r) => {
      r.vertical('sun', 48);
      r.hinge('carrier',Z,undefined,'base_plate',.000025);
      r.clearance('sun','carrier');
      r.sim.concaveIds=['sun','ring'];
      r.dot('sun', 6.1, 4.5, 3.5, '#334155');
      for (let i = 1; i <= 3; i++) {
        const planet = 'planet_' + i;
        r.hinge(planet, Z, undefined, 'carrier');
        r.sim.concaveIds.push(planet);
        r.dot(planet, 0, 4.5, 7);
      }
    }),
  },
  {
    id: 'rt-18-differential-gear',
    title: '18 齿轮差速器',
    lessonUrl: '/lessons/transmission/lesson-18.html',
    subtitle: '谁走的是大圈？ · 左右半轴锥齿轮 + 上下行星锥齿轮',
    badge: '机器人传动',
    description: '由四只 90° 啮合锥齿轮构成的行星差速机构，允许小车或机器人转弯时左右输出轴以不同转速平滑转动而不打滑。',
    activities: [
      '左半轴阻尼较大。比较两侧实测转速，验证平均值等于行星架转速。复位后可在高级设置调整轴端阻尼。',
      '观察左右两只蓝色半轴锥齿轮与上下两只橙色行星锥齿轮的啮合方式。',
      '锁住任一半轴，观察另一侧黄色指针加速。解除锁止后再比较。',
    ],
    design: rig('18 齿轮差速器', [126, 64, -6], [
      p('diff_axle_l', 'solid_cylinder.scad', '左输出半轴', 'solid_cylinder(h=22, r=2.5);', -19, 0, 29, '#94a3b8', [0, 90, 0]),
      p('diff_axle_r', 'solid_cylinder.scad', '右输出半轴', 'solid_cylinder(h=27, r=2.5);', 21.5, 0, 29, '#94a3b8', [0, 90, 0]),
      p('side_l', 'rt_compound_side.scad', '左半轴锥齿轮', 'rt_compound_side();', -9.75, 0, 29, '#3b82f6', [0, 90, 0],bevel('rt_compound_side',16,12,1.625,0,5)),
      p('side_r', 'rt_compound_side.scad', '右半轴锥齿轮', 'rt_compound_side();', 9.75, 0, 29, '#3b82f6', [0, -90, 0],bevel('rt_compound_side',16,12,1.625,0,5)),
      p('spider_top', 'rt_compound_spider.scad', '上行星锥齿轮', 'rt_compound_spider();', 0, 0, 42, '#f97316', [180, 0, 0],bevel('rt_compound_spider',12,16,1.625,.5,4)),
      p('spider_bot', 'rt_compound_spider.scad', '下行星锥齿轮', 'rt_compound_spider();', 0, 0, 16, '#f97316', [0, 0, 0],bevel('rt_compound_spider',12,16,1.625,.5,4)),
      p('diff_carrier', 'rt_diff_carrier.scad', '差速器行星架', 'rt_diff_carrier();', 0, 0, 29, '#10b981',
        [0, 0, 0], `module rt_diff_carrier() {
        difference() {
          union() {
            translate([-29,0,0]) cube([3,6,47],center=true);
            for (s=[-1,1]) translate([-14,0,22*s]) cube([31,6,3],center=true);
            cylinder(h=46,r=1.9,center=true,$fn=20);
            translate([-32,0,0]) rotate([0,90,0]) cylinder(h=10,r=5,center=true,$fn=24);
          }
          translate([-29,0,0]) rotate([0,90,0]) cylinder(h=6,r=3,center=true,$fn=24);
        }
      }`),
      p('flag_l', 'solid_box.scad', '左半轴转角指针', 'solid_box(w=2, d=2, h=10);', -24, 0, 33, '#eab308'),
      p('flag_r', 'solid_box.scad', '右半轴转角指针', 'solid_box(w=2, d=2, h=12);', 30, 0, 34, '#eab308'),
    ], (r) => {
      r.motor('diff_carrier', 22, X, [-53, 0, 29], 8);
      r.sim.concaveIds=['side_l','side_r','spider_top','spider_bot'];
      r.hinge('side_l', X, undefined, 'base_plate', 0.00015);
      r.hinge('side_r', X, undefined, 'base_plate', 0.00005);
      r.clearance('diff_carrier','side_l','side_r');
      r.weld('side_l', 'diff_axle_l', 'flag_l');
      r.weld('side_r', 'diff_axle_r', 'flag_r');
      for (const gear of ['spider_top', 'spider_bot']) {
        r.hinge(gear, Z, undefined, 'diff_carrier');

      }
    }),
  },
  {
    id: 'rt-19-harmonic-drive',
    title: '19 谐波传动',
    lessonUrl: '/lessons/transmission/lesson-19.html',
    subtitle: '哪里咬住了？ · 绿椭圆波发生器 + 红色分段柔轮 + 蓝刚轮',
    badge: '机器人传动',
    description: '绿色椭圆波发生器将红色分段柔轮撑成椭圆，使其在长轴两端与蓝色固定刚轮啮合；因柔轮比刚轮少 2 齿，产生反向减速。',
    activities: [
      '在物理仿真中运行，波发生器转 16 圈时柔轮反向转 1 圈。观察柔轮上的白点。',
      '观察长轴两端的啮合。柔轮简化为 32 个带回位弹簧的径向滑齿，不能用于计算杯体应力。',
      '谐波减速器重量轻、精度高，广泛用于协作机械臂小臂与腕部关节。',
    ],
    design: rig('19 谐波减速器', [84, 84], [
      p('circular_spline','rt_internal.scad','蓝色固定刚轮 (Z34)','rt_internal(teeth=34,mod=1.25,wall=4.5,h=9);',0,0,18,'#2563eb',[0,0,180/34],ringSource),
      p('flexspline','rt_roller_ring.scad','红色柔轮输出环 (Z32)','rt_roller_ring(r=19,bore=6,h=7.96);',0,0,10,'#ef4444',[0,0,0],rollerRing),
      p('wave_gen', 'rt_wave_generator.scad', '绿色椭圆波发生器', 'rt_wave_generator(rx=17.2, ry=13.5, h=8, bore=5);', 0, 0, 18, '#22c55e'),
    ], (r) => {
      r.vertical('wave_gen', 96, { shaft: 25 });
      r.hinge('flexspline',Z,undefined,'base_plate',.000003);
      r.sim.concaveIds=['circular_spline','flexspline'];
      const source=flexTooth();
      for(let i=0;i<32;i++){
        const id='flex_'+i,a=tau*i/32,c=Math.cos(a),s=Math.sin(a);
        const radius=.04+1/Math.hypot(c/17.2,s/13.5);
        r.add(p(id,'rt_compound_flex.scad','柔轮弹性齿 '+(i+1),'rt_compound_flex();',
          radius*c,radius*s,18,'#ef4444',[0,0,i*360/32],source));
        r.slide(id,[c,s,0],12-radius,18-radius,'flexspline');
        r.spring(9,(12-radius)*.001,.009);
        r.sim.concaveIds.push(id);
      }
      r.dot('flex_0',2.1,4);
    }),
  },
  {
    id: 'rt-20-rv-reducer',
    title: '20 RV 减速器',
    lessonUrl: '/lessons/transmission/lesson-20.html',
    subtitle: '谁在绕圈摆动？ · 金色摆线轮 + 银色针齿壳 + 紫色输出销',
    badge: '机器人传动',
    description: '偏心输入轴带动金色摆线轮在银色外圈针齿壳内做偏心少齿差摆动啮合，再由周向紫色输出销将低速大扭矩平稳传出，是工业机器人重载关节核心。',
    activities: [
      '在物理仿真中运行。观察偏心输入轴带动摆线轮公转，同时输出盘以输入转速的 1/10 反向旋转。',
      '数一数金色摆线轮的波峰数（10 瓣）与外圈银色针销数（11 针）。',
      '观察周向 6 根紫色输出销如何穿过摆线轮孔传递慢速大扭矩。',
    ],
    design: rig('20 RV 摆线针轮减速器', [88, 88], [
      p('pin_housing', 'rt_pin_housing.scad', '银色固定针齿壳 (11针)', 'rt_pin_housing(pins=11, pitch_r=23, pin_r=1.9, h=12);', 0, 0, 9, '#94a3b8'),
      p('cycloid', 'rt_cycloid.scad', '金色摆线轮盘 (10瓣)', 'rt_cycloid();', 1.4, 0, 9, '#eab308',[0,0,0],cycloidSource),
      p('ecc_shaft', 'solid_cylinder.scad', '偏心输入轴', 'solid_cylinder(h=18, r=4.6);', 1.4, 0, 12, '#ef4444'),
      p('out_pin_1', 'solid_cylinder.scad', '紫色输出销 #1', 'solid_cylinder(h=16.5, r=2.1);', 11.2, 0, 12.25, '#a855f7'),
      p('out_pin_2', 'solid_cylinder.scad', '紫色输出销 #2', 'solid_cylinder(h=16.5, r=2.1);', 5.6, 9.7, 12.25, '#a855f7'),
      p('out_pin_3', 'solid_cylinder.scad', '紫色输出销 #3', 'solid_cylinder(h=16.5, r=2.1);', -5.6, 9.7, 12.25, '#a855f7'),
      p('out_pin_4', 'solid_cylinder.scad', '紫色输出销 #4', 'solid_cylinder(h=16.5, r=2.1);', -11.2, 0, 12.25, '#a855f7'),
      p('out_pin_5', 'solid_cylinder.scad', '紫色输出销 #5', 'solid_cylinder(h=16.5, r=2.1);', -5.6, -9.7, 12.25, '#a855f7'),
      p('out_pin_6', 'solid_cylinder.scad', '紫色输出销 #6', 'solid_cylinder(h=16.5, r=2.1);', 5.6, -9.7, 12.25, '#a855f7'),
      p('output', 'rt_roller_ring.scad', '输出销盘', 'rt_roller_ring(r=14, bore=7, h=3.2);', 0, 0, 18, '#4338ca', [0, 0, 0], rollerRing),
    ], (r) => {
      r.vertical('ecc_shaft', 72, { pivot: [0, 0], shaft: 20 });
      r.hinge('cycloid', Z, undefined, 'ecc_shaft');
      r.sim.concaveIds=['cycloid','pin_housing'];
      r.clearance('ecc_shaft','output');
      r.hinge('output',Z,undefined,'base_plate',.00004);
      for (let i = 1; i <= 6; i++) r.weld('output', 'out_pin_' + i);
      r.dot('out_pin_1', 0, 8.25);
    }),
  },
];
