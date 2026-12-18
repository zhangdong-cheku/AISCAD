/**
 * Free-Form User Requirement Decomposer & Automatic Modeling Specification Synthesizer.
 *
 * Replaces rigid user-side Markdown input restrictions with an automated multi-stage pipeline:
 *   1. Free natural-language input (zero mandatory template or format gates on the user).
 *   2. Requirement Decomposition: extracts core part entity, sub-components, explicit dimensions
 *      (auto-normalizing cm/inch to mm), geometric features, and targeted search queries.
 *   3. Knowledge & Code Fusion: combines high-speed invoked Built-in Template Vault code/params,
 *      authoritative hardware engineering specs, and filtered online search parameters.
 *   4. Automatic Modeling Specification Synthesis: summarizes everything into a structured,
 *      conflict-free `# 自动合成建模规格书` submitted to AI Deep Thinking to generate OpenSCAD code.
 */

import type { HardwareSpecEntry } from './scadAiKnowledge';
import {
  CORE_BODY_ARCHETYPES,
  SCAD_PART_DOMAINS,
  cleanPartQuerySubject,
  retrieveMechanicalRagForPrompt,
  searchPartKnowledgeVault,
  type MatchedTemplateMaterial,
  type MechanicalRagBundle,
  type ScadPartDomain,
  type ScadPartTemplateEntry,
} from './scadPartKnowledgeVault';
import type { PartWebSearchResult } from './scadPartWebSearch';

export interface ParsedScadMarkdownSpec {
  isMarkdownTemplate: boolean;
  partName: string;
  domainRaw: string;
  inferredDomain: ScadPartDomain;
  dimensionsRaw: string;
  structureRaw: string;
  holesAndInterfacesRaw: string;
  wallAndToleranceRaw: string;
  parametricRulesRaw: string;
  /** Extracted explicit target bounding box `[X, Y, Z]` in mm when unambiguously specified */
  targetBoxMm: [number, number, number] | null;
  /** Extracted outer diameter & total height `[OD, H]` in mm for cylindrical parts */
  targetCylinderMm: [number, number] | null;
  /** Extracted primary bore / hole diameters in mm */
  holeDiametersMm: number[];
  /** Minimum wall thickness in mm */
  minWallMm: number | null;
}

export interface ScadSpecValidationReport {
  valid: boolean;
  isMarkdownFormatted: boolean;
  completenessScore: number;
  parsed: ParsedScadMarkdownSpec;
  fieldChecklist: Array<{
    key: string;
    label: string;
    ok: boolean;
    detail: string;
  }>;
  blockingErrors: string[];
  warnings: string[];
}

export interface DecomposedSubComponent {
  name: string;
  role: 'primary' | 'secondary';
  vaultQuery: string;
}

export interface ExtractedUserDimension {
  key: string;
  label: string;
  valueMm: number;
  valueText: string;
}

export interface DecomposedModelingRequest {
  rawInput: string;
  coreSubject: string;
  inferredDomain: ScadPartDomain;
  isMultiPartAssembly: boolean;
  subComponents: DecomposedSubComponent[];
  featureRequirements: string[];
  explicitDimensions: ExtractedUserDimension[];
  missingKeyAspects: string[];
  vaultQueries: string[];
  webQueries: string[];
}

export interface ResolvedSpecParameter {
  label: string;
  varHint: string;
  valueText: string;
  source: '用户指定' | '内置模板标准' | '权威硬件库' | '联网检索' | '工程默认';
}

export interface SynthesizedModelingSpecification {
  title: string;
  mode: 'scene' | 'part' | 'edit';
  decomposed: DecomposedModelingRequest;
  resolvedParameters: ResolvedSpecParameter[];
  coordinatePlan: string[];
  matchedTemplates: MatchedTemplateMaterial[];
  webSummaryNotes: string[];
  /** Complete structured Markdown modeling specification submitted to AI Deep Thinking */
  specMarkdown: string;
  /** Compact version of the specification retained during compiler repair rounds */
  compactRepairSpec: string;
}

// Kept exported for backward compatibility with legacy callers/tests; never forced onto user input.
export const STANDARD_SCAD_MD_TEMPLATE = `# 零件建模规格书
- **零件名称**：608ZZ立式轴承座
- **所属领域**：工业制造与传动
- **外形尺寸(mm)**：长=64, 宽=16, 高=32
- **主结构特征**：拱形承重座体与圆角安装底板融合，底面平贴Z=0，单一水密连通实体
- **孔位与接口(mm)**：轴承安装沉孔 直径=22.25（背面留Ø19限位挡肩）；底座两侧2×M4安装孔(孔径=4.4, 孔距=48)
- **壁厚与公差(mm)**：最小壁厚=3.0, 配合公差=+0.25, 制造工艺=FDM_3D打印
- **参数化要求**：顶部导出带注释的可调尺寸参数，所有加强筋与凸台嵌入主体≥0.2mm`;

