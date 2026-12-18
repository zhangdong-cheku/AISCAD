import { BUILTIN_SCAD_PARTS, type ScadPartFile, type CadLibraryPackId, type Sand3dGroupId, type PolyforkClassId } from './scadLibrary';
import { matchesLibraryQuery } from '../engine/libraryFilters';

export const CAD_LIBRARY_CATEGORIES = [
  { id: 'all', label: '全部', tip: '显示全部参数化元件' },
  { id: 'simulation', label: '仿真元件库', tip: '可驱动的直流电机、减速马达、步进电机、舵机，以及配套车轮、桨叶和机器人组件' },
  { id: 'robot_drive', label: '机器人传动', tip: '机械传动 20 讲专用参数化零件（直齿轮/锥齿轮/蜗轮蜗杆/万向节/丝杠/连杆/行星/谐波/RV）' },
  { id: 'geometry', label: '基础几何', tip: '立方体、圆柱、圆锥和球体等基元' },
  { id: 'struct', label: '支撑结构', tip: '安装板、角码、铜柱、圆管与脚垫' },
  { id: 'drive', label: '运动传动', tip: '齿轮、齿条、同步轮、导轨与联轴器' },
  { id: 'hardware', label: '标准件', tip: '轴承和紧固件' },
  { id: 'case', label: '机壳面板', tip: '机壳、顶盖、面板和托盘' },
  { id: 'interface', label: '接口安装', tip: 'USB、电源插座和开关面框' },
  { id: 'mcu', label: '电路安装', tip: '开发板参考件与电路安装件' },
  { id: 'actuator', label: '电机轮组', tip: '舵机、电机、轮组与执行器安装件' },
  { id: 'sensor', label: '传感结构', tip: '传感器参考件、遮阳架与支架' },
  { id: 'wiring', label: '线束走线', tip: '线槽、拖链、护线圈与线束夹' },
  { id: 'hole', label: '布尔挖孔', tip: '布尔差集圆孔与可调长圆腰孔' },
  { id: 'imported', label: '已导入', tip: '显示从库 ZIP 或在线转换识别的零件模块' },
] as const;

export type CadLibraryCategory = typeof CAD_LIBRARY_CATEGORIES[number]['id'];

const baseHeights: Record<string, number> = {
  'solid_box.scad': 8, 'solid_sphere.scad': 10, 'solid_cylinder.scad': 8,
  'solid_cone.scad': 8, 'solid_torus.scad': 4, 'solid_pyramid.scad': 8,
};

export const BASIC_GEOMETRY_PARTS = BUILTIN_SCAD_PARTS.filter(part => part.file in baseHeights)
  .map(part => ({ ...part, defaultZ: baseHeights[part.file] }));

export type CadLibraryPackFilter = 'all' | CadLibraryPackId;

export const CAD_LIBRARY_PACKS: ReadonlyArray<{
  id: CadLibraryPackFilter;
  label: string;
  shortLabel: string;
  badge?: string;
  tip: string;
}> = [
  { id: 'all', label: '全部预设', shortLabel: '全部', tip: '汇总显示全部本地内置与已导入 3D 元件' },
  { id: 'native', label: '创客结构', shortLabel: '创客', tip: 'ESP32 主控、舵机电机、传感器与机器人结构件' },
  { id: 'sand3d', label: 'Sand3D 库', shortLabel: 'Sand3D', tip: 'Sandflow-ai/sand3d 参数化重建与本地扩展（6 大专题分类）' },
  { id: 'polyfork', label: 'Polyfork 库', shortLabel: '低模库', tip: 'Polyfork 低多边形转换元件（内置 9 大类精选与全库检索转换）' },
  { id: 'mcad_bosl', label: '标准机械', shortLabel: '标准件', badge: '32', tip: 'MCAD / BOSL2 齿轮、螺纹螺钉、梯形丝杠与轴承标准件（32 款）' },
] as const;

export const SAND3D_LIBRARY_GROUPS: ReadonlyArray<{
  id: 'all' | Sand3dGroupId;
  label: string;
  tip: string;
}> = [
  { id: 'all', label: '全部 Sand3D', tip: '显示全部 Sand3D 参数化元件与扩展' },
  { id: 'profile_solid', label: '型材曲面', tip: '球冠、斜楔台、超椭圆壳体、压窝软垫、螺旋弹簧与回转杯' },
  { id: 'drive_turned', label: '传动车削', tip: '渐开线齿轮、锥齿轮、菱形/直纹滚花、ISO 60° 螺纹与轴承座' },
  { id: 'bracket_cad', label: '支架结构', tip: '圆角安装板、双钩挂架、斜肋立管座、滚花法兰与扭转放样罩' },
  { id: 'mechanism', label: '精密机构', tip: 'XYZ 滑台座、耳轴 U 型叉架、三截面键帽、滑板甲板与双筒镜架' },
  { id: 'daily_design', label: '日用器物', tip: '回转台灯罩、锥腿铆扣椅、拉扣软包靠背、放样汤匙餐叉与洗衣机壳' },
  { id: 'boolean_feature', label: '挖孔特征', tip: '柱头+锥头复合沉孔模与圆角矩形铣削盲槽挖孔模' },
] as const;

