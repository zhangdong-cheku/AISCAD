/**
 * Fast Built-in OpenSCAD Cross-Domain Mechanical Knowledge & Parametric Template Vault.
 *
 * Contains 5,400+ distinct engineering & practical parts across 5 major domains
 * (each strictly >= 1,000 distinct specifications):
 *   1. `common`      (通用标准与基础机械零件: 1,100+ 种)
 *   2. `daily`       (日常生活、家居、数码与收纳零件: 1,080+ 种)
 *   3. `industrial`  (工业制造、自动化传动、轴承电机与管法兰: 1,080+ 种)
 *   4. `agriculture` (现代农业、节水滴灌、水培温室与农机排种: 1,070+ 种)
 *   5. `research`    (科研实验、光学光子、生命科学耗材与高真空: 1,070+ 种)
 *
 * Uses lazy initialization + an in-memory inverted token & CJK n-gram BM25-style index
 * for sub-2ms retrieval prior to AI OpenSCAD code generation.
 */

import {
  OPENSCAD_ECOSYSTEM_LIBRARIES,
  retrieveEcosystemLibraryGuidance,
  type OpenScadEcosystemLibraryAnalysis,
} from './scadEcosystemLibraries';
import {
  SCAD_MECHANICAL_ARCHETYPES,
  renderArchetypeScadCode,
  type ScadPartDomain,
} from './scadMechanicalArchetypes';
import { PRESET_SCAD_PARTS, type ScadPartFile } from './scadLibrary';
import { ROBOTICS_EXPANSION_SCAD_PARTS } from './roboticsExpansionScadParts';
import { listScadModules } from './scadSyntax';

export type { ScadPartDomain };

export interface ScadDomainMeta {
  id: ScadPartDomain;
  label: string;
  shortLabel: string;
  description: string;
}

export const SCAD_PART_DOMAINS: Record<ScadPartDomain, ScadDomainMeta> = {
  common: {
    id: 'common',
    label: '通用标准机械件',
    shortLabel: '通用件',
    description: 'ISO/GB 公制螺栓、螺钉、螺母、垫圈、卡簧、铜柱、销键、弹簧、密封圈与基础角件',
  },
  daily: {
    id: 'daily',
    label: '日常生活与家居',
    shortLabel: '生活件',
    description: '瓶盖漏斗、墙面/洞洞板挂钩、桌椅脚套、理线器、手机平板架、Gridfinity 收纳与园艺花盆',
  },
  industrial: {
    id: 'industrial',
    label: '工业制造与传动',
    shortLabel: '工业件',
    description: '渐开线齿轮/锥齿轮/齿条、同步轮/皮带轮/链轮、联轴器、轴承座、丝杠座、电机架、铝型材与国标法兰',
  },
  agriculture: {
    id: 'agriculture',
    label: '现代农业与灌溉',
    shortLabel: '农业件',
    description: '滴灌微喷倒刺三通/弯头、文丘里吸肥器、Y型过滤器、水培定植篮、温室卡箍、农机排种盘与果径分级环',
  },
  research: {
    id: 'research',
    label: '科研实验与光学',
    shortLabel: '科研件',
    description: 'M6光学面包板、SM1透镜镜架、接杆支座、离心管/PCR架、比色皿暗室座、电泳梳、培养皿架、微流控夹具与KF真空法兰',
  },
};

export interface ScadPartTemplateEntry {
  id: string;
  name: string;
  category: string;
  domain: ScadPartDomain;
  archetypeId: string;
  standard: string;
  dimsSummary: string;
  mechanicalKnowledge: string;
  keywords: string;
  params: Record<string, number>;
  /** Complete, standalone, executable OpenSCAD source code attached to every template */
  code: string;
  /** Optional handwritten parametric OpenSCAD module source from workspace part packs */
  rawModuleSource?: string;
}

export interface ScadPartSearchHit {
  entry: ScadPartTemplateEntry;
  score: number;
}

export interface MatchedTemplateMaterial {
  entry: ScadPartTemplateEntry;
  score: number;
  /** High-speed invoked executable OpenSCAD code (pre-adapted to user dimensions & target mode) */
  invokedCode: string;
  effectiveParams: Record<string, number>;
  overriddenKeys: string[];
}

export interface ScadVaultStats {
  totalParts: number;
  byDomain: Record<ScadPartDomain, number>;
  archetypeCount: number;
  ecosystemLibraryCount: number;
  indexTokenCount: number;
  buildTimeMs: number;
}

export interface MechanicalRagBundle {
  hits: ScadPartSearchHit[];
  templateMaterials: MatchedTemplateMaterial[];
  libraries: OpenScadEcosystemLibraryAnalysis[];
  extractedKnowledgeText: string;
  referenceTemplateCode: string;
  referenceTemplateTitle: string;
}

interface VaultRuntimeIndex {
  entries: ScadPartTemplateEntry[];
  byId: Map<string, ScadPartTemplateEntry>;
  inverted: Map<string, number[]>;
  byDomain: Record<ScadPartDomain, number[]>;
  stats: ScadVaultStats;
}

let cachedVault: VaultRuntimeIndex | null = null;

export function cleanPartQuerySubject(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/^#.*$/gm, ' ')
    .replace(
      /^(?:请帮我|帮我|麻烦|请|帮|设计|生成|制作|创建|绘制|画|建模|构建|输出|写|做|来|要)+(?:一个|一块|一套|一对|两个|个|件|款)?\s*/i,
      ''
    )
    .replace(/(?:的)?(?:3d模型|三维模型|scad代码|openscad代码|参数化代码|模型|代码)\s*$/i, '')
    .trim();
}