export const STANDARD_SCAD_EDIT_MD_TEMPLATE = `# 脚本修改规格书
- **修改目标**：调整尺寸或新增结构特征
- **尺寸变更(mm)**：按需求精确调整对应参数
- **结构约束**：保留原有接口变量名与无关特征，确保布尔减料贯穿且无悬空孤岛`;

function mapDomainLabel(raw: string): ScadPartDomain {
  const lower = (raw || '').toLowerCase();
  if (/农业|灌溉|滴灌|水培|温室|大棚|农机|排种|畜牧|果径|文丘里/.test(lower)) return 'agriculture';
  if (/科研|实验|光学|激光|比色皿|离心管|pcr|电泳|培养皿|微流控|真空|kf\d+/.test(lower)) return 'research';
  if (/生活|家居|日常|厨房|瓶盖|漏斗|挂钩|洞洞板|脚套|理线|手机|平板|收纳|gridfinity|花盆|vesa|拉手/.test(lower)) return 'daily';
  if (/工业|传动|齿轮|带轮|链轮|轴承|丝杠|联轴器|电机|步进|舵机|风扇|型材|导轨|法兰|阀门|byg|nema/.test(lower)) return 'industrial';
  return 'common';
}

function toMm(numStr: string, unitStr?: string): number {
  const n = Number(numStr);
  if (!Number.isFinite(n)) return NaN;
  const u = (unitStr || '').toLowerCase();
  if (u === 'cm' || u === '厘米') return Number((n * 10).toFixed(3));
  if (u === 'dm' || u === '分米') return Number((n * 100).toFixed(3));
  if (u === 'inch' || u === '英寸' || u === 'in') return Number((n * 25.4).toFixed(3));
  return n;
}

function extractFieldFromMd(text: string, fieldNames: string[]): string {
  for (const name of fieldNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
      `(?:^|\\n)\\s*(?:[-*+]\\s*)?(?:\\*\\*)?${escaped}[^:\\n：]*?(?:\\*\\*)?\\s*[:：]\\s*([^\\r\\n]+)`,
      'i'
    );
    const m = re.exec(text);
    if (m && m[1]) {
      return m[1].trim();
    }
  }
  return '';
}

