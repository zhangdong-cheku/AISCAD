import { GALLERY_PRESETS } from '../presets/projects';
import { CAD_EXAMPLE_DESIGNS } from '../cad/cadExamples';
import { COMPONENT_SPEC_BY_TYPE } from '../engine/componentCatalog';
import { PRESET_SCAD_PARTS } from '../cad/scadLibrary';

export type ExampleKind = 'circuit' | 'cad';
export interface KnowledgePoint { title: string; detail: string }
export interface ExampleLesson {
  kind: ExampleKind;
  id: string;
  stage: 1 | 2 | 3 | 4 | 5;
  lessonOrder: number;
  difficulty: 1 | 2 | 3 | 4 | 5;
  minutes: number;
  title: string;
  subtitle: string;
  objectives: string[];
  knowledge: KnowledgePoint[];
  steps: string[];
  tip: string;
  isNew: boolean;
}

export const STAGE_INFO: Record<ExampleKind, Array<{ stage: number; name: string; short: string; blurb: string }>> = {
  circuit: [
    { stage: 1, name: '零基础入门', short: 'L1 零基础', blurb: 'LED、按键、蜂鸣器：认识电平与输入输出' },
    { stage: 2, name: '基础交互与采样', short: 'L2 交互采样', blurb: 'ADC、PWM、数码管、可寻址灯' },
    { stage: 3, name: '传感器与总线通信', short: 'L3 传感总线', blurb: '各类传感器、阈值判断与 I2C' },
    { stage: 4, name: '显示驱动与执行控制', short: 'L4 显示执行', blurb: '舵机、步进、移位寄存器、屏幕' },
    { stage: 5, name: '综合系统工程', short: 'L5 综合系统', blurb: '多模块协同的完整工程' },
  ],
  cad: [
    { stage: 1, name: '零基础几何与布尔', short: 'L1 几何布尔', blurb: '基础形体、位置与挖孔' },
    { stage: 2, name: '紧固件与标准连接', short: 'L2 紧固连接', blurb: '螺栓螺母、沉头孔、型材节点' },
    { stage: 3, name: '电子机壳与面板开孔', short: 'L3 机壳面板', blurb: '接口开孔、散热、线束管理' },
    { stage: 4, name: '机械传动与运动机构', short: 'L4 传动机构', blurb: '齿轮、丝杆、同步带、合页' },
    { stage: 5, name: '综合机电装配系统', short: 'L5 综合装配', blurb: '整机级装配体' },
  ],
};