export const POLYFORK_LIBRARY_CLASSES: ReadonlyArray<{
  id: 'all' | PolyforkClassId;
  label: string;
  enLabel: string;
  tip: string;
}> = [
  { id: 'all', label: '全部类别', enLabel: 'All', tip: '显示全部已转换 Polyfork 低多边形元件' },
  { id: 'prop', label: '道具器物', enLabel: 'Prop', tip: '控制台、指示牌、货箱、灯具与场景工业道具 (1992)' },
  { id: 'building', label: '建筑构筑', enLabel: 'Building', tip: '站点舱体、房屋、塔楼、桥梁与模块化围墙 (410)' },
  { id: 'vehicle', label: '载具底盘', enLabel: 'Vehicle', tip: '探测车、轿车、卡车、飞行器与船艇载具 (192)' },
  { id: 'character', label: '角色人偶', enLabel: 'Character', tip: '宇航员、工程师、守卫等低多边形角色模型 (198)' },
  { id: 'animal', label: '动物仿生', enLabel: 'Animal', tip: '仿生陆生、飞鸟与水生低多边形动物模型 (137)' },
  { id: 'ultra', label: '精细装备', enLabel: 'Ultra', tip: '高细节机械装备与精密结构模型 (86)' },
  { id: 'attachment', label: '挂件配件', enLabel: 'Attachment', tip: '工具件、背包模块、头盔与机械末端挂件 (48)' },
  { id: 'terrain', label: '地形底座', enLabel: 'Terrain', tip: '岛屿、岩石、沙盘地砖与自然地形底座 (20)' },
  { id: 'hand', label: '机械手部', enLabel: 'Hand', tip: '灵巧手掌与手套模型 (2)' },
] as const;

export function cadPartPack(part: ScadPartFile): CadLibraryPackId {
  if (part.libraryPack) return part.libraryPack;
  if (part.category === 'imported') return 'imported';
  if (part.file.startsWith('s3d_')) return 'sand3d';
  if (part.file.startsWith('pf_')) return 'polyfork';
  if (part.file.startsWith('mcad_') || part.file.startsWith('bosl_')) return 'mcad_bosl';
  return 'native';
}

export function cadPartCategory(part: ScadPartFile): Exclude<CadLibraryCategory, 'all'> {
  if (part.hole || part.category === 'hole') return 'hole';
  if (part.category === 'imported') return 'imported';
  if (part.category === 'simulation') return 'simulation';
  if (/^(solid_|rounded_box\.scad$)/.test(part.file)) return 'geometry';
  if (['actuator', 'sensor', 'mcu', 'drive', 'robot_drive', 'hardware', 'interface'].includes(part.category ?? '')) {
    return part.category as 'actuator' | 'sensor' | 'mcu' | 'drive' | 'robot_drive' | 'hardware' | 'interface';
  }
  if (part.category === 'wiring' || /cable|hose|drag_chain|wire_duct|grommet|strain_relief/.test(part.file)) return 'wiring';
  if (part.category === 'enclosure' || /case|shell|_lid|_box|_tray|console|bezel|guard|vent_panel/.test(part.file)) return 'case';
  return 'struct';
}

export function groupCadLibrary(parts: readonly ScadPartFile[]) {
  const byCategory = new Map<CadLibraryCategory, ScadPartFile[]>();
  for (const part of parts) {
    const category = cadPartCategory(part);
    const group = byCategory.get(category);
    if (group) group.push(part);
    else byCategory.set(category, [part]);
  }
  return CAD_LIBRARY_CATEGORIES.flatMap(({ id, label }) => {
    const group = byCategory.get(id);
    return group ? [{ id, label, parts: group }] : [];
  });
}

// Existing inserts stay discoverable in their original mechanical categories.
// This is a second filter over the same objects, never duplicate catalog records.
export function isSimulationPart(part: ScadPartFile): boolean {
  return part.category === 'simulation' ||
    (cadPartPack(part) === 'native' && /^(?:sim_|kit_)/.test(part.file));
}

export interface CadMultiFilterOptions {
  pack?: CadLibraryPackFilter;
  sand3dGroup?: 'all' | Sand3dGroupId;
  polyforkClass?: 'all' | PolyforkClassId;
}

export function filterCadLibrary(
  catalog: readonly ScadPartFile[],
  category: CadLibraryCategory,
  query: string,
  sort: string,
  extra?: CadMultiFilterOptions
) {
  const pack = extra?.pack ?? 'all';
  const sand3dGroup = extra?.sand3dGroup ?? 'all';
  const polyforkClass = extra?.polyforkClass ?? 'all';

  const list = catalog.filter((part) => {
    const partPack = cadPartPack(part);
    if (pack !== 'all' && partPack !== pack) return false;
    if (pack === 'sand3d') {
      if (sand3dGroup !== 'all' && part.sand3dGroup !== sand3dGroup) return false;
    } else if (pack === 'polyfork') {
      if (polyforkClass !== 'all' && part.polyforkClass !== polyforkClass) return false;
    } else {
      if (category === 'simulation') {
        if (!isSimulationPart(part)) return false;
      } else if (category !== 'all' && cadPartCategory(part) !== category) return false;
    }

    const s3dGroupLabel = part.sand3dGroup
      ? SAND3D_LIBRARY_GROUPS.find((g) => g.id === part.sand3dGroup)?.label
      : undefined;
    const pfClassMeta = part.polyforkClass
      ? POLYFORK_LIBRARY_CLASSES.find((c) => c.id === part.polyforkClass)
      : undefined;
    const packLabel =
      partPack === 'sand3d' ? 'sand3d' : partPack === 'polyfork' ? 'polyfork low-poly' : undefined;

    return matchesLibraryQuery(query, [
      part.label,
      part.file,
      part.summary,
      part.dimsHint,
      part.polyforkKit,
      s3dGroupLabel,
      pfClassMeta?.label,
      pfClassMeta?.enLabel,
      packLabel,
      isSimulationPart(part) ? '仿真元件库' : undefined,
      CAD_LIBRARY_CATEGORIES.find((c) => c.id === cadPartCategory(part))?.label,
    ]);
  });

  if (sort === 'name') {
    return list.sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
  }
  return list;
}