export function parseScadMarkdownSpec(rawPrompt: string): ParsedScadMarkdownSpec {
  const text = (rawPrompt || '').trim();
  const isMd =
    /^#\s*(?:自动合成建模规格书|零件建模规格书|脚本修改规格书|OpenSCAD零件规格)/m.test(text) ||
    (/(?:\*\*|^-\s*)零件名称/.test(text) && /(?:\*\*|^-\s*)外形尺寸/.test(text));

  const partName = isMd
    ? extractFieldFromMd(text, ['零件名称', '核心目标', '修改目标', '名称'])
    : cleanPartQuerySubject(text.split(/[，,。；;\r\n]/)[0] || '').slice(0, 64).trim();
  const domainRaw = isMd ? extractFieldFromMd(text, ['所属领域', '应用领域', '分类']) : '';
  const dimensionsRaw = isMd ? extractFieldFromMd(text, ['外形尺寸', '尺寸变更', '包络尺寸', '核心尺寸']) : text;
  const structureRaw = isMd ? extractFieldFromMd(text, ['主结构特征', '结构约束', '几何特征']) : text;
  const holesAndInterfacesRaw = isMd ? extractFieldFromMd(text, ['孔位与接口', '安装孔位', '接口规范']) : text;
  const wallAndToleranceRaw = isMd ? extractFieldFromMd(text, ['壁厚与公差', '工艺与公差']) : text;
  const parametricRulesRaw = isMd ? extractFieldFromMd(text, ['参数化要求', '输出要求']) : '';

  // Strip only non-dimensional parenthetical remarks; preserve parentheticals containing numbers/dimensions like "（外径 22 mm，内径 8 mm，厚度 7 mm）"!
  const cleanDimSource = dimensionsRaw.replace(
    /[（(](?![^）)]*\d+\s*(?:mm|毫米|cm|厘米|[×xX*]|外径|内径|直径|孔径|高|宽|长|深|厚))[0-9A-Za-z_\u4e00-\u9fa5\s,，.。/·\-:：]*[）)]/gi,
    ' '
  );

  let targetBoxMm: [number, number, number] | null = null;
  const lMatch = /(?:(?:外部?)?总?长|总长度|长度|外长|宽X|length)\s*(?:[=:：]|\s+)\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(
    cleanDimSource
  );
  const wMatch = /(?:(?:外部?)?总?宽|外宽|总宽度|宽度|底板宽|前后深|底板深|深|深度|width|depth)\s*(?:[=:：]|\s+)\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(
    cleanDimSource
  );
  const dOnlyMatch = /(?:底板深|前后深|底边长|深度|深|depth)\s*(?:[=:：]|\s+)\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(
    cleanDimSource
  );
  const totalBoxHMatch = /(?:立板总?高|竖边高|(?:外部?)?总高(?:度)?|整体高(?:度)?)\s*(?:[=:：]|\s+)\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(
    cleanDimSource
  );
  const hMatch =
    totalBoxHMatch ||
    /(?:高度|height|(?:^|[，,、;\s])(?:高|板厚|厚))\s*(?:[=:：]|\s+)\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(
      cleanDimSource
    );
  if (lMatch && wMatch && hMatch) {
    targetBoxMm = [
      toMm(lMatch[1], lMatch[2]),
      toMm(wMatch[1], wMatch[2]),
      toMm(hMatch[1], hMatch[2]),
    ];
  } else if (wMatch && dOnlyMatch && hMatch && wMatch.index !== dOnlyMatch.index) {
    // Supports L-bracket / U-channel natural phrasing: "总宽 64 mm，底板深 32 mm，立板总高 40 mm"
    targetBoxMm = [
      toMm(wMatch[1], wMatch[2]),
      toMm(dOnlyMatch[1], dOnlyMatch[2]),
      toMm(hMatch[1], hMatch[2]),
    ];
  } else {
    const triple = /(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i.exec(
      cleanDimSource
    );
    if (triple && isMd) {
      targetBoxMm = [
        toMm(triple[1], triple[4]),
        toMm(triple[2], triple[4]),
        toMm(triple[3], triple[4]),
      ];
    }
  }

  let targetCylinderMm: [number, number] | null = null;
  const allOds = [
    ...cleanDimSource.matchAll(
      /(?:外径|法兰外径|总外径|宽沿|盘径|口径|outer_d|rim_od|od)\s*(?:均为|各为|约为|为|[=:：ØøΦφ])?\s*[=:：ØøΦφ]?\s*(\d+(?:\.\d+)?)/gi
    ),
  ]
    .map((m) => Number(m[1]))
    .filter((v) => Number.isFinite(v) && v > 0);
  const totalHMatch = /(?:总高(?:度)?|总长(?:度)?|总厚(?:度)?|整体高(?:度)?|total_h|cup_h)\s*[=:：]?\s*(\d+(?:\.\d+)?)/i.exec(
    cleanDimSource
  );
  const nonWallSource = cleanDimSource.replace(/(?:最小)?(?:壁厚|筋厚|板壁厚)\s*[=:：]?\s*\d+(?:\.\d+)?/gi, ' ');
  const subHMatches = [
    ...nonWallSource.matchAll(/(?:高度|盘厚|法兰厚|宽度B|厚度|高|厚|height)\s*[=:：]?\s*(\d+(?:\.\d+)?)/gi),
  ]
    .map((m) => Number(m[1]))
    .filter((v) => Number.isFinite(v) && v > 0);
  const resolvedCylH = totalHMatch
    ? Number(totalHMatch[1])
    : subHMatches.length === 1
      ? subHMatches[0]
      : null;
  if (!targetBoxMm && allOds.length > 0 && resolvedCylH !== null) {
    targetCylinderMm = [Math.max(...allOds), resolvedCylH];
  }

  const holeDiametersMm: number[] = [];
  const holeScanRaw = isMd ? holesAndInterfacesRaw : text;
  const holeScan = holeScanRaw.replace(/参照[^\n；;，,]*/g, '');
  for (const hm of holeScan.matchAll(/(?:孔径|内孔径?|通孔\s*直径|轴孔|沉孔|内径)\s*[=:：ØøΦφ]?\s*(\d+(?:\.\d+)?)/gi)) {
    const d = Number(hm[1]);
    if (Number.isFinite(d) && d > 0.3 && d < 2000) {
      holeDiametersMm.push(d);
    }
  }

  let minWallMm: number | null = null;
  const wallMatch = /(?:最小壁厚|壁厚|板厚)\s*[=:：]?\s*(\d+(?:\.\d+)?)/i.exec(wallAndToleranceRaw);
  if (wallMatch) {
    minWallMm = Number(wallMatch[1]);
  }

  return {
    isMarkdownTemplate: isMd,
    partName,
    domainRaw,
    inferredDomain: mapDomainLabel(`${domainRaw} ${partName} ${structureRaw}`),
    dimensionsRaw,
    structureRaw,
    holesAndInterfacesRaw,
    wallAndToleranceRaw,
    parametricRulesRaw,
    targetBoxMm,
    targetCylinderMm,
    holeDiametersMm,
    minWallMm,
  };
}

/**
 * Validates user input WITHOUT imposing any Markdown format or minimum-length restrictions.
 * Users can type completely freely (e.g. "生成42byg 电机", "608ZZ轴承", "DN25法兰").
 * Only checks for empty input and warns/blocks physically contradictory dimensions (e.g. hole >= outer diameter).
 */