type Row = [string, string, string, string]; // 目标|知识点(标题:说明)|步骤|吉祥物提示
const NEW_TEXT: Record<string, Row> = {
  'edu-c01-first-led': ['认识 GPIO 输出与 LED 极性|理解限流电阻的作用|会用 value(1/0) 控制亮灭', 'GPIO 输出:引脚输出高电平 3.3V 或低电平 0V|限流电阻:220Ω 防止电流过大烧坏 LED|极性:长脚阳极 A 接电阻，短脚阴极 C 接地', '点击运行，观察 LED 闪烁|把 sleep_ms(300) 改成 100，看闪得更快|把 GPIO15 改成 GPIO4 并改线', '电流要“限速”，LED 才能长寿！'],
  'edu-c02-dual-led-alt': ['掌握 while 循环与延时|学会用取模控制两路互斥输出|读懂串口节拍日志', '循环结构:while True 让程序永远重复|取模运算:n % 2 在 0 和 1 间交替|互斥输出:同一时刻只亮一只灯', '运行并观察红绿交替|改变延时让节奏变化|再加一颗黄灯做三色循环', '一亮一灭，节奏就是程序的心跳。'],
  'edu-c03-button-led': ['理解上拉输入与低电平有效|会读取按键状态|做出“按下就亮”的交互', '上拉电阻:未按下读到 1，按下读到 0|输入引脚:Pin.IN 读取外部电平|去抖基础:延时采样减少抖动影响', '运行后点击或按住按键|观察串口 BTN 值的变化|把逻辑反转成“按下熄灭”', '按下去是 0，别被它骗了哦！'],
  'edu-c04-slide-switch-mode': ['认识 SPDT 三脚开关|会用数字输入选择模式|理解两端接电源与地的分压思路', 'SPDT:单刀双掷，中间脚在两端之间切换|模式选择:读取一位电平决定执行分支|互补输出:v 与 1-v 保证两灯相反', '拨动开关观察两灯切换|查看串口 MODE 输出|给 B 模式增加闪烁效果', '拨一下，世界就换了模式！'],
  'edu-c05-buzzer-beat': ['认识蜂鸣器与 PWM|理解频率决定音调|用定时节拍做提示音', 'PWM 频率:440Hz 与 880Hz 相差一个八度|占空比:duty_u16 决定声音响度|声光同步:蜂鸣的同时点亮 LED', '运行后试听两个音高|把 freq 改成 660 / 1320|调整 duty 看响度变化', '频率越高，声音越尖。'],
  'edu-c06-rgb-primary-colors': ['认识三基色与混色|会驱动三路输出|理解共阴极接法', '加色混合:红+绿=黄，绿+蓝=青，红+蓝=品红|共阴极:公共端接 GND，高电平点亮|限流电阻:每个颜色一只，防止过流', '观察七种颜色轮播|修改 COLORS 加入橙色(用 PWM)|把一路接线拔掉，看颜色变化', '红绿蓝，三兄弟调出整个彩虹！'],
  'edu-c07-pot-pwm-dimmer': ['理解 ADC 模拟采样|会用 PWM 调光|完成“旋钮→亮度”映射', 'ADC:12 位，范围 0~4095|线性映射:raw*65535//4095|PWM 调光:高频开关让人眼感知亮度', '拖动电位器旋钮|观察串口 DUTY% 变化|把亮度映射改成平方曲线更符合人眼', '转一转，灯光跟着你呼吸。'],
  'edu-c08-slide-bargraph': ['会把模拟量量化成档位|驱动多路输出|理解数组与循环批量控制', '量化:raw*10//4096 得到 0~10 档|列表推导:一次创建 10 个 Pin 对象|光柱:10 段 LED 像音量表', '滑动推子观察光柱|把档数改为 5|让最高档闪烁报警', '推得越高，亮得越多！'],
  'edu-c09-dip8-binary-decoder': ['理解二进制与位运算|会读多路输入|把 8 位开关合成一个字节', '位权:第 i 位权重为 2 的 i 次方|位运算:value |= 1<<i 置位|进制显示:bin/hex/十进制对照', '拨动不同开关观察 DEC 变化|让 5 号开关控制蜂鸣|用 4 位 LED 验证低 4 位', '8 个开关，就是 256 种可能。'],
  'edu-c10-7seg-stopwatch': ['理解 7 段码|会按段驱动数码管|按键清零', '段码表:0x3F 表示显示 0|共阴极:公共端接地，段高电平亮|位提取:(bits>>i)&1 取出某一段', '观察 0~9 循环|按下清零按钮|把计数改为 9→0 倒计时', '七根小棍棍，拼出所有数字。'],
  'edu-c11-single-neopixel-breathe': ['认识可寻址 RGB 灯|会使用 neopixel 库|做出呼吸渐变', '单线协议:1 根数据线控制灯珠|颜色缩放:各通道乘亮度比例|写入刷新:px.write() 才生效', '观察颜色循环呼吸|修改 COLORS|把亮度上限降到 120', '一根线，千万种颜色。'],
  'edu-c12-rotary-dialer-counter': ['理解脉冲计数|掌握下降沿检测|做出号码识别', '下降沿:last=1 且 now=0|超时判定:一段时间无脉冲视为数字结束|取模:10 个脉冲对应数字 0', '拖动拨号盘拨一个数字|观察串口 DIGIT|把识别结果点亮对应次数 LED', '数脉冲，就知道你拨了几！'],
  'edu-c13-ntc-temp-monitor': ['理解热敏电阻分压|会把 ADC 换算成温度|做阈值报警', 'NTC:温度升高电阻变小|分压采样:ADC 值反映温度|阈值比较:temp≥45 触发', '拖动温度滑块|观察 TEMP 与 HOT|修改报警阈值为 40', '热了就亮红灯，安全第一。'],
  'edu-c14-ldr-auto-nightlight': ['理解光敏电阻|会用滞回阈值|做自动夜灯', '光敏:光越强电阻越小|滞回:开灯阈值高于关灯阈值|防抖:避免临界点闪烁', '拖动光照滑块|观察 LAMP 的切换|调整两个阈值', '天黑自动亮，天亮自动灭。'],
  'edu-c15-pir-welcome-chime': ['认识 PIR 传感器|会检测上升沿|统计来访次数', 'PIR:检测人体红外变化|上升沿触发:last=0 且 now=1|PWM 音调:两个频率拼成门铃', '触发 PIR 感应|听迎宾音|增加冷却时间', '有人来啦，叮咚！'],
  'edu-c16-sound-clap-switch': ['认识声音传感器|会做峰值触发|用状态翻转做开关', '数字输出:声音超阈值时翻转|冷却计数:防止一次拍手多次触发|状态变量:state=1-state', '调节声音输入|观察 CLAPS|调整冷却时长', '啪！灯亮了。'],
  'edu-c17-heartbeat-tilt-guard': ['认识心率/倾斜传感器|会融合多路输入|做分级告警', '脉搏计数:统计上升沿|倾斜开关:倾倒输出有效|报警联动:灯+蜂鸣一起', '切换心率信号|触发倾斜|观察告警输出', '看护好每一次心跳。'],
  'edu-c18-lcd1602-rtc-deskclock': ['理解 I2C 总线|会读 BCD 时间寄存器|用 LCD 显示文字', 'I2C:SDA 数据线+SCL 时钟线，多设备共线|BCD:每 4 位表示一个十进制数字|地址:LCD 0x27，DS1307 0x68', '观察 I2C 扫描结果|看 LCD 时间走动|在第二行显示日期', '两根线，挂一串设备！'],
  'edu-c19-dual-btn-servo-jog': ['认识舵机 50Hz PWM|会做点动控制|理解角度到脉宽映射', '脉宽:500µs 对应 0°，2400µs 对应 180°|限幅:min/max 防止越界|点动:每次 5°', '点击上/下按键|观察 ANGLE 变化|改步进为 10°', '轻轻一点，转 5 度。'],
  'edu-c20-encoder-stepper-speed': ['理解编码器方向判别|会驱动四相步进|做速度档位', '正交编码:CLK 下降沿时读 DT 判方向|步进时序:四拍通电序列|速度:每周期步数', '转动编码器|按下旋钮反向|观察 SPEED/POS', '一拧旋钮，转速听你的。'],
  'edu-c21-74hc595-sevenseg': ['理解串转并|会写移位函数|节省 GPIO', '三线接口:DS 数据/SHCP 移位/STCP 锁存|MSB 先出:从高位开始移入|锁存输出:STCP 上升沿更新', '观察数码管 0~9|修改显示速度|尝试显示 A~F', '3 根线，8 个输出！'],
  'edu-c22-joystick-pan-tilt': ['理解双轴 ADC|会驱动双舵机|做回中功能', '两路 ADC:横向与纵向|函数封装:drive(pwm, angle)|按键回中:SEL 拉低', '推动摇杆|按下回中|限制俯仰角度范围', '摇杆一推，云台跟着转。'],
  'edu-c23-ultrasonic-oled-tank': ['理解超声波测距|会用 OLED 绘图|做液位换算', '回波计时:time_pulse_us/58 得厘米|距离到液位:100 - 距离|进度条:rect + fill_rect', '拖动距离滑块|看 OLED 进度条|高液位亮红灯', '声音去了又回来，量出水位。'],
  'edu-c24-hx711-overweight-alarm': ['理解 24 位称重 ADC|会实现去皮|做超重声光告警', '位时序:SCK 脉冲逐位读 DT|补码转换:减 0x1000000|去皮:记录零点偏移', '调节称重负载|按去皮|观察超重告警', '称得准，更要报得及时。'],
  'edu-c25-smart-traffic-crossing': ['理解有限状态机|会处理请求按键|做倒计时提示', '状态表:相位+灯色+时长|请求标志:按键置位，到相位切换时处理|提示音:行人绿灯末尾蜂鸣', '观察车灯循环|按行人请求|修改各相位时长', '红灯停，绿灯行，行人先过！'],
  'edu-c26-smart-greenhouse-station': ['综合温湿度/光照|会联动舵机与继电器|OLED 状态汇总', '多传感器融合:温度+光照共同决策|执行器分级:卷帘角度+风机|状态屏:汇总关键数据', '调节温度|观察卷帘角度|调整光照看遮阳', '种菜也要“科学”！'],
  'edu-c27-smart-parking-barrier': ['理解触发与计数|会控制道闸|LCD 余位显示', '距离触发:<40cm 视为来车|状态保护:有空位才放行|余位计数', '拖动距离模拟来车|按出场按键|观察红绿灯变化', '车位满了，闸门就不抬。'],
  'edu-c28-solar-tracker-power': ['理解差分追踪|会读 INA219|做双轴云台', '差分:左右光强之差决定转向|死区:diff>200 才动作|功率:V×I', '改变两路光照|观察云台转向|查看功率读数', '追着太阳跑！'],
  'edu-c29-factory-conveyor-kanban': ['理解边沿计数|会做分拣|用 EEPROM 保存', '对射计数:遮挡下降沿累加|接近开关:识别金属|EEPROM:断电保存', '遮挡光束计数|触发金属|重启看数据保留', '产线数据，不怕断电！'],
  'edu-c30-smart-home-hub': ['综合 I2C/单线/WS2812/Wi-Fi|会设计状态汇总|做总控中心', '多外设协同:每个设备职责清晰|模块化:读传感→决策→执行→显示|状态屏:一屏看全局', '触发 PIR|观察灯环与风扇|调整温度阈值', '一屏掌控全屋！'],

  'edu-3d-01-rounded-box-intro': ['认识参数化零件|理解长宽高与圆角|对比尺寸', '参数化:改数值即改形状|圆角 r:防止应力集中、更美观|坐标:x/y/z 定位', '点击圆角块修改 w/d/h|修改圆角 r|移动垫圈位置', '参数一改，形状跟着变！'],
  'edu-3d-02-plate-and-feet': ['理解安装孔|会摆放重复零件|认识坐标', '安装孔:固定板件|阵列:四角对称|z 高度:支脚在板下', '修改板宽|把支脚改到四角|调整支脚高度', '四只小脚，稳稳站住。'],
  'edu-3d-03-tube-standoff-basics': ['认识圆管与铜柱|比较高度|理解空心结构', '空心:内径+壁厚|六角铜柱:flat 对边距|高度:h 决定间隔', '改 h 对比|改壁厚|添加垫圈', '高矮胖瘦，都是参数。'],
  'edu-3d-04-boolean-center-hole': ['理解布尔差集|会用挖孔体|做通孔', '差集:实体减去挖孔体|挖孔体 h>实体高度|红色表示被减去', '移动挖孔体|改半径|点击布尔合并', '剪刀一剪，孔就出来了。'],
  'edu-3d-05-slotted-adjust-plate': ['理解腰孔|做可调设计|学会旋转', '腰孔:长圆孔允许位置微调|旋转 rz:90°换方向|间距:两孔对称', '改腰孔长度|旋转方向|移动位置', '腰孔是装配的“宽容”。'],
  'edu-3d-06-dual-angle-brackets': ['认识角铁|做镜像布局|理解 z 轴旋转', '支撑:角铁承重|镜像:rz=180°|对称:左右等距', '改角铁尺寸|调整间距|换颜色区分', '左右对称，更稳更美。'],
  'edu-3d-07-m3-countersunk-nuttrap': ['认识 M3 紧固孔|区分沉头与螺母槽|学会挖孔', '沉头孔:螺钉头与表面齐平|螺母槽:六角形防止螺母转动|间隙:孔径略大于螺栓', '改孔径|调整位置|合并查看', '螺钉也要“住得舒服”。'],
  'edu-3d-08-heatset-boss-carrier': ['认识热熔螺母柱|会做四角阵列|理解 PCB 安装', '热熔嵌件:烙铁压入塑料|四角布局:对应 PCB 孔位|柱高:离开底板防短路', '改柱高|调整间距|增加垫圈', '四根小柱，托起电路板。'],
  'edu-3d-09-bolt-nut-washer-set': ['认识紧固副|理解尺寸配合|按顺序装配', '螺栓:头部+杆|垫圈:分散压力|螺母:内孔匹配螺栓', '对比 bore 与 diameter|改长度|摆放顺序', '螺栓、垫圈、螺母，一家人。'],
  'edu-3d-10-collar-flange-mount': ['认识轴环|理解 PCD 分度圆|做同轴装配', '法兰:四孔固定|轴环:锁紧轴|同轴:中心一致', '改轴孔|改 PCD|调高度', '轴要抱紧，才不打滑。'],
  'edu-3d-11-knurled-knob-adjuster': ['认识旋钮|理解可调结构|组合零件', '滚花:增加摩擦|腰孔:位置可调|组合:旋钮在板上', '改旋钮直径|改瓣数|移动位置', '拧一拧，调一调。'],
  'edu-3d-12-2020-tslot-joint': ['认识 2020 型材|理解 T 槽|做直角节点', '型材:标准截面|T 槽螺母:槽内滑动|角码:直角连接', '改型材长度|摆放角码|增加 T 螺母', '搭机架，从这个节点开始。'],
  'edu-3d-13-usbc-dc-panel': ['理解接口开孔|会用多种挖孔体|控制间隙', 'USB-C 孔:矩形圆角|圆孔:电源座|余量:+0.2mm', '移动开孔|改尺寸|合并预览', '孔开得准，插头才好插。'],
  'edu-3d-14-oled-cutout-deskcase': ['理解显示视窗|会开屏幕孔|认识斜置', '视窗:略小于模块外形|斜置:改善观察角度|挖孔对位', '改视窗大小|移动位置|查看模型', '屏幕视窗要“恰到好处”。'],
  'edu-3d-15-vent-grille-lid-box': ['理解散热百叶|会开顶盖散热|认识止口', '百叶:多条窄缝|止口:上盖卡入|对流:热空气向上', '改缝数|改间距|合并查看', '热气要有出口。'],
  'edu-3d-16-fan-honeycomb-wall': ['理解风道|认识防护网|蜂窝通风', '风道:收束气流|护网:保护手指|蜂窝:兼顾强度', '改风道出口|改孔距|查看层叠', '风从哪里来，往哪里去？'],
  'edu-3d-17-strain-relief-board': ['理解线束保护|会摆放走线件|应力释放', '护线圈:保护线缆|扎带座:固定|应力释放:防拉扯', '改线径|调整位置|增加扎带座', '线不要被“拽坏”。'],
  'edu-3d-18-sd-pcb-rail-holder': ['理解导轨插槽|认识板厚余量|SD 卡盒', '槽宽:略大于板厚|对称:两条导轨|模块托壳', '改槽宽|调整间距|移动 SD 盒', '板子能抽能插，才方便。'],
  'edu-3d-19-flange-coupler-shaft': ['理解联轴器|认识同轴对中|轴承座', '同轴:轴线重合|联轴器:连接两根轴|轴承座:支撑', '改轴径|对齐轴线|调整距离', '轴线不对中，机器会抖！'],
  'edu-3d-20-dual-spur-reducer': ['理解齿数比|会摆放啮合齿轮|中心距', '传动比:大齿数/小齿数|模数:相同才能啮合|中心距:节圆半径之和', '改齿数|调整中心距|对比转速', '小齿轮转得快，大齿轮力气大。'],
  'edu-3d-21-ring-planet-mesh': ['认识内齿圈|理解行星啮合|多齿轮布局', '内啮合:齿朝内|太阳轮:中心|行星轮:绕太阳轮', '改齿数|移动行星轮|查看关系', '行星齿轮，绕着转！'],
  'edu-3d-22-threaded-leadscrew-stage': ['理解丝杆|旋转变直线|认识导程', '螺距:每转前进距离|螺母座:带动平移|轴承座:支撑', '改螺距|移动螺母|查看行程', '转一圈，走一个螺距。'],
  'edu-3d-23-timing-belt-tensioner': ['理解同步带|认识张紧|腰孔调节', '同步轮:齿形带轮|惰轮:改变路径|压板:固定带头', '移动惰轮|改齿数|调整压板', '带子不松不紧才好。'],
  'edu-3d-24-hinged-access-door': ['理解合页|认识销轴|检修门', '合页:绕销轴转动|对称叶片:rz=180°|销轴:连接', '改叶片宽|移动销轴|查看装配', '开门关门，全靠合页。'],
  'edu-3d-25-traffic-signal-mast': ['综合底座与立柱|理解装配层次|对应电路', '分层装配:底座→立柱→灯罩|重心:底座要重|走线:立柱中空', '改立柱高度|改灯罩|调整位置', '红绿灯杆，也是工程。'],
  'edu-3d-26-weather-station-tower': ['综合百叶舱|认识立柱支撑|走线空间', '百叶:通风遮阳|立柱:稳定|护线圈:出线', '改立柱|改百叶层数|调整底座', '气象站，风雨无阻！'],
  'edu-3d-27-servo-barrier-gate': ['综合舵机装配|理解摆臂|对应道闸', '舵机座:定位|舵盘:传力|摆臂:延长力臂', '改摆臂长度|调整舵盘|查看姿态', '一个舵机，抬起一条杆。'],
  'edu-3d-28-rover-power-chassis': ['综合底盘|理解重心|电池电机布局', '轴距:轮距与稳定|重心:电池靠中心|万向轮:支撑', '改底盘尺寸|移动电池|调整轮距', '小车，从底盘开始。'],
  'edu-3d-29-gantry-linear-stage': ['综合型材框架|理解龙门结构|直线运动', '龙门:两立柱+横梁|步进座:驱动|滑台:承载', '改横梁长度|移动滑台|查看节点', '龙门架，稳如泰山。'],
  'edu-3d-30-vision-sorting-station': ['综合多模块|理解工作站布局|对应整机', '模块分区:视觉/检测/执行/控制|空间规划:互不干涉|整机:汇总所学', '改模块位置|增加零件|导出 STL', '最后一课，你已经是工程师啦！'],
};