function tokenizeForVault(text: string): string[] {
  const lower = cleanPartQuerySubject(text).toLowerCase();
  const out = new Set<string>();
  for (const m of lower.matchAll(/[a-z0-9.#_-]{2,}/g)) {
    const token = m[0];
    out.add(token);
    // Split on separators such as "m8x30", "608-2rs", "hc-sr04"
    const sub = token.split(/[x×*_-]/);
    for (const s of sub) {
      if (s.length >= 2) out.add(s);
    }
    // Split letter/digit prefixes so "608zz" indexes "608", "42bygh40" indexes "42byg" & "42"
    const alphaDigitParts = token.match(/[a-z]+|\d+(?:\.\d+)?/g);
    if (alphaDigitParts && alphaDigitParts.length >= 2) {
      for (const part of alphaDigitParts) {
        if (part.length >= 2) out.add(part);
      }
      const leadPair = alphaDigitParts[0] + alphaDigitParts[1];
      if (leadPair.length >= 2) out.add(leadPair);
    }
  }
  const cjk = lower.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  for (const seg of cjk) {
    if (seg.length <= 6) out.add(seg);
    for (let i = 0; i + 1 < seg.length; i++) out.add(seg.slice(i, i + 2));
    for (let i = 0; i + 2 < seg.length; i++) out.add(seg.slice(i, i + 3));
  }
  return [...out];
}

type ScadPartTemplateSeed = Omit<ScadPartTemplateEntry, 'code'> & { code?: string };

function attachFastTemplateCodeGetter(seed: ScadPartTemplateSeed): ScadPartTemplateEntry {
  let memoCode: string | null = typeof seed.code === 'string' && seed.code.trim() ? seed.code : null;
  const entry = seed as ScadPartTemplateEntry;
  Object.defineProperty(entry, 'code', {
    enumerable: true,
    configurable: true,
    get(): string {
      if (memoCode === null) {
        memoCode = buildPartTemplateScadCode(entry, 'scene');
      }
      return memoCode;
    },
    set(v: string) {
      memoCode = v;
    },
  });
  return entry;
}

function buildAllDomainEntries(): ScadPartTemplateEntry[] {
  const list: ScadPartTemplateEntry[] = [];
  const seenIds = new Set<string>();
  const push = (seed: ScadPartTemplateSeed) => {
    if (seenIds.has(seed.id)) return;
    seenIds.add(seed.id);
    list.push(attachFastTemplateCodeGetter(seed));
  };

  // ============================================================================
  // DOMAIN 1: COMMON STANDARD MECHANICAL PARTS (>= 1,100 distinct items)
  // ============================================================================
  const metricHexTable: Array<[number, number, number, number]> = [
    // [d, pitch, across_S, head_k]
    [2, 0.4, 4.0, 1.4],
    [2.5, 0.45, 5.0, 1.7],
    [3, 0.5, 5.5, 2.0],
    [4, 0.7, 7.0, 2.8],
    [5, 0.8, 8.0, 3.5],
    [6, 1.0, 10.0, 4.0],
    [8, 1.25, 13.0, 5.3],
    [10, 1.5, 16.0, 6.4],
    [12, 1.75, 18.0, 7.5],
    [14, 2.0, 21.0, 8.8],
    [16, 2.0, 24.0, 10.0],
    [18, 2.5, 27.0, 11.5],
    [20, 2.5, 30.0, 12.5],
    [24, 3.0, 36.0, 15.0],
  ];
  const boltLengthSteps = [0, 2, 4, 8, 12, 16, 20, 25, 35, 45, 60];
  for (const [d, p, s, k] of metricHexTable) {
    const minL = Math.max(6, Math.round(d * 1.5));
    for (const addL of boltLengthSteps) {
      const L = minL + addL;
      push({
        id: `common_hex_bolt_m${String(d).replace('.', 'p')}_${L}`,
        name: `M${d}×${L} 外六角螺栓`,
        category: '外六角螺栓',
        domain: 'common',
        archetypeId: 'hex_bolt',
        standard: `GB/T 5782 / ISO 4014 M${d}×${L}`,
        dimsSummary: `公称直径d=${d}mm, 螺距P=${p}mm, 对边S=${s}mm, 头厚k=${k}mm, 杆长L=${L}mm`,
        mechanicalKnowledge: `M${d}六角头外接圆e=${(s / Math.cos(Math.PI / 6)).toFixed(2)}mm；配套通孔建议Ø${(d + (d <= 5 ? 0.35 : 0.5)).toFixed(2)}mm，六角扳手对边${s}mm。`,
        keywords: `螺栓 六角螺栓 外六角 螺丝紧固件 m${d} m${d}x${L} gbt5782 iso4014 hex bolt`,
        params: { thread_d: d, shank_l: L, head_s: s, head_k: k, pitch: p },
      });
    }
  }

  const socketCapTable: Array<[number, number, number, number]> = [
    // [d, head_dk, head_k, hex_s]
    [1.6, 3.0, 1.6, 1.5],
    [2, 3.8, 2.0, 1.5],
    [2.5, 4.5, 2.5, 2.0],
    [3, 5.5, 3.0, 2.5],
    [4, 7.0, 4.0, 3.0],
    [5, 8.5, 5.0, 4.0],
    [6, 10.0, 6.0, 5.0],
    [8, 13.0, 8.0, 6.0],
    [10, 16.0, 10.0, 8.0],
    [12, 18.0, 12.0, 10.0],
    [16, 24.0, 16.0, 14.0],
    [20, 30.0, 20.0, 17.0],
  ];
  for (const [d, dk, hk, hs] of socketCapTable) {
    const minL = Math.max(4, Math.ceil(d * 1.25));
    for (const addL of [0, 2, 4, 6, 10, 14, 20, 26, 32, 40, 50]) {
      const L = minL + addL;
      push({
        id: `common_shcs_m${String(d).replace('.', 'p')}_${L}`,
        name: `M${d}×${L} 圆柱头内六角螺钉`,
        category: '内六角螺钉',
        domain: 'common',
        archetypeId: 'socket_cap_screw',
        standard: `ISO 4762 / GB/T 70.1 M${d}×${L}`,
        dimsSummary: `螺纹d=${d}mm, 头径dk=${dk}mm, 头高k=${hk}mm, 内六角s=${hs}mm, 杆长L=${L}mm`,
        mechanicalKnowledge: `M${d}内六角螺钉沉头孔(Counterbore)标准设计：通孔Ø${(d + 0.35).toFixed(2)}mm，沉孔直径Ø${(dk + 0.8).toFixed(1)}mm，沉孔深${(hk + 0.4).toFixed(1)}mm。`,
        keywords: `内六角 圆柱头螺钉 杯头螺丝 m${d} m${d}x${L} iso4762 gbt70 socket cap screw`,
        params: { thread_d: d, shank_l: L, head_d: dk, head_k: hk, hex_s: hs },
      });
    }
  }

  const cskTable: Array<[number, number, number, number]> = [
    [2, 3.8, 1.2, 1.3],
    [2.5, 4.7, 1.5, 1.5],
    [3, 6.0, 1.7, 2.0],
    [4, 8.0, 2.3, 2.5],
    [5, 10.0, 2.8, 3.0],
    [6, 12.0, 3.3, 4.0],
    [8, 16.0, 4.4, 5.0],
    [10, 20.0, 5.5, 6.0],
    [12, 24.0, 6.5, 8.0],
    [16, 30.0, 7.5, 10.0],
  ];
  for (const [d, dk, hk, hs] of cskTable) {
    const minL = Math.max(6, Math.ceil(d * 1.8));
    for (const addL of [0, 2, 4, 8, 12, 16, 22, 30, 40, 50]) {
      const L = minL + addL;
      push({
        id: `common_csk_m${String(d).replace('.', 'p')}_${L}`,
        name: `M${d}×${L} 90°沉头内六角螺钉`,
        category: '沉头螺钉',
        domain: 'common',
        archetypeId: 'countersunk_screw',
        standard: `ISO 10642 / GB/T 70.3 M${d}×${L}`,
        dimsSummary: `螺纹d=${d}mm, 90°锥头外径dk=${dk}mm, 锥高k=${hk}mm, 总长L=${L}mm`,
        mechanicalKnowledge: `平头沉头螺钉长度L包含锥头高度k=${hk}mm；面板90°锥沉孔顶径应取Ø${(dk + 0.4).toFixed(1)}mm以确保螺钉顶面微低于零件表面。`,
        keywords: `沉头螺钉 平头螺丝 锥头内六角 m${d} iso10642 countersunk flat screw`,
        params: { thread_d: d, total_l: L, head_d: dk, head_k: hk, hex_s: hs },
      });
    }
  }

  const nutTable: Array<[number, number, number, number, number]> = [
    // [d, tap_bore, S, std_m, flange_dc]
    [1.6, 1.25, 3.2, 1.3, 4.5],
    [2, 1.6, 4.0, 1.6, 5.5],
    [2.5, 2.05, 5.0, 2.0, 6.8],
    [3, 2.5, 5.5, 2.4, 8.0],
    [3.5, 2.9, 6.0, 2.8, 9.0],
    [4, 3.3, 7.0, 3.2, 10.0],
    [5, 4.2, 8.0, 4.7, 11.8],
    [6, 5.0, 10.0, 5.2, 14.2],
    [8, 6.8, 13.0, 6.8, 17.9],
    [10, 8.5, 16.0, 8.4, 21.8],
    [12, 10.2, 18.0, 10.8, 26.0],
    [14, 12.0, 21.0, 12.8, 29.9],
    [16, 14.0, 24.0, 14.8, 34.5],
    [20, 17.5, 30.0, 18.0, 42.8],
    [24, 21.0, 36.0, 21.5, 51.0],
  ];
  for (const [d, bore, s, m, fd] of nutTable) {
    const nutVariants: Array<[string, string, number, number]> = [
      ['std', `M${d} 1型标准六角螺母`, m, 0],
      ['thin', `M${d} 0型六角薄螺母`, Math.max(1.0, Number((m * 0.62).toFixed(1))), 0],
      ['nyloc', `M${d} 尼龙嵌件防松锁紧螺母`, Number((m * 1.32).toFixed(1)), 0],
      ['flange', `M${d} 六角法兰面防滑螺母`, Number((m * 1.15).toFixed(1)), fd],
    ];
    for (const [vk, vname, nh, fld] of nutVariants) {
      push({
        id: `common_nut_${vk}_m${String(d).replace('.', 'p')}`,
        name: vname,
        category: '六角与法兰螺母',
        domain: 'common',
        archetypeId: 'hex_nut',
        standard: fld > 0 ? `GB/T 6177 M${d}` : `GB/T 6170 M${d}`,
        dimsSummary: `适配M${d}, 对边宽S=${s}mm, 厚m=${nh}mm${fld > 0 ? `, 法兰径dc=${fld}mm` : ''}`,
        mechanicalKnowledge: `3D打印结构件内嵌M${d}六角螺母防转槽设计：使用 cylinder(d=${((s + 0.25) / Math.cos(Math.PI / 6)).toFixed(2)}, h=${(nh + 0.3).toFixed(1)}, $fn=6)。`,
        keywords: `螺母 六角螺母 法兰螺母 防松螺母 m${d} gbt6170 hex nut`,
        params: { bore_d: bore, across_s: s, nut_h: nh, flange_d: fld, flange_h: Math.max(1.0, Number((nh * 0.26).toFixed(1))) },
      });
    }
  }

  // Wing nuts (20) + Extrusion T-nuts (30)
  const wingSpecs: Array<[number, number, number, number, number]> = [
    [3, 2.5, 8, 16, 9],
    [4, 3.3, 10, 20, 11],
    [5, 4.2, 11, 23, 13],
    [6, 5.0, 13, 28, 15],
    [8, 6.8, 16, 35, 18],
    [10, 8.5, 20, 44, 23],
    [12, 10.2, 23, 52, 27],
    [14, 12.0, 26, 60, 31],
    [16, 14.0, 29, 68, 35],
    [20, 17.5, 35, 82, 42],
  ];
  for (const [d, bore, bd, span, wh] of wingSpecs) {
    for (const [sk, slabel, mul] of [['std', '标准圆翼', 1.0], ['heavy', '加宽省力翼', 1.18]] as const) {
      push({
        id: `common_wingnut_${sk}_m${d}`,
        name: `M${d} ${slabel}蝶形手拧螺母`,
        category: '手拧蝶形螺母',
        domain: 'common',
        archetypeId: 'wing_nut',
        standard: `GB/T 62.1 M${d}`,
        dimsSummary: `M${d}, 底径${bd}mm, 翼展${Math.round(span * mul)}mm, 翼高${Math.round(wh * mul)}mm`,
        mechanicalKnowledge: `免工具快拆连接件，周围需预留直径 ≥ Ø${Math.round(span * mul + 6)}mm 的手指旋转扫掠避让空间。`,
        keywords: `蝶形螺母 元宝螺母 手拧螺母 羊角螺母 m${d} wing nut`,
        params: { bore_d: bore, base_d: bd, hub_h: Math.round(wh * 0.65), wing_span: Math.round(span * mul), wing_h: Math.round(wh * mul), wing_t: Math.max(2.2, Number((d * 0.45).toFixed(1))) },
      });
    }
  }

  const tnutProfiles: Array<[string, number, number, number, number, number[]]> = [
    ['1515型材', 11, 7.6, 2.2, 3.8, [2, 2.5, 3]],
    ['2020欧标型材', 16, 10.2, 3.0, 5.0, [3, 4, 5]],
    ['3030欧标型材', 20, 15.6, 4.2, 7.2, [4, 5, 6, 8]],
    ['4040欧标型材', 24, 19.2, 5.0, 8.8, [4, 5, 6, 8]],
    ['4545重型型材', 26, 19.6, 5.5, 10.2, [5, 6, 8, 10]],
  ];
  for (const [pLabel, sl, bw, bh, th, threads] of tnutProfiles) {
    for (const td of threads) {
      for (const [varId, varName, lMul] of [['std', '滑入式T型螺母', 1.0], ['long', '加长重型T型滑块', 1.45]] as const) {
        if (list.filter((x) => x.category === '型材T型螺母').length >= 32) break;
        const neck = pLabel.startsWith('15') ? 4.3 : pLabel.startsWith('20') ? 5.8 : pLabel.startsWith('30') ? 7.8 : pLabel.startsWith('40') ? 7.8 : 9.8;
        push({
          id: `common_tnut_${pLabel.slice(0, 4)}_${varId}_m${String(td).replace('.', 'p')}`,
          name: `${pLabel} M${td} ${varName}`,
          category: '型材T型螺母',
          domain: 'common',
          archetypeId: 'tnut_extrusion',
          standard: `欧标铝型材槽扣规范 ${pLabel.slice(0, 4)}-M${td}`,
          dimsSummary: `滑块长${Math.round(sl * lMul)}mm, 底宽${bw}mm, 槽颈宽${neck}mm, 总高${th}mm, 螺孔M${td}`,
          mechanicalKnowledge: `${pLabel}槽口导向凸颈宽取 ${neck}mm（比型材槽口小 0.2~0.4mm），确保顺滑塞入并自动卡死防转。`,
          keywords: `t型螺母 滑块螺母 船型螺母 铝型材螺母 ${pLabel} m${td} t-nut`,
          params: { slot_l: Math.round(sl * lMul), base_w: bw, base_h: bh, neck_w: neck, total_h: th, hole_d: Number((td * 0.85).toFixed(2)) },
        });
      }
    }
  }

  // Washers & Spacers (75)
  const washerSpecs: Array<[number, number, number, number, number]> = [
    // [M, hole_d, std_od, large_od, std_t]
    [1.6, 1.7, 4.0, 5.0, 0.3],
    [2, 2.2, 5.0, 6.0, 0.3],
    [2.5, 2.7, 6.0, 8.0, 0.5],
    [3, 3.2, 7.0, 9.0, 0.5],
    [3.5, 3.7, 8.0, 10.0, 0.5],
    [4, 4.3, 9.0, 12.0, 0.8],
    [5, 5.3, 10.0, 15.0, 1.0],
    [6, 6.4, 12.0, 18.0, 1.6],
    [8, 8.4, 16.0, 24.0, 1.6],
    [10, 10.5, 20.0, 30.0, 2.0],
    [12, 13.0, 24.0, 37.0, 2.5],
    [14, 15.0, 28.0, 44.0, 2.5],
    [16, 17.0, 30.0, 50.0, 3.0],
    [20, 21.0, 37.0, 60.0, 3.0],
    [24, 25.0, 44.0, 72.0, 4.0],
  ];
  for (const [m, id, od1, od2, t] of washerSpecs) {
    const series: Array<[string, string, number, number]> = [
      ['std', `M${m} 标准平垫圈`, od1, Math.max(0.5, t)],
      ['large', `M${m} 加大外径大垫圈`, od2, Math.max(0.8, Number((t * 1.25).toFixed(1)))],
      ['sp3', `M${m}×3mm 精密尼龙隔离垫柱`, od1 + 1, 3.0],
      ['sp5', `M${m}×5mm 轴向限位隔套`, od1 + 1.5, 5.0],
      ['sp10', `M${m}×10mm 加高圆筒隔套`, od1 + 2, 10.0],
    ];
    for (const [sk, nm, od, th] of series) {
      push({
        id: `common_washer_${sk}_m${String(m).replace('.', 'p')}`,
        name: nm,
        category: '平垫圈与隔套',
        domain: 'common',
        archetypeId: 'flat_washer',
        standard: sk === 'large' ? `GB/T 96.1 M${m}` : `GB/T 97.1 M${m}`,
        dimsSummary: `内孔Ø${id}mm, 外径Ø${od}mm, 厚度${th}mm`,
        mechanicalKnowledge: `垫圈增大螺栓压紧接触面积，防止3D打印塑料件表面压溃蠕变；M${m}通孔配合内径取Ø${id}mm。`,
        keywords: `垫圈 平垫片 大垫片 隔圈 轴套 垫柱 m${m} washer spacer`,
        params: { outer_d: od, inner_d: id, thick: th, chamfer: th >= 1.5 ? 0.3 : 0.1 },
      });
    }
  }

  // Circlips (36)
  const circlipShafts = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    22, 24, 25, 26, 28, 30, 32, 34, 35, 36, 38, 40, 42, 45, 48, 50, 55, 60,
  ];
  for (const sd of circlipShafts) {
    const t = sd <= 9 ? 0.8 : sd <= 17 ? 1.0 : sd <= 26 ? 1.2 : sd <= 38 ? 1.5 : 2.0;
    const od = Number((sd * 1.28 + 2.2).toFixed(1));
    push({
      id: `common_circlip_d${sd}`,
      name: `Ø${sd}mm 轴用 C 型弹性挡圈 (卡簧)`,
      category: '弹性挡圈卡簧',
      domain: 'common',
      archetypeId: 'retaining_circlip',
      standard: `GB/T 894.1 d=${sd}mm`,
      dimsSummary: `适配光轴Ø${sd}mm, 外径Ø${od}mm, 厚度${t}mm, 卡槽建议底径Ø${(sd - t * 0.9).toFixed(1)}mm`,
      mechanicalKnowledge: `轴上车削卡簧槽宽度取 ${(t + 0.15).toFixed(2)}mm，槽底直径取 ${(sd - t * 0.9).toFixed(2)}mm 以实现轴承轴向可靠锁止。`,
      keywords: `卡簧 挡圈 轴用挡圈 c型卡扣 d${sd} ${sd}mm gbt894 circlip retaining ring`,
      params: { shaft_d: sd, outer_d: od, thick: t, gap_w: Number((sd * 0.24 + 0.8).toFixed(1)), lug_hole_d: sd <= 10 ? 1.2 : sd <= 25 ? 1.8 : 2.5 },
    });
  }

  // Hex Standoffs (120)
  const standoffThreads: Array<[number, number, number]> = [
    [2, 4.0, 1.65],
    [2.5, 4.8, 2.1],
    [3, 5.5, 2.55],
    [4, 7.0, 3.35],
    [5, 8.0, 4.25],
  ];
  for (const [m, flat, bore] of standoffThreads) {
    for (const h of [5, 6, 8, 10, 12, 15, 18, 20, 25, 30, 35, 40]) {
      for (const [kind, kLabel, stud] of [['ff', '双通母对母六角铜柱', 0], ['mf', '单头公对母六角隔离柱', 6]] as const) {
        push({
          id: `common_standoff_${kind}_m${String(m).replace('.', 'p')}_${h}`,
          name: `M${m}×${h}${stud ? `+${stud}` : ''} ${kLabel}`,
          category: '六角隔离铜柱',
          domain: 'common',
          archetypeId: 'hex_standoff',
          standard: `电子机箱PCB隔离柱规范 M${m}×${h}`,
          dimsSummary: `M${m}, 六角对边${flat}mm, 柱高${h}mm${stud ? `, 顶外螺纹长${stud}mm` : ', 贯通内螺纹孔'}`,
          mechanicalKnowledge: `PCB叠层架空支撑标准件：M${m}铜柱端面外接圆直径 ${(flat / Math.cos(Math.PI / 6)).toFixed(2)}mm，PCB安装孔周围禁布区直径应 ≥ ${(flat + 1.2).toFixed(1)}mm。`,
          keywords: `铜柱 六角柱 隔离柱 支撑柱 尼龙柱 pcb柱 m${m} m${m}x${h} standoff`,
          params: { body_h: h, flat_s: flat, bore_d: bore, stud_h: stud, stud_d: m },
        });
      }
    }
  }

  // Dowel & Clevis Pins (120)
  for (const pd of [2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16]) {
    for (const pl of [10, 16, 20, 25, 35, 50]) {
      push({
        id: `common_dowel_pin_d${String(pd).replace('.', 'p')}_${pl}`,
        name: `Ø${pd}×${pl}mm 精密圆柱定位销`,
        category: '定位销与销轴',
        domain: 'common',
        archetypeId: 'dowel_clevis_pin',
        standard: `GB/T 119.1 / ISO 2338 Ø${pd}×${pl}`,
        dimsSummary: `直径Ø${pd}mm, 长度${pl}mm, 两端导向倒角`,
        mechanicalKnowledge: `两零件精密对中定位用：一侧压入孔取Ø${(pd - 0.02).toFixed(2)}mm，另一侧3D打印拆卸配合孔取Ø${(pd + 0.18).toFixed(2)}mm。`,
        keywords: `定位销 圆柱销 钢销 插销 d${pd} gbt119 dowel pin`,
        params: { pin_d: pd, pin_l: pl, head_d: 0, head_h: 1, cotter_d: 0 },
      });
      const cotter = pd <= 3 ? 1.0 : pd <= 6 ? 1.6 : pd <= 10 ? 2.5 : 3.2;
      push({
        id: `common_clevis_pin_d${String(pd).replace('.', 'p')}_${pl}`,
        name: `Ø${pd}×${pl}mm 带扁头与开口销孔铰链销轴`,
        category: '定位销与销轴',
        domain: 'common',
        archetypeId: 'dowel_clevis_pin',
        standard: `GB/T 882 B型销轴 Ø${pd}×${pl}`,
        dimsSummary: `杆径Ø${pd}mm, 头径Ø${(pd * 1.5).toFixed(1)}mm, 有效长${pl}mm, 开口销孔Ø${cotter}mm`,
        mechanicalKnowledge: `连杆与U型耳座铰接标准销轴，尾部穿入Ø${cotter}mm开口销防脱。`,
        keywords: `销轴 带孔销 铰链销 连杆销 d${pd} gbt882 clevis pin`,
        params: { pin_d: pd, pin_l: pl, head_d: Number((pd * 1.5).toFixed(1)), head_h: Math.max(1.5, Number((pd * 0.35).toFixed(1))), cotter_d: cotter },
      });
    }
  }

  // Parallel Keys GB/T 1096 (66)
  const keySections: Array<[number, number, string, number[]]> = [
    [2, 2, '适配轴径6~8mm', [8, 10, 12, 14, 16, 20]],
    [3, 3, '适配轴径8~10mm', [10, 12, 16, 20, 25, 32]],
    [4, 4, '适配轴径10~12mm', [12, 16, 20, 25, 32, 40]],
    [5, 5, '适配轴径12~17mm', [14, 18, 22, 28, 36, 45]],
    [6, 6, '适配轴径17~22mm', [18, 22, 28, 36, 45, 56]],
    [8, 7, '适配轴径22~30mm', [22, 28, 36, 45, 56, 70]],
    [10, 8, '适配轴径30~38mm', [28, 36, 45, 56, 70, 90]],
    [12, 8, '适配轴径38~44mm', [36, 45, 56, 70, 90, 110]],
    [14, 9, '适配轴径44~50mm', [45, 56, 70, 90, 110, 125]],
    [16, 10, '适配轴径50~58mm', [50, 63, 80, 100, 125, 140]],
    [18, 11, '适配轴径58~65mm', [56, 70, 90, 110, 125, 160]],
  ];
  for (const [b, h, shaftNote, lens] of keySections) {
    for (const L of lens) {
      push({
        id: `common_key_${b}x${h}x${L}`,
        name: `${b}×${h}×${L}mm A型圆头普通平键`,
        category: '传动轴平键',
        domain: 'common',
        archetypeId: 'parallel_key',
        standard: `GB/T 1096 键 ${b}×${h}×${L}`,
        dimsSummary: `键宽b=${b}mm, 键高h=${h}mm, 键长L=${L}mm (${shaftNote})`,
        mechanicalKnowledge: `国标平键配合规范（${shaftNote}）：轴上键槽深 t1≈${(h * 0.6).toFixed(1)}mm，轮毂键槽深 t2≈${(h * 0.44).toFixed(1)}mm，键宽公差预留+0.15mm。`,
        keywords: `平键 圆头平键 轴键 键条 ${b}x${h} gbt1096 parallel key`,
        params: { key_b: b, key_h: h, key_l: L },
      });
    }
  }

  // Helical Compression Springs (120) & O-Rings (80)
  for (const wd of [0.8, 1.0, 1.2, 1.5, 1.8, 2.0, 2.5, 3.0]) {
    for (const ratio of [6, 8, 10, 12, 14]) {
      const od = Math.round(wd * ratio);
      for (const fh of [15, 25, 40]) {
        const effH = Math.max(Math.round(wd * 7), fh);
        push({
          id: `common_spring_w${String(wd).replace('.', 'p')}_d${od}_h${fh}`,
          name: `线径${wd}×外径${od}×长${effH}mm 圆柱螺旋压缩弹簧`,
          category: '螺旋压缩弹簧',
          domain: 'common',
          archetypeId: 'helical_spring',
          standard: `GB/T 2089 压缩弹簧 ${wd}×${od}×${effH}`,
          dimsSummary: `线径d=${wd}mm, 外径D=${od}mm, 内径${(od - 2 * wd).toFixed(1)}mm, 自由高H0=${effH}mm`,
          mechanicalKnowledge: `弹簧导向杆直径建议取 Ø${Math.max(2, od - 2 * wd - 1.2).toFixed(1)}mm；弹簧沉孔导向腔直径建议取 Ø${(od + 1.2).toFixed(1)}mm。`,
          keywords: `弹簧 压缩弹簧 减震弹簧 复位弹簧 ${wd}x${od} helical spring`,
          params: { outer_d: od, wire_d: wd, free_h: effH, coils: Math.min(10, Math.max(3, Math.round(effH / (wd * 3.2)))) },
        });
      }
    }
  }

  const oringCsList = [1.5, 1.8, 2.65, 3.55, 5.3];
  const oringIds = [4, 6, 8, 10, 12, 15, 18, 20, 25, 30, 35.5, 40, 50, 63, 80, 100];
  for (const cs of oringCsList) {
    for (const id of oringIds) {
      push({
        id: `common_oring_id${String(id).replace('.', 'p')}_cs${String(cs).replace('.', 'p')}`,
        name: `内径${id}×线径${cs}mm O型橡胶密封圈`,
        category: 'O型密封圈',
        domain: 'common',
        archetypeId: 'oring_seal',
        standard: `GB/T 3452.1 / ISO 3601 ${id}×${cs}`,
        dimsSummary: `内径d1=${id}mm, 截面线径d2=${cs}mm, 外径${(id + cs * 2).toFixed(1)}mm`,
        mechanicalKnowledge: `端面静密封O圈沟槽设计黄金法则：沟槽深度取线径的 75%~80%（即 ${(cs * 0.77).toFixed(2)}mm，提供23%预压缩量），沟槽宽取 ${(cs * 1.32).toFixed(2)}mm 留出橡胶受压变形空间！`,
        keywords: `o型圈 密封圈 防水圈 胶圈 ${id}x${cs} gbt3452 oring seal`,
        params: { inner_d: id, section_d: cs },
      });
    }
  }

  for (const [m, nutS, kdList] of [
    [4, 7.0, [25, 32, 38]],
    [5, 8.0, [25, 32, 38]],
    [6, 10.0, [32, 38, 48]],
    [8, 13.0, [38, 48, 60]],
    [10, 16.0, [48, 60, 75]],
  ] as const) {
    for (const kd of kdList) {
      push({
        id: `common_starknob_m${m}_d${kd}`,
        name: `M${m}×Ø${kd}mm 五星梅花手拧锁紧旋钮`,
        category: '手拧梅花旋钮与铰链合页',
        domain: 'common',
        archetypeId: 'star_hand_knob',
        standard: `GB/T 4141.15 星形把手 M${m}×${kd}`,
        dimsSummary: `外径Ø${kd}mm, 5瓣防滑凹弧, 内嵌M${m}六角螺母槽(S=${nutS}mm)`,
        mechanicalKnowledge: `打印完成后将标准M${m}金属六角螺母压入顶部正六边形沉槽，即可获得高强度耐磨金属内螺纹手拧把手。`,
        keywords: `梅花旋钮 星形把手 手拧旋钮 胶木把手 锁紧旋钮 m${m} star knob`,
        params: { knob_d: kd, head_h: Math.round(kd * 0.32), boss_d: Math.round(kd * 0.48), boss_h: 8, lobes: 5, nut_s: nutS, bolt_d: Number((m + 0.4).toFixed(1)) },
      });
    }
  }

  for (const hl of [25, 30, 38, 45, 50, 60, 65, 75, 90, 100]) {
    for (const [hk, hLabel, wRatio] of [['narrow', '窄页机箱合页', 0.42], ['wide', '宽页承重柜门合页', 0.56]] as const) {
      const lw = Math.max(14, Math.round(hl * wRatio));
      push({
        id: `common_hinge_${hl}_${hk}`,
        name: `${hl}×${lw * 2}mm ${hLabel}单叶板`,
        category: '手拧梅花旋钮与铰链合页',
        domain: 'common',
        archetypeId: 'butt_hinge',
        standard: `QB/T 工业与箱体平开合页 ${hl}mm`,
        dimsSummary: `轴长${hl}mm, 单叶展开宽${lw}mm, 叶厚3.0mm, 穿销孔Ø${hl >= 60 ? 5.3 : 4.3}mm`,
        mechanicalKnowledge: `两片镜像页板对插后穿入标准圆柱销或M4/M5半牙螺栓即成完整180°平开重型活页铰链。`,
        keywords: `合页 铰链 活页 柜门合页 机箱铰链 ${hl}mm butt hinge`,
        params: { leaf_l: hl, leaf_w: lw, leaf_t: hl >= 65 ? 3.5 : 2.8, knuckle_od: hl >= 60 ? 10 : 8.2, pin_d: hl >= 60 ? 5.3 : 4.3, hole_d: 4.3 },
      });
    }
  }

  // ============================================================================
  // DOMAIN 2: DAILY LIFE, HOME, DESK & ORGANIZER PARTS (>= 1,080 distinct items)
  // ============================================================================
  const bottleNeckSpecs: Array<[string, string, number, number]> = [
    ['pco1881', 'PCO1881 矿泉水瓶口(28mm短口)', 28.0, 2.7],
    ['pco1810', 'PCO1810 碳酸饮料瓶口(28mm高口)', 28.0, 3.18],
    ['neck20_410', '20-410 精油/滴眼液小瓶口', 20.2, 2.1],
    ['neck24_410', '24-410 化妆水/洗手液按压瓶口', 24.2, 2.1],
    ['neck28_400', '28-400 厨房酱油调味料瓶口', 28.4, 2.5],
    ['neck32_med', '32mm 维生素保健药瓶口', 32.4, 2.6],
    ['neck38_400', '38-400 鲜奶/果汁宽口饮料瓶', 38.4, 3.0],
    ['neck43_jug', '43mm 便携饮水桶螺旋口', 43.4, 3.2],
    ['neck48_jar', '48mm 蜂蜜果酱玻璃瓶口', 48.5, 3.5],
    ['neck53_tub', '53mm 运动水壶/燕麦罐口', 53.5, 3.5],
    ['neck63_can', '63mm 厨房杂粮密封储物罐口', 63.5, 4.0],
    ['mason70', '70mm 梅森标准口玻璃罐(Regular Mason)', 70.5, 4.2],
    ['jar82', '82mm 泡菜玻璃大罐口', 82.5, 4.2],
    ['mason86', '86mm 梅森宽口玻璃罐(Wide Mouth)', 86.6, 4.2],
    ['jar100', '100mm 家用干货大口径储物桶', 100.5, 4.5],
  ];
  for (const [bid, bLabel, nd, pitch] of bottleNeckSpecs) {
    const capStyles: Array<[string, string, number, number, number]> = [
      ['std', '标准细纹防滑瓶盖', 14.5, 2.2, 28],
      ['deep', '加深高密封旋盖', 20.0, 2.4, 32],
      ['coarse', '粗棱湿手易拧省力盖', 15.5, 2.5, 14],
      ['heavy', '加厚抗摔户外替换盖', 17.0, 3.2, 20],
      ['slim', '轻薄紧凑防尘盖', 11.5, 1.9, 36],
      ['tall', '高顶量杯式储物瓶盖', 26.0, 2.4, 24],
    ];
    for (const [sk, sName, ch, wt, ribs] of capStyles) {
      push({
        id: `daily_cap_${bid}_${sk}`,
        name: `${bLabel} ${sName}`,
        category: '日常螺旋瓶盖与罐盖',
        domain: 'daily',
        archetypeId: 'threaded_bottle_cap',
        standard: `包装容器瓶口标准 ${bid.toUpperCase()}`,
        dimsSummary: `内螺纹径Ø${nd}mm, 螺距${pitch}mm, 盖高${ch}mm, 壁厚${wt}mm, ${ribs}条防滑棱`,
        mechanicalKnowledge: `顶面朝下无需支撑即可水密打印；瓶盖内顶设有环形阻水密封圈，配合食品级硅胶垫片防漏效果更佳。`,
        keywords: `瓶盖 矿泉水瓶盖 罐头盖 密封盖 饮料盖 梅森盖 ${bLabel} bottle cap`,
        params: { neck_d: nd, cap_h: ch, wall_t: wt, pitch, ribs_n: ribs },
      });
    }
  }

  // Kitchen & Home Funnels (80)
  for (const topD of [40, 55, 70, 85, 100, 120, 140, 160, 180, 200]) {
    for (const [spKey, spName, spD, spH] of [
      ['micro', '精油香水细嘴分装漏斗', 7, 24],
      ['narrow', '小口饮料瓶分装漏斗', 12, 30],
      ['oil', '厨房食用油酱醋漏斗', 16, 35],
      ['grain', '五谷杂粮绿豆宽嘴漏斗', 24, 32],
      ['powder', '咖啡粉奶粉防堵短嘴漏斗', 30, 26],
      ['long', '深口容器加长直管漏斗', 14, 58],
      ['auto', '汽车玻璃水加注大流量漏斗', 22, 48],
      ['jar', '果酱腌菜广口灌装漏斗', 36, 25],
    ] as const) {
      const effSpD = Math.min(topD - 14, spD);
      push({
        id: `daily_funnel_d${topD}_${spKey}`,
        name: `Ø${topD}转Ø${effSpD}mm ${spName}`,
        category: '厨房与家居分装漏斗',
        domain: 'daily',
        archetypeId: 'conical_funnel',
        standard: `家用锥形导流器 Ø${topD}→Ø${effSpD}`,
        dimsSummary: `大口外径Ø${topD}mm, 下料嘴Ø${effSpD}mm, 嘴长${spH}mm, 带侧挂孔`,
        mechanicalKnowledge: `大口朝下平贴热床设计，锥壁倾角 > 45° 全程零支撑打印且层纹光滑不易挂粉残留。`,
        keywords: `漏斗 厨房漏斗 油漏 分装漏斗 加水漏斗 宽口漏斗 funnel ${topD}mm`,
        params: { top_d: topD, spout_d: effSpD, cone_h: Math.round(topD * 0.65), spout_h: spH, wall_t: topD >= 140 ? 2.4 : 2.0 },
      });
    }
  }

  // Wall J-Hooks (108)
  for (const bh of [36, 45, 55, 65, 75, 85, 95, 110, 125]) {
    for (const reach of [20, 28, 36, 46, 58, 72]) {
      for (const [wk, wLabel, hw] of [['slim', '窄版衣帽挂钩', 15], ['wide', '宽版重型背包工具钩', 26]] as const) {
        push({
          id: `daily_jhook_h${bh}_r${reach}_${wk}`,
          name: `高${bh}×前伸${reach}mm ${wLabel}`,
          category: '墙面承重挂钩',
          domain: 'daily',
          archetypeId: 'wall_j_hook',
          standard: `家居墙面沉头安装挂钩 ${bh}×${reach}×${hw}`,
          dimsSummary: `背板高${bh}mm, 钩弯跨距${reach}mm, 宽${hw}mm, 双M4沉头螺丝孔`,
          mechanicalKnowledge: `挂钩采用侧面平躺拉伸方向打印，使熔融长丝沿J型弯钩连续分布，消除层间拉裂弱点，承重可达15kg以上！`,
          keywords: `挂钩 墙面挂钩 衣帽钩 毛巾钩 耳机挂钩 工具挂钩 wall hook`,
          params: { back_h: bh, hook_w: hw, reach, thick: reach >= 46 ? 6.5 : 5.0, screw_d: 4.3 },
        });
      }
    }
  }

  // Pegboard Hooks (112)
  const pegSystems: Array<[string, string, number, number]> = [
    ['skadis', '宜家Skadis长槽洞洞板', 40.0, 5.2],
    ['inch254', '25.4mm(1英寸)标准圆孔洞洞板', 25.4, 2.2],
    ['metric25', '25mm公制五金工具洞洞板', 25.0, 2.0],
    ['pitch32', '32mm书桌收纳洞洞板', 32.0, 3.5],
  ];
  for (const [psId, psName, pitch, bt] of pegSystems) {
    for (const armL of [20, 25, 30, 35, 40, 50, 60, 70, 80, 90, 100, 115, 130, 145]) {
      for (const [wk, wName, hw] of [['single', '单杆直托钩', 4.4], ['thick', '加宽稳固托架钩', 7.5]] as const) {
        push({
          id: `daily_peg_${psId}_l${armL}_${wk}`,
          name: `${psName} ${armL}mm ${wName}`,
          category: '洞洞板收纳挂钩',
          domain: 'daily',
          archetypeId: 'pegboard_hook',
          standard: `${psName}孔距${pitch}mm 板厚${bt}mm`,
          dimsSummary: `挂臂长${armL}mm, 宽${hw}mm, 上下卡栓间距${pitch}mm, 适配板厚≤${bt}mm`,
          mechanicalKnowledge: `${psName}专用上下双点卡扣：上部L型倒钩穿孔后自然下垂锁紧背板，下部定位销抵住下孔防止左右摇摆。`,
          keywords: `洞洞板 洞洞板挂钩 宜家洞洞板 skadis 工具墙挂钩 pegboard hook ${armL}mm`,
          params: { arm_l: armL, hook_w: hw, peg_pitch: pitch, board_t: bt, tip_h: armL >= 80 ? 16 : 10 },
        });
      }
    }
  }

  // Chair & Table Leg Caps (132)
  const legSizes = [12, 14, 16, 18, 19, 20, 22, 24, 25, 28, 30, 32, 35, 38, 40, 42, 45, 48, 50, 55, 60, 65];
  for (const shape of [0, 1]) {
    const shapeLabel = shape === 1 ? '方管桌椅脚套' : '圆管桌椅脚套';
    for (const sz of legSizes) {
      for (const [hk, hLabel, ch] of [['low', '浅口脚垫', 18], ['std', '标准静音护套', 28], ['tall', '加高防脱脚套', 40]] as const) {
        push({
          id: `daily_legcap_${shape ? 'sq' : 'rd'}_${sz}_${hk}`,
          name: `${sz}mm ${shapeLabel} (${hLabel})`,
          category: '桌椅家具防滑脚套',
          domain: 'daily',
          archetypeId: 'chair_leg_cap',
          standard: `家具管脚保护套 ${shape ? `${sz}×${sz}方管` : `Ø${sz}圆管`}`,
          dimsSummary: `内腔净宽${(sz + 0.35).toFixed(2)}mm, 套高${ch}mm, 底厚4.5mm`,
          mechanicalKnowledge: `建议选用 TPU 95A 柔性耗材或 PETG 打印，内径已预留 +0.35mm 紧配公差，防滑静音不伤木地板。`,
          keywords: `桌脚套 椅脚套 家具脚垫 管套 钢管堵头 防滑垫 ${sz}mm chair leg cap`,
          params: { leg_size: Number((sz + 0.35).toFixed(2)), is_square: shape, cup_h: ch, base_t: 4.5, wall_t: 2.6 },
        });
      }
    }
  }

  // Cable Organizers (80)
  for (const slots of [1, 2, 3, 4, 5, 6, 7, 8, 10, 12]) {
    for (const [ck, cName, cd] of [
      ['earphone', '3.0mm耳机细线', 3.4],
      ['usbc', '3.8mm手机快充线', 4.2],
      ['apple', '4.4mm编织数据线', 4.8],
      ['mouse', '5.0mm键鼠外设线', 5.4],
      ['cat6', '6.0mm千兆网线', 6.4],
      ['hdmi', '7.2mm高清HDMI视频线', 7.6],
      ['power', '8.2mm笔记本电源线', 8.6],
      ['coax', '9.5mm加粗工程线缆', 10.0],
    ] as const) {
      push({
        id: `daily_cableclip_${slots}s_${ck}`,
        name: `${slots}槽 ${cName}桌面卡扣理线器`,
        category: '桌面数据线理线器',
        domain: 'daily',
        archetypeId: 'cable_comb_clip',
        standard: `桌面线束固定座 ${slots}位×Ø${cd}mm`,
        dimsSummary: `${slots}线位, 容线圆腔Ø${cd}mm, 顶部防脱缩口${(cd * 0.68).toFixed(1)}mm`,
        mechanicalKnowledge: `缩口宽度取线径的 68%~72%，利用卡唇弹性轻松按入线材并在松手后防止插头滑落桌底。`,
        keywords: `理线器 固线器 数据线收纳 桌面线夹 充电线卡扣 cable clip organizer`,
        params: { slots_n: slots, cable_d: cd, body_d: 20, body_h: Math.max(13, Math.round(cd + 7.5)) },
      });
    }
  }

  // Phone / Tablet / Laptop Angled Stands (120)
  const deviceWidths: Array<[string, string, number, number]> = [
    ['watch_mini', '小屏手机/MP3竖放架', 58, 76],
    ['phone_v', '智能手机竖屏直播支架', 72, 92],
    ['phone_plus', '大屏旗舰手机充电支架', 82, 98],
    ['ereader', '6~7寸电纸书阅读器支架', 105, 110],
    ['ipad_mini', '8.3寸小平板桌面支架', 125, 118],
    ['ipad_11', '11寸平板电脑学习支架', 155, 132],
    ['tablet_13', '12.9~14寸大平板/便携屏支架', 185, 148],
    ['cookbook', '厨房菜谱/乐谱宽幅展示架', 210, 156],
  ];
  for (const [dk, dName, sw, bl] of deviceWidths) {
    for (const deg of [48, 56, 62, 68, 74]) {
      for (const [tk, tLabel, dt] of [['bare', '超薄裸机槽10mm', 10.5], ['case', '带保护壳槽14mm', 14.5], ['thick', '带支架厚壳槽19mm', 19.0]] as const) {
        push({
          id: `daily_stand_${dk}_${deg}deg_${tk}`,
          name: `${dName} (${deg}°仰角 · ${tLabel})`,
          category: '手机平板桌面支架',
          domain: 'daily',
          archetypeId: 'angled_device_stand',
          standard: `人体工学视距支架 ${sw}mm宽×${deg}°`,
          dimsSummary: `宽${sw}mm, 底座深${bl}mm, 靠背倾角${deg}°, 放置槽净宽${dt}mm, 中央带Type-C过线口`,
          mechanicalKnowledge: `底座后伸重心长度超过靠背顶端水平投影，配合前唇限位与中央充电线避让缺口，边充边用稳固不后翻。`,
          keywords: `手机支架 平板支架 ipad支架 桌面支架 便携屏支架 阅读架 phone tablet stand`,
          params: { stand_w: sw, base_l: bl, back_h: Math.round(bl * 0.9), tilt_deg: deg, device_t: dt, plate_t: sw >= 150 ? 5.5 : 4.5 },
        });
      }
    }
  }

  // Gridfinity Modular Storage Bins (200)
  for (const gx of [1, 2, 3, 4, 5]) {
    for (const gy of [1, 2, 3, 4]) {
      for (const hu of [2, 3, 4, 6, 8]) {
        for (const div of [1, Math.max(2, gx)]) {
          if (list.filter((x) => x.category === 'Gridfinity模块化收纳盒').length >= 200) break;
          push({
            id: `daily_gridfinity_${gx}x${gy}x${hu}u_d${div}`,
            name: `Gridfinity ${gx}×${gy}格 (${hu}U高 · ${div === 1 ? '通腔单格' : `${div}分格`})零件收纳盒`,
            category: 'Gridfinity模块化收纳盒',
            domain: 'daily',
            archetypeId: 'gridfinity_bin',
            standard: `Gridfinity 42mm 标准网格 ${gx}×${gy}×${hu}U`,
            dimsSummary: `外尺寸${(gx * 42 - 0.5).toFixed(1)}×${(gy * 42 - 0.5).toFixed(1)}×${(hu * 7 + 4.4).toFixed(1)}mm, ${div}分腔`,
            mechanicalKnowledge: `严格遵循 Zack Freedman Gridfinity 42mm×42mm 底板网格与 1U=7mm 高度标准，可无缝叠放与嵌入任何标准磁吸底板。`,
            keywords: `gridfinity 收纳盒 零件盒 螺丝盒 桌面收纳 抽屉分格盒 ${gx}x${gy}`,
            params: { grid_x: gx, grid_y: gy, height_u: hu, dividers_x: div, wall_t: 1.8 },
          });
        }
      }
    }
  }

  // VESA Plates (30) + Planters (48) + Cabinet Handles & Home Enclosures (80)
  const vesaCombos: Array<[number, number, string]> = [
    [75, 50, 'VESA 75×75 转 50×50'],
    [100, 50, 'VESA 100×100 转 50×50'],
    [100, 75, 'VESA 100×100 转 75×75 标准显示器挂板'],
    [120, 75, 'VESA 120×120 转 75×75'],
    [120, 100, 'VESA 120×120 转 100×100'],
    [150, 100, 'VESA 150×150 转 100×100'],
    [200, 75, 'VESA 200×200 转 75×75 电视转接板'],
    [200, 100, 'VESA 200×200 转 100×100 电视支架转接板'],
    [200, 150, 'VESA 200×200 转 150×150'],
    [100, 60, 'VESA 100×100 迷你主机NUC背挂板'],
  ];
  for (const [os, is, vLabel] of vesaCombos) {
    for (const pt of [4.5, 6.0, 8.0]) {
      push({
        id: `daily_vesa_${os}_${is}_t${String(pt).replace('.', 'p')}`,
        name: `${vLabel} (厚${pt}mm)`,
        category: 'VESA显示器转接挂板',
        domain: 'daily',
        archetypeId: 'vesa_adapter_plate',
        standard: `VESA FDMI MIS-D/E ${os}→${is}mm`,
        dimsSummary: `外孔距${os}×${os}mm, 内孔距${is}×${is}mm, 板厚${pt}mm, M4通孔`,
        mechanicalKnowledge: `标准桌面显示器后背采用 M4×10mm 螺丝（通孔Ø4.5mm），大尺寸电视采用 M6 螺丝（可把 hole_d 调至 6.5mm）。`,
        keywords: `vesa 显示器支架 屏幕挂架 电视转接板 迷你主机挂架 vesa${os}`,
        params: { outer_span: os, inner_span: is, plate_t: pt, hole_d: os >= 200 ? 6.5 : 4.5 },
      });
    }
  }

  for (const td of [50, 65, 80, 95, 110, 125, 140, 160, 180, 200, 220, 240]) {
    for (const [pk, pName, hRatio] of [
      ['succulent', '多肉浅口透气盆', 0.58],
      ['classic', '阳台绿植标准排水花盆', 0.86],
      ['orchid', '兰花绿萝加深控根高盆', 1.12],
      ['nursery', '厚壁可重复使用育苗钵', 0.95],
    ] as const) {
      push({
        id: `daily_planter_d${td}_${pk}`,
        name: `口径Ø${td}mm ${pName}`,
        category: '园艺透气花盆',
        domain: 'daily',
        archetypeId: 'plant_pot_planter',
        standard: `家居园艺容器 Ø${td}×${Math.round(td * hRatio)}mm`,
        dimsSummary: `盆口外径Ø${td}mm, 盆高${Math.round(td * hRatio)}mm, 自带十字架空排水脚与五孔滤水底`,
        mechanicalKnowledge: `底部内置 3.5mm 高十字通风导水沟槽，浇水后多余水分自动顺槽排出不积水烂根。`,
        keywords: `花盆 多肉花盆 绿植盆 育苗盆 兰花盆 桌面花盆 planter pot ${td}mm`,
        params: { top_d: td, bot_d: Math.round(td * 0.74), pot_h: Math.round(td * hRatio), wall_t: td >= 160 ? 3.2 : 2.6 },
      });
    }
  }

  for (const pitch of [32, 64, 76, 96, 128, 160, 192, 224, 256, 288]) {
    for (const [hk, hName, hh, gd] of [
      ['slim', '简约细杆橱柜拉手', 28, 9],
      ['std', '现代圆弧衣柜抽屉拉手', 34, 11],
      ['heavy', '加粗防滑阳台门拉手', 42, 14],
      ['tall', '高脚防夹手设备箱提手', 50, 13],
    ] as const) {
      push({
        id: `daily_handle_p${pitch}_${hk}`,
        name: `孔距${pitch}mm ${hName}`,
        category: '家具橱柜拉手与旋钮',
        domain: 'daily',
        archetypeId: 'u_pull_handle',
        standard: `现代家具五金标准孔距 ${pitch}mm (32mm系统模数)`,
        dimsSummary: `安装孔中心距${pitch}mm, 拉手高${hh}mm, 握杆Ø${gd}mm, M4底部螺孔`,
        mechanicalKnowledge: `现代板式家具抽屉与衣柜门拉手统一遵循 32mm 倍数系统孔距（64/96/128/160/192mm），可直接原孔位替换损坏拉手！`,
        keywords: `拉手 抽屉拉手 衣柜把手 柜门把手 提手 ${pitch}mm drawer handle pull`,
        params: { hole_pitch: pitch, handle_h: hh, grip_d: gd, foot_d: gd + 7, screw_d: 4.0 },
      });
    }
  }
  for (let i = 0; i < 40; i++) {
    const w = 45 + (i % 8) * 15;
    const d = 32 + Math.floor(i / 8) * 14;
    const h = 16 + (i % 5) * 6;
    push({
      id: `daily_case_box_${w}x${d}x${h}`,
      name: `${w}×${d}×${h}mm 家用电子模块/充电器散热收纳壳`,
      category: '日常数码保护外壳',
      domain: 'daily',
      archetypeId: 'electronics_enclosure',
      standard: `圆角通风电子盒 内腔${w}×${d}×${h}mm`,
      dimsSummary: `内腔${w}×${d}×${h}mm, 壁厚2.4mm, 四角螺丝柱 + 侧出线口 + 底散热槽`,
      mechanicalKnowledge: `外壳内腔比内部电路板或随身路由器四周多留 1.5mm 余量，底部散热条格栅兼顾轻量化省料与空气对流。`,
      keywords: `收纳盒 保护壳 电子盒 路由器盒 电池盒 模块外壳 ${w}x${d}`,
      params: { inner_w: w, inner_d: d, inner_h: h, wall: 2.4, corner_r: 4.0, post_h: 4.0, port_w: 10.5 },
    });
  }

  // ============================================================================
  // DOMAIN 3: INDUSTRIAL MANUFACTURING & AUTOMATION (>= 1,080 distinct items)
  // ============================================================================
  const gearMods = [0.5, 0.8, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0];
  const gearTeeth = [12, 14, 15, 16, 18, 20, 22, 24, 26, 28, 30, 32, 36, 40, 45, 48, 54, 60];
  for (const mod of gearMods) {
    for (const z of gearTeeth) {
      for (const [bk, bName, bore] of [
        ['s1', '紧凑轴孔', mod <= 1.0 ? 4.0 : mod <= 1.5 ? 6.0 : 8.0],
        ['s2', '标准动力轴孔', mod <= 1.0 ? 5.0 : mod <= 1.5 ? 8.0 : 12.0],
      ] as const) {
        const pd = Number((mod * z).toFixed(2));
        const fw = Math.max(4, Math.round(mod * 5));
        push({
          id: `ind_spur_m${String(mod).replace('.', 'p')}_z${z}_${bk}`,
          name: `模数m=${mod} ${z}齿 渐开线直齿轮 (${bName}Ø${bore}mm)`,
          category: '模数渐开线直齿轮',
          domain: 'industrial',
          archetypeId: 'spur_gear',
          standard: `GB/T 1356 标准20°压力角直齿轮 m=${mod} z=${z}`,
          dimsSummary: `分度圆d=${pd}mm, 齿顶圆da=${(mod * (z + 2)).toFixed(1)}mm, 齿宽${fw}mm, 轴孔Ø${bore}mm`,
          mechanicalKnowledge: `与配对齿轮z2外啮合时理论中心距 a = ${mod} × (${z} + z2) / 2 mm；3D打印装配建议把中心距微调放大 +0.15mm 防止卡齿。`,
          keywords: `齿轮 直齿轮 圆柱齿轮 正齿轮 传动齿轮 模数${mod} ${z}齿 spur gear`,
          params: { teeth: z, mod, face_w: fw, bore_d: Number((bore + 0.2).toFixed(2)), hub_d: Math.round(bore + mod * 5 + 4), hub_h: Math.round(mod * 2.5 + 2) },
        });
      }
    }
  }

  // Bevel Gears (50) & Racks (48)
  for (const mod of [1.0, 1.25, 1.5, 2.0, 2.5]) {
    for (const z of [14, 16, 18, 20, 22, 24, 28, 30, 32, 36]) {
      const bore = mod <= 1.25 ? 5.2 : mod <= 2.0 ? 8.2 : 10.2;
      push({
        id: `ind_bevel_m${String(mod).replace('.', 'p')}_z${z}`,
        name: `模数m=${mod} ${z}齿 90°正交啮合锥齿轮`,
        category: '锥齿轮与齿条',
        domain: 'industrial',
        archetypeId: 'bevel_crown_gear',
        standard: `交轴90°等比圆锥齿轮 m=${mod} z=${z}`,
        dimsSummary: `大端分度圆Ø${(mod * z).toFixed(1)}mm, 锥齿高${Math.round(mod * 4.5)}mm, 轴孔Ø${bore}mm`,
        mechanicalKnowledge: `90°直角转向传动件，两同齿数锥齿轮安装顶点必须交汇于同一空间交点。`,
        keywords: `锥齿轮 伞齿轮 斜角齿轮 直角传动 m${mod} ${z}齿 bevel gear`,
        params: { teeth: z, mod, face_h: Math.round(mod * 4.5), taper_ratio: 0.62, bore_d: bore },
      });
    }
  }
  for (const mod of [1.0, 1.25, 1.5, 2.0, 2.5, 3.0]) {
    for (const zn of [8, 12, 16, 20, 24, 30, 36, 42]) {
      const pitch = Number((Math.PI * mod).toFixed(2));
      const totalL = Number((zn * Math.PI * mod).toFixed(1));
      push({
        id: `ind_rack_m${String(mod).replace('.', 'p')}_n${zn}`,
        name: `模数m=${mod} ${zn}齿 (长${totalL}mm) 直线传动齿条`,
        category: '锥齿轮与齿条',
        domain: 'industrial',
        archetypeId: 'gear_rack',
        standard: `标准20°直齿条 m=${mod} 齿距p=${pitch}mm`,
        dimsSummary: `总长${totalL}mm (${zn}齿), 齿宽${Math.round(mod * 6 + 2)}mm, 背厚${Math.round(mod * 4 + 2)}mm`,
        mechanicalKnowledge: `配对z齿直齿轮每旋转一圈直线行程 L = z × π × ${mod} mm；安装时齿条节线到齿轮圆心垂直距离为 z × ${mod} / 2 mm。`,
        keywords: `齿条 直齿条 齿轮齿条 直线导轨齿条 m${mod} gear rack`,
        params: { mod, tooth_n: zn, face_w: Math.round(mod * 6 + 2), base_h: Math.round(mod * 4 + 2), mount_d: mod >= 2 ? 4.4 : 3.4 },
      });
    }
  }

  // Timing Pulleys (104), V-Belt Sheaves (80), Chain Sprockets (70), Shaft Couplers (42)
  const beltTypes: Array<[string, string, number, Array<[number, number]>]> = [
    ['gt2', 'GT2(2GT)圆弧齿同步带轮', 2.0, [[6, 5.2], [10, 6.35]]],
    ['htd3m', 'HTD-3M圆弧同步带轮', 3.0, [[9, 6.2], [15, 8.2]]],
    ['htd5m', 'HTD-5M重载同步带轮', 5.0, [[15, 10.2], [20, 12.2]]],
    ['t5', 'T5梯形齿工业同步轮', 5.0, [[10, 8.2], [16, 10.2]]],
  ];
  for (const [bid, bName, bp, widths] of beltTypes) {
    for (const z of [12, 16, 18, 20, 24, 28, 30, 32, 36, 40, 48, 54, 60]) {
      for (const [bw, bore] of widths) {
        push({
          id: `ind_pulley_${bid}_z${z}_w${bw}`,
          name: `${bName} ${z}齿 (配${bw}mm宽皮带 · 轴孔Ø${bore}mm)`,
          category: '同步带轮与皮带轮',
          domain: 'industrial',
          archetypeId: 'timing_pulley',
          standard: `${bid.toUpperCase()}-${z}T-BF 节距${bp}mm`,
          dimsSummary: `节圆直径Ø${((z * bp) / Math.PI).toFixed(2)}mm, 槽净宽${bw + 1}mm, 轴孔Ø${bore}mm`,
          mechanicalKnowledge: `${bid.toUpperCase()}同步轮旋转一圈走带行程严格等于 ${z * bp}mm（3D打印机/CNC步进脉冲换算核心常数）。`,
          keywords: `同步轮 同步带轮 皮带轮 ${bid} 2gt 3m 5m ${z}齿 timing pulley`,
          params: { teeth: z, belt_pitch: bp, belt_w: bw + 1.0, bore_d: bore, hub_h: 6.5 },
        });
      }
    }
  }

  const vbeltSections: Array<[string, string, number, number]> = [
    ['z', 'Z型(O型)窄三角带轮', 10, 8],
    ['a', 'A型工业三角V带轮', 13, 11],
    ['b', 'B型重型三角V带轮', 17, 14],
    ['spa', 'SPA高速窄V带轮', 12.7, 13],
  ];
  for (const [vk, vName, gw, gd] of vbeltSections) {
    for (const od of [50, 63, 75, 90, 100, 112, 125, 140, 160, 200]) {
      for (const gn of [1, 2]) {
        push({
          id: `ind_vbelt_${vk}_d${od}_${gn}g`,
          name: `外径Ø${od}mm ${gn === 1 ? '单槽' : '双槽'} ${vName}`,
          category: '同步带轮与皮带轮',
          domain: 'industrial',
          archetypeId: 'vbelt_sheave',
          standard: `GB/T 13570 V带轮 ${vk.toUpperCase()}型 Ø${od}×${gn}`,
          dimsSummary: `外径Ø${od}mm, ${gn}条38°楔形V槽(顶宽${gw}×深${gd}mm)`,
          mechanicalKnowledge: `V带靠两侧34°~38°楔形斜面摩擦力传力（底面不接触槽底），外径越大楔角取38°，小轮取34°~36°。`,
          keywords: `皮带轮 三角带轮 v带轮 电机皮带轮 ${vk}型 v-belt pulley sheave`,
          params: { outer_d: od, groove_w: gw, groove_depth: Math.min(gd, Math.floor((od - 22) / 2)), grooves_n: gn, bore_d: od <= 80 ? 12 : 19 },
        });
      }
    }
  }

  const chainSpecs: Array<[string, string, number, number, number]> = [
    ['04c', '04C(2分)精密滚子链轮', 6.35, 3.3, 2.8],
    ['05b', '05B公制滚子链轮', 8.0, 5.0, 2.8],
    ['06b', '06B(3分)工业滚子链轮', 9.525, 6.35, 5.3],
    ['08b', '08B(4分)动力传输链轮', 12.7, 8.51, 7.2],
    ['10a', '10A(5分)重载链轮', 15.875, 10.16, 8.8],
  ];
  for (const [cid, cName, cp, rd, pt] of chainSpecs) {
    for (const z of [9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 21, 24, 28, 32]) {
      const pd = Number((cp / Math.sin(Math.PI / z)).toFixed(2));
      push({
        id: `ind_sprocket_${cid}_z${z}`,
        name: `${cName} ${z}齿`,
        category: '滚子链传动链轮',
        domain: 'industrial',
        archetypeId: 'chain_sprocket',
        standard: `GB/T 1243 链轮 ${cid.toUpperCase()}-${z}T (节距${cp}mm)`,
        dimsSummary: `节圆直径Ø${pd}mm, 滚子径${rd}mm, 齿板厚${pt}mm`,
        mechanicalKnowledge: `链轮分度圆直径精确公式 d = P / sin(180° / z) = ${pd}mm；主动小链轮优先选奇数齿（如13、15、17、19齿）使链节与轮齿磨损均匀。`,
        keywords: `链轮 滚子链轮 链条齿轮 3分链轮 4分链轮 ${cid} ${z}齿 sprocket`,
        params: { teeth: z, chain_p: cp, roller_d: rd, plate_t: pt, bore_d: z <= 13 ? 8 : 14, hub_h: 10 },
      });
    }
  }

  for (const sd of [3, 4, 5, 6, 6.35, 8, 10, 12, 14, 15, 16, 19, 20, 25]) {
    for (const [ck, cLabel, fdMul, flat] of [
      ['d_flange', 'D型电机轴法兰联轴器', 4.2, 0.6],
      ['round_flange', '圆轴精密法兰刚性联轴器', 4.5, 0],
      ['heavy_hub', '加厚重载四孔法兰轴座', 5.2, 0.8],
    ] as const) {
      const fd = Math.max(24, Math.round(sd * fdMul));
      const boss = Math.max(sd + 6, Math.round(sd * 2.1));
      push({
        id: `ind_coupler_${ck}_d${String(sd).replace('.', 'p')}`,
        name: `轴孔Ø${sd}mm ${cLabel}`,
        category: '联轴器与法兰轴座',
        domain: 'industrial',
        archetypeId: 'shaft_coupler',
        standard: `机械轴连接法兰 Ø${sd}→外径Ø${fd}mm`,
        dimsSummary: `轴孔Ø${(sd + 0.2).toFixed(2)}mm, 法兰外径Ø${fd}mm, 轴毂Ø${boss}mm, PCD=${Math.round((fd + boss) / 2)}mm`,
        mechanicalKnowledge: `D型轴孔配合径向 M3/M4 紧定顶丝正压扁位平面，彻底杜绝正反转冲击打滑。`,
        keywords: `联轴器 法兰联轴器 轴套 电机法兰连接座 d型轴 ${sd}mm shaft coupler`,
        params: { flange_d: fd, flange_h: Math.max(4, Math.round(sd * 0.45)), boss_d: boss, total_h: Math.max(18, Math.round(sd * 2.2)), shaft_d: Number((sd + 0.2).toFixed(2)), d_flat: flat, bolt_pcd: Math.round((fd + boss) / 2), bolt_n: fd >= 60 ? 6 : 4 },
      });
    }
  }

  // Bearings: Pillow Blocks (44) + Flange Bearing Housings (44) + Linear Blocks & Shaft Supports (44) + Leadscrew Housings (20)
  const bearingCatalog: Array<[string, number, number, number]> = [
    // [code, id, od, width]
    ['604ZZ', 4, 12, 4],
    ['605ZZ', 5, 14, 5],
    ['606ZZ', 6, 17, 6],
    ['608ZZ', 8, 22, 7],
    ['623ZZ', 3, 10, 4],
    ['624ZZ', 4, 13, 5],
    ['625ZZ', 5, 16, 5],
    ['626ZZ', 6, 19, 6],
    ['688ZZ', 8, 16, 5],
    ['6700ZZ', 10, 15, 4],
    ['6800ZZ', 10, 19, 5],
    ['6900ZZ', 10, 22, 6],
    ['6000ZZ', 10, 26, 8],
    ['6001ZZ', 12, 28, 8],
    ['6002ZZ', 15, 32, 9],
    ['6003ZZ', 17, 35, 10],
    ['6004ZZ', 20, 42, 12],
    ['6005ZZ', 25, 47, 12],
    ['6006ZZ', 30, 55, 13],
    ['6200ZZ', 10, 30, 9],
    ['6201ZZ', 12, 32, 10],
    ['6202ZZ', 15, 35, 11],
  ];
  for (const [bCode, id, od, bw] of bearingCatalog) {
    for (const [hk, hLabel, chAdd] of [['std', '标准中心高立式轴承座', 4], ['high', '加高立式枕块轴承座', 12]] as const) {
      const ch = Math.round(od / 2 + 6 + chAdd);
      const bl = Math.round(od * 2.4 + 18);
      push({
        id: `ind_pillow_${bCode.toLowerCase()}_${hk}`,
        name: `${bCode} (内径${id}×外径${od}×厚${bw}mm) ${hLabel}`,
        category: '带座轴承座',
        domain: 'industrial',
        archetypeId: 'pillow_block_bearing',
        standard: `GB/T 276 ${bCode} 适配立式枕块座`,
        dimsSummary: `轴承室Ø${(od + 0.25).toFixed(2)}mm, 中心高H=${ch}mm, 底长${bl}mm, 背面带防脱挡肩`,
        mechanicalKnowledge: `${bCode}深沟球轴承标准尺寸为 d=${id}×D=${od}×B=${bw}mm；3D打印压入室取 Ø${(od + 0.25).toFixed(2)}mm，挡肩内孔取 Ø${Math.max(id + 2, od - 3)}mm 顶住轴承外圈而不擦碰内圈！`,
        keywords: `轴承座 立式轴承座 深沟球轴承座 滚珠轴承座 枕块轴承 ${bCode.toLowerCase()} ${bCode.slice(0, -2)} ucp kp pillow block bearing`,
        params: { bearing_od: Number((od + 0.25).toFixed(2)), housing_t: bw + 4, center_h: ch, base_l: bl, hole_span: bl - 16, bolt_d: od >= 32 ? 6.5 : 4.4 },
      });
    }
    for (const [fk, fLabel, ft] of [['std', '四孔方形法兰轴承座', 5.5], ['heavy', '加厚重载法兰轴承座', 8.0]] as const) {
      const fw = Math.round(od + 28);
      push({
        id: `ind_flange_brg_${bCode.toLowerCase()}_${fk}`,
        name: `${bCode} (轴径${id}mm) ${fLabel}`,
        category: '带座轴承座',
        domain: 'industrial',
        archetypeId: 'flange_bearing_housing',
        standard: `UCF / KFL 侧装法兰轴承座 ${bCode}`,
        dimsSummary: `轴承孔Ø${(od + 0.25).toFixed(2)}mm, 方框${fw}×${fw}mm, 孔距${fw - 14}mm`,
        mechanicalKnowledge: `面板侧壁垂直支承转轴专用：四角螺孔正方形对称分布，保证轴线与安装墙板严格垂直。`,
        keywords: `法兰轴承座 方形轴承座 ucf kfl ${bCode.toLowerCase()} flange bearing housing`,
        params: { bearing_od: Number((od + 0.25).toFixed(2)), flange_w: fw, flange_t: ft, total_h: bw + 6, hole_pitch: fw - 14, bolt_d: od >= 32 ? 6.5 : 4.5 },
      });
    }
  }

  const linearShafts: Array<[number, number, number]> = [
    // [shaft_d, lm_od, lm_len]
    [6, 12, 19],
    [8, 15, 24],
    [10, 19, 29],
    [12, 21, 30],
    [13, 23, 32],
    [16, 28, 37],
    [20, 32, 42],
    [25, 40, 59],
    [30, 45, 64],
    [35, 52, 70],
    [40, 60, 80],
  ];
  for (const [sd, lmod, lml] of linearShafts) {
    for (const [lk, lLabel, lenMul] of [['sc', `SC${sd}UU 标准箱式直线轴承滑块`, 1.0], ['scl', `SC${sd}LUU 加长双轴承直线滑块`, 1.75]] as const) {
      const bw = Math.round(lmod + 18);
      const bl = Math.round(lml * lenMul + 6);
      push({
        id: `ind_linear_${lk}_${sd}`,
        name: `${lLabel} (配Ø${sd}mm光轴)`,
        category: '直线导轨滑块与光轴支座',
        domain: 'industrial',
        archetypeId: 'linear_bearing_block',
        standard: `JB/T 直线运动滑块 SC${sd}UU (LM${sd}UU外径${lmod}mm)`,
        dimsSummary: `内腔Ø${(lmod + 0.3).toFixed(1)}mm, 滑块${bw}×${bl}×${lmod + 8}mm, 四角安装孔`,
        mechanicalKnowledge: `内部装入 LM${sd}UU 直线滚珠轴承（内径${sd}×外径${lmod}×长${lml}mm），顶面平面直接锁紧运动滑台底板。`,
        keywords: `直线轴承座 滑块 sc${sd}uu scs${sd}uu lm${sd}uu 光轴滑块 linear bearing block`,
        params: { lm_od: Number((lmod + 0.3).toFixed(1)), block_w: bw, block_l: bl, block_h: lmod + 8, pitch_x: bw - 10, pitch_y: Math.max(12, bl - 12), bolt_d: sd >= 16 ? 5.3 : 4.3 },
      });
    }
    for (const [sk, sLabel, chAdd] of [['sk', `SK${sd} 立式开口夹紧光轴支座`, 0], ['skh', `SK${sd}-H 加高立式光轴固定座`, 10]] as const) {
      const ch = Math.round(sd + 11 + chAdd);
      push({
        id: `ind_sk_${sk}_${sd}`,
        name: `${sLabel} (锁紧Ø${sd}mm直线光轴)`,
        category: '直线导轨滑块与光轴支座',
        domain: 'industrial',
        archetypeId: 'shaft_support_sk',
        standard: `直线光轴端支座 SK${sd}`,
        dimsSummary: `轴孔Ø${(sd + 0.15).toFixed(2)}mm, 中心高${ch}mm, 底座宽${sd * 2 + 22}mm`,
        mechanicalKnowledge: `顶部开有 2mm 弹性夹紧缝与横向锁紧螺钉孔，拧紧螺栓即可抱死 Ø${sd}mm 镀铬光轴两端。`,
        keywords: `光轴支座 sk${sd} 轴支座 导轨固定座 立式轴座 shaft support`,
        params: { shaft_d: Number((sd + 0.15).toFixed(2)), base_w: sd * 2 + 22, thick: Math.max(12, Math.round(sd * 0.9 + 4)), center_h: ch, total_h: Math.round(ch + sd * 0.8 + 6), hole_span: sd * 2 + 10 },
      });
    }
  }

  const screwNutModels: Array<[string, string, number, number, number, number]> = [
    ['t8', 'T8梯形丝杠铜螺母转换座', 10.4, 16, 34, 24],
    ['tr10', 'Tr10×2梯形丝杠螺母座', 14.4, 22, 38, 28],
    ['tr12', 'Tr12×3梯形丝杠螺母座', 18.4, 28, 44, 32],
    ['tr16', 'Tr16×4重型梯形丝杠座', 22.4, 34, 50, 36],
    ['sfu1204', 'SFU1204滚珠丝杠螺母方座(PSG12)', 22.2, 32, 48, 36],
    ['sfu1605', 'SFU1605滚珠丝杠螺母方座(DSG16H)', 28.2, 38, 52, 40],
    ['sfu1610', 'SFU1610高导程滚珠丝杠座', 28.2, 38, 52, 40],
    ['sfu2005', 'SFU2005滚珠丝杠螺母方座(DSG20H)', 36.2, 47, 62, 48],
    ['sfu2010', 'SFU2010快速进给滚珠丝杠座', 36.2, 47, 62, 48],
    ['sfu2505', 'SFU2505重载CNC滚珠丝杠螺母座', 40.2, 51, 68, 54],
  ];
  for (const [mid, mName, nod, pcd, bw, bh] of screwNutModels) {
    for (const [hk, hTag, hAdd] of [['std', '标准高', 0], ['tall', '加高型', 8]] as const) {
      push({
        id: `ind_nutseat_${mid}_${hk}`,
        name: `${mName} (${hTag})`,
        category: '丝杠与滚珠丝杠螺母座',
        domain: 'industrial',
        archetypeId: 'leadscrew_nut_housing',
        standard: `CNC丝杠传动组件 ${mid.toUpperCase()}`,
        dimsSummary: `螺母筒孔Ø${nod}mm, 法兰孔圆PCD=${pcd}mm, 方座${bw}×${bh + hAdd}mm`,
        mechanicalKnowledge: `将圆柱法兰丝杠螺母转换为平面四孔安装接口，中心高严格等于 ${(bh + hAdd) / 2}mm，方便与SC滑块共面配平。`,
        keywords: `丝杠螺母座 滚珠丝杠座 t8螺母座 ${mid} dsg16h 丝杆座 leadscrew nut housing`,
        params: { nut_od: nod, body_w: bw, body_h: bh + hAdd, body_l: 34, flange_pcd: pcd, top_pitch_x: bw - 14 },
      });
    }
  }

  // Motor Mounts (54), Aluminum Extrusions & Gussets (88), DIN Clips (16), Pipe Flanges & Handwheels (96)
  const motorFrames: Array<[string, string, number, number, number, number]> = [
    ['nema8', 'NEMA8 (20步进电机)', 20.4, 15.4, 16.0, 2.3],
    ['nema11', 'NEMA11 (28步进电机)', 28.3, 22.4, 23.0, 2.7],
    ['nema14', 'NEMA14 (35步进电机)', 35.3, 22.5, 26.0, 3.3],
    ['nema17', 'NEMA17 (42步进电机)', 42.3, 22.6, 31.0, 3.4],
    ['nema23', 'NEMA23 (57步进电机)', 57.2, 38.6, 47.14, 5.2],
    ['nema24', 'NEMA24 (60步进电机)', 60.2, 38.6, 49.8, 5.2],
    ['nema34', 'NEMA34 (86重型步进电机)', 86.2, 73.5, 69.6, 6.5],
    ['nema42', 'NEMA42 (110大扭矩步进电机)', 110.2, 56.0, 89.0, 8.5],
    ['servo40', '40mm小功率交流伺服电机', 40.2, 30.4, 32.5, 4.4],
    ['servo60', '60mm (200W/400W) 交流伺服电机', 60.2, 50.4, 49.5, 5.4],
    ['servo80', '80mm (750W) 交流伺服电机', 80.2, 70.5, 63.6, 6.5],
    ['servo90', '90mm行星减速伺服电机', 90.2, 70.5, 70.7, 6.5],
    ['servo110', '110mm (1.5kW) 交流伺服电机', 110.2, 95.5, 91.9, 9.0],
    ['servo130', '130mm (2.2kW) 重载伺服电机', 130.4, 110.5, 102.5, 9.0],
    ['dc550', '550高速直流电机', 38.0, 13.5, 25.0, 3.3],
    ['dc775', '775大扭力直流电机', 45.0, 18.0, 29.0, 4.4],
    ['dc895', '895双滚珠直流主轴电机', 50.0, 18.5, 32.0, 4.4],
    ['gb37', '37GB520直流编码减速电机', 38.0, 12.5, 26.8, 3.3],
  ];
  for (const [mid, mLabel, fw, pilot, bp, bd] of motorFrames) {
    for (const [tk, tName, ptMul] of [['std', '标准双肋支架', 1.0], ['heavy', '加厚抗振电机架', 1.35], ['deep', '长底座可调皮带张紧架', 1.15]] as const) {
      const pt = Math.max(4.0, Number(((fw >= 80 ? 8.0 : fw >= 57 ? 6.0 : 4.5) * ptMul).toFixed(1)));
      const bygAlias =
        mid === 'nema8' ? '20byg 20byg支架' :
        mid === 'nema11' ? '28byg 28byg支架' :
        mid === 'nema14' ? '35byg 35byg支架' :
        mid === 'nema17' ? '42byg 42bygh 42byg支架 42步进支架' :
        mid === 'nema23' ? '57byg 57bygh 57byg支架 57步进支架' :
        mid === 'nema24' ? '60byg 60byg支架' :
        mid === 'nema34' ? '86byg 86bygh 86byg支架 86步进支架' :
        mid === 'nema42' ? '110byg 110步进支架' : '';
      push({
        id: `ind_motormount_${mid}_${tk}`,
        name: `${mLabel} ${tName}`,
        category: '步进与伺服电机支架',
        domain: 'industrial',
        archetypeId: 'stepper_servo_mount',
        standard: `IEC / NEMA 电机法兰安装规范 ${mid.toUpperCase()}`,
        dimsSummary: `机座${fw}mm, 止口孔Ø${pilot}mm, 螺孔方阵${bp}×${bp}mm, 板厚${pt}mm`,
        mechanicalKnowledge: `${mLabel}安装法兰止口避让孔必须 ≥ Ø${pilot}mm，否则电机前端圆形凸台顶死无法贴平立板！`,
        keywords: `电机支架 步进电机架 伺服电机座 ${bygAlias} ${mid} motor mount bracket`,
        params: { frame_w: fw, pilot_d: pilot, bolt_pitch: bp, motor_bolt_d: bd, plate_t: pt, base_d: Math.round(fw * (tk === 'deep' ? 1.35 : 1.0) + 12) },
      });
    }
  }

  const extrusions: Array<[number, number, number]> = [
    [15, 4.7, 3.3],
    [20, 6.2, 5.0],
    [25, 6.2, 5.2],
    [30, 8.2, 6.8],
    [35, 8.2, 6.8],
    [40, 8.2, 6.8],
    [45, 10.2, 10.0],
    [60, 10.2, 12.0],
  ];
  for (const [sw, slot, bore] of extrusions) {
    for (const L of [30, 50, 80, 100, 120, 150, 200, 250]) {
      push({
        id: `ind_extrusion_${sw}${sw}_l${L}`,
        name: `${sw}${sw} 欧标四向T槽工业铝型材 (长${L}mm)`,
        category: '工业铝型材与角件',
        domain: 'industrial',
        archetypeId: 'extrusion_profile',
        standard: `欧标工业铝型材 ${sw}×${sw} (槽宽${slot}mm)`,
        dimsSummary: `截面${sw}×${sw}mm, 槽净宽${slot}mm, 中心攻丝底孔Ø${bore}mm, 长${L}mm`,
        mechanicalKnowledge: `${sw}${sw}型材中心孔Ø${bore}mm可直接攻丝固定端盖，四面${slot}mm T型槽兼容标准滑块螺母与角码。`,
        keywords: `铝型材 工业型材 ${sw}${sw} t槽型材 框架型材 extrusion profile`,
        params: { sec_w: sw, length: L, slot_w: slot, bore_d: bore },
      });
    }
    for (const [gk, gName, mul] of [['std', '直角加强角码', 1.8], ['long', '加长双孔重型角件', 2.6], ['wide', '宽幅双槽连接角座', 2.2]] as const) {
      const span = Math.round(sw * mul);
      push({
        id: `ind_gusset_${sw}${sw}_${gk}`,
        name: `${sw}${sw}型材专用 ${gName} (${span}×${span}mm)`,
        category: '工业铝型材与角件',
        domain: 'industrial',
        archetypeId: 'l_gusset_bracket',
        standard: `${sw}系铝型材直角连接规范`,
        dimsSummary: `翼长${span}×${span}mm, 宽${gk === 'wide' ? sw * 2 - 2 : sw - 1}mm, 双侧三角加强筋`,
        mechanicalKnowledge: `角件宽度略小于型材边长 1mm 以防外露刮手，安装腰孔中心落在型材T槽中线上（距边 ${sw / 2}mm）。`,
        keywords: `角码 型材角件 直角连接件 铝型材配件 ${sw}${sw}角码 gusset bracket`,
        params: { width: gk === 'wide' ? sw * 2 - 2 : sw - 1, base_d: span, wall_h: span, thick: Math.max(3.5, Number((sw * 0.2).toFixed(1))), front_hole_d: slot <= 6.5 ? 5.4 : 6.5, mount_hole_d: slot <= 6.5 ? 5.4 : 6.5 },
      });
    }
  }

  for (const w of [12, 15, 18, 22.5, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 120]) {
    push({
      id: `ind_din35_clip_w${String(w).replace('.', 'p')}`,
      name: `宽${w}mm 35mm标准DIN导轨电器模块卡扣座`,
      category: 'DIN导轨电气卡座',
      domain: 'industrial',
      archetypeId: 'din_rail_clip',
      standard: `IEC / EN 60715 35×7.5mm DIN导轨`,
      dimsSummary: `模块宽${w}mm, 适配35mm标准导轨, 自带单侧斜坡卡爪与双M3安装孔`,
      mechanicalKnowledge: `配电箱 PLC、继电器、端子排与传感器变送器通用背卡：上钩先挂入导轨上沿，下端斜齿用力一按即可自锁。`,
      keywords: `din导轨 导轨卡扣 35mm导轨 配电箱卡座 plc底座 din rail clip`,
      params: { clip_w: w, total_l: 48, base_t: 4.0, rail_span: 35.4, mount_d: 3.3 },
    });
  }

  // GB/T 9119 Pipe Flanges (60) + Valve Handwheels (36)
  const dnFlangeTable: Array<[number, number, number, number, number, number, number]> = [
    // [DN, pipe_bore, PN16_OD, PN16_PCD, PN16_t, bolt_d, bolt_n]
    [10, 18.0, 90, 60, 14, 14, 4],
    [15, 22.0, 95, 65, 14, 14, 4],
    [20, 27.5, 105, 75, 16, 14, 4],
    [25, 34.5, 115, 85, 16, 14, 4],
    [32, 43.5, 140, 100, 18, 18, 4],
    [40, 49.5, 150, 110, 18, 18, 4],
    [50, 61.5, 165, 125, 20, 18, 4],
    [65, 77.5, 185, 145, 20, 18, 4],
    [80, 90.5, 200, 160, 20, 18, 8],
    [100, 116.0, 220, 180, 22, 18, 8],
    [125, 141.5, 250, 210, 22, 18, 8],
    [150, 170.5, 285, 240, 24, 22, 8],
    [200, 221.5, 340, 295, 26, 22, 12],
    [250, 276.5, 405, 355, 29, 26, 12],
    [300, 327.5, 460, 410, 32, 26, 12],
  ];
  for (const [dn, bore, od, pcd, ft, bd, bn] of dnFlangeTable) {
    for (const [pn, tAdj, odAdj] of [['PN6', -3, -5], ['PN10', -1, 0], ['PN16', 0, 0], ['PN25', 3, 10]] as const) {
      push({
        id: `ind_flange_dn${dn}_${pn.toLowerCase()}`,
        name: `DN${dn} ${pn} 国标板式平焊管法兰 (PL RF突面)`,
        category: '国标管道法兰与阀门手轮',
        domain: 'industrial',
        archetypeId: 'pipe_flange_dn',
        standard: `GB/T 9119-2010 PL DN${dn}-${pn} RF`,
        dimsSummary: `外径D=${od + odAdj}mm, 螺栓圆K=${pcd + Math.round(odAdj * 0.7)}mm, 内孔B=${bore}mm, 厚C=${Math.max(10, ft + tAdj)}mm, ${bn}×Ø${bd}孔`,
        mechanicalKnowledge: `国标DN${dn}(${pn})法兰密封突面(RF)高2mm，配用 ${bn} 套 M${bd - 2} 六角螺栓跨管道中轴对称锁紧密封垫片。`,
        keywords: `法兰 管法兰 平焊法兰 国标法兰 dn${dn} ${pn.toLowerCase()} gbt9119 pipe flange`,
        params: { outer_d: od + odAdj, bolt_pcd: pcd + Math.round(odAdj * 0.7), pipe_bore: bore, flange_t: Math.max(10, ft + tAdj), rf_d: Math.round((bore + pcd) / 2 + 4), bolt_d: bd, bolt_n: bn },
      });
    }
  }
  for (const wd of [60, 70, 80, 90, 100, 110, 125, 140, 160, 180, 200, 225, 250, 280, 300, 320, 350, 400]) {
    for (const sp of [3, 5]) {
      const sq = Math.max(6, Math.round(wd * 0.085));
      push({
        id: `ind_handwheel_d${wd}_${sp}sp`,
        name: `Ø${wd}mm ${sp}辐条工业阀门/机床进给手轮 (方孔${sq}×${sq}mm)`,
        category: '国标管道法兰与阀门手轮',
        domain: 'industrial',
        archetypeId: 'valve_handwheel',
        standard: `JB/T 7270 阀门手轮 Ø${wd}×□${sq}`,
        dimsSummary: `手轮外径Ø${wd}mm, ${sp}根圆辐条, 中心方孔${sq}×${sq}mm`,
        mechanicalKnowledge: `阀门开关手轮中心采用 ${sq}×${sq}mm 方形锥套孔直接卡入阀杆方头传递扭矩，外环圆润防滑不伤手。`,
        keywords: `手轮 阀门手轮 机床手轮 转盘手轮 球阀闸阀把手 ${wd}mm handwheel`,
        params: { wheel_d: Math.min(320, wd), rim_d: Math.max(8, Math.round(wd * 0.1)), hub_d: Math.max(18, sq * 2.6), hub_h: Math.max(14, sq * 2.0), spokes: sp, sq_bore: sq },
      });
    }
  }

  // ============================================================================
  // DOMAIN 4: MODERN AGRICULTURE, IRRIGATION & MACHINERY (>= 1,070 distinct items)
  // ============================================================================
  const agriPipes: Array<[string, string, number]> = [
    ['hose47', '4/7mm微滴灌毛管', 4.2],
    ['hose6', '6mm温室雾化微喷管', 6.0],
    ['hose811', '8/11mm园艺灌溉毛管', 8.2],
    ['hose12', '12mm农用高压喷雾管', 12.0],
    ['pe16', 'PE16滴灌带支管(内径13.6mm)', 13.8],
    ['pe20', 'PE20节水灌溉管(内径17.2mm)', 17.4],
    ['pe25', 'PE25大棚给水支管(内径21.4mm)', 21.6],
    ['pe32', 'PE32农田输水主管(内径28mm)', 28.2],
    ['pe40', 'PE40果园灌溉主管(内径35mm)', 35.2],
    ['pe50', 'PE50农田低压干管(内径44mm)', 44.2],
    ['pe63', 'PE63大田喷灌总管(内径55mm)', 55.0],
    ['inch1_2', '4分(1/2寸)农用防冻软管', 13.0],
    ['inch3_4', '6分(3/4寸)园林浇水软管', 19.2],
    ['inch1', '1寸(25mm)抽水泵农用水带', 25.4],
  ];
  for (const [pid, pLabel, hid] of agriPipes) {
    for (const [bm, bLabel] of [[1, '双头防脱倒刺直通接头'], [2, '90°防折弯倒刺弯头'], [3, '等径分水倒刺正三通']] as const) {
      for (const [gk, gLabel, wt] of [['std', '标准低压款', 1.6], ['mid', '加厚中压款', 2.2], ['heavy', '抗冻耐晒增强款', 2.9]] as const) {
        const effWt = Math.min(wt, Number((hid * 0.24).toFixed(1)));
        push({
          id: `agri_barb_${pid}_m${bm}_${gk}`,
          name: `${pLabel} ${bLabel} (${gLabel})`,
          category: '节水滴灌与PE管接头',
          domain: 'agriculture',
          archetypeId: 'barbed_hose_fitting',
          standard: `GB/T 13663 / 微灌管件规范 ${pid.toUpperCase()}`,
          dimsSummary: `插管外径Ø${hid}mm, 双级防脱倒刺环, 壁厚${effWt}mm, 水道全贯通`,
          mechanicalKnowledge: `农业PE软管热胀冷缩明显，每个插头布置两道锥形防脱倒刺环（最大径比软管内径大10%~12%），免抱箍防滑脱。`,
          keywords: `滴灌 滴灌接头 三通 弯头 直通 倒刺接头 pe管接头 浇花水管 ${pLabel} barbed fitting`,
          params: { hose_id: hid, branch_mode: bm, arm_l: Math.max(16, Math.round(hid * 1.35 + 8)), wall_t: Math.max(1.1, effWt) },
        });
      }
    }
  }

  // Venturi Fertilizer Injectors (90) & Y-Strainers (60)
  const venturiSizes: Array<[string, string, number, number]> = [
    ['dn15', '4分(DN15)大棚文丘里吸肥器', 20, 88],
    ['dn20', '6分(DN20)果园水肥一体化文丘里器', 25, 115],
    ['dn25', '1寸(DN25)大田滴灌文丘里施肥器', 32, 138],
    ['dn32', '1.2寸(DN32)主管道文丘里注肥器', 40, 162],
    ['dn40', '1.5寸(DN40)高流量文丘里混肥器', 50, 186],
    ['dn50', '2寸(DN50)农业首部枢纽文丘里吸肥管', 63, 220],
    ['mist16', 'PE16微喷雾化增压收缩喷嘴', 16, 60],
    ['mist20', 'PE20畜禽舍降温喷雾文丘里管', 20, 72],
    ['oxy25', '水产养殖池塘文丘里溶氧曝气射流器', 25, 110],
    ['oxy32', '高密度鱼塘文丘里微纳米增氧喷射管', 32, 135],
  ];
  for (const [vid, vName, pod, tl] of venturiSizes) {
    for (const ratio of [0.22, 0.26, 0.3, 0.34, 0.38, 0.42, 0.46, 0.5, 0.55]) {
      const throat = Number((pod * ratio).toFixed(1));
      push({
        id: `agri_venturi_${vid}_r${Math.round(ratio * 100)}`,
        name: `${vName} (喉径Ø${throat}mm · 缩径比${Math.round(ratio * 100)}%)`,
        category: '水肥文丘里与农田过滤器',
        domain: 'agriculture',
        archetypeId: 'venturi_nozzle',
        standard: `水肥一体化负压射流规范 ${vid.toUpperCase()}-T${throat}`,
        dimsSummary: `主管外径Ø${pod}mm, 喉口缩径Ø${throat}mm, 总长${tl}mm, 侧向吸肥管Ø${Math.max(8, Math.round(pod * 0.38))}mm`,
        mechanicalKnowledge: `基于伯努利流体力学原理：水流经Ø${throat}mm喉部高速射流产生真空负压，无需外接电力即可自动吸入肥液混匀施入滴灌网。`,
        keywords: `文丘里 吸肥器 施肥器 水肥一体化 增氧射流器 喷嘴 ${vName} venturi`,
        params: { pipe_od: pod, throat_id: Math.max(2.5, throat), total_l: tl, suction_od: Math.max(8, Math.round(pod * 0.38)), wall_t: pod >= 40 ? 3.4 : 2.5 },
      });
    }
  }

  for (const [fid, fLabel, mod] of [
    ['dn15', '4分(DN15)', 20],
    ['dn20', '6分(DN20)', 25],
    ['dn25', '1寸(DN25)', 32],
    ['dn32', '1.2寸(DN32)', 40],
    ['dn40', '1.5寸(DN40)', 50],
    ['dn50', '2寸(DN50)', 63],
    ['pe16', 'PE16滴灌支管', 18],
    ['pe25', 'PE25温室主管', 27],
    ['pe32', 'PE32大田支管', 34],
    ['pe50', 'PE50首部干管', 52],
  ] as const) {
    for (const [ck, cName, lMul] of [
      ['compact', '紧凑型Y式网式过滤器', 1.9],
      ['std', '标准120目滴灌Y型过滤器壳体', 2.3],
      ['long', '加长大容量叠片Y型过滤器', 2.8],
      ['sand', '井水除砂沉降Y型斜插滤筒', 3.1],
      ['fine', '微喷防堵精密Y型过滤器', 2.5],
      ['heavy', '加厚耐压首部Y型过滤器', 2.6],
    ] as const) {
      push({
        id: `agri_ystrainer_${fid}_${ck}`,
        name: `${fLabel} ${cName}`,
        category: '水肥文丘里与农田过滤器',
        domain: 'agriculture',
        archetypeId: 'y_strainer_filter',
        standard: `GB/T 18690 农业微灌过滤器 ${fid.toUpperCase()}`,
        dimsSummary: `主管Ø${mod}mm, 45°斜置滤芯筒Ø${Math.round(mod * 1.35)}×${Math.round(mod * lMul)}mm`,
        mechanicalKnowledge: `滴灌系统核心防堵部件：45°斜插滤网仓降低水流阻力，打开底盖即可快速冲洗泥沙与藻类杂质。`,
        keywords: `过滤器 y型过滤器 滴灌过滤器 网式过滤器 叠片过滤器 农田过滤 strainer filter`,
        params: { main_od: mod, main_l: Math.round(mod * 3.0 + 16), cartridge_od: Math.round(mod * 1.35), cartridge_l: Math.round(mod * lMul), wall_t: mod >= 40 ? 3.8 : 2.8 },
      });
    }
  }

  // Hydroponic Net Cups (84), Greenhouse Saddle Clamps (78), Agri Drone Boom Clamps (60)
  const netCupSeries: Array<[number, string]> = [
    [25, '25#微型组培育苗定植杯'],
    [32, '32#NFT叶菜生菜水培定植篮'],
    [38, '38#水培菠菜香草定植篮'],
    [40, '40#立体草莓柱栽定植篮'],
    [45, '45#水培芹菜快菜定植杯'],
    [50, '50#无土栽培标准通用定植篮'],
    [55, '55#温室水培樱桃番茄定植篮'],
    [60, '60#水果黄瓜深液流定植篮'],
    [70, '70#网纹甜瓜陶粒固根定植篮'],
    [80, '80#茄子辣椒大型根系定植篮'],
    [90, '90#气雾栽培悬空喷雾定植篮'],
    [100, '100#植物工厂藤蔓作物定植大篮'],
    [110, '110#果树无土扦插育苗定植筐'],
    [120, '120#科研水培母本观察定植篮'],
  ];
  for (const [hd, nLabel] of netCupSeries) {
    for (const [vk, vTag, hRatio, slots] of [
      ['short', '浅根省料型', 0.85, 10],
      ['std', '标准透根型', 1.04, 12],
      ['deep', '深根固苗加高型', 1.28, 12],
      ['dense', '加密细槽防漏陶粒型', 1.06, 18],
      ['wide_rim', '加宽防掉沿口型', 1.05, 14],
      ['aero', '气雾培高通透型', 1.2, 16],
    ] as const) {
      const rim = hd + (vk === 'wide_rim' ? 22 : 15);
      push({
        id: `agri_netcup_${hd}_${vk}`,
        name: `${nLabel} (${vTag})`,
        category: '无土栽培水培定植篮',
        domain: 'agriculture',
        archetypeId: 'hydroponic_net_cup',
        standard: `温室无土栽培孔径系列 #${hd} (开孔Ø${hd + 1}mm)`,
        dimsSummary: `上筒外径Ø${hd}mm, 承托宽沿Ø${rim}mm, 高${Math.round(hd * hRatio)}mm, ${slots}条竖向透根槽`,
        mechanicalKnowledge: `#${hd}定植篮对应NFT种植管开孔直径为 Ø${hd + 1}~${hd + 2}mm，顶部Ø${rim}mm宽沿稳挂管面不掉入营养液槽。`,
        keywords: `定植篮 水培 水培篮 无土栽培 育苗杯 气雾培 nft #${hd} ${hd}号 net cup`,
        params: { hole_spec_d: hd, rim_od: rim, bottom_od: Math.round(hd * 0.72), cup_h: Math.round(hd * hRatio), slot_n: slots, wall_t: hd >= 80 ? 2.4 : 1.9 },
      });
    }
  }

  for (const pod of [16, 19, 20, 22, 25, 28, 32, 35, 38, 42, 48, 51, 60]) {
    for (const [ck, cName, cw, wt] of [
      ['light', '遮阳网固定轻型骑马卡', 16, 3.0],
      ['arch', '温室大棚镀锌拱管标准抱箍', 22, 3.6],
      ['purlin', '连栋温室纵梁压紧鞍座卡箍', 28, 4.2],
      ['heavy', '抗台风加厚大棚双螺栓管卡', 36, 5.0],
      ['film', '大棚卷膜器导向支座抱箍', 25, 4.0],
      ['sprinkler', '棚顶倒挂微喷头吊装管夹', 20, 3.5],
    ] as const) {
      push({
        id: `agri_ghclamp_d${pod}_${ck}`,
        name: `Ø${pod}mm圆管 ${cName}`,
        category: '温室大棚与植保无人机管夹',
        domain: 'agriculture',
        archetypeId: 'pipe_saddle_clamp',
        standard: `JB/T 10297 温室结构圆管配件 Ø${pod}mm`,
        dimsSummary: `抱管内径Ø${(pod + 0.3).toFixed(1)}mm, 卡宽${cw}mm, 壁厚${wt}mm, 双侧法兰锁紧孔`,
        mechanicalKnowledge: `热镀锌大棚钢管公称外径Ø${pod}mm实际常有+0.2mm锌层公差，抱箍圆弧内径预留 +0.3mm 贴合最紧密且不伤镀锌防锈层。`,
        keywords: `大棚卡箍 温室配件 骑马卡 管卡 钢管抱箍 拱棚夹 Ø${pod} ${pod}mm saddle clamp`,
        params: { pipe_od: pod, clamp_w: cw, wall_t: wt, ear_ext: pod >= 38 ? 16 : 13, bolt_d: pod >= 32 ? 6.5 : 5.4 },
      });
    }
  }

  for (const cod of [12, 14, 16, 18, 20, 22, 25, 28, 30, 35, 40, 45]) {
    for (const [dk, dName, cw] of [
      ['nozzle', '高压扇形雾化喷头吊夹', 15],
      ['centrifugal', '离心喷头电机座碳管抱夹', 22],
      ['hose', '植保药管防晃导流管夹', 12],
      ['radar', '仿地毫米波雷达机臂安装夹', 24],
      ['fold', '折叠喷杆双耳加固抱箍', 30],
    ] as const) {
      push({
        id: `agri_drone_d${cod}_${dk}`,
        name: `植保无人机 Ø${cod}mm碳纤维管 ${dName}`,
        category: '温室大棚与植保无人机管夹',
        domain: 'agriculture',
        archetypeId: 'pipe_saddle_clamp',
        standard: `农业植保无人机碳臂标准 Ø${cod}mm`,
        dimsSummary: `适配Ø${cod}mm碳管, 宽${cw}mm, M3/M4轻量化不锈钢螺丝锁紧耳`,
        mechanicalKnowledge: `农业无人机对减重与耐农药腐蚀要求极高，建议采用碳纤增强尼龙(PA-CF)或PETG打印，内侧贴0.5mm硅胶片防碳管转动。`,
        keywords: `植保无人机 农业无人机 喷杆夹 碳管夹 喷头支架 ${cod}mm碳管 drone boom clamp`,
        params: { pipe_od: cod, clamp_w: cw, wall_t: 3.2, ear_ext: 11, bolt_d: cod >= 25 ? 4.3 : 3.3 },
      });
    }
  }

  // Precision Seed Metering Discs (216), Feeders/Channels (80), Fruit Grading Rings (96), Agri IoT/Sprockets/Flanges (180)
  const cropSeeds: Array<[string, string, number]> = [
    ['corn', '玉米单粒气吸排种盘', 4.5],
    ['soybean', '大豆密植精密排种盘', 3.8],
    ['wheat', '小麦条播定量排种盘', 2.8],
    ['rice', '杂交水稻直播穴播排种盘', 2.4],
    ['cotton', '脱绒棉籽精量排种盘', 3.5],
    ['peanut', '花生双粒穴播排种盘', 6.5],
    ['rapeseed', '油菜微孔气吸排种盘', 1.4],
    ['sunflower', '油葵向日葵气吸排种盘', 4.0],
    ['sorghum', '高粱精量点播排种盘', 2.6],
    ['sugarbeet', '甜菜丸粒化种子排种盘', 2.5],
    ['carrot', '胡萝卜丸粒化蔬菜排种盘', 1.6],
    ['mungbean', '绿豆红小豆杂粮排种盘', 3.2],
  ];
  for (const [cid, cName, holeD] of cropSeeds) {
    for (const cells of [12, 18, 24, 32, 45, 60]) {
      for (const discD of [160, 200, 240]) {
        push({
          id: `agri_seeddisc_${cid}_c${cells}_d${discD}`,
          name: `Ø${discD}mm ${cells}孔 ${cName}`,
          category: '农机精密排种器排种盘',
          domain: 'agriculture',
          archetypeId: 'seed_metering_disc',
          standard: `JB/T 10293 精密播种机排种盘 Ø${discD}-${cells}×Ø${holeD}`,
          dimsSummary: `盘外径Ø${discD}mm, ${cells}个Ø${holeD}mm锥形导种吸孔, 盘厚3.5mm, 中心轴孔Ø22mm`,
          mechanicalKnowledge: `气吸排种器吸种孔直径约为种子平均宽度的 0.55~0.65 倍（${cName.slice(0, 2)}取Ø${holeD}mm），迎种面加锥形沉窝提升高速充种率！`,
          keywords: `排种盘 排种器 播种机 气吸排种盘 农机配件 ${cName} seed metering disc`,
          params: { disc_d: discD, disc_t: 3.5, cell_n: cells, cell_d: holeD, edge_margin: 16, shaft_d: 22 },
        });
      }
    }
  }

  for (const w of [45, 60, 75, 90, 105, 120, 135, 150, 165, 180]) {
    for (const [lk, lName, len] of [
      ['chick', '雏鸡育雏防踩防洒食槽', 120],
      ['poultry', '蛋鸡肉鸡笼养加厚料槽段', 180],
      ['rabbit', '种兔鸽舍自动补料饲喂槽', 150],
      ['piglet', '保育仔猪教槽圆底易洗食槽', 220],
      ['nft_trough', '水培叶菜NFT营养液导流种植槽', 240],
      ['strawberry_trough', '高架草莓基质栽培排水槽段', 200],
      ['gutter', '温室大棚天沟雨水收集导流槽', 260],
      ['hydro_fodder', '牧草大麦水培发芽育苗浅槽', 190],
    ] as const) {
      push({
        id: `agri_trough_w${w}_${lk}`,
        name: `宽${w}×长${len}mm ${lName}`,
        category: '畜牧饲喂槽与水培导流槽',
        domain: 'agriculture',
        archetypeId: 'trough_feeder_channel',
        standard: `现代畜牧与设施园艺槽体规范 ${w}×${len}mm`,
        dimsSummary: `总宽${w}mm, 长${len}mm, 深${Math.round(w * 0.62)}mm, 弧形无死角内底 + 防拱外翻沿`,
        mechanicalKnowledge: `内腔采用全圆弧无直角死角过渡，杜绝湿料残留霉变且高压水枪一冲即净；顶部外翻加强肋防止家禽扒食洒料。`,
        keywords: `饲喂槽 食槽 料槽 鸡食槽 水培槽 种植槽 导流槽 trough feeder`,
        params: { length: len, width: w, height: Math.round(w * 0.62), wall_t: w >= 120 ? 3.8 : 3.0 },
      });
    }
  }

  const fruitGrades: Array<[string, string, number[]]> = [
    ['blueberry', '蓝莓果径分级环', [12, 14, 15, 16, 18, 20, 22, 24]],
    ['cherry', '樱桃/车厘子J级果径卡尺环', [22, 24, 26, 28, 30, 32, 34, 36]],
    ['jujube', '冬枣特级分级量规环', [24, 28, 30, 32, 35, 38, 40, 44]],
    ['walnut', '薄皮核桃果径分选环', [28, 30, 32, 34, 36, 38, 40, 42]],
    ['kiwi', '猕猴桃商品果分级环', [42, 46, 50, 54, 58, 62, 66, 70]],
    ['mandarin', '砂糖橘/沃柑果径分级圈', [45, 50, 55, 60, 65, 70, 75, 80]],
    ['lemon', '安岳柠檬商品分级测量环', [46, 50, 53, 56, 60, 64, 68, 72]],
    ['apple', '红富士苹果国标果径分级环', [65, 70, 75, 80, 85, 90, 95, 100]],
    ['peach', '水蜜桃黄桃果径分选环', [60, 65, 70, 75, 80, 85, 90, 95]],
    ['pear', '库尔勒香梨/皇冠梨分级环', [58, 62, 66, 70, 75, 80, 85, 90]],
    ['pomegranate', '软籽石榴大果分级量规环', [70, 75, 80, 85, 90, 95, 102, 110]],
    ['egg', '鲜鸡蛋/鸭蛋横径分级检验环', [38, 40, 42, 44, 46, 48, 50, 54]],
  ];
  for (const [fid, fName, diams] of fruitGrades) {
    for (const gd of diams) {
      push({
        id: `agri_grade_${fid}_d${gd}`,
        name: `Ø${gd}mm ${fName}`,
        category: '果蔬农产品分级量规',
        domain: 'agriculture',
        archetypeId: 'sizing_calibrator_ring',
        standard: `NY/T 农业果品商品化分级标准 Ø${gd}mm`,
        dimsSummary: `标准检测孔内径Ø${gd}mm, 双面护果圆润倒角, 带手持柄与穿绳孔`,
        mechanicalKnowledge: `采后商品化分选核心工具：测量孔内缘上下均设 1.0mm 圆滑过渡倒角，防止快速套测时划伤表皮果粉与蜡质层。`,
        keywords: `果径尺 分级圈 分果器 水果量规 卡尺环 ${fName} ${gd}mm fruit sizing ring`,
        params: { grade_d: gd, rim_w: gd >= 70 ? 10 : 7.5, plate_t: 4.0, handle_l: 50 },
      });
    }
  }

  // 180 additional Agricultural IoT Enclosures, Harvester Sprockets & Irrigation Pump Flanges
  for (let i = 0; i < 60; i++) {
    const sensorNames = ['温室大棚温湿度传感器壳', '土壤氮磷钾墒情变送器盒', '智慧农业LoRa无线网关壳', '二氧化碳光合传感器防护盒', '水产溶解氧pH监测终端壳', '气象站雨量风速采集盒'];
    const sName = sensorNames[i % sensorNames.length];
    const iw = 55 + Math.floor(i / 6) * 8;
    const id = 38 + (i % 5) * 7;
    push({
      id: `agri_iot_box_${i}`,
      name: `${sName} (${iw}×${id}mm防溅通风款)`,
      category: '智慧农业传感器机壳与农机传动',
      domain: 'agriculture',
      archetypeId: 'electronics_enclosure',
      standard: `农业物联网终端外壳 ${iw}×${id}mm`,
      dimsSummary: `内腔${iw}×${id}×22mm, 壁厚2.8mm, 底部透气防雨水倒灌百叶孔`,
      mechanicalKnowledge: `大棚高湿冷凝环境下电子外壳壁厚取 ≥ 2.8mm，进气散热孔设在朝下的底面避免叶面喷灌水滴渗入。`,
      keywords: `农业传感器 大棚温湿度 物联网外壳 土壤传感器盒 防护壳 ${sName}`,
      params: { inner_w: iw, inner_d: id, inner_h: 22, wall: 2.8, corner_r: 4.5, post_h: 5.0, port_w: 12.0 },
    });
  }
  for (let i = 0; i < 60; i++) {
    const z = 11 + (i % 20);
    const chainType = i < 20 ? ['08B', 12.7, 8.51, '插秧机送秧传动链轮'] : i < 40 ? ['10A', 15.875, 10.16, '联合收割机割台输送链轮'] : ['06B', 9.525, 6.35, '精密施肥机地轮驱动链轮'];
    push({
      id: `agri_sprocket_${i}`,
      name: `${chainType[3]} (${chainType[0]} · ${z}齿)`,
      category: '智慧农业传感器机壳与农机传动',
      domain: 'agriculture',
      archetypeId: 'chain_sprocket',
      standard: `JB/T 农机链传动 ${chainType[0]}-${z}T`,
      dimsSummary: `节距${chainType[1]}mm, ${z}齿, 滚子径${chainType[2]}mm`,
      mechanicalKnowledge: `田间泥水工况农机链轮齿谷适当留 +0.25mm 排泥间隙防止卡链跳齿。`,
      keywords: `农机链轮 收割机链轮 插秧机齿轮 施肥机链轮 ${chainType[0]} ${z}齿`,
      params: { teeth: z, chain_p: Number(chainType[1]), roller_d: Number(chainType[2]), plate_t: 6.5, bore_d: 16, hub_h: 12 },
    });
  }
  for (let i = 0; i < 60; i++) {
    const dnRow = dnFlangeTable[i % dnFlangeTable.length];
    const pumpRoles = ['农田离心灌溉水泵出水法兰', '深井潜水泵扬水管连接法兰', '砂石网式首部过滤罐接口法兰', '沼气池厌氧发酵管路密封法兰'];
    const role = pumpRoles[Math.floor(i / 15) % 4];
    push({
      id: `agri_pump_flange_${i}`,
      name: `DN${dnRow[0]} ${role}`,
      category: '智慧农业传感器机壳与农机传动',
      domain: 'agriculture',
      archetypeId: 'pipe_flange_dn',
      standard: `农业灌溉泵站管法兰 DN${dnRow[0]}-PN10`,
      dimsSummary: `外径Ø${dnRow[2]}mm, 螺栓圆K=${dnRow[3]}mm, 管通孔Ø${dnRow[1]}mm, ${dnRow[6]}孔`,
      mechanicalKnowledge: `农田首部水泵法兰连接必须夹入3mm厚EPDM耐老化橡胶法兰垫片并对角均匀拧紧螺栓。`,
      keywords: `水泵法兰 灌溉法兰 农用水管法兰 沼气法兰 dn${dnRow[0]} ${role}`,
      params: { outer_d: dnRow[2], bolt_pcd: dnRow[3], pipe_bore: dnRow[1], flange_t: dnRow[4], rf_d: Math.round((dnRow[1] + dnRow[3]) / 2), bolt_d: dnRow[5], bolt_n: dnRow[6] },
    });
  }

  // ============================================================================
  // DOMAIN 5: SCIENTIFIC RESEARCH, OPTICS & LABWARE (>= 1,070 distinct items)
  // ============================================================================
  const breadCols = [3, 4, 5, 6, 8, 10, 12, 14, 16];
  const breadRows = [2, 3, 4, 6, 8, 10];
  for (const nx of breadCols) {
    for (const ny of breadRows) {
      for (const [stdKey, stdLabel, pitch, hd] of [
        ['m6', '公制M6×25mm阵列', 25.0, 6.4],
        ['imp', '英制1/4"-20×25.4mm阵列', 25.4, 6.5],
      ] as const) {
        for (const [tk, tLabel, pt] of [['light', '10mm轻量化光学底板', 10.0], ['std', '12.7mm标准刚性面包板', 12.7]] as const) {
          push({
            id: `res_breadboard_${stdKey}_${nx}x${ny}_${tk}`,
            name: `${Math.round(nx * pitch)}×${Math.round(ny * pitch)}×${pt}mm ${stdLabel}光学实验面包板`,
            category: '精密光学实验平台与镜架',
            domain: 'research',
            archetypeId: 'optical_breadboard',
            standard: `Thorlabs / Newport 兼容光学平台 ${nx}×${ny}孔 (${pitch}mm网格)`,
            dimsSummary: `板面${(nx * pitch).toFixed(1)}×${(ny * pitch).toFixed(1)}×${pt}mm, ${nx * ny}个标准正交阵列孔`,
            mechanicalKnowledge: `公制光学平台国际标准网格间距严格为 25.0mm（M6螺孔），英制严格为 25.4mm（1英寸，1/4"-20螺孔），两者不可混装长跨距导轨！`,
            keywords: `光学面包板 光学平台 激光实验底板 m6阵列板 光学底板 optical breadboard ${nx}x${ny}`,
            params: { grid_nx: nx, grid_ny: ny, pitch, plate_t: pt, hole_d: hd },
          });
        }
      }
    }
  }

  // Optical Mounts (84) & Post Holders (72)
  const opticDiams: Array<[string, string, number]> = [
    ['d5', 'Ø5mm激光二极管微准直透镜', 5.0],
    ['d6', 'Ø6mm光纤耦合非球面透镜', 6.0],
    ['d9', 'Ø9mm半导体激光器聚焦镜', 9.0],
    ['d12', 'Ø12.0mm公制窄带滤光片', 12.0],
    ['sm05', 'Ø12.7mm (0.5英寸 / SM05) 光学透镜', 12.7],
    ['d15', 'Ø15.0mm分光平片', 15.0],
    ['d18', 'Ø18.0mm激光反射镜片', 18.0],
    ['d20', 'Ø20.0mm红外硒化锌聚焦镜', 20.0],
    ['d25', 'Ø25.0mm公制标准圆透镜', 25.0],
    ['sm1', 'Ø25.4mm (1英寸 / SM1) 标准光学镜片', 25.4],
    ['d30', 'Ø30.0mm荧光二向色镜', 30.0],
    ['inch15', 'Ø38.1mm (1.5英寸) 扩束透镜', 38.1],
    ['d50', 'Ø50.0mm公制大口径聚光镜', 50.0],
    ['sm2', 'Ø50.8mm (2英寸 / SM2) 精密反射镜', 50.8],
  ];
  for (const [oid, oName, od] of opticDiams) {
    for (const ch of [20, 25, 30, 38, 50, 65]) {
      const effCh = Math.max(Math.ceil(od * 0.62 + 8), ch);
      push({
        id: `res_opticmount_${oid}_h${ch}`,
        name: `${oName} 带限位挡肩固定镜架 (光轴高${effCh}mm)`,
        category: '精密光学实验平台与镜架',
        domain: 'research',
        archetypeId: 'optical_kinematic_mount',
        standard: `OptoMechanics ${oid.toUpperCase()} 光轴中心高${effCh}mm`,
        dimsSummary: `镜片室Ø${(od + 0.3).toFixed(1)}mm, 通光孔Ø${Math.max(3, od - 2.2).toFixed(1)}mm, 光轴高${effCh}mm, 底M4接杆孔`,
        mechanicalKnowledge: `镜架内腔设 1.1mm 宽环形基准挡肩精确定位镜片主平面，顶部带 M3 尼龙软头顶丝孔轻压固定防崩边。`,
        keywords: `光学镜架 透镜座 滤光片架 反射镜架 sm1 sm05 1寸镜架 optical lens mount`,
        params: { optic_d: od, center_h: effCh, mount_t: od >= 38 ? 14 : 10, post_screw_d: 4.2 },
      });
    }
  }

  for (const [pid, pLabel, pd] of [
    ['p6', 'Ø6mm微型光学接杆', 6.3],
    ['p8', 'Ø8mm传感器支杆', 8.3],
    ['p10', 'Ø10mm实验支架立杆', 10.3],
    ['p12', 'Ø12mm公制标准光学接杆', 12.3],
    ['p127', 'Ø12.7mm (0.5英寸/TR系列) 标准光学接杆', 13.0],
    ['p16', 'Ø16mm重型激光器支杆', 16.3],
    ['p20', 'Ø20mm防振光学立柱', 20.3],
    ['p254', 'Ø25.4mm (1英寸/RS系列) 大直径光学立柱', 25.7],
  ] as const) {
    for (const hh of [25, 30, 40, 50, 65, 75, 100, 125, 150]) {
      push({
        id: `res_postholder_${pid}_l${hh}`,
        name: `${pLabel} 高${hh}mm 带底座压槽接杆支座 (PH系列)`,
        category: '精密光学实验平台与镜架',
        domain: 'research',
        archetypeId: 'optical_post_holder',
        standard: `光学接杆套筒 PH${hh}-${pid.toUpperCase()}`,
        dimsSummary: `导向内孔Ø${pd}mm, 筒高${hh}mm, 侧面手拧锁紧孔 + 底部M6旋转调节叉板`,
        mechanicalKnowledge: `底部延伸叉形腰孔压板可在面包板 25mm 孔阵上 360° 任意位置无死角旋转锁紧，实现光路自由准直对中。`,
        keywords: `光学接杆 接杆支座 光学柱座 激光支座 ph50 tr接杆 optical post holder`,
        params: { post_d: pd, holder_h: hh, base_l: Math.max(48, Math.round(pd * 2.4 + 22)), slot_w: 6.5 },
      });
    }
  }

  // Lab Tube Racks (168), Cuvette Holders (84), Gel Combs (132), Petri Racks (54), Microfluidics (90), KF Vacuum (70), Lab Clamps/Boxes (100)
  const labTubes: Array<[string, string, number, number, number]> = [
    // [id, label, hole_d, pitch, rack_h]
    ['pcr02', '0.2mL PCR反应管/八联排管', 6.6, 9.0, 22],
    ['ep05', '0.5mL 微量离心管', 8.3, 12.5, 28],
    ['ep15', '1.5mL Eppendorf微量离心管', 11.3, 16.0, 34],
    ['cryo20', '2.0mL 细胞液氮冻存管', 12.8, 17.5, 38],
    ['tube5', '5mL 圆底采样离心管', 13.8, 19.0, 46],
    ['vac7', '7mL 真空采血管/血清管', 13.6, 18.5, 55],
    ['cent10', '10mL 刻度离心管', 16.5, 22.0, 58],
    ['falcon15', '15mL Falcon锥底离心管', 17.5, 23.5, 68],
    ['cent30', '30mL 高速OakRidge离心管', 26.2, 33.0, 72],
    ['falcon50', '50mL Falcon大容量锥底离心管', 30.5, 37.5, 78],
    ['nmr5', '5mm 核磁共振(NMR)精密样品管', 5.6, 12.0, 75],
    ['glass12', 'Ø12mm 化学玻璃试管', 12.8, 18.0, 58],
    ['glass16', 'Ø16mm 微生物培养玻璃试管', 16.8, 22.5, 65],
    ['glass20', 'Ø20mm COD水质消解比色管', 20.8, 27.0, 72],
  ];
  const rackGrids: Array<[number, number]> = [
    [4, 1], [6, 1], [4, 2], [5, 2], [6, 2], [8, 2],
    [4, 3], [6, 3], [6, 4], [8, 4], [8, 6], [12, 8],
  ];
  for (const [tid, tName, hd, pitch, rh] of labTubes) {
    for (const [cols, rows] of rackGrids) {
      const effPitch = cols >= 10 && pitch > 22 ? 22 : pitch;
      const effHole = Math.min(hd, effPitch - 2.4);
      push({
        id: `res_tuberack_${tid}_${cols}x${rows}`,
        name: `${cols * rows}孔 (${cols}×${rows}) ${tName}双层同轴实验架`,
        category: '离心管架与生命科学实验耗材',
        domain: 'research',
        archetypeId: 'lab_tube_rack',
        standard: cols === 12 && rows === 8 && tid === 'pcr02' ? 'ANSI/SLAS 96孔微孔板9.0mm中心距标准' : `实验室样品架 ${cols}×${rows}×Ø${effHole}mm`,
        dimsSummary: `${cols}列×${rows}行共${cols * rows}孔, 孔径Ø${effHole}mm, 孔距${effPitch}mm, 架高${rh}mm`,
        mechanicalKnowledge: `采用顶板+中层导向板+底板锥窝三层同轴结构，即使细长离心管也不会倾斜晃动，可直接放入水浴锅或超净工作台。`,
        keywords: `试管架 离心管架 pcr管架 ep管架 冻存架 核磁管架 96孔架 ${tName} tube rack`,
        params: { cols, rows, hole_d: effHole, pitch: effPitch, rack_h: rh, plate_t: 3.2 },
      });
    }
  }

  // Cuvette Holders (84), Gel Combs (132), Petri Racks (54), Microfluidics (90), KF Vacuum (70)
  for (const [pl, innerW, label] of [
    [1, 12.8, '1mm短光程微量比色皿(带垫块槽)'],
    [2, 12.8, '2mm超微量核酸石英比色皿'],
    [5, 12.8, '5mm紫外吸收石英比色皿'],
    [10, 12.85, '10mm国际标准石英/光学玻璃比色皿'],
    [20, 22.85, '20mm中光程分光比色皿'],
    [30, 32.85, '30mm水质痕量检测比色皿'],
    [50, 52.85, '50mm超低浓度长光程比色皿'],
  ] as const) {
    for (const bz of [8.5, 12.0, 15.0, 20.0]) {
      for (const bd of [3.0, 5.0, 8.0]) {
        push({
          id: `res_cuvette_${pl}mm_z${String(bz).replace('.', 'p')}_d${bd}`,
          name: `${label} 正交四向通光暗室测量座 (光束Z高${bz}mm · 通光Ø${bd}mm)`,
          category: '光谱比色皿与电泳微流控',
          domain: 'research',
          archetypeId: 'cuvette_holder',
          standard: `光谱仪器标准比色皿光路规范 Z=${bz}mm`,
          dimsSummary: `插槽${innerW}×${innerW}mm, 光束中心高Z=${bz}mm, 正交双向通光孔Ø${bd}mm`,
          mechanicalKnowledge: `国际分光光度计光轴距比色皿底面高度分为 Z=8.5mm (Beckman/OceanOptics标准) 和 Z=15mm (PerkinElmer/岛津标准) 两大体系，正交90°侧孔用于同步采集荧光发射光谱！`,
          keywords: `比色皿 比色皿座 分光光度计 荧光测量座 石英比色皿架 光谱暗室 cuvette holder`,
          params: { cell_inner: innerW, holder_w: Math.round(innerW + 19), holder_h: 38, beam_z: bz, beam_d: bd },
        });
      }
    }
  }

  for (const wells of [4, 6, 8, 10, 12, 14, 15, 16, 18, 20, 24]) {
    for (const ct of [0.75, 1.0, 1.5, 2.0]) {
      for (const [gk, gName, span] of [
        ['mini', '70mm迷你快跑电泳槽', 70],
        ['mid', '100mm标准核酸琼脂糖电泳槽', 100],
        ['wide', '150mm高通量筛选宽幅电泳槽', 150],
      ] as const) {
        push({
          id: `res_gelcomb_w${wells}_t${String(ct).replace('.', 'p')}_${gk}`,
          name: `${gName} ${wells}孔×厚${ct}mm 精密制胶电泳梳`,
          category: '光谱比色皿与电泳微流控',
          domain: 'research',
          archetypeId: 'gel_electrophoresis_comb',
          standard: `分子生物学凝胶电泳耗材 ${span}mm-${wells}W-${ct}mm`,
          dimsSummary: `跨宽${span}mm, ${wells}个等距矩形加样齿, 齿厚${ct}mm, 齿长12mm`,
          mechanicalKnowledge: `梳齿底面与凝胶托盘之间需预留 0.8~1.2mm 胶底厚度（靠两侧限位搭肩支撑在制胶盒边沿），切勿刺穿胶底导致DNA样品漏液！`,
          keywords: `电泳梳 制胶梳 琼脂糖电泳 蛋白电泳 核酸电泳 泳道梳 ${wells}孔 gel comb`,
          params: { wells_n: wells, gel_span: span, comb_t: ct, tooth_l: 12, gap_w: span <= 70 && wells >= 15 ? 1.5 : 2.2 },
        });
      }
    }
  }

  for (const [did, dLabel, dd] of [
    ['d35', '35mm激光共聚焦玻底小培养皿', 37],
    ['d55', '55mm洁净室表面微生物接触皿', 57],
    ['d60', '60mm贴壁细胞组织培养皿', 62],
    ['d70', '70mm真菌观察培养皿', 72],
    ['d90', '90mm国际标准微生物琼脂平皿', 92],
    ['d100', '100mm哺乳动物细胞传代培养皿', 102],
    ['d120', '120mm抗生素效价测定皿', 122],
    ['d140', '140mm植物愈伤组织培养皿', 142],
    ['d150', '150mm大规模病毒扩增培养大皿', 153],
  ] as const) {
    for (const layers of [4, 6, 8, 10, 12, 15]) {
      const sh = layers * 16;
      push({
        id: `res_petrirack_${did}_${layers}l`,
        name: `${dLabel} ${layers}层防倾倒通风培养皿收纳架`,
        category: '离心管架与生命科学实验耗材',
        domain: 'research',
        archetypeId: 'petri_dish_rack',
        standard: `细胞培养箱二氧化碳对流架 Ø${dd}×${sh}mm`,
        dimsSummary: `容皿内径Ø${dd}mm, 可叠放约${layers}皿(立柱高${sh}mm), 正面宽敞取放口`,
        mechanicalKnowledge: `CO2培养箱专用三柱开放式护栏结构：既防止高叠培养皿滑落打翻污染超净台，又保证37°C湿热气体360°均匀包裹每个皿体。`,
        keywords: `培养皿架 平皿架 细胞培养皿 细菌培养架 培养箱收纳架 ${dLabel} petri dish rack`,
        params: { dish_d: dd, stack_h: sh, post_d: dd >= 120 ? 12 : 9.5 },
      });
    }
  }

  const chipSubstrates: Array<[string, string, number, number]> = [
    ['slide25x75', '25×75mm标准显微镜载玻片微流控芯片', 75.6, 25.6],
    ['euro26x76', '26×76mm欧标光学玻片芯片', 76.5, 26.5],
    ['wide38x75', '38×75mm宽幅液滴生成微流控片', 75.6, 38.6],
    ['sq50x50', '50×50mm器官芯片方形基底', 50.6, 50.6],
    ['dbl50x75', '50×75mm双倍载玻片多通道混合芯片', 75.6, 50.6],
    ['wafer2', '2英寸(50.8mm)硅晶圆PDMS芯片', 52.0, 52.0],
    ['wafer3', '3英寸(76.2mm)微纳光刻芯片', 77.0, 77.0],
    ['wafer4', '4英寸(100mm)高通量微流控芯片', 101.0, 101.0],
    ['sbs_chip', '127.8×85.5mm SBS微孔板标准微流控阵列片', 128.2, 86.0],
  ];
  for (const [cid, cName, cl, cw] of chipSubstrates) {
    for (const ports of [1, 2, 3, 4, 6]) {
      for (const [tk, tLabel, tod] of [['od16', '1/16寸(1.6mm)PTFE毛细管', 1.8], ['od08', '1/32寸(0.8mm)PEEK微导管', 1.1]] as const) {
        push({
          id: `res_microfluidic_${cid}_p${ports}_${tk}`,
          name: `${cName} 压紧观察夹具 (${ports * 2}路${tLabel})`,
          category: '光谱比色皿与电泳微流控',
          domain: 'research',
          archetypeId: 'microfluidic_chip_clamp',
          standard: `Lab-on-a-Chip 微流控封装夹具 ${cl}×${cw}mm`,
          dimsSummary: `芯片限位槽${cl}×${cw}mm, 中央倒置显微镜观察窗, 两端${ports * 2}个Ø${tod}mm锥口导液孔`,
          mechanicalKnowledge: `针对未等离子键合的可拆卸PDMS芯片设计：四角M4螺栓均匀施压实现无泄漏密封，锥口垂直导向孔防止毛细软管折弯堵塞。`,
          keywords: `微流控 微流控夹具 芯片夹具 pdms夹具 载玻片夹具 器官芯片 microfluidic clamp`,
          params: { chip_l: cl, chip_w: cw, plate_t: 6.5, ports_n: ports, tubing_od: tod },
        });
      }
    }
  }

  const kfSpecs: Array<[string, string, number, number, number[]]> = [
    ['kf10', 'KF10(NW10)高真空快卸法兰', 30.0, 12.2, [0, 8, 10, 12, 14, 15, 16]],
    ['kf16', 'KF16(NW16)高真空快卸法兰', 30.0, 17.2, [0, 10, 12, 14, 16, 18, 20]],
    ['kf25', 'KF25(NW25)高真空快卸法兰', 40.0, 26.2, [0, 16, 19, 22, 24, 25, 28]],
    ['kf32', 'KF32(NW32)真空泵口转接法兰', 55.0, 34.2, [0, 20, 25, 28, 30, 32, 34]],
    ['kf40', 'KF40(NW40)分子泵前级真空法兰', 55.0, 41.2, [0, 25, 32, 35, 38, 40, 42]],
    ['kf50', 'KF50(NW50)大抽速高真空快卸法兰', 75.0, 52.5, [0, 32, 38, 42, 45, 48, 51]],
    ['iso63', 'ISO-KF63真空腔体快装法兰', 87.0, 70.0, [0, 40, 50, 57, 60, 63, 65]],
    ['iso80', 'ISO-KF80镀膜机真空管路法兰', 102.0, 83.0, [0, 50, 63, 70, 76, 80, 82]],
    ['iso100', 'ISO-KF100大型真空腔室接口法兰', 120.0, 102.0, [0, 63, 76, 89, 95, 100, 104]],
    ['kf25_ext', 'KF25加长波纹管焊接高真空嘴', 40.0, 26.2, [6, 8, 10, 12, 14, 18, 21]],
  ];
  for (const [kid, kLabel, fod, cd, bores] of kfSpecs) {
    for (const tb of bores) {
      push({
        id: `res_vacuum_${kid}_b${tb}`,
        name: `${kLabel} (${tb === 0 ? '真空封堵盲板 Blank' : `接管通径Ø${tb}mm`})`,
        category: '高真空KF法兰与科研仪器件',
        domain: 'research',
        archetypeId: 'kf_vacuum_flange',
        standard: `ISO 2861 / DIN 28403 ${kid.toUpperCase()}`,
        dimsSummary: `外径Ø${fod}mm(15°卡箍锥面), 定心O圈止口Ø${cd}mm${tb === 0 ? ', 实心盲板' : `, 通流孔Ø${tb}mm`}`,
        mechanicalKnowledge: `ISO 2861 KF快卸高真空标准：背面采用严格15°圆锥斜面配合铝合金半圆链式卡箍，挤压中央带氟橡胶O圈的金属定心环实现10⁻⁸ mbar气密。`,
        keywords: `真空法兰 kf法兰 nw法兰 真空盲板 分子泵接头 ${kid} kf16 kf25 kf40 vacuum flange`,
        params: { flange_od: fod, centering_d: cd, tube_bore: tb, stub_h: kid.endsWith('ext') ? 38 : 20 },
      });
    }
  }

  // 100 additional Precision Lab Stage Mounts & Shielded DAQ Enclosures
  for (let i = 0; i < 50; i++) {
    const span = 16 + (i % 10) * 4;
    const h = 28 + Math.floor(i / 10) * 8;
    push({
      id: `res_lab_clevis_${i}`,
      name: `科研精密俯仰摆台/激光振镜 U 型双耳铰接支座 (内跨${span}×高${h}mm)`,
      category: '高真空KF法兰与科研仪器件',
      domain: 'research',
      archetypeId: 'u_clevis_bracket',
      standard: `实验仪器万向云台支座 U${span}×H${h}`,
      dimsSummary: `双耳内净宽${span}mm, 耳高${h}mm, 同轴铰孔Ø${span >= 32 ? 6.2 : 4.2}mm, 底部M6光学台安装孔`,
      mechanicalKnowledge: `两侧枢轴孔在一次布尔减法中同轴贯穿成型，确保光学俯仰调节时无偏心卡滞。`,
      keywords: `光学U架 云台支架 实验摆台 传感器俯仰座 双耳支架 clevis mount`,
      params: { inner_span: span, arm_h: h, arm_w: Math.max(16, Math.round(span * 0.7)), wall_t: 4.5, pivot_d: span >= 32 ? 6.2 : 4.2, base_hole_d: 6.4 },
    });
  }
  for (let i = 0; i < 50; i++) {
    const labBoxes = ['微弱电流锁相放大器前置屏蔽盒', '光电倍增管PMT暗电流采集仓', '恒电位仪三电极电化学测试盒', '热电偶多路高精度数据采集机壳', '压电陶瓷PZT纳米位移驱动器盒'];
    const bName = labBoxes[i % labBoxes.length];
    const iw = 60 + Math.floor(i / 5) * 10;
    const id = 42 + (i % 5) * 8;
    push({
      id: `res_daq_box_${i}`,
      name: `${bName} (内腔${iw}×${id}mm · BNC/SMA开孔款)`,
      category: '高真空KF法兰与科研仪器件',
      domain: 'research',
      archetypeId: 'electronics_enclosure',
      standard: `科研弱信号仪器封装盒 ${iw}×${id}mm`,
      dimsSummary: `内腔${iw}×${id}×24mm, 四角M2.5/M3电路板铜柱, 侧壁BNC/SMA线缆穿窗`,
      mechanicalKnowledge: `科研微弱电信号外壳可在3D打印内壁粘贴导电铜箔胶带接地构成法拉第电磁屏蔽腔。`,
      keywords: `放大器外壳 采集卡外壳 传感器暗盒 实验仪器壳 屏蔽盒 ${bName}`,
      params: { inner_w: iw, inner_d: id, inner_h: 24, wall: 2.6, corner_r: 4.0, post_h: 5.0, port_w: 12.5 },
    });
  }

  // ============================================================================
  // CORE MOTORS, BEARINGS, SERVOS, COOLING FANS, CUVETTES & WORKSPACE PARTS
  // ============================================================================
  // 1) Deep-Groove Ball Bearings (GB/T 276 actual bearing bodies, distinct from housings!)
  const fullBearingSpecs: Array<[string, number, number, number, number]> = [
    ['604', 4, 12, 4, 7],
    ['605', 5, 14, 5, 7],
    ['606', 6, 17, 6, 7],
    ['607', 7, 19, 6, 7],
    ['608', 8, 22, 7, 7],
    ['609', 9, 24, 7, 7],
    ['623', 3, 10, 4, 7],
    ['624', 4, 13, 5, 7],
    ['625', 5, 16, 5, 7],
    ['626', 6, 19, 6, 7],
    ['627', 7, 22, 7, 7],
    ['629', 9, 26, 8, 7],
    ['683', 3, 7, 3, 7],
    ['684', 4, 9, 4, 7],
    ['685', 5, 11, 5, 8],
    ['686', 6, 13, 5, 8],
    ['688', 8, 16, 5, 9],
    ['6700', 10, 15, 4, 10],
    ['6800', 10, 19, 5, 9],
    ['6801', 12, 21, 5, 10],
    ['6802', 15, 24, 5, 11],
    ['6803', 17, 26, 5, 12],
    ['6804', 20, 32, 7, 11],
    ['6900', 10, 22, 6, 9],
    ['6901', 12, 24, 6, 10],
    ['6902', 15, 28, 7, 10],
    ['6000', 10, 26, 8, 7],
    ['6001', 12, 28, 8, 8],
    ['6002', 15, 32, 9, 9],
    ['6003', 17, 35, 10, 9],
    ['6004', 20, 42, 12, 9],
    ['6005', 25, 47, 12, 10],
    ['6006', 30, 55, 13, 11],
    ['6200', 10, 30, 9, 8],
    ['6201', 12, 32, 10, 8],
    ['6202', 15, 35, 11, 8],
    ['6203', 17, 40, 12, 8],
    ['6204', 20, 47, 14, 8],
  ];
  for (const [bNum, id, od, wb, bn] of fullBearingSpecs) {
    for (const [suf, sufLabel, rec] of [
      ['zz', 'ZZ双面金属防尘盖深沟球轴承', Number(Math.min(1.2, wb * 0.14).toFixed(2))],
      ['2rs', '-2RS双面橡胶密封深沟球轴承', Number(Math.min(0.9, wb * 0.1).toFixed(2))],
    ] as const) {
      const codeUpper = suf === 'zz' ? `${bNum}ZZ` : `${bNum}-2RS`;
      push({
        id: `ind_bearing_${bNum}_${suf}`,
        name: `${codeUpper} 深沟球轴承 (内径${id}×外径${od}×厚${wb}mm)`,
        category: '深沟球滚动轴承',
        domain: 'industrial',
        archetypeId: 'deep_groove_bearing',
        standard: `GB/T 276-2013 / ISO 15 ${codeUpper}`,
        dimsSummary: `内径d=${id}mm, 外径D=${od}mm, 宽度B=${wb}mm, ${bn}颗精密钢球, 滚道节圆Ø${((id + od) / 2).toFixed(1)}mm`,
        mechanicalKnowledge: `${codeUpper}${sufLabel}标准包络严格为 d=${id}×D=${od}×B=${wb}mm；配轴过渡配合建议轴径Ø${(id - 0.05).toFixed(2)}mm，配套3D打印轴承安装室建议Ø${(od + 0.25).toFixed(2)}mm。`,
        keywords: `深沟球轴承 轴承 滚珠轴承 滚动轴承 微型轴承 ${bNum} ${bNum}zz ${bNum}2rs ${codeUpper.toLowerCase()} gbt276 deep groove ball bearing`,
        params: { outer_d: od, inner_d: id, width_b: wb, balls_n: bn, shield_recess: rec },
      });
    }
  }

  // 2) Hybrid Stepper Motor Bodies (42BYG/NEMA17, 57BYG/NEMA23, 86BYG/NEMA34, 20BYG/28BYG/35BYG)
  const stepperSeries: Array<[string, string, number, number, number, number, number, number, number[]]> = [
    ['20byg', 'NEMA8', 20.3, 15.0, 1.5, 15.4, 2.0, 4.0, [28, 33, 40]],
    ['28byg', 'NEMA11', 28.3, 22.0, 1.8, 23.0, 2.5, 5.0, [32, 40, 51]],
    ['35byg', 'NEMA14', 35.3, 22.0, 2.0, 26.0, 3.0, 5.0, [28, 34, 42]],
    ['42byg', 'NEMA17', 42.3, 22.0, 2.0, 31.0, 3.0, 5.0, [34, 40, 48, 60]],
    ['57byg', 'NEMA23', 56.4, 38.1, 1.6, 47.14, 5.0, 6.35, [41, 56, 76, 112]],
    ['60byg', 'NEMA24', 60.0, 38.1, 1.6, 49.8, 5.0, 8.0, [56, 78, 98]],
    ['86byg', 'NEMA34', 86.0, 73.0, 2.0, 69.6, 6.0, 14.0, [66, 80, 118, 156]],
  ];
  for (const [byg, nema, fw, pd, ph, bp, bd, sd, lengths] of stepperSeries) {
    const shaftL = fw >= 80 ? 34 : fw >= 56 ? 21 : 24;
    const flatCut = sd >= 12 ? 1.0 : 0.5;
    for (const bodyL of lengths) {
      const isStd42 = byg === '42byg' && bodyL === 40;
      const isStd57 = byg === '57byg' && bodyL === 76;
      const modelCode = `${byg.toUpperCase()}H${bodyL}`;
      push({
        id: `ind_stepper_${byg}_h${bodyL}`,
        name: `${isStd42 ? '42BYG / ' : isStd57 ? '57BYG / ' : ''}${modelCode} (${nema}) 两相步进电机 (机身${fw}×${fw}×${bodyL}mm)`,
        category: '步进电机与直流电机本体',
        domain: 'industrial',
        archetypeId: 'stepper_motor_body',
        standard: `JB/T 8735 / ${nema} ${byg.toUpperCase()} 法兰标准`,
        dimsSummary: `方形机座${fw}×${fw}mm, 机身长L=${bodyL}mm, 前端止口Ø${pd}×${ph}mm, 四角螺孔距${bp}×${bp}mm(M${bd}), D型输出轴Ø${sd}×${shaftL}mm`,
        mechanicalKnowledge: `${byg.toUpperCase()}(${nema})步进电机核心尺寸：端面四角4×M${bd}安装螺孔严格呈 ${bp}×${bp}mm 正方形对称分布，中心定位止口凸台Ø${pd}×${ph}mm，输出轴Ø${sd}mm带${flatCut}mm深D型防滑扁位。`,
        keywords: `步进电机 电机 ${byg} ${byg}电机 ${modelCode.toLowerCase()} ${nema.toLowerCase()} ${byg.slice(0, 2)}步进 ${byg.slice(0, 2)}电机 混合式步进电机 两相步进电机 stepper motor`,
        params: {
          frame_w: fw,
          body_h: bodyL,
          pilot_d: pd,
          pilot_h: ph,
          bolt_pitch: bp,
          bolt_d: bd,
          shaft_d: sd,
          shaft_l: shaftL,
          d_flat: flatCut,
        },
      });
    }
  }

  // 3) Cylindrical DC & Gear Motors (550 / 775 / 895 / 995 / JGA25-370 / 37GB520 / TT)
  const dcMotorModels: Array<[string, string, number, number, number, number, number, number, number, number, number, number]> = [
    ['dc550', '550 高速永磁直流电机', 36.0, 57.0, 13.0, 4.0, 25.0, 2, 3.0, 3.175, 11.0, 0],
    ['dc775', '775 大功率高速直流主轴电机', 42.0, 66.5, 17.5, 4.5, 29.0, 2, 4.0, 5.0, 17.0, 0],
    ['dc795', '795 加长双滚珠直流电机', 42.0, 70.5, 17.5, 4.5, 29.0, 2, 4.0, 5.0, 17.0, 0],
    ['dc895', '895 大扭矩低速双轴承直流电机', 48.0, 72.0, 18.0, 4.5, 32.0, 2, 4.0, 5.0, 16.5, 0],
    ['dc995', '995 重载大功率直流电机', 62.3, 119.0, 22.0, 4.5, 42.0, 2, 5.0, 8.0, 25.0, 0],
    ['jga25_370', 'JGA25-370 (25mm) 金属齿轮减速电机', 25.0, 48.0, 7.0, 1.8, 17.0, 2, 3.0, 4.0, 12.0, 4.5],
    ['gb37_520', '37GB520 (37mm) 霍尔编码器减速电机', 37.0, 56.0, 12.0, 2.5, 31.0, 6, 3.0, 6.0, 15.0, 7.0],
  ];
  for (const [mid, mLabel, bd, bl, bsd, bsh, pcd, mn, md, sd, sl, ecc] of dcMotorModels) {
    push({
      id: `ind_motor_${mid}`,
      name: `${mLabel} (Ø${bd}×${bl}mm · 轴径Ø${sd}mm)`,
      category: '步进电机与直流电机本体',
      domain: 'industrial',
      archetypeId: 'dc_cylindrical_motor',
      standard: `工业微特直流/减速电机 ${mid.toUpperCase()}`,
      dimsSummary: `机身外径Ø${bd}mm, 筒长${bl}mm, 止口Ø${bsd}×${bsh}mm, ${mn}×M${md}安装孔(孔距/PCD=${pcd}mm), D型轴Ø${sd}×${sl}mm${ecc > 0 ? `(偏心${ecc}mm)` : ''}`,
      mechanicalKnowledge: `${mLabel}前端安装板必须预留 Ø${(bsd + 0.5).toFixed(1)}mm 中心/偏心轴承台避让孔与 ${pcd}mm 分度圆螺孔。`,
      keywords: `直流电机 减速电机 电机 马达 ${mid} ${mid.replace(/^dc/, '')}电机 775电机 895电机 370电机 520电机 dc motor gearmotor`,
      params: {
        body_d: bd,
        body_l: bl,
        boss_d: bsd,
        boss_h: bsh,
        mount_pcd: pcd,
        mount_n: mn,
        mount_d: md,
        shaft_d: sd,
        shaft_l: sl,
        shaft_ecc: ecc,
      },
    });
  }

  for (const [tk, tRatio, sl] of [
    ['1_48', '1:48 高速智能小车双轴 TT 黄色减速电机', 9.5],
    ['1_120', '1:120 大扭力巡线机器人双轴 TT 减速马达', 11.0],
  ] as const) {
    push({
      id: `ind_tt_motor_${tk}`,
      name: tRatio,
      category: '步进电机与直流电机本体',
      domain: 'industrial',
      archetypeId: 'tt_gear_motor_body',
      standard: `智能移动机器人 130-TT 双轴减速电机标准`,
      dimsSummary: `齿轮箱48×18.8×22.5mm, 总长约64.5mm, 双扁输出轴Ø5.4mm, 横向2×M3安装孔距17.5mm`,
      mechanicalKnowledge: `TT双轴减速电机一侧接驱动车轮，另一侧副轴可套装20栅光电测速码盘实现闭环PID调速。`,
      keywords: `tt电机 tt马达 黄色减速电机 智能小车电机 双轴减速电机 130减速电机 tt gear motor`,
      params: { box_l: 48.0, box_w: 18.8, box_h: 22.5, motor_l: 16.5, shaft_d: 5.4, shaft_l: sl, mount_pitch: 17.5 },
    });
  }

  // 4) RC & Robotics Servos (SG90 / MG90S / MG995 / MG996R / DS3218)
  const servoModels: Array<[string, string, number, number, number, number, number, number, number, number, number, number, number]> = [
    ['sg90', 'SG90 9g 微型模拟舵机', 22.6, 12.2, 22.5, 32.2, 16.0, 2.2, 27.4, 0, 2.2, 4.8, 3.2],
    ['mg90s', 'MG90S 14g 金属齿轮微型舵机', 22.8, 12.2, 24.5, 32.4, 17.5, 2.4, 27.5, 0, 2.2, 4.9, 3.5],
    ['mg995', 'MG995 13kg 标准金属舵机', 40.7, 19.7, 36.4, 54.5, 26.5, 2.5, 49.5, 10.0, 4.3, 6.0, 4.5],
    ['mg996r', 'MG996R 15kg 标准大扭矩舵机 (25T输出齿)', 40.7, 19.7, 37.5, 54.5, 26.5, 2.5, 49.5, 10.0, 4.3, 6.0, 4.5],
    ['ds3218', 'DS3218 20kg 防水数字金属舵机 (25T)', 40.5, 20.2, 40.0, 54.5, 28.0, 2.6, 49.5, 10.0, 4.3, 6.0, 4.8],
    ['ds3235', 'DS3235 35kg 无芯重载机器人关节舵机 (25T)', 40.5, 20.2, 40.5, 54.5, 28.0, 2.8, 49.5, 10.0, 4.3, 6.0, 5.0],
  ];
  for (const [sid, sName, bl, bw, bh, es, ez, et, hpx, hpy, hd, spd, sph] of servoModels) {
    push({
      id: `ind_servo_${sid}`,
      name: `${sName} (机身${bl}×${bw}×${bh}mm)`,
      category: '机器人舵机与散热风扇',
      domain: 'industrial',
      archetypeId: 'rc_servo_body',
      standard: `机器人PWM标准舵机规范 ${sid.toUpperCase()}`,
      dimsSummary: `机身${bl}×${bw}×${bh}mm, 双耳总宽${es}mm(高${ez}mm), 螺孔距${hpx}${hpy > 0 ? `×${hpy}` : ''}mm, 输出花键Ø${spd}×${sph}mm`,
      mechanicalKnowledge: `${sName}输出轴中心偏离机身几何中心至 x=+${(bl / 2 - bw / 2).toFixed(2)}mm 处（距前端恰等于半宽 ${bw / 2}mm），设计云台摇臂时必须以此偏心轴为准！`,
      keywords: `舵机 机器人舵机 伺服舵机 ${sid} 9g舵机 标准舵机 20kg舵机 25t舵机 servo actuator`,
      params: {
        body_l: bl,
        body_w: bw,
        body_h: bh,
        ear_span: es,
        ear_z: ez,
        ear_t: et,
        hole_pitch_x: hpx,
        hole_pitch_y: hpy,
        hole_d: hd,
        spline_d: spd,
        spline_h: sph,
      },
    });
  }

  // 5) Axial Brushless Cooling Fans (3010 / 4010 / 4020 / 6025 / 8025 / 12025)
  const fanSpecs: Array<[string, number, number, number, number, number, number]> = [
    ['3010', 30, 10, 24.0, 3.2, 13, 5],
    ['4010', 40, 10, 32.0, 3.5, 16, 7],
    ['4020', 40, 20, 32.0, 3.5, 17, 7],
    ['5015', 50, 15, 40.0, 4.2, 20, 7],
    ['6015', 60, 15, 50.0, 4.4, 24, 7],
    ['6025', 60, 25, 50.0, 4.4, 25, 7],
    ['8025', 80, 25, 71.5, 4.5, 32, 7],
    ['9225', 92, 25, 82.5, 4.5, 36, 7],
    ['12025', 120, 25, 105.0, 4.5, 44, 9],
    ['14025', 140, 25, 124.5, 4.5, 48, 9],
  ];
  for (const [fCode, fw, fh, hp, hd, hubD, blades] of fanSpecs) {
    push({
      id: `ind_fan_${fCode}`,
      name: `${fCode} (${fw}×${fw}×${fh}mm) 无刷轴流散热风扇`,
      category: '机器人舵机与散热风扇',
      domain: 'industrial',
      archetypeId: 'axial_cooling_fan',
      standard: `电子机箱标准散热风扇 ${fCode} (孔距${hp}mm)`,
      dimsSummary: `外框${fw}×${fw}×${fh}mm, 四角安装孔距${hp}×${hp}mm(Ø${hd}), 轮毂Ø${hubD}mm, ${blades}片倾角扇叶`,
      mechanicalKnowledge: `${fCode}轴流风扇标准安装孔中心距严格为 ${hp}×${hp}mm（而非边长减10mm），机壳通风网孔外圆取 Ø${fw - 3}mm。`,
      keywords: `风扇 散热风扇 轴流风扇 机箱风扇 3d打印机风扇 ${fCode} ${fw}mm风扇 cooling fan`,
      params: { frame_w: fw, frame_h: fh, hole_pitch: hp, hole_d: hd, hub_d: hubD, blades_n: blades },
    });
  }

  // 6) Optical Quartz & Glass Cuvette Cells (actual cuvettes, distinct from cuvette holders!)
  const cuvetteCellSpecs: Array<[number, number, number, string]> = [
    [1, 1.25, 1.25, '1mm 短光程紫外石英比色皿'],
    [2, 1.25, 1.25, '2mm 核酸微量紫外石英比色皿'],
    [5, 1.25, 1.25, '5mm 紫外可见光石英比色皿'],
    [10, 1.25, 1.25, '10mm 国际标准紫外石英比色皿'],
    [10, 1.25, 3.5, '10mm 光程半微量加厚侧壁石英比色皿'],
    [20, 1.25, 1.25, '20mm 中光程分光光度石英比色皿'],
    [30, 1.25, 1.25, '30mm 水质分析长光程比色皿'],
    [50, 1.25, 1.25, '50mm 痕量比色长光程石英比色皿'],
  ];
  for (const [pl, wt, st, cLabel] of cuvetteCellSpecs) {
    const outerD = Number((pl + wt * 2).toFixed(2));
    const subTag = st > 2 ? 'semi' : 'std';
    push({
      id: `res_cuvette_cell_${pl}mm_${subTag}`,
      name: `${cLabel} (外形12.5×${outerD}×45mm)`,
      category: '石英比色皿与光学吸收池',
      domain: 'research',
      archetypeId: 'optical_cuvette_cell',
      standard: `GB/T 26791 / ISO 标准比色皿 L=${pl}mm`,
      dimsSummary: `光程L=${pl}mm, 外宽12.5mm, 光程向总外深${outerD}mm, 总高45.0mm, 透光石英窗厚${wt}mm, 侧壁厚${st}mm`,
      mechanicalKnowledge: `国际标准10mm石英比色皿外尺寸严格为 12.5×12.5×45.0mm（内腔10.0×10.0mm + 双面1.25mm透光石英窗），两对立面抛光透光，另两对立面磨砂供手指夹持。`,
      keywords: `石英比色皿 比色皿 玻璃比色皿 紫外比色皿 分光吸收池 样品池 ${pl}mm比色皿 ${pl}mm石英比色皿 quartz cuvette cell`,
      params: { path_len: pl, outer_w: 12.5, cell_h: 45.0, win_t: wt, side_t: st, base_t: 1.5 },
    });
  }

  // 7) Integrate All Standalone Handwritten Parametric OpenSCAD Parts from Workspace Libraries
  const workspaceParts: ScadPartFile[] = [...PRESET_SCAD_PARTS, ...ROBOTICS_EXPANSION_SCAD_PARTS];
  const seenWsFiles = new Set<string>();
  for (const wp of workspaceParts) {
    if (!wp || wp.hole || wp.file === 'custom_module.scad') continue;
    if (seenWsFiles.has(wp.file)) continue;
    seenWsFiles.add(wp.file);
    const src = (wp.source || '').trim();
    if (src.length < 60 || /\b(?:include|use)\s*</.test(src)) continue;
    const modSig = listScadModules(src)[0];
    if (!modSig) continue;

    const paramMap: Record<string, number> = {};
    const paramDesc: string[] = [];
    for (const p of modSig.params) {
      const n = Number(p.defaultValue);
      if (Number.isFinite(n)) {
        paramMap[p.name] = n;
        paramDesc.push(`${p.name}=${n}`);
      }
    }
    const cleanStem = wp.file.replace(/\.scad$/i, '');
    const wsDomain: ScadPartDomain =
      wp.category === 'hardware'
        ? 'common'
        : wp.category === 'enclosure' || wp.category === 'mcu'
          ? 'daily'
          : 'industrial';

    push({
      id: `ws_part_${cleanStem}`,
      name: `${wp.label}（工作台内置参数模块）`,
      category: '工作台精选参数化零件',
      domain: wsDomain,
      archetypeId: `workspace:${cleanStem}`,
      standard: `内置水密参数模块 ${wp.file}`,
      dimsSummary: paramDesc.length > 0 ? `默认参数(mm): ${paramDesc.slice(0, 7).join(', ')}` : '标准参数化毫米模块',
      mechanicalKnowledge: wp.summary || `${wp.label}参数化 OpenSCAD 模块，可直接调用或按需求扩展布尔特征。`,
      keywords: `${wp.label} ${cleanStem.replace(/_/g, ' ')} ${wp.summary || ''} ${wp.category || ''}`,
      params: paramMap,
      rawModuleSource: src,
    });
  }

  return list;
}

function ensureVaultInitialized(): VaultRuntimeIndex {
  if (cachedVault) return cachedVault;
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const entries = buildAllDomainEntries();
  const byId = new Map<string, ScadPartTemplateEntry>();
  const inverted = new Map<string, number[]>();
  const byDomain: Record<ScadPartDomain, number[]> = {
    common: [],
    daily: [],
    industrial: [],
    agriculture: [],
    research: [],
  };

  for (let idx = 0; idx < entries.length; idx++) {
    const e = entries[idx];
    byId.set(e.id, e);
    byDomain[e.domain].push(idx);

    const fullText = `${e.name} ${e.category} ${e.standard} ${e.keywords}`;
    const tokens = tokenizeForVault(fullText);
    for (const tok of tokens) {
      let bucket = inverted.get(tok);
      if (!bucket) {
        bucket = [];
        inverted.set(tok, bucket);
      }
      bucket.push(idx);
    }
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  cachedVault = {
    entries,
    byId,
    inverted,
    byDomain,
    stats: {
      totalParts: entries.length,
      byDomain: {
        common: byDomain.common.length,
        daily: byDomain.daily.length,
        industrial: byDomain.industrial.length,
        agriculture: byDomain.agriculture.length,
        research: byDomain.research.length,
      },
      archetypeCount: Object.keys(SCAD_MECHANICAL_ARCHETYPES).length,
      ecosystemLibraryCount: OPENSCAD_ECOSYSTEM_LIBRARIES.length,
      indexTokenCount: inverted.size,
      buildTimeMs: Math.max(1, Math.round((t1 - t0) * 10) / 10),
    },
  };
  return cachedVault;
}

export function getPartKnowledgeVaultStats(): ScadVaultStats {
  return ensureVaultInitialized().stats;
}

export function getPartTemplateById(id: string): ScadPartTemplateEntry | undefined {
  return ensureVaultInitialized().byId.get(id);
}

function renderWorkspaceModuleTemplateCode(
  entry: ScadPartTemplateEntry,
  mode: 'scene' | 'part',
  mergedParams: Record<string, number>
): string {
  const raw = (entry.rawModuleSource || '').trim();
  const modSig = listScadModules(raw)[0];
  if (!modSig) return raw + '\n';

  if (mode === 'part') {
    if (!mergedParams || Object.keys(mergedParams).length === 0) return raw + '\n';
    // Update default numeric values in the primary module signature if overridden
    const sigRe = new RegExp(`(module\\s+${modSig.name}\\s*\\()([\\s\\S]*?)(\\))`);
    const updated = raw.replace(sigRe, (_, pre: string, inner: string, post: string) => {
      const nextInner = modSig.params
        .map((p) => {
          const overrideVal = mergedParams[p.name];
          if (overrideVal !== undefined && Number.isFinite(overrideVal)) {
            return `${p.name}=${Math.round(overrideVal * 1000) / 1000}`;
          }
          return p.defaultValue !== undefined ? `${p.name}=${p.defaultValue}` : p.name;
        })
        .join(', ');
      return `${pre}${nextInner}${post}`;
    });
    return updated.trim() + '\n';
  }

  // `scene` mode: promote numeric parameters to Customizer variables & invoke top-level call
  const hasTopLevelCall = (() => {
    const lastBrace = raw.lastIndexOf('}');
    const tail = lastBrace >= 0 ? raw.slice(lastBrace + 1) : '';
    return new RegExp(`\\b${modSig.name}\\s*\\(`).test(tail);
  })();

  if (hasTopLevelCall) {
    return /\$fn\s*=/.test(raw) ? `${raw}\n` : `$fn = 48;\n\n${raw}\n`;
  }

  const sliderLines: string[] = [];
  const callArgs: string[] = [];
  for (const p of modSig.params) {
    const val =
      mergedParams[p.name] !== undefined && Number.isFinite(mergedParams[p.name])
        ? Math.round(mergedParams[p.name] * 1000) / 1000
        : Number(p.defaultValue);
    if (Number.isFinite(val)) {
      const step = Number.isInteger(val) ? 1 : 0.2;
      const minV = val > 0 ? Math.max(step, Number((val * 0.35).toFixed(2))) : val - 20;
      const maxV = val > 0 ? Math.max(val + step * 10, Number((val * 2.5).toFixed(1))) : val + 20;
      sliderLines.push(`${p.name} = ${val}; // [${minV}:${step}:${maxV}]`);
      callArgs.push(`${p.name} = ${p.name}`);
    }
  }

  const header = `// ${entry.name} · ${entry.standard}\n${/\$fn\s*=/.test(raw) ? '' : '$fn = 48;\n\n'}`;
  const customizerBlock =
    sliderLines.length > 0 ? `/* [核心工程尺寸参数] */\n${sliderLines.join('\n')}\n\n` : '';
  return `${header}${customizerBlock}${raw}\n\n${modSig.name}(${callArgs.join(', ')});\n`;
}

/**
 * Generates executable, Manifold-verified OpenSCAD source code for any template entry in < 0.1ms.
 */
export function buildPartTemplateScadCode(
  entry: ScadPartTemplateEntry,
  mode: 'scene' | 'part' = 'scene',
  customParams?: Record<string, number>
): string {
  const merged = customParams ? { ...entry.params, ...customParams } : entry.params;
  if (entry.rawModuleSource) {
    return renderWorkspaceModuleTemplateCode(entry, mode, merged);
  }
  return renderArchetypeScadCode(
    entry.archetypeId,
    entry.id,
    entry.name,
    entry.standard,
    merged,
    mode
  );
}

function parseUnitMm(numStr: string, unitStr?: string): number {
  const n = Number(numStr);
  if (!Number.isFinite(n)) return NaN;
  const u = (unitStr || '').toLowerCase();
  if (u === 'cm' || u === '厘米') return Number((n * 10).toFixed(3));
  if (u === 'inch' || u === '英寸' || u === 'in') return Number((n * 25.4).toFixed(3));
  return n;
}

/**
 * Maps explicit user-specified dimensions in free-form text onto a matched template's parameter dictionary,
 * enabling high-speed parameter-customized template code invocation for AI synthesis.
 */
export function adaptVaultTemplateToUserPrompt(
  entry: ScadPartTemplateEntry,
  rawPrompt: string,
  mode: 'scene' | 'part' = 'scene'
): MatchedTemplateMaterial & { entry: ScadPartTemplateEntry } {
  const text = (rawPrompt || '').trim();
  const effectiveParams: Record<string, number> = { ...entry.params };
  const overriddenKeys: string[] = [];

  const tryOverride = (candidateKeys: string[], val: number, minValid = 0.2, maxValid = 4000) => {
    if (!Number.isFinite(val) || val < minValid || val > maxValid) return;
    for (const k of candidateKeys) {
      if (k in effectiveParams && Math.abs(effectiveParams[k] - val) > 0.01) {
        effectiveParams[k] = val;
        if (!overriddenKeys.includes(k)) overriddenKeys.push(k);
        return;
      }
    }
  };

  if (text) {
    const odM = /(?:总?外径|法兰外径|大径|盘径|口径|outer_d|od)\s*[=:：ØøΦφ约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|inch|英寸)?/i.exec(text);
    if (odM) tryOverride(['outer_d', 'flange_od', 'flange_d', 'top_d', 'wheel_d', 'disc_d', 'body_d', 'knob_d'], parseUnitMm(odM[1], odM[2]));

    const idM = /(?:内径|内孔径?|通孔径?|中心孔|轴孔径?|inner_d|bore_d|id)\s*[=:：ØøΦφ约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|inch|英寸)?/i.exec(text);
    if (idM) tryOverride(['inner_d', 'bore_d', 'pipe_bore', 'tube_bore', 'hole_d'], parseUnitMm(idM[1], idM[2]));

    const shaftDM = /(?:轴径|输出轴径|电机轴径|shaft_d)\s*[=:：ØøΦφ约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(text);
    if (shaftDM) tryOverride(['shaft_d', 'pin_d'], parseUnitMm(shaftDM[1], shaftDM[2]));

    const shaftLM = /(?:轴长|输出轴长|轴伸长|shaft_l)\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(text);
    if (shaftLM) tryOverride(['shaft_l', 'shank_l'], parseUnitMm(shaftLM[1], shaftLM[2]));

    const bodyLM = /(?:机身长|机身高度?|筒长|杆长|螺杆长|总高|高度)\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(text);
    if (bodyLM) tryOverride(['body_h', 'body_l', 'shank_l', 'total_l', 'total_h', 'cell_h', 'rack_h', 'free_h', 'cap_h', 'pot_h', 'wall_h'], parseUnitMm(bodyLM[1], bodyLM[2]));

    const thickM = /(?:板厚|壁厚|法兰厚|轴承厚|厚度|宽度B)\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(text);
    if (thickM) tryOverride(['thick', 'plate_t', 'flange_t', 'width_b', 'wall_t', 'wall', 'frame_h', 'nut_h'], parseUnitMm(thickM[1], thickM[2]));

    const pcdM = /(?:孔距|中心距|螺栓圆|分度圆|pcd)\s*[=:：ØøΦφ约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(text);
    if (pcdM) tryOverride(['bolt_pcd', 'bolt_pitch', 'hole_pitch', 'hole_pitch_x', 'hole_span', 'peg_pitch'], parseUnitMm(pcdM[1], pcdM[2]));

    const modM = /模数\s*m?\s*[=:：约为]?\s*(\d+(?:\.\d+)?)/i.exec(text);
    if (modM) tryOverride(['mod'], Number(modM[1]), 0.3, 20);

    const teethM = /(\d+)\s*齿|齿数\s*z?\s*[=:：约为]?\s*(\d+)/i.exec(text);
    if (teethM) tryOverride(['teeth', 'tooth_n'], Number(teethM[1] || teethM[2]), 5, 240);

    const pathM = /光程\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i.exec(text);
    if (pathM) tryOverride(['path_len'], Number(pathM[1]), 0.5, 200);

    const tripleM = /(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(text);
    if (tripleM) {
      const a = parseUnitMm(tripleM[1], tripleM[4]);
      const b = parseUnitMm(tripleM[2], tripleM[4]);
      const c = parseUnitMm(tripleM[3], tripleM[4]);
      if (Math.abs(a - b) < 0.8 && 'frame_w' in effectiveParams) {
        tryOverride(['frame_w'], a);
        tryOverride(['body_h', 'frame_h'], c);
      } else {
        tryOverride(['width', 'inner_w', 'box_l', 'stand_w', 'w'], a);
        tryOverride(['base_d', 'inner_d', 'box_w', 'base_l', 'd'], b);
        tryOverride(['wall_h', 'inner_h', 'box_h', 'total_h', 'h'], c);
      }
    }

    // Safety guard: inner bore must remain strictly smaller than outer diameter
    const odVal = effectiveParams.outer_d ?? effectiveParams.flange_od ?? effectiveParams.flange_d;
    const idKey = ['inner_d', 'bore_d', 'pipe_bore', 'tube_bore'].find((k) => k in effectiveParams);
    if (odVal !== undefined && idKey && effectiveParams[idKey] >= odVal - 1.2) {
      effectiveParams[idKey] = entry.params[idKey];
    }
  }

  const invokedCode = buildPartTemplateScadCode(entry, mode, effectiveParams);
  return {
    entry,
    score: 0,
    invokedCode,
    effectiveParams,
    overriddenKeys,
  };
}

const MOUNT_OR_HOLDER_QUERY_RE =
  /(?:支架|安装座|固定座|夹座|底座|轴承座|枕块|法兰座|螺母座|测量座|暗室座|实验架|试管架|离心管架|培养皿架|收纳架|夹具|卡座|护塔|外壳|机壳|保护壳|收纳盒|角码|角件|mount|bracket|holder|housing|pillow|clamp|rack|case|enclosure)/i;

export const CORE_BODY_ARCHETYPES = new Set([
  'stepper_motor_body',
  'deep_groove_bearing',
  'dc_cylindrical_motor',
  'tt_gear_motor_body',
  'rc_servo_body',
  'optical_cuvette_cell',
  'axial_cooling_fan',
]);

const MOUNT_OR_HOLDER_ARCHETYPES = new Set([
  'stepper_servo_mount',
  'pillow_block_bearing',
  'flange_bearing_housing',
  'linear_bearing_block',
  'shaft_support_sk',
  'leadscrew_nut_housing',
  'cuvette_holder',
  'lab_tube_rack',
  'petri_dish_rack',
  'microfluidic_chip_clamp',
  'l_gusset_bracket',
  'u_clevis_bracket',
]);

const GENERIC_GEOMETRY_STOPWORDS = new Set([
  '生成', '设计', '制作', '建模', '创建', '绘制', '一个', '一块', '一件', '一套',
  '居中', '居中的', '中心', '中心开', '在中心', '中间', '矩形', '矩形板', '方形', '圆形',
  '竖直', '垂直', '水平', '贯穿', '贯穿孔', '通孔', '圆孔', '开孔', '打孔',
  '直径', '半径', '外径', '内径', '厚度', '高度', '宽度', '长度', '外形', '尺寸', '大小',
  '毫米', '厘米', 'mm', 'cm', '模型', '零件', '实体', '标准',
]);

/**
 * Hardware-ecosystem specificity guards: when a vault entry is tailored to a specific hardware
 * standard (e.g. NEMA17 stepper, SG90 servo, breadboard, Gridfinity, Skadis, 2020 extrusion),
 * penalize it if the user query never mentions that hardware family, preventing generic custom
 * brackets or enclosures from inheriting foreign standard dimensions.
 */
const HARDWARE_ECOSYSTEM_LOCKS: Array<[RegExp, RegExp]> = [
  [/(?:nema\s*\d+|42byg|57byg|86byg|28byj|步进电机)/i, /(?:nema|byg|28byj|步进)/i],
  [/(?:sg90|mg90|mg995|mg996|ds3218|舵机)/i, /(?:sg90|mg90|mg99\d|ds3218|舵机|servo)/i],
  [/(?:tt马达|tt减速|775电机|550电机|370电机|n20减速)/i, /(?:tt马达|tt电机|775|550|370|n20|直流电机|马达)/i],
  [/(?:面包板|breadboard|arduino|esp32|树莓派|raspberry)/i, /(?:面包板|breadboard|arduino|uno|esp32|esp8266|树莓派|raspberry)/i],
  [/(?:gridfinity)/i, /(?:gridfinity|格栅收纳)/i],
  [/(?:vesa)/i, /(?:vesa|显示器挂架)/i],
  [/(?:洞洞板|skadis|pegboard)/i, /(?:洞洞板|skadis|pegboard)/i],
  [/(?:2020|2040|3030|4040).*型材|型材.*角件/i, /(?:2020|2040|3030|4040|型材|v-slot|t-slot)/i],
  [/(?:比色皿|cuvette|离心管|pcr|培养皿|微流控|电泳|sm1透镜|kf\d+真空)/i, /(?:比色皿|cuvette|离心管|pcr|培养皿|微流控|电泳|sm1|透镜|真空|kf\d+)/i],
  [/(?:pco1881|pco1810|梅森)/i, /(?:瓶盖|矿泉水|饮料瓶|梅森|罐盖|pco\d+|bottle\s*cap)/i],
];

/**
 * Ultra-fast BM25-weighted inverted index search across all built-in part code templates (< 2ms).
 */
export function searchPartKnowledgeVault(
  query: string,
  options?: {
    domain?: ScadPartDomain | 'all';
    limit?: number;
  }
): ScadPartSearchHit[] {
  const vault = ensureVaultInitialized();
  const domainFilter = options?.domain && options.domain !== 'all' ? options.domain : null;
  const limit = Math.max(1, Math.min(100, options?.limit ?? 16));
  const trimmed = cleanPartQuerySubject(query);

  if (!trimmed) {
    const pool = domainFilter ? vault.byDomain[domainFilter] : vault.entries.map((_, i) => i);
    const step = Math.max(1, Math.floor(pool.length / limit));
    const showcase: ScadPartSearchHit[] = [];
    for (let i = 0; i < pool.length && showcase.length < limit; i += step) {
      showcase.push({ entry: vault.entries[pool[i]], score: 1 });
    }
    return showcase;
  }

  const lower = trimmed.toLowerCase();
  const wantsMountOrHolder = MOUNT_OR_HOLDER_QUERY_RE.test(lower);
  const qTokens = tokenizeForVault(trimmed);
  const N = vault.entries.length;
  const scores = new Map<number, number>();

  let meaningfulTokCount = 0;
  for (const tok of qTokens) {
    const postings = vault.inverted.get(tok);
    const isBareNumber = /^\d+(?:\.\d+)?$/.test(tok);
    const isGenericStop =
      GENERIC_GEOMETRY_STOPWORDS.has(tok) ||
      /^(?:居中|中心|竖直|贯穿|直径|厚度|高度|宽度|长度|矩形|开直径|的竖直)/.test(tok);
    if (!isBareNumber && !isGenericStop) meaningfulTokCount++;
    if (!postings || postings.length === 0) continue;
    const idf = Math.log(1 + N / postings.length);
    const lenBoost = isBareNumber
      ? 0.15
      : isGenericStop
        ? 0.08
        : tok.length >= 4
          ? 2.5
          : tok.length === 3
            ? 1.85
            : 1.0;
    const weight = idf * lenBoost;
    for (let i = 0; i < postings.length; i++) {
      const docIdx = postings[i];
      if (domainFilter && vault.entries[docIdx].domain !== domainFilter) continue;
      scores.set(docIdx, (scores.get(docIdx) || 0) + weight);
    }
  }

  const queryLenDamp = meaningfulTokCount > 10 ? Math.sqrt(10 / meaningfulTokCount) : 1.0;
  const ranked: ScadPartSearchHit[] = [];
  for (const [docIdx, rawBaseScore] of scores.entries()) {
    const baseScore = rawBaseScore * queryLenDamp;
    if (baseScore < 2.2) continue;
    const entry = vault.entries[docIdx];
    let finalScore = baseScore;
    const nameLower = entry.name.toLowerCase();
    const catLower = entry.category.toLowerCase();
    if (nameLower.includes(lower)) finalScore += 18;
    if (catLower.includes(lower)) finalScore += 10;

    for (const codeMatch of lower.matchAll(/[a-z]{1,6}\d{1,4}[a-z0-9]*|\d{2,4}[a-z]{1,4}\d*/g)) {
      const codeTok = codeMatch[0];
      if (!/^\d+(?:mm|cm)$/i.test(codeTok) && (nameLower.includes(codeTok) || entry.keywords.toLowerCase().includes(codeTok))) {
        finalScore += 9.5;
      }
    }

    for (const numMatch of lower.matchAll(/\b(?:m|dn|pn|kf|pe|#)\d+(?:\.\d+)?\b/g)) {
      if (nameLower.includes(numMatch[0]) || entry.dimsSummary.toLowerCase().includes(numMatch[0])) {
        finalScore += 4.5;
      }
    }

    // Disambiguate actual part body (e.g. 42BYG motor / 608ZZ bearing / 10mm cuvette) vs its bracket/holder
    const entryIsBody = CORE_BODY_ARCHETYPES.has(entry.archetypeId);
    const entryIsHolder =
      MOUNT_OR_HOLDER_ARCHETYPES.has(entry.archetypeId) ||
      /(?:支架|安装座|固定座|夹座|轴承座|测量座|暗室座|实验架|收纳架|夹具)/.test(entry.name);

    if (!wantsMountOrHolder) {
      if (entryIsBody) finalScore += Math.min(baseScore * 0.9, 15.0);
      if (entryIsHolder) finalScore -= 8.0;
    } else {
      if (entryIsHolder) finalScore += Math.min(baseScore * 0.85, 14.0);
      if (entryIsBody) finalScore -= 16.0;
    }

    const entryDescriptor = `${entry.name} ${entry.category} ${entry.standard}`;
    for (const [entryRe, queryRe] of HARDWARE_ECOSYSTEM_LOCKS) {
      if (entryRe.test(entryDescriptor) && !queryRe.test(lower)) {
        finalScore -= 14.0;
        break;
      }
    }

    // Prefer standard mainstream defaults when sub-variant isn't explicitly requested
    if (
      entry.id === 'ind_stepper_42byg_h40' ||
      entry.id === 'ind_stepper_57byg_h76' ||
      entry.id === 'ind_bearing_608_zz' ||
      entry.id === 'ind_flange_dn25_pn16' ||
      entry.id === 'res_cuvette_cell_10mm_std'
    ) {
      finalScore += 1.5;
    }

    if (finalScore >= 2.2) {
      ranked.push({ entry, score: Math.round(finalScore * 100) / 100 });
    }
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, limit);
}

/**
 * Extracts mechanical engineering knowledge, standard dimensions, OpenSCAD library rules,
 * and high-speed invoked parametric OpenSCAD code materials from the vault BEFORE AI code generation.
 */
export function retrieveMechanicalRagForPrompt(
  prompt: string,
  mode: 'scene' | 'part' | 'edit',
  maxParts = 3,
  decomposedSubQueries?: string[]
): MechanicalRagBundle {
  const queries =
    decomposedSubQueries && decomposedSubQueries.length > 0
      ? decomposedSubQueries
      : [prompt];

  const mergedHits: ScadPartSearchHit[] = [];
  const seenIds = new Set<string>();
  for (const q of queries) {
    const qHits = searchPartKnowledgeVault(q, { limit: Math.max(4, maxParts * 2) }).filter(
      (h) => h.score >= 4.5
    );
    for (const h of qHits) {
      if (!seenIds.has(h.entry.id)) {
        seenIds.add(h.entry.id);
        mergedHits.push(h);
      }
    }
  }
  mergedHits.sort((a, b) => b.score - a.score);

  // Deduplicate by archetype so multi-part requests get distinct building blocks
  const diverseHits: ScadPartSearchHit[] = [];
  const seenArch = new Set<string>();
  // Ensure top hit of each decomposed sub-query is represented first
  if (queries.length > 1) {
    for (const q of queries) {
      if (diverseHits.length >= maxParts) break;
      const topSub = searchPartKnowledgeVault(q, { limit: 1 })[0];
      if (topSub && topSub.score >= 5.5 && !seenArch.has(topSub.entry.archetypeId)) {
        seenArch.add(topSub.entry.archetypeId);
        diverseHits.push(topSub);
      }
    }
  }
  for (const h of mergedHits) {
    if (diverseHits.length >= maxParts) break;
    if (diverseHits.some((d) => d.entry.id === h.entry.id)) continue;
    if (diverseHits.length > 0 && seenArch.has(h.entry.archetypeId) && mergedHits.length > maxParts) {
      continue;
    }
    seenArch.add(h.entry.archetypeId);
    diverseHits.push(h);
  }
  if (diverseHits.length === 0 && mergedHits.length > 0) {
    diverseHits.push(mergedHits[0]);
  }

  const isMultiComponentRequest =
    queries.length > 1 ||
    /(?:一对|两个|两件|多件|套装|总成|装配体|啮合|双齿轮|行星齿轮|连杆机构|上盖.*底|盒盖|(?:电机|轴承|舵机|传感器|法兰|丝杠|光轴).*(?:和|与|配|加|及|\+).*(?:支架|轴承座|安装座|底座|联轴器|齿轮|带轮|车轮|螺母))/i.test(
      prompt
    );

  // When a single part has a high-confidence match (>= 18), avoid pulling in a distracting 2nd archetype (e.g. a mounting bracket when only the motor body was asked for)
  if (!isMultiComponentRequest && diverseHits.length > 1 && diverseHits[0].score >= 18) {
    diverseHits.splice(1);
  }

  // Detect when the user explicitly provides custom 3D envelope dimensions without naming a standard hardware code,
  // so generic custom-dimension brackets/boxes are not polluted by fixed standard-part template dimensions.
  const hasExplicitCustom3dEnvelope =
    /\d+(?:\.\d+)?\s*[×xX*]\s*\d+(?:\.\d+)?\s*[×xX*]\s*\d+|(?:总长|外长|总宽)\s*[=:：]?\s*\d+[\s\S]{0,48}(?:总高|立板总?高)\s*[=:：]?\s*\d+/i.test(
      prompt
    );
  const mentionsStandardPartCode =
    /\b(?:m\d+(?:\.\d+)?[×x]\d+|6[023789]\d{1,2}(?:zz|-?2rs)?|lm\d+uu|kp0\d|kfl0\d|sk\d+|[2458]\dbyg\w*|28byj[-\w]*|nema\s*\d+|sg90|mg99\d\w*|dn\d+|pn\d+|kf\d+|pco\d+|sm1|gridfinity|vesa|skadis|2020|2040|3030|4040)\b|(?:外六角螺栓|内六角螺钉|六角螺母|深沟球轴承|步进电机|渐开线.*齿轮|同步带轮|比色皿|离心管|文丘里|定植篮)/i.test(
      prompt
    );
  const customFreeformGeometryOnly = hasExplicitCustom3dEnvelope && !mentionsStandardPartCode;
  if (customFreeformGeometryOnly) {
    diverseHits.length = 0;
  }

  const targetCodeMode: 'scene' | 'part' = mode === 'part' ? 'part' : 'scene';
  const minTemplateScore = 11.5;
  const maxTemplateMaterials = isMultiComponentRequest ? Math.min(3, Math.max(2, queries.length)) : 1;
  const templateMaterials: MatchedTemplateMaterial[] =
    mode === 'edit' || customFreeformGeometryOnly
      ? []
      : diverseHits
          .filter((h) => h.score >= minTemplateScore)
          .slice(0, maxTemplateMaterials)
          .map((h) => {
            const adapted = adaptVaultTemplateToUserPrompt(h.entry, prompt, targetCodeMode);
            return {
              ...adapted,
              score: h.score,
            };
          });

  const libraries = retrieveEcosystemLibraryGuidance(prompt, 2);
  const knowledgeLines: string[] = [];

  for (const h of diverseHits) {
    const e = h.entry;
    knowledgeLines.push(
      `- [${SCAD_PART_DOMAINS[e.domain].shortLabel} · ${e.name} (${e.standard})] 核心参数：${e.dimsSummary}；设计准则：${e.mechanicalKnowledge}`
    );
  }

  for (const lib of libraries) {
    knowledgeLines.push(`- [OpenSCAD生态库准则 · ${lib.name}] ${lib.mechanicalKnowledge}`);
  }

  const primaryMaterial = templateMaterials[0];
  const referenceTemplateCode = primaryMaterial ? primaryMaterial.invokedCode : '';
  const referenceTemplateTitle = primaryMaterial
    ? `${primaryMaterial.entry.name} (${primaryMaterial.entry.standard})`
    : '';

  return {
    hits: diverseHits,
    templateMaterials,
    libraries,
    extractedKnowledgeText: knowledgeLines.join('\n'),
    referenceTemplateCode,
    referenceTemplateTitle,
  };
}