export function validateScadInputSpec(
  rawPrompt: string,
  _mode: 'scene' | 'part' | 'edit' = 'scene',
  _strictMdOnly = false
): ScadSpecValidationReport {
  const text = (rawPrompt || '').trim();
  const parsed = parseScadMarkdownSpec(text);
  const blockingErrors: string[] = [];
  const warnings: string[] = [];

  if (!text) {
    return {
      valid: false,
      isMarkdownFormatted: false,
      completenessScore: 0,
      parsed,
      fieldChecklist: [],
      blockingErrors: ['请输入你想要生成的零件、机构或脚本修改需求。'],
      warnings: [],
    };
  }

  if (/\b\d+(?:\.\d+)?\s*(?:cm|厘米|分米|inch|英寸)\b/i.test(text)) {
    warnings.push('检测到厘米(cm)或英寸(inch)单位，规格书合成引擎将自动统一换算为毫米(mm)。');
  }

  // Catch physically impossible dimensions when explicitly specified
  if (parsed.targetBoxMm) {
    const [bx, by, bz] = parsed.targetBoxMm;
    if (bx <= 0 || by <= 0 || bz <= 0) {
      blockingErrors.push(`外形长宽高 (${bx}×${by}×${bz} mm) 必须大于 0 mm。`);
    } else {
      const maxSpan = Math.max(bx, by);
      for (const hd of parsed.holeDiametersMm) {
        if (hd >= maxSpan) {
          blockingErrors.push(`几何尺寸冲突：孔径 (Ø${hd} mm) 大于或等于零件最大跨度 (${maxSpan} mm)！`);
          break;
        }
      }
    }
  }
  if (parsed.targetCylinderMm) {
    const [od, ch] = parsed.targetCylinderMm;
    if (od <= 0 || ch <= 0) {
      blockingErrors.push(`回转体外径与高度 (${od}×${ch} mm) 必须大于 0 mm。`);
    } else {
      for (const hd of parsed.holeDiametersMm) {
        if (hd >= od) {
          blockingErrors.push(`几何尺寸冲突：内孔径 (Ø${hd} mm) 大于或等于零件总外径 (Ø${od} mm)！`);
          break;
        }
      }
    }
  }
  if (parsed.minWallMm !== null && parsed.minWallMm > 0 && parsed.minWallMm < 0.6) {
    warnings.push(`最小壁厚 (${parsed.minWallMm} mm) 较薄，FDM 3D打印建议壁厚 ≥ 1.6~2.4 mm。`);
  }

  return {
    valid: blockingErrors.length === 0,
    isMarkdownFormatted: parsed.isMarkdownTemplate,
    completenessScore: 100,
    parsed,
    fieldChecklist: [],
    blockingErrors,
    warnings,
  };
}

/**
 * Stage 1: Decomposes arbitrary free-form user input into core subject, multi-part sub-components,
 * structural feature checklist, normalized millimeter parameters, and targeted search queries.
 */