const split = (t: string) => t.split('|');
const BUS_KNOW: Record<string, KnowledgePoint> = {
  GPIO: { title: '数字 GPIO', detail: '引脚只有高/低两种电平，用 Pin.IN / Pin.OUT 读写。' },
  ADC: { title: '模拟采样 ADC', detail: 'ESP32 的 12 位 ADC 把 0~3.3V 转成 0~4095。' },
  PWM: { title: 'PWM 脉宽调制', detail: '用占空比和频率控制亮度、音调或舵机角度。' },
  I2C: { title: 'I2C 总线', detail: 'SDA/SCL 两线挂多个设备，靠地址区分。' },
  SPI: { title: 'SPI / 串并转换', detail: '时钟 + 数据线高速传输，也可用来扩展输出。' },
  OneWire: { title: '单线通信', detail: '一根数据线按严格时序传输数据。' },
  WS2812: { title: '可寻址 RGB 灯', detail: '单线协议一次写入多颗灯的颜色。' },
  Matrix: { title: '矩阵扫描', detail: '行列扫描以少量引脚读取多个按键。' },
  MCU: { title: 'ESP32 主控', detail: '运行 MicroPython 程序并连接所有外设。' },
  Passive: { title: '无源元件', detail: '电阻、按键、开关等不需要程序也能工作的元件。' },
  Power: { title: '电源与地', detail: '先共地，再供电，是所有电路的基础。' },
};