export function decomposeUserModelingRequest(
  rawPrompt: string,
  mode: 'scene' | 'part' | 'edit' = 'scene'
): DecomposedModelingRequest {
  const raw = (rawPrompt || '').trim();
  const parsedMd = parseScadMarkdownSpec(raw);
  const baseText = parsedMd.isMarkdownTemplate
    ? `${parsedMd.partName} ${parsedMd.dimensionsRaw} ${parsedMd.structureRaw} ${parsedMd.holesAndInterfacesRaw}`
    : raw;

  const firstClause = (parsedMd.isMarkdownTemplate ? parsedMd.partName : raw.split(/[。；;\r\n]/)[0]) || raw;
  let coreSubject = cleanPartQuerySubject(firstClause.split(/[，,]/)[0] || firstClause) || '自定义参数化零件';

  // Normalize terse industry shorthands for clearer retrieval
  if (/^\d{2}byg[h]?\d*$/i.test(coreSubject)) {
    coreSubject = `${coreSubject.toUpperCase()} 步进电机`;
  } else if (/^6[02789]\d{1,2}(?:zz|-?2rs)?$/i.test(coreSubject)) {
    coreSubject = `${coreSubject.toUpperCase()} 深沟球轴承`;
  }

  const isMultiPartAssembly =
    mode !== 'part' &&
    /(?:一对|两个|两件|多件|套装|总成|装配体|啮合|双齿轮|行星齿轮|连杆机构|上盖.*底|盒盖|(?:电机|轴承|舵机|传感器|法兰|丝杠|光轴).*(?:和|与|配|加|及).*(?:支架|轴承座|安装座|底座|联轴器|齿轮|带轮|车轮|螺母))/i.test(
      baseText
    );

  // Decompose compound requests (e.g. "生成42BYG步进电机和它的L型安装支架") into sub-components
  const subComponents: DecomposedSubComponent[] = [];
  const partNounRe =
    /(?:电机|马达|舵机|轴承座|轴承|支架|安装座|固定座|底座|法兰|齿轮|锥齿轮|齿条|带轮|同步轮|链轮|联轴器|丝杠|螺母|螺栓|螺钉|垫圈|铜柱|弹簧|卡簧|外壳|机壳|盒子|上盖|底盘|车轮|风扇|比色皿座|比色皿|离心管架|培养皿架|面包板|定植篮|文丘里|过滤器|三通|弯头|漏斗|瓶盖|挂钩|拉手|花盆)/;

  const compoundParts = cleanPartQuerySubject(firstClause)
    .split(/\s*(?:和|与|以及|连同|配套|加上|再加|并配|\+)\s*/)
    .map((s) => cleanPartQuerySubject(s.replace(/^(?:它的|配套的|对应的|专用)/, '')))
    .filter((s) => s.length >= 2 && partNounRe.test(s));

  if (compoundParts.length >= 2) {
    // Propagate leading model code (e.g. "42BYG", "608ZZ", "SG90", "DN25") to dependent sub-components
    const modelPrefixMatch = /\b([A-Za-z]{1,6}\d{1,4}[A-Za-z0-9-]*|\d{2,4}[A-Za-z]{2,5}\d*)\b/.exec(
      compoundParts[0]
    );
    const sharedModelCode = modelPrefixMatch ? modelPrefixMatch[1].toUpperCase() : '';

    compoundParts.slice(0, 3).forEach((comp, idx) => {
      const hasOwnCode = /\b([A-Za-z]{1,6}\d{1,4}|\d{2,4}[A-Za-z]{2,5})\b/.test(comp);
      const enrichedQuery =
        idx > 0 && sharedModelCode && !hasOwnCode ? `${sharedModelCode} ${comp}` : comp;
      subComponents.push({
        name: comp,
        role: idx === 0 ? 'primary' : 'secondary',
        vaultQuery: enrichedQuery,
      });
    });
  } else {
    subComponents.push({
      name: coreSubject,
      role: 'primary',
      vaultQuery: parsedMd.isMarkdownTemplate ? `${parsedMd.partName} ${parsedMd.structureRaw}` : baseText,
    });
  }

  // Extract explicit user dimensions & normalize units to mm
  const explicitDimensions: ExtractedUserDimension[] = [];
  const seenDimKeys = new Set<string>();
  const addDim = (key: string, label: string, valMm: number, suffix = 'mm') => {
    if (!Number.isFinite(valMm) || valMm <= 0 || seenDimKeys.has(key)) return;
    seenDimKeys.add(key);
    const rounded = Math.round(valMm * 1000) / 1000;
    explicitDimensions.push({
      key,
      label,
      valueMm: rounded,
      valueText: suffix ? `${rounded} ${suffix}` : String(rounded),
    });
  };

  const tripleMatch =
    /(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|inch|英寸)?/i.exec(
      baseText
    );
  if (tripleMatch) {
    const lx = toMm(tripleMatch[1], tripleMatch[4]);
    const wy = toMm(tripleMatch[2], tripleMatch[4]);
    const hz = toMm(tripleMatch[3], tripleMatch[4]);
    seenDimKeys.add('envelope_3d');
    explicitDimensions.push({
      key: 'envelope_3d',
      label: '三维包络尺寸 (X×Y×Z)',
      valueMm: lx,
      valueText: `${lx} × ${wy} × ${hz} mm`,
    });
  }

  const namedPatterns: Array<[string, string, RegExp, string]> = [
    ['length', '长度 (L)', /(?:总?长|长度|机身长)\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|inch|英寸)?/i, 'mm'],
    ['width', '宽度 (W)', /(?:总?宽|宽度|边长)\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|inch|英寸)?/i, 'mm'],
    ['height', '高度 (H)', /(?:总?高|高度|中心高)\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|inch|英寸)?/i, 'mm'],
    ['outer_d', '外径 (OD)', /(?:总?外径|法兰外径|大径|盘径|口径)\s*[=:：ØøΦφ约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|inch|英寸)?/i, 'mm'],
    ['inner_d', '内径/通孔径 (ID)', /(?:内径|内孔径?|中心(?:贯穿|通)?孔\s*(?:直径)?|通孔直径|孔径)\s*[=:：ØøΦφ约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|inch|英寸)?/i, 'mm'],
    ['shaft_d', '轴径', /(?:输出轴径|电机轴径|轴径)\s*[=:：ØøΦφ约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i, 'mm'],
    ['shaft_l', '轴伸长度', /(?:输出轴长|轴伸长|轴长)\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i, 'mm'],
    ['thickness', '厚度/壁厚', /(?:板厚|壁厚|法兰厚|厚度)\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i, 'mm'],
    ['hole_pitch', '孔距/分度圆 (PCD)', /(?:孔距|中心距|螺栓圆|分度圆|PCD)\s*[=:：ØøΦφ约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i, 'mm'],
    ['fillet_r', '圆角/倒角半径', /(?:圆角|倒角)\s*(?:半径)?\s*r?\s*[=:：约为]?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?/i, 'mm'],
    ['gear_mod', '齿轮模数 (m)', /模数\s*m?\s*[=:：约为]?\s*(\d+(?:\.\d+)?)/i, ''],
    ['teeth_n', '齿数 (z)', /(\d+)\s*齿|齿数\s*z?\s*[=:：约为]?\s*(\d+)/i, '齿'],
    ['path_len', '光学光程', /(\d+(?:\.\d+)?)\s*(?:mm|毫米)\s*(?:石英|玻璃|光学)?比色皿|光程\s*[=:：约为]?\s*(\d+(?:\.\d+)?)/i, 'mm'],
  ];
  for (const [k, label, re, unitSuffix] of namedPatterns) {
    const m = re.exec(baseText);
    if (m) {
      const numVal = k === 'teeth_n' || k === 'path_len' ? Number(m[1] || m[2]) : toMm(m[1], m[2]);
      addDim(k, label, numVal, unitSuffix);
    }
  }

  for (const tm of baseText.matchAll(/\b(M(?:1\.6|2|2\.5|3|4|5|6|8|10|12|14|16|20|24)(?:[×xX]\d+(?:\.\d+)?)?)\b/gi)) {
    const spec = tm[1].toUpperCase();
    if (!seenDimKeys.has(`thread_${spec}`)) {
      seenDimKeys.add(`thread_${spec}`);
      explicitDimensions.push({
        key: `thread_${spec}`,
        label: '公制螺纹/紧固接口',
        valueMm: Number(spec.slice(1).split(/[×XX]/)[0]) || 3,
        valueText: spec,
      });
    }
  }

  // Extract geometric & topological feature checklist
  const featureRequirements: string[] = [];
  const featureDetectors: Array<[RegExp, string]> = [
    [/沉头|沉孔|counterbore|countersunk/i, '阶梯沉头/锥沉孔螺钉避让特征'],
    [/腰孔|长圆孔|腰型孔|调节槽|slot/i, '长圆腰型安装调节孔 (hull 双圆柱成型)'],
    [/加强筋|三角筋|肋板|rib|gusset/i, '直角三角形抗弯加强筋 (双向嵌入底板与立板 ≥0.2mm)'],
    [/d型轴|d轴|扁位|d-shaft/i, 'D 型防打滑扁位轴/轴孔配合面'],
    [/圆角|倒角|chamfer|fillet/i, '平滑边缘圆角/导向倒角过渡 (优先 offset + linear_extrude)'],
    [/散热|通风|格栅|百叶|vent/i, '阵列条形散热通风槽孔'],
    [/六角槽|嵌螺母|螺母槽/i, '正六边形防转嵌螺母沉槽 ($fn=6, 外接圆 d=(S+0.25)/cos(30))'],
    [/螺纹|外六角|瓶盖|丝杠/i, '螺旋牙纹/环形梯形齿廓特征'],
    [/镂空|减重/i, '对称结构减重镂空窗'],
    [/止口|挡肩|台阶/i, '同轴定位止口台阶 / 防脱落限位挡肩'],
  ];
  for (const [re, desc] of featureDetectors) {
    if (re.test(baseText)) featureRequirements.push(desc);
  }
  if (featureRequirements.length === 0) {
    featureRequirements.push('主体结构水密闭合，孔系与接口轴线对称布置');
  }

  const missingKeyAspects: string[] = [];
  if (explicitDimensions.length === 0) {
    missingKeyAspects.push('用户未显式给定毫米数值，需由内置标准模板库与联网百科自动补全标准工程尺寸');
  }
  if (!seenDimKeys.has('thickness')) {
    missingKeyAspects.push('未显式指定壁厚，按结构强度自动配置工程标准壁厚 (≥2.4~3.2mm)');
  }

  const vaultQueries = subComponents.map((c) => c.vaultQuery);
  const webQueries = Array.from(
    new Set(
      subComponents
        .map((c) => cleanPartQuerySubject(c.vaultQuery).slice(0, 36))
        .filter((q) => q.length >= 2)
    )
  ).slice(0, 2);

  return {
    rawInput: raw,
    coreSubject,
    inferredDomain: mapDomainLabel(`${parsedMd.domainRaw} ${baseText}`),
    isMultiPartAssembly,
    subComponents,
    featureRequirements,
    explicitDimensions,
    missingKeyAspects,
    vaultQueries,
    webQueries,
  };
}