function circuitStageOf(p: (typeof GALLERY_PRESETS)[number]): 1 | 2 | 3 | 4 | 5 {
  const m = /^edu-c(\d+)-/.exec(p.id);
  if (m) return Math.min(5, Math.ceil(Number(m[1]) / 6)) as 1 | 2 | 3 | 4 | 5;
  const n = p.diagram.parts.length;
  let st = n <= 2 ? 1 : n <= 4 ? 2 : n <= 6 ? 3 : n <= 10 ? 4 : 5;
  if (/^(i2c-|instrument-|sensor-|workshop-)/.test(p.id)) st = Math.max(st, 3);
  if (/wifi|mqtt|ntp|ir-|oled|lcd/.test(p.id)) st = Math.max(st, 3);
  if (/^(perf-|mg996|smart-|stepper|keypad|recovered-esp32c3)/.test(p.id)) st = 5;
  return st as 1 | 2 | 3 | 4 | 5;
}
function cadStageOf(id: string, n: number, badge: string): 1 | 2 | 3 | 4 | 5 {
  const m = /^edu-3d-(\d+)-/.exec(id);
  if (m) return Math.min(5, Math.ceil(Number(m[1]) / 6)) as 1 | 2 | 3 | 4 | 5;
  let st = n <= 3 ? 2 : n <= 4 ? 3 : n <= 5 ? 4 : 5;
  if (/紧固|结构件|自定义|布尔/.test(badge)) st = Math.min(st, 2);
  if (/机壳|外壳|面板|接口|显示|线束|传感器座|散热|MCU/.test(badge)) st = Math.max(Math.min(st, 3), 3);
  if (/传动|齿轮|直线|轴系|步进|舵机|合页/.test(badge)) st = Math.max(st, 4);
  if (/机械臂|底盘|4-DOF|末端|整机/.test(badge)) st = 5;
  return st as 1 | 2 | 3 | 4 | 5;
}