/**
 * Stage 2: Automatically synthesizes a complete, conflict-reconciled `# 自动合成建模规格书`
 * combining decomposed user requirements, high-speed invoked Built-in Template Vault code & parameters,
 * authoritative hardware specs, and filtered online search results.
 */
export function synthesizeModelingSpecification(options: {
  rawPrompt: string;
  mode: 'scene' | 'part' | 'edit';
  decomposed?: DecomposedModelingRequest;
  ragBundle?: MechanicalRagBundle | null;
  hardwareSpecs?: HardwareSpecEntry[];
  webResult?: PartWebSearchResult | null;
  isSimpleCenteredPlate?: boolean;
}): SynthesizedModelingSpecification {
  const {
    rawPrompt,
    mode,
    ragBundle = null,
    hardwareSpecs = [],
    webResult = null,
    isSimpleCenteredPlate = false,
  } = options;
  const decomposed = options.decomposed || decomposeUserModelingRequest(rawPrompt, mode);
  const matchedTemplates = ragBundle?.templateMaterials || [];
  const primaryTemplate = matchedTemplates[0] || null;
  const effectiveDomain = primaryTemplate ? primaryTemplate.entry.domain : decomposed.inferredDomain;
  const domainLabel = SCAD_PART_DOMAINS[effectiveDomain].label;

  // Reconcile parameters with strict priority: User Explicit > Built-in Vault Standard > Web Verified > Default
  const resolvedParameters: ResolvedSpecParameter[] = [];
  const coveredConcepts = new Set<string>();

  for (const ud of decomposed.explicitDimensions) {
    resolvedParameters.push({
      label: ud.label,
      varHint: ud.key,
      valueText: ud.valueText,
      source: '用户指定',
    });
    coveredConcepts.add(ud.key);
  }

  if (primaryTemplate) {
    for (const [pKey, pVal] of Object.entries(primaryTemplate.effectiveParams)) {
      const wasOverridden = primaryTemplate.overriddenKeys.includes(pKey);
      resolvedParameters.push({
        label: `${primaryTemplate.entry.name.split('(')[0].trim()} · ${pKey}`,
        varHint: pKey,
        valueText: `${pVal}${/(?:_n|teeth|lobes|spokes|coils|cols|rows|wells|ports|grid_|is_|branch_)/.test(pKey) ? '' : ' mm'}`,
        source: wasOverridden ? '用户指定' : '内置模板标准',
      });
    }
  }

  // Only fill remaining uncovered dimensions from Web Search (never let noisy web scrapes clobber matched vault standards!)
  if (webResult && webResult.extractedParams && webResult.extractedParams.length > 0 && !primaryTemplate) {
    for (const wp of webResult.extractedParams) {
      if (!coveredConcepts.has(wp.key)) {
        coveredConcepts.add(wp.key);
        resolvedParameters.push({
          label: wp.label,
          varHint: wp.key,
          valueText: wp.valueText,
          source: '联网检索',
        });
      }
    }
  }

  if (resolvedParameters.length === 0) {
    resolvedParameters.push({
      label: '默认基准壁厚与公差',
      varHint: 'wall_t / clearance',
      valueText: '最小壁厚 2.8 mm，配合孔公差 +0.25 mm',
      source: '工程默认',
    });
  }

  // Coordinate & Boolean CSG Topology Plan
  const coordinatePlan: string[] = isSimpleCenteredPlate
    ? [
        '坐标系锚点：单块对称平板以原点 `[0, 0, 0]` 为几何中心，主体 `cube(..., center=true)` 与通孔减料 `cylinder(..., center=true)` 统一居中对齐，严禁额外添加半板厚 Z 偏移。',
        '贯穿减料：通孔圆柱高度取 `板厚 + 2 mm`，确保上下端面彻底切穿无盲底。',
      ]
    : [
        '坐标系锚点：零件主底面平贴 `Z = 0` 基准面（XY 轴向尽量关于 `[0, 0]` 对称），主体向上沿 `+Z` 生长；同一布尔组合内严禁混用未换算偏移的 `center=true` 与 `center=false`。',
        `连通性铁律：${decomposed.isMultiPartAssembly ? '多部件装配体各子模块按真实装配接触面精确对位贴合' : '单零件所有凸台、端盖、加强筋、耳翼必须向母体内部延伸重叠 `ov = 0.2~0.25 mm`，确保 `union()` 融合为唯一连通水密实体（0 悬空孤岛）'}。`,
        '防共面减料：所有 `difference()` 通孔、开槽、沉孔的减料体必须超出被切表面至少 `eps = 0.05~0.1 mm`（总切深 `+ 0.2 mm`），杜绝零厚度共面残膜。',
        '直径半径核验：`cylinder(h = ..., d = 直径)` 显式使用命名参数 `d =` 表示直径（切勿把直径数值误传给半径 `r =` 导致尺寸放大两倍）。',
      ];

  const webSummaryNotes: string[] = [];
  if (webResult && webResult.ok) {
    if (webResult.standards && webResult.standards.length > 0) {
      webSummaryNotes.push(`检索标准号：${webResult.standards.slice(0, 3).join(' / ')}`);
    }
    if (webResult.extractedParams && webResult.extractedParams.length > 0) {
      webSummaryNotes.push(
        `联网核验尺寸：${webResult.extractedParams.map((p) => `${p.label}=${p.valueText}`).join('，')}`
      );
    }
    for (const sn of (webResult.snippets || []).slice(0, 2)) {
      webSummaryNotes.push(`[${sn.sourceName} · ${sn.title}] ${sn.summary.slice(0, 160)}`);
    }
  }

  const title = primaryTemplate
    ? `${decomposed.coreSubject}（匹配母版：${primaryTemplate.entry.name}）`
    : decomposed.coreSubject;

  const lines: string[] = [];
  lines.push(`# 自动合成建模规格书`);
  lines.push(`- **建模目标**：${decomposed.coreSubject}（输出模式：${mode === 'part' ? '单 module 参数化库零件' : mode === 'edit' ? '现有脚本增量精修' : '完整可渲染参数化模型'}）`);
  lines.push(`- **所属领域**：${domainLabel}`);
  lines.push(
    `- **需求结构分解**：${decomposed.subComponents
      .map((c, i) => `${i + 1}. ${c.name}${c.role === 'primary' ? '[主结构]' : '[协同子件]'}`)
      .join('；')} | 特征要求：${decomposed.featureRequirements.join('；')}`
  );

  lines.push(`- **核定工程尺寸参数表 (单位 mm，优先级：用户指定 > 内置标准模板 > 联网检索)**：`);
  for (const rp of resolvedParameters.slice(0, 14)) {
    lines.push(`  - \`${rp.varHint}\` (${rp.label}) = **${rp.valueText}** [${rp.source}]`);
  }

  if (primaryTemplate) {
    lines.push(`- **内置模板工程准则**：${primaryTemplate.entry.standard} — ${primaryTemplate.entry.mechanicalKnowledge}`);
  }
  const isStandaloneCoreBody = Boolean(
    primaryTemplate &&
      CORE_BODY_ARCHETYPES.has(primaryTemplate.entry.archetypeId) &&
      !decomposed.isMultiPartAssembly
  );
  const filteredHardwareSpecs = isStandaloneCoreBody
    ? hardwareSpecs.filter(
        (hs) =>
          ![
            'sim_motor_servo_coupling',
            'nema17_stepper',
            '28byj48_stepper',
            'tt_gear_motor',
            'n20_370_775_dc_motor',
            'sg90_servo',
            'mg996r_std_servo',
            'ball_bearings',
          ].includes(hs.id)
      )
    : hardwareSpecs;
  if (filteredHardwareSpecs.length > 0) {
    for (const hs of filteredHardwareSpecs.slice(0, 2)) {
      lines.push(`- **权威接口公差 (${hs.title})**：${hs.specText}`);
    }
  }
  if (webSummaryNotes.length > 0) {
    lines.push(`- **互联网检索补充说明**：${webSummaryNotes.join('；')}`);
  }

  lines.push(`- **三维坐标与布尔拓扑规划**：`);
  for (const cp of coordinatePlan) {
    lines.push(`  - ${cp}`);
  }

  const specMarkdown = lines.join('\n');

  const compactRepairSpec = [
    `【建模目标】${decomposed.coreSubject}`,
    `【原始需求】${rawPrompt.trim()}`,
    `【核心定标参数】${resolvedParameters
      .slice(0, 10)
      .map((p) => `${p.varHint}=${p.valueText}`)
      .join(', ')}`,
    coordinatePlan[0],
    coordinatePlan[1] || '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    title,
    mode,
    decomposed,
    resolvedParameters,
    coordinatePlan,
    matchedTemplates,
    webSummaryNotes,
    specMarkdown,
    compactRepairSpec,
  };
}