function build(): { circuit: ExampleLesson[]; cad: ExampleLesson[] } {
  type Draft = ExampleLesson & { rank: number };
  const circuit: Draft[] = [];
  const cad: Draft[] = [];
  const countInStage: Record<string, number> = {};
  for (const p of GALLERY_PRESETS) {
    const stage = circuitStageOf(p);
    const text = NEW_TEXT[p.id];
    const isNew = Boolean(text);
    const types = [...new Set(p.diagram.parts.map((x) => x.type))].filter((t) => t !== 'wokwi-esp32-devkit-v1' && t !== 'wokwi-resistor');
    const labels = types.slice(0, 4).map((t) => COMPONENT_SPEC_BY_TYPE.get(t)?.label ?? t);
    const buses = [...new Set(types.map((t) => COMPONENT_SPEC_BY_TYPE.get(t)?.interfaceBus ?? 'GPIO'))];
    let objectives: string[]; let knowledge: KnowledgePoint[]; let steps: string[]; let tip: string;
    if (text) {
      objectives = split(text[0]);
      knowledge = split(text[1]).map((k) => { const [t, ...d] = k.split(':'); return { title: t, detail: d.join(':') }; });
      steps = split(text[2]); tip = text[3];
    } else {
      objectives = [`认识本例用到的元件：${labels.join('、') || 'ESP32 主控'}`, '读懂接线图并说出每根线的作用', '运行仿真，观察串口输出与元件反应'];
      knowledge = buses.slice(0, 3).map((b) => BUS_KNOW[b] ?? BUS_KNOW.GPIO);
      if (knowledge.length === 0) knowledge = [BUS_KNOW.MCU];
      knowledge.push({ title: '本例要点', detail: p.description.slice(0, 80) });
      steps = ['点击「运行」并打开串口监视器', '操作画布上的传感器/按键，观察变化', '修改代码中的阈值或引脚后再次运行'];
      tip = '先看接线，再看代码，最后动手改一改！';
    }
    const k = (countInStage['c' + stage] = (countInStage['c' + stage] ?? 0) + 1);
    void k;
    const frac = isNew ? ((Number(/^edu-c(\d+)/.exec(p.id)![1]) - 1) % 6 + 0.5) / 6 : Math.min(0.97, p.diagram.parts.length / 24 + (p.language === 'micropython' ? 0 : 0.05));
    circuit.push({
      kind: 'circuit', id: p.id, stage, lessonOrder: 0, rank: stage + frac * 0.98 + (isNew ? 0 : 0.001),
      difficulty: Math.min(5, Math.max(1, stage + (frac > 0.66 ? 0 : -0)) as number) as 1 | 2 | 3 | 4 | 5,
      minutes: 10 + stage * 8 + Math.round(frac * 10), title: p.title.replace(/^\d+\.\s*/, ''), subtitle: p.subtitle,
      objectives, knowledge: knowledge.slice(0, 4), steps, tip, isNew,
    });
  }
  for (const t of CAD_EXAMPLE_DESIGNS) {
    const n = t.design.placements.length;
    const stage = cadStageOf(t.id, n, t.badge);
    const text = NEW_TEXT[t.id];
    const isNew = Boolean(text);
    const labels = [...new Set(t.design.placements.map((p) => PRESET_SCAD_PARTS.find((x) => x.file === p.file)?.label ?? p.label))].slice(0, 4);
    let objectives: string[]; let knowledge: KnowledgePoint[]; let steps: string[]; let tip: string;
    if (text) {
      objectives = split(text[0]);
      knowledge = split(text[1]).map((k) => { const [a, ...d] = k.split(':'); return { title: a, detail: d.join(':') }; });
      steps = split(text[2]); tip = text[3];
    } else {
      objectives = [`认识本例的零件：${labels.join('、')}`, '理解零件之间的位置与装配关系', '修改参数并观察 3D 模型变化'];
      knowledge = [
        { title: '参数化建模', detail: '点击零件即可修改尺寸参数，模型实时更新。' },
        { title: '装配布局', detail: `本例由 ${n} 个零件按 x/y/z 坐标装配而成。` },
        { title: t.badge, detail: t.description.slice(0, 80) },
      ];
      steps = ['载入示例并旋转视角观察整体', '选中零件，改一个参数', '点击「布尔合并」后导出 STL'];
      tip = '先看整体，再拆零件，参数是关键！';
    }
    const frac = isNew ? ((Number(/^edu-3d-(\d+)/.exec(t.id)![1]) - 1) % 6 + 0.5) / 6 : Math.min(0.97, n / 14);
    cad.push({
      kind: 'cad', id: t.id, stage, lessonOrder: 0, rank: stage + frac * 0.98 + (isNew ? 0 : 0.001),
      difficulty: stage as 1 | 2 | 3 | 4 | 5, minutes: 8 + stage * 7 + Math.round(frac * 8),
      title: t.title, subtitle: t.subtitle, objectives, knowledge: knowledge.slice(0, 4), steps, tip, isNew,
    });
  }
  for (const list of [circuit, cad]) {
    list.sort((a, b) => a.rank - b.rank);
    list.forEach((l, i) => { l.lessonOrder = i + 1; });
  }
  return { circuit, cad };
}

const BUILT = build();
export const CIRCUIT_LESSONS: readonly ExampleLesson[] = BUILT.circuit;
export const CAD_LESSONS: readonly ExampleLesson[] = BUILT.cad;
const BY_KEY = new Map<string, ExampleLesson>([...BUILT.circuit, ...BUILT.cad].map((l) => [`${l.kind}:${l.id}`, l]));

export const lessonsOf = (kind: ExampleKind) => (kind === 'circuit' ? CIRCUIT_LESSONS : CAD_LESSONS);
export const getLesson = (kind: ExampleKind, id: string) => BY_KEY.get(`${kind}:${id}`);
export function neighborLessons(kind: ExampleKind, id: string) {
  const list = lessonsOf(kind);
  const i = list.findIndex((l) => l.id === id);
  return { prev: i > 0 ? list[i - 1] : undefined, next: i >= 0 && i < list.length - 1 ? list[i + 1] : undefined };
}
export const stageInfo = (kind: ExampleKind, stage: number) => STAGE_INFO[kind][stage - 1];
export const lessonLabel = (l: ExampleLesson) => `第 ${String(l.lessonOrder).padStart(2, '0')} 课 · ${STAGE_INFO[l.kind][l.stage - 1].short}`;