/**
 * Converts a built-in template entry into a human-readable Markdown Specification summary.
 */
export function buildMarkdownSpecFromVaultEntry(entry: ScadPartTemplateEntry): string {
  const domainLabel = SCAD_PART_DOMAINS[entry.domain].label;
  const paramPairs = Object.entries(entry.params)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');

  return `# 零件建模规格书
- **零件名称**：${entry.name}（标准：${entry.standard}）
- **所属领域**：${domainLabel}
- **外形尺寸(mm)**：${entry.dimsSummary}（核心参数：${paramPairs}）
- **主结构特征**：遵循 ${entry.category} 标准三维拓扑结构，底面平齐，所有凸台加强筋重叠≥0.2mm确保单一水密实体
- **孔位与接口(mm)**：按 ${entry.standard} 布置配合孔位、挡肩或连接接口
- **壁厚与公差(mm)**：${entry.mechanicalKnowledge}
- **参数化要求**：顶部提供分组可调参数注释，单位严格为毫米(mm)`;
}

/**
 * Synthesizes a structured Markdown Modeling Specification from arbitrary free-text input
 * using requirement decomposition, the built-in code vault, and optional web search results.
 */
export function convertFreeTextToMarkdownSpec(
  freeText: string,
  webResult?: PartWebSearchResult | null
): string {
  const decomposed = decomposeUserModelingRequest(freeText, 'scene');
  const ragBundle = retrieveMechanicalRagForPrompt(freeText, 'scene', 2, decomposed.vaultQueries);
  const spec = synthesizeModelingSpecification({
    rawPrompt: freeText,
    mode: 'scene',
    decomposed,
    ragBundle,
    webResult,
  });
  return spec.specMarkdown;
}
