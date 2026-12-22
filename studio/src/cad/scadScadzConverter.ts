/**
 * Bidirectional OpenSCAD (.scad) <-> Single-File Project (.scadz) Converter
 * & Multi-Object Disassemblable Assembly Decomposer (Algorithmic AST/CSG + AI Semantic Modes).
 *
 * Key capabilities:
 * 1. `scadToScadz(scadSource, options)`: Converts any `.scad` script into a `.scadz` project archive
 *    whose 3D parts are decomposed into independent, colored, selectable, disassemblable `ScadPlacement` objects.
 * 2. `scadzToScad(scadzBytes, options)` / `convertDesignToStandaloneScad(design, options)`:
 *    Converts any `.scadz` archive or live `CadProjectDesign` into a 100% standalone, single-file `.scad` script
 *    (inlining all part modules with safe lexical variable scoping and optional lossless `@scadz-part` markers).
 * 3. `decomposeScadToDisassemblableDesign`: Scope-aware assembly and CSG decomposer.
 * 4. `decomposeScadWithAi`: Uses local Nanbeige4.3-3B (Deep Thinking) or remote OpenAI-compatible LLM
 *    to semantically refactor monolithic `.scad` scripts into named disassemblable sub-part modules.
 */

import {
  createEmptyCadDesign,
  shapePrimitiveCall,
  type CadExtraPartFile,
  type CadProjectDesign,
  type ScadPlacement,
} from './model';
import {
  buildScadzArchive,
  parseScadzArchive,
  type ScadzBuildOptions,
} from './scadzArchiveCore';
import { BUILTIN_SCAD_PARTS, builtinPartFiles } from './scadLibrary';
import { SIM_ACTUATOR_LIB_SOURCE } from './simActuatorParts';
import { SCAD_COMPONENT_HEADER, splitScadArguments, stripScadComments } from './scadSyntax';
import type { ScadAiConfig } from './scadAiService';
import {
  type ScadConstEnv, createDefaultConstEnv, cloneConstEnv,
  evalScadNumericExpr, evalScadBoolCondition, recordConstAssignment,
} from './scadConstants';
export { evalScadNumericExpr } from './scadConstants';

export type ScadSplitGranularity = 'smart' | 'fine' | 'single';
export type ScadHoleMode = 'baked_in_parts' | 'detachable_holes';
export type ScadExplosionMode = 'assembled' | 'axial_z' | 'radial_xy' | 'grid_layout';

export interface PartLocalBounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  cx: number;
  cy: number;
  cz: number;
}

export interface ScadToScadzOptions {
  title?: string;
  fileName?: string;
  granularity?: ScadSplitGranularity;
  holeMode?: ScadHoleMode;
  explosionMode?: ScadExplosionMode;
  explosionDistanceMm?: number;
  maxParts?: number;
  /** Choose callable module roots explicitly instead of inferring them from the active scene. */
  entryModules?: readonly string[];
  /** Preserve these subassemblies as individual parts even in fine mode. */
  atomicModules?: readonly string[];
  /** Virtual files indexed by path relative to the entry script's directory. */
  scadFiles?: Readonly<Record<string, string>>;
  /** Fail on a missing, recursive or excessively deep source reference. */
  strictDependencies?: boolean;
  /** Resolve include/use paths relative to the entry script, including nested libraries. */
  resolveInclude?: (relPath: string) => string | null | undefined;
  /** Optional resolver to rewrite relative `import("relPath.stl")` asset paths */
  resolveAssetPath?: (relPath: string) => string | null | undefined;
  /** Optional precomputed 3D local mesh bounds map (by placement id or file) for centroid-accurate explosion */
  partBounds?: ReadonlyMap<string, PartLocalBounds>;
}

export interface DecomposedPartSummary {
  id: string;
  label: string;
  file: string;
  color: string;
  hole: boolean;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export type ScadDecompositionStrategy =
  | 'roundtrip_markers'
  | 'multi_top_calls'
  | 'module_csg_split'
  | 'single_solid_plus_holes'
  | 'ai_semantic_split'
  | 'module_library'
  | 'single_wrapped';

export interface ScadDecompositionResult {
  design: CadProjectDesign;
  /** Unexploded original assembled placements (used for real-time explosion slider & 0mm reassembly reset) */
  basePlacements: ScadPlacement[];
  strategyUsed: ScadDecompositionStrategy;
  summary: string;
  partSummaries: DecomposedPartSummary[];
}

interface ScadStatementNode {
  raw: string;
  leadingComment: string;
  inlineComment?: string;
  /** Original leaf for naming when a private scope wrapper carries its bindings. */
  labelSource?: string;
  /** Remaining number of instances a nested loop inside this unrolled iteration may produce. */
  unrollBudget?: number;
}

interface ParsedModuleDef {
  name: string;
  paramsRaw: string;
  params: Array<{ name: string; defaultExpr?: string }>;
  bodyRaw: string;
  fullRaw: string;
  leadingComment: string;
  isBraced: boolean;
}

interface ScadGlobalSymbol {
  name: string;
  raw: string;
  kind: 'var' | 'func';
}

interface ParsedScadProgram {
  directives: string[];
  globals: string[];
  globalSymbols: ScadGlobalSymbol[];
  constEnv: ScadConstEnv;
  modules: Map<string, ParsedModuleDef>;
  moduleOrder: ParsedModuleDef[];
  calls: ScadStatementNode[];
  customizerLabels: Map<string, string>;
  nonGeomModules: Set<string>;
}

interface RoundtripMarkerMeta {
  id?: string;
  file?: string;
  label?: string;
  call?: string;
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  color?: string;
  hole?: boolean;
  explodeVec?: [number, number, number];
}

export const ROUNDTRIP_PART_MARKER = '// @scadz-part ';

const NAMED_CSS_COLORS: Record<string, string> = {
  red: '#f03e3e',
  tomato: '#ff6347',
  orange: '#f76707',
  gold: '#fab005',
  yellow: '#f59f00',
  green: '#37b24d',
  limegreen: '#51cf66',
  teal: '#12b886',
  cyan: '#15aabf',
  deepskyblue: '#339af0',
  dodgerblue: '#1c7ed6',
  blue: '#228be6',
  navy: '#1864ab',
  purple: '#7048e8',
  violet: '#ae3ec9',
  magenta: '#e64980',
  pink: '#f06595',
  silver: '#adb5bd',
  gray: '#868e96',
  grey: '#868e96',
  dimgray: '#495057',
  black: '#343a40',
  white: '#e9ecef',
  steelblue: '#4682b4',
  slategray: '#708090',
};

export const DISASSEMBLY_PALETTE = [
  '#3b82f6', // royal blue
  '#f59e0b', // amber
  '#10b981', // emerald
  '#ef4444', // red
  '#8b5cf6', // violet
  '#06b6d4', // cyan
  '#f97316', // orange
  '#ec4899', // pink
  '#14b8a6', // teal
  '#6366f1', // indigo
  '#84cc16', // lime
  '#eab308', // yellow
  '#0ea5e9', // sky
  '#d946ef', // fuchsia
  '#22c55e', // green
  '#fb7185', // rose
];

const COMMON_PART_MODULE_NAMES: Record<string, string> = {
  base: '底座',
  base_integrated_base_all: '一体机座',
  chassis: '底盘车架',
  frame: '机架',
  body: '躯干',
  head: '头部',
  head_body: '头壳主体',
  head_cap: '头壳顶盖',
  head_phone_base: '头部舵机底座',
  head_top_cover: '头部顶盖',
  head_pitch_bracket: '头部俯仰U形支架',
  head_pitch_bracket_local: '头部俯仰U形支架',
  hd_mg996_bottom_cover: '舵机改装带耳底盖',
  hd_mg996_bottom_cover_geometry: '舵机改装带耳底盖',
  hd_mg996_stator: '俯仰MG996R舵机',
  hd_mg996_single_horn: '俯仰单臂舵盘',
  head_f698z_bearing: 'F698Z法兰轴承',
  assy_phone_and_holder_front: '智能手机与前支架总成',
  foot: '脚掌',
  back_cover: '后盖',
  rear_cover: '后盖',
  front_cover: '前盖',
  top_cover: '顶盖',
  cover: '盖板',
  hood: '机罩',
  lamp: '灯罩',
  led: '指示灯',
  leg: '腿部',
  leg_mirror: '镜像狗腿',
  leg_horn: '星形舵盘',
  horn: '舵盘',
  servo: '舵机',
  mg996: 'MG996R舵机',
  assy_wgf180: 'WGF180蜗杆减速电机',
  assy_drive_side: '驱动轮与摆臂电机总成',
  assy_drive_wheel: '充气驱动轮',
  assy_rails: '2020铝合金底盘方管',
  assy_caster: '后万向轮总成',
  assy_base_pcb: '底盘主控PCB',
  assy_battery: '12V蓄电池包',
  assy_acrylic_deck: '双层亚克力底盘护板',
  assy_leadscrew: 'T8升降丝杆',
  mast_bar: '5050升降立柱',
  slider_b_box: '升降滑块',
  slider_nut_box: '丝杆螺母座',
  slider_dual_box: '双侧挂板升降滑块',
  assy_slider_bolts: '滑块紧固螺栓组',
  slider_flange_nut_visual: 'T8法兰丝杆螺母',
  arm_part_link1_hb: '大臂上闭合壳',
  arm_part_link1_qb: '大臂下闭合壳',
  arm_part_arm_j1_hb: '小臂上壳板',
  arm_part_arm_j1_qb: '小臂下壳板',
  arm_part_arm_j2_hb: '夹爪活动指上壳板',
  arm_part_arm_j2_qb: '夹爪活动指下壳板',
  arm_recessed_m3_bolts: '机械臂沉头M3螺栓组',
  assy_arm_qrcode_plate: '视觉定位二维码标牌',
  arm_claw_pad: '夹爪防滑胶垫',
  acryl_clip_print: '亚克力打印卡槽',
  acryl_lower_plate: '下层亚克力板',
  acryl_upper_plate: '上层亚克力板',
  motor: '电机',
  wheel: '车轮',
  gear: '齿轮',
  shaft: '转轴',
  bearing: '轴承',
  battery: '电池组',
  batplate: '电池固定板',
  esp_holder: '主控固定座',
  cam12_r2_board: 'CAM12-R2 视觉主控总成',
  pcb: '电路板',
  board: '控制板',
  ultrasonic: '超声波传感器',
  buzzer: '蜂鸣器',
};

export function fmtNum(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 1e9) / 1e9;
  return Object.is(r, -0) ? 0 : r;
}

function fmtScadNum(v: number): string {
  return String(fmtNum(v));
}

export function sanitizeIdent(raw: string, fallback = 'part'): string {
  const clean = raw
    .replace(/\.scad$/i, '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+/, '')
    .replace(/_+$/, '');
  if (!clean) return fallback;
  return /^[0-9]/.test(clean) ? `p_${clean}` : clean;
}

export function deterministicShortHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).padStart(4, '0').slice(-4);
}

/**
 * Splits an OpenSCAD block or file into balanced top-level statements while preserving
 * both the nearest human-readable comment above each statement (`leadingComment`) and
 * any same-line trailing comment (`inlineComment`, e.g. `servo(); // 后左`).
 * Keeps braced AND braceless `if (...) ... else if (...) ... else ...` chains together.
 */
function splitBalancedScadStatements(source: string): ScadStatementNode[] {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const results: ScadStatementNode[] = [];
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let inStr = false;
  let inLineCmt = false;
  let inBlockCmt = false;

  let stmtStart = 0;
  let pendingComments: string[] = [];
  let codeSeenInCurrent = false;
  let cmtStart = -1;

  const flushStatement = (endCodeInclusive: number, nextStartIndex: number, inlineRaw = '') => {
    const chunk = text.slice(stmtStart, endCodeInclusive + 1).trim();
    stmtStart = nextStartIndex;
    if (chunk && codeSeenInCurrent) {
      // Strip leading comment lines from `raw` so `raw` starts at the actual code token
      const cleanCode = stripLeadingCommentsOnly(chunk).trim();
      if (cleanCode) {
        const inlineCleaned = inlineRaw ? extractBestLabelFromComments([inlineRaw]) : '';
        results.push({
          raw: cleanCode,
          leadingComment: extractBestLabelFromComments(pendingComments),
          ...(inlineCleaned ? { inlineComment: inlineCleaned } : {}),
        });
      }
    }
    pendingComments = [];
    codeSeenInCurrent = false;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const nxt = text[i + 1];

    if (inLineCmt) {
      if (ch === '\n') {
        inLineCmt = false;
        if (!codeSeenInCurrent && cmtStart >= 0) {
          pendingComments.push(text.slice(cmtStart, i).trim());
        }
        cmtStart = -1;
      }
      continue;
    }
    if (inBlockCmt) {
      if (ch === '*' && nxt === '/') {
        if (!codeSeenInCurrent && cmtStart >= 0) {
          pendingComments.push(text.slice(cmtStart, i).trim());
        }
        inBlockCmt = false;
        cmtStart = -1;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }

    if (ch === '/' && nxt === '/') {
      inLineCmt = true;
      cmtStart = i + 2;
      i++;
      continue;
    }
    if (ch === '/' && nxt === '*') {
      inBlockCmt = true;
      cmtStart = i + 2;
      i++;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      codeSeenInCurrent = true;
      continue;
    }

    if (!/\s/.test(ch)) {
      if (
        !codeSeenInCurrent &&
        paren === 0 &&
        bracket === 0 &&
        brace === 0 &&
        ch === ';'
      ) {
        // Stray empty semicolon after a block `};`
        stmtStart = i + 1;
        continue;
      }
      codeSeenInCurrent = true;
    }

    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(0, bracket - 1);
    else if (ch === '{') brace++;
    else if (ch === '}') {
      brace = Math.max(0, brace - 1);
      if (paren === 0 && bracket === 0 && brace === 0) {
        // Check if this `}` closes `if (...) { ... } else ...`
        const rest = stripLeadingCommentsAndWhitespace(text.slice(i + 1));
        if (/^else(?:[\s({]|$)/.test(rest)) {
          continue;
        }
        const inlineMatch = /^[ \t]*\/\/([^\n]*)/.exec(text.slice(i + 1));
        if (inlineMatch) {
          const endOfInline = i + inlineMatch[0].length;
          flushStatement(i, endOfInline + 1, inlineMatch[1].trim());
          i = endOfInline;
        } else {
          flushStatement(i, i + 1);
        }
      }
    } else if (ch === ';' && paren === 0 && bracket === 0 && brace === 0) {
      // Also check if this `;` closes a braceless `if (...) stmt; else ...`!
      const rest = stripLeadingCommentsAndWhitespace(text.slice(i + 1));
      if (/^else(?:[\s({]|$)/.test(rest)) {
        continue;
      }
      const inlineMatch = /^[ \t]*\/\/([^\n]*)/.exec(text.slice(i + 1));
      if (inlineMatch) {
        const endOfInline = i + inlineMatch[0].length;
        flushStatement(i, endOfInline + 1, inlineMatch[1].trim());
        i = endOfInline;
      } else {
        flushStatement(i, i + 1);
      }
    }
  }

  if (stmtStart < text.length && codeSeenInCurrent) {
    const tail = stripLeadingCommentsOnly(text.slice(stmtStart)).trim();
    if (tail) {
      results.push({
        raw: tail,
        leadingComment: extractBestLabelFromComments(pendingComments),
      });
    }
  }

  return results;
}

function stripLeadingCommentsOnly(s: string): string {
  let idx = 0;
  while (idx < s.length) {
    while (idx < s.length && /\s/.test(s[idx])) idx++;
    if (s[idx] === '/' && s[idx + 1] === '/') {
      const nl = s.indexOf('\n', idx + 2);
      if (nl < 0) return '';
      idx = nl + 1;
    } else if (s[idx] === '/' && s[idx + 1] === '*') {
      const end = s.indexOf('*/', idx + 2);
      if (end < 0) return '';
      idx = end + 2;
    } else {
      break;
    }
  }
  return s.slice(idx);
}

function stripLeadingCommentsAndWhitespace(s: string): string {
  return stripLeadingCommentsOnly(s).trimStart();
}

/**
 * Strips comments and string literal contents so identifier regex scans never match words
 * inside comments or `"..."` strings.
 */
function stripScadCommentsAndStrings(source: string): string {
  let out = '';
  let inStr = false;
  let inLine = false;
  let inBlk = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const nxt = source[i + 1];
    if (inLine) {
      if (ch === '\n') {
        inLine = false;
        out += '\n';
      }
      continue;
    }
    if (inBlk) {
      if (ch === '*' && nxt === '/') {
        inBlk = false;
        i++;
        out += ' ';
      }
      continue;
    }
    if (inStr) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        inStr = false;
        out += '""';
      }
      continue;
    }
    if (ch === '/' && nxt === '/') {
      inLine = true;
      i++;
      continue;
    }
    if (ch === '/' && nxt === '*') {
      inBlk = true;
      i++;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    out += ch;
  }
  return out;
}

function extractReferencedIdentifiers(code: string): Set<string> {
  const cleaned = stripScadCommentsAndStrings(code);
  const out = new Set<string>();
  const re = /[$A-Za-z_][$\w]*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) {
    out.add(m[0]);
  }
  return out;
}

/**
 * Lexical sanity check: balanced (), [], {} outside strings and comments, and no
 * unterminated string or block comment. Statement splitting on a malformed file
 * would silently produce nonsense parts, so such input is preserved verbatim.
 */
function findLexicalProblem(source: string): string | null {
  const stack: Array<{ ch: string; line: number }> = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  let line = 1;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const nxt = source[i + 1];
    if (ch === '\n') { line++; continue; }
    if (ch === '/' && nxt === '/') {
      const nl = source.indexOf('\n', i + 2);
      if (nl < 0) break;
      i = nl - 1;
      continue;
    }
    if (ch === '/' && nxt === '*') {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) return `第 ${line} 行的块注释 /* 没有结束`;
      for (let k = i; k < end; k++) if (source[k] === '\n') line++;
      i = end + 1;
      continue;
    }
    if (ch === '"') {
      const startLine = line;
      let j = i + 1;
      for (; j < source.length; j++) {
        if (source[j] === '\\') { j++; continue; }
        if (source[j] === '\n') line++;
        if (source[j] === '"') break;
      }
      if (j >= source.length) return `第 ${startLine} 行的字符串没有结束引号`;
      i = j;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') stack.push({ ch, line });
    else if (ch === ')' || ch === ']' || ch === '}') {
      const top = stack.pop();
      if (!top) return `第 ${line} 行有多余的 ${ch}`;
      if (top.ch !== pairs[ch]) return `第 ${top.line} 行的 ${top.ch} 与第 ${line} 行的 ${ch} 不匹配`;
    }
  }
  const open = stack.pop();
  return open ? `第 ${open.line} 行的 ${open.ch} 没有闭合` : null;
}

/**
 * Counts OpenSCAD root modifiers (`!stmt`) in executable code. A `!` starts a
 * statement when it follows the file start, `;`, `{`, `}`, a call header `)`, or
 * `else`, and is not part of `!=`. Logical negation never appears there.
 */
function countRootModifiers(source: string): number {
  const code = stripScadCommentsAndStrings(source);
  let count = 0;
  for (let i = 0; i < code.length; i++) {
    if (code[i] !== '!' || code[i + 1] === '=') continue;
    let k = i - 1;
    while (k >= 0 && /[\s%#*]/.test(code[k])) k--;
    if (k < 0 || /[;{})]/.test(code[k]) || /\belse$/.test(code.slice(Math.max(0, k - 4), k + 1))) count++;
  }
  return count;
}

function extractBestLabelFromComments(comments: string[]): string {
  if (comments.length === 0) return '';

  // 1. Check for explicit structured part titles in banner blocks like `零件 3：后盖（后盖.STL）` or `外购件 G：CAM12-R2 视觉主控总成（...）`
  for (let i = 0; i < comments.length; i++) {
    const partBanner =
      /^(?:[-=*#\s]*)(?:零件|部件|组件|外购件|模块)\s*[A-Za-z0-9一二三四五六七八九十]*\s*[:：]\s*([^\n]+)/.exec(
        comments[i].trim()
      );
    if (partBanner) {
      const title = partBanner[1]
        .split(/\s{2,}|局部坐标系/)[0]
        .replace(/[（(][^）)]*(?:\.stl|局部坐标|按实拍|适配|极简)[^）)]*[）)]/gi, '')
        .trim();
      if (title.length >= 2 && title.length <= 36) {
        return title;
      }
    }
  }

  // 2. Otherwise scan from closest comment upward
  for (let i = comments.length - 1; i >= 0; i--) {
    const trimmedLine = comments[i].trim();
    if (/^[%#!*]*[$A-Za-z_][$\w]*\s*\(.*\)\s*;/.test(trimmedLine)) continue;
    // Skip pure divider lines (`====`, `----`) and section headers like `---- 车架 ----` or `===== PART DISPATCH =====`
    if (/^[-=*#]{3,}\s*$/.test(trimmedLine)) continue;
    if (/^[-=]{2,}\s*[^-=]+\s*[-=]{2,}$/.test(trimmedLine)) continue;

    const raw = trimmedLine
      .replace(/^[-=*#\s§①②③④⑤⑥⑦⑧⑨⑩0-9.)、:：]+/, '')
      .replace(/[-=*#\s]+$/, '')
      .trim();
    if (!raw || raw.startsWith('@scadz-') || raw.startsWith('[')) continue;
    if (/^(?:PART\s*DISPATCH|ASSEMBLY|零件分发|整机总装配|渲染入口|入口)$/i.test(raw)) continue;
    // Strip parenthetical coordinate notes like `（底面平贴 Z=0，XY 中心 [0,0]）`
    const concise = raw
      .replace(/[（(][^）)]*(?:Z\s*=|XY|mm|d\s*=|eps|ov|difference|union|center|\.stl|局部坐标|PART\s*DISPATCH)[^）)]*[）)]/gi, '')
      .split(/[；;。｜|]|\s{3,}/)[0]
      .trim();
    if (concise.length >= 2 && concise.length <= 36) {
      return concise;
    }
    if (raw.length >= 2) {
      return raw.slice(0, 32).trim();
    }
  }
  return '';
}

function evalScadVector3(
  vecExpr: string,
  env: ReadonlyMap<string, number>,
  vecs?: ReadonlyMap<string, number[]>
): [number, number, number] | null {
  const trimmed = stripScadComments(vecExpr).trim();
  if (/^[$A-Za-z_][$\w]*$/.test(trimmed) && vecs?.has(trimmed)) {
    const arr = vecs.get(trimmed)!;
    if (arr.length >= 2 && arr.length <= 3) {
      return [fmtNum(arr[0]), fmtNum(arr[1]), fmtNum(arr[2] ?? 0)];
    }
  }
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null;
  const parts = splitScadArguments(trimmed.slice(1, -1));
  if (parts.length < 2 || parts.length > 3) return null;
  const x = evalScadNumericExpr(parts[0], env, vecs);
  const y = evalScadNumericExpr(parts[1], env, vecs);
  const z = parts.length === 3 ? evalScadNumericExpr(parts[2], env, vecs) : 0;
  if (x === null || y === null || z === null) return null;
  return [fmtNum(x), fmtNum(y), fmtNum(z)];
}

function rgbArrayToHex(r: number, g: number, b: number): string {
  const maxComp = Math.max(r, g, b);
  const toHex = (c: number) => {
    const scaled =
      maxComp <= 1.001
        ? Math.round(Math.max(0, Math.min(1, c)) * 255)
        : Math.round(Math.max(0, Math.min(255, c)));
    return scaled.toString(16).padStart(2, '0');
  };
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function parseColorHexString(valRaw: string): string | null {
  const val = valRaw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val.toLowerCase();
  if (/^#[0-9a-fA-F]{8}$/.test(val)) return val.slice(0, 7).toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(val)) {
    const [, r, g, b] = val;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return NAMED_CSS_COLORS[val.toLowerCase()] || null;
}

function parseColorArg(argRaw: string, constEnv: ScadConstEnv): string | null {
  const trimmed = stripScadComments(argRaw).trim();
  const firstArg = splitScadArguments(trimmed)[0]?.trim() || '';
  if (!firstArg) return null;

  const strMatch = /^"([^"]+)"$/.exec(firstArg);
  if (strMatch) {
    return parseColorHexString(strMatch[1]);
  }

  // Variable reference: `color(col_base)` or `color(col_alu)`
  if (/^[$A-Za-z_][$\w]*$/.test(firstArg)) {
    if (constEnv.strs.has(firstArg)) {
      return parseColorHexString(constEnv.strs.get(firstArg)!);
    }
    if (constEnv.vecs.has(firstArg)) {
      const v = constEnv.vecs.get(firstArg)!;
      if (v.length >= 3) return rgbArrayToHex(v[0], v[1], v[2]);
    }
  }

  if (firstArg.startsWith('[') && firstArg.endsWith(']')) {
    const comps = splitScadArguments(firstArg.slice(1, -1));
    if (comps.length >= 3) {
      const r = evalScadNumericExpr(comps[0], constEnv.nums, constEnv.vecs);
      const g = evalScadNumericExpr(comps[1], constEnv.nums, constEnv.vecs);
      const b = evalScadNumericExpr(comps[2], constEnv.nums, constEnv.vecs);
      if (r !== null && g !== null && b !== null) {
        return rgbArrayToHex(r, g, b);
      }
    }
  }
  return null;
}

function findMatchingDelimiter(
  s: string,
  openIndex: number,
  openChar: '(' | '{',
  closeChar: ')' | '}'
): number {
  let depth = 1;
  let inStr = false;
  let inLine = false;
  let inBlk = false;
  for (let i = openIndex + 1; i < s.length; i++) {
    const ch = s[i];
    const nxt = s[i + 1];
    if (inLine) {
      if (ch === '\n') inLine = false;
      continue;
    }
    if (inBlk) {
      if (ch === '*' && nxt === '/') {
        inBlk = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '/' && nxt === '/') {
      inLine = true;
      i++;
      continue;
    }
    if (ch === '/' && nxt === '*') {
      inBlk = true;
      i++;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Strips leading OpenSCAD statement modifiers (`*` disable, `%` background, `#` debug, `!` root).
 */
function stripLeadingScadModifiers(stmtRaw: string): { disabled: boolean; stripped: string } {
  let s = stripLeadingCommentsAndWhitespace(stmtRaw);
  let disabled = false;
  while (s.length > 0) {
    if ((s[0] === '*' && s[1] !== '/') || s[0] === '%') {
      disabled = true;
      s = stripLeadingCommentsAndWhitespace(s.slice(1));
    } else if (s[0] === '#') {
      s = stripLeadingCommentsAndWhitespace(s.slice(1));
    } else {
      break;
    }
  }
  return { disabled, stripped: s };
}

/**
 * Recursive-descent consumer for a single OpenSCAD statement according to OpenSCAD grammar:
 * `{ stmt* }` | `if (cond) stmt [else stmt]` | `[!#%*]* id(args) (; | stmt)`.
 */
function consumeSingleScadStatement(source: string): { stmt: string; rest: string } | null {
  const s = stripLeadingCommentsAndWhitespace(source);
  if (!s) return null;

  if (s.startsWith('{')) {
    const closeBrace = findMatchingDelimiter(s, 0, '{', '}');
    if (closeBrace < 0) return null;
    return {
      stmt: s.slice(0, closeBrace + 1),
      rest: s.slice(closeBrace + 1),
    };
  }

  const ifMatch = /^if\s*\(/.exec(s);
  if (ifMatch) {
    const openParen = s.indexOf('(', 2);
    const closeParen = findMatchingDelimiter(s, openParen, '(', ')');
    if (closeParen < 0) return null;
    const afterCond = s.slice(closeParen + 1);
    const thenConsumed = consumeSingleScadStatement(afterCond);
    if (!thenConsumed) return null;

    const afterThenTrim = stripLeadingCommentsAndWhitespace(thenConsumed.rest);
    if (/^else(?:[\s({]|$)/.test(afterThenTrim)) {
      const afterElseKw = afterThenTrim.slice(4);
      const elseConsumed = consumeSingleScadStatement(afterElseKw);
      if (!elseConsumed) return null;
      const consumedLen = s.length - elseConsumed.rest.length;
      return {
        stmt: s.slice(0, consumedLen),
        rest: elseConsumed.rest,
      };
    }

    const consumedLen = s.length - thenConsumed.rest.length;
    return {
      stmt: s.slice(0, consumedLen),
      rest: thenConsumed.rest,
    };
  }

  // Strip optional leading modifiers (`%`, `#`, `!`, `*`) before call instantiation
  let idx = 0;
  while (idx < s.length && (s[idx] === '%' || s[idx] === '#' || s[idx] === '!' || (s[idx] === '*' && s[idx + 1] !== '/') || /\s/.test(s[idx]))) {
    idx++;
  }
  const afterMod = s.slice(idx);
  const idMatch = /^([$A-Za-z_][$\w]*)\s*\(/.exec(afterMod);
  if (idMatch) {
    const openParen = idx + afterMod.indexOf('(', idMatch[1].length);
    const closeParen = findMatchingDelimiter(s, openParen, '(', ')');
    if (closeParen < 0) return null;
    const afterParen = stripLeadingCommentsAndWhitespace(s.slice(closeParen + 1));
    if (afterParen.startsWith(';')) {
      const semiOffset = s.length - afterParen.length + 1;
      return {
        stmt: s.slice(0, semiOffset),
        rest: s.slice(semiOffset),
      };
    }
    const childConsumed = consumeSingleScadStatement(s.slice(closeParen + 1));
    if (!childConsumed) return null;
    const consumedLen = s.length - childConsumed.rest.length;
    return {
      stmt: s.slice(0, consumedLen),
      rest: childConsumed.rest,
    };
  }

  // Fallback balanced scan to `;`
  const fallbackStmts = splitBalancedScadStatements(s);
  if (fallbackStmts.length > 0) {
    return { stmt: fallbackStmts[0].raw, rest: '' };
  }
  return null;
}

/**
 * Parses a complete `if (cond) thenStmt [else elseStmt]` statement.
 */
function parseLeadingIfStatement(stmtRaw: string): {
  cond: string;
  thenInner: string;
  elseInner: string | null;
} | null {
  const s = stripLeadingCommentsAndWhitespace(stmtRaw);
  if (!/^if\s*\(/.test(s)) return null;
  const openParen = s.indexOf('(', 2);
  const closeParen = findMatchingDelimiter(s, openParen, '(', ')');
  if (closeParen < 0) return null;

  const cond = s.slice(openParen + 1, closeParen).trim();
  const thenConsumed = consumeSingleScadStatement(s.slice(closeParen + 1));
  if (!thenConsumed) return null;

  const unwrapCompoundBraces = (frag: string): string => {
    const t = stripLeadingCommentsAndWhitespace(frag).trim();
    if (t.startsWith('{')) {
      const cb = findMatchingDelimiter(t, 0, '{', '}');
      if (cb === t.length - 1) return t.slice(1, cb);
    }
    return t;
  };

  const afterThen = stripLeadingCommentsAndWhitespace(thenConsumed.rest);
  if (!afterThen || afterThen === ';') {
    return {
      cond,
      thenInner: unwrapCompoundBraces(thenConsumed.stmt),
      elseInner: null,
    };
  }

  if (/^else(?:[\s({]|$)/.test(afterThen)) {
    const elseConsumed = consumeSingleScadStatement(afterThen.slice(4));
    if (!elseConsumed) return null;
    const trailing = stripLeadingCommentsAndWhitespace(elseConsumed.rest).replace(/^;\s*/, '').trim();
    if (trailing !== '') return null;
    return {
      cond,
      thenInner: unwrapCompoundBraces(thenConsumed.stmt),
      elseInner: unwrapCompoundBraces(elseConsumed.stmt),
    };
  }

  return null;
}

/**
 * Parses a leading OpenSCAD call header `name(args...)` and returns `{ name, argsRaw, rest }`.
 * Handles both `union() { ... }` and chained transforms `translate([...]) rotate([...]) cube(...);`.
 */
function matchLeadingCall(stmtRaw: string): {
  name: string;
  argsRaw: string;
  rest: string;
  isBlock: boolean;
  blockInner: string;
} | null {
  const s = stripLeadingCommentsAndWhitespace(stmtRaw);
  const idMatch = /^([$A-Za-z_][$\w]*)\s*\(/.exec(s);
  if (!idMatch || idMatch[1] === 'if' || idMatch[1] === 'module' || idMatch[1] === 'function') {
    if (!idMatch || idMatch[1] === 'if') return null;
  }
  const name = idMatch[1];
  const openParen = s.indexOf('(', idMatch[1].length);
  if (openParen < 0) return null;

  const closeParen = findMatchingDelimiter(s, openParen, '(', ')');
  if (closeParen < 0) return null;

  const argsRaw = s.slice(openParen + 1, closeParen).trim();
  const rest = stripLeadingCommentsAndWhitespace(s.slice(closeParen + 1));

  if (rest.startsWith('{')) {
    const closeBrace = findMatchingDelimiter(rest, 0, '{', '}');
    if (closeBrace > 0 && rest.slice(closeBrace + 1).replace(/;\s*$/, '').trim() === '') {
      return {
        name,
        argsRaw,
        rest,
        isBlock: true,
        blockInner: rest.slice(1, closeBrace),
      };
    }
  }

  return {
    name,
    argsRaw,
    rest,
    isBlock: false,
    blockInner: '',
  };
}

/**
 * Extracts OpenSCAD Customizer dropdown enum descriptions (`part = "assy"; // [key1:中文名1, key2:中文名2, ...]`)
 * and correlates them with `if (part == "key1") mod1();` dispatch tables to map module names to authored Chinese titles.
 */
function extractCustomizerDispatchLabels(
  rawSource: string,
  modules: ReadonlyMap<string, ParsedModuleDef>
): Map<string, string> {
  const result = new Map<string, string>();
  const enumByVar = new Map<string, Map<string, string>>();

  const enumRe = /^\s*([$A-Za-z_][$\w]*)\s*=\s*"[^"]*"\s*;\s*\/\/\s*\[([^\]]+)\]/gm;
  let em: RegExpExecArray | null;
  while ((em = enumRe.exec(rawSource)) !== null) {
    const varName = em[1];
    const itemsRaw = em[2];
    const valMap = new Map<string, string>();
    for (const pair of itemsRaw.split(',')) {
      const colonIdx = pair.indexOf(':');
      if (colonIdx <= 0) continue;
      const key = pair.slice(0, colonIdx).trim();
      const desc = pair
        .slice(colonIdx + 1)
        .replace(/[（(][^）)]*(?:×\d+|\d+D|导出|上移|中心孔|包络|独立|可选|Y=0)[^）)]*[）)]/gi, '')
        .trim();
      if (key && desc && desc.length >= 2 && desc.length <= 28) {
        valMap.set(key, desc);
      }
    }
    if (valMap.size > 0) {
      enumByVar.set(varName, valMap);
    }
  }

  if (enumByVar.size === 0) return result;

  for (const [varName, valMap] of enumByVar.entries()) {
    const dispatchRe = new RegExp(
      `\\b${varName.replace(/\$/g, '\\$')}\\s*==\\s*"([^"]+)"\\s*\\)\\s*([^;\\n{}]+);`,
      'g'
    );
    let dm: RegExpExecArray | null;
    while ((dm = dispatchRe.exec(rawSource)) !== null) {
      const key = dm[1];
      const stmtBody = dm[2].trim();
      const title = valMap.get(key);
      if (!title) continue;
      // Find the last module call on that dispatched statement
      const callRe = /\b([$A-Za-z_][$\w]*)\s*\(/g;
      let cm: RegExpExecArray | null;
      let lastCalled = '';
      while ((cm = callRe.exec(stmtBody)) !== null) {
        const id = cm[1];
        if (!['translate', 'rotate', 'scale', 'mirror', 'color', 'projection'].includes(id)) {
          lastCalled = id;
        }
      }
      if (lastCalled && modules.has(lastCalled) && !/^assy_|^otto$|^dog|^print_kit/i.test(lastCalled)) {
        result.set(lastCalled, title);
        // If dispatch targets `*_geometry` or `*_local`, also alias its base module name
        const baseAlias = lastCalled.replace(/_(?:geometry|local|print)$/, '');
        if (baseAlias !== lastCalled && modules.has(baseAlias) && !result.has(baseAlias)) {
          result.set(baseAlias, title);
        }
      }
    }
  }

  return result;
}

/**
 * Checks whether a single statement produces ZERO 3D geometry (`assert(...)`, `echo(...)`,
 * calls to diagnostic/preview-only modules like `sanity_check()` / `label3d(...)`, or control blocks wrapping only those).
 */
const assignmentPattern = /^([$A-Za-z_][$\w]*)\s*=\s*([\s\S]+?)\s*;\s*$/;

function isScopeDeclaration(raw: string): boolean {
  return /^(?:module|function)\s+/.test(raw) || assignmentPattern.test(raw);
}

function isPureNonGeometryStatement(
  stmtRaw: string,
  constEnv: ScadConstEnv,
  nonGeomModules: ReadonlySet<string>,
  depth = 0
): boolean {
  if (depth > 8) return false;
  const mod = stripLeadingScadModifiers(stmtRaw);
  if (mod.disabled) return true;
  const s = mod.stripped;
  if (!s || s === ';') return true;

  if (s.startsWith('{')) {
    const cb = findMatchingDelimiter(s, 0, '{', '}');
    if (cb === s.length - 1) {
      const inner = splitBalancedScadStatements(s.slice(1, cb));
      if (inner.some(st => isScopeDeclaration(st.raw))) return false;
      return inner.every((ch) => isPureNonGeometryStatement(ch.raw, constEnv, nonGeomModules, depth + 1));
    }
  }

  if (/^if\s*\(/.test(s)) {
    const parsedIf = parseLeadingIfStatement(s);
    if (!parsedIf) return false;
    if ([parsedIf.thenInner, parsedIf.elseInner].some(branch => branch && splitBalancedScadStatements(branch).some(st => isScopeDeclaration(st.raw)))) return false;
    const condVal = evalScadBoolCondition(parsedIf.cond, constEnv);
    if (condVal !== null) {
      const branch = condVal ? parsedIf.thenInner : parsedIf.elseInner;
      if (!branch || !branch.trim()) return true;
      return splitBalancedScadStatements(branch).every((ch) =>
        isPureNonGeometryStatement(ch.raw, constEnv, nonGeomModules, depth + 1)
      );
    }
    const thenEmpty = splitBalancedScadStatements(parsedIf.thenInner).every((ch) =>
      isPureNonGeometryStatement(ch.raw, constEnv, nonGeomModules, depth + 1)
    );
    const elseEmpty =
      !parsedIf.elseInner ||
      splitBalancedScadStatements(parsedIf.elseInner).every((ch) =>
        isPureNonGeometryStatement(ch.raw, constEnv, nonGeomModules, depth + 1)
      );
    return thenEmpty && elseEmpty;
  }

  const call = matchLeadingCall(s);
  if (!call) {
    // Local variable assignment or `function` definition produces no geometry on its own
    if (/^(?:function|module)\s+[$A-Za-z_][$\w]*\s*\(/.test(s)) return true;
    if (/^([$A-Za-z_][$\w]*)\s*=\s*[\s\S]+?;\s*$/.test(s)) return true;
    return false;
  }

  if (call.name === 'assert' || call.name === 'echo') {
    if (!call.isBlock && (!call.rest || call.rest === ';')) return true;
    const child = call.isBlock ? `{${call.blockInner}}` : call.rest;
    return isPureNonGeometryStatement(child, constEnv, nonGeomModules, depth + 1);
  }

  if (nonGeomModules.has(call.name)) {
    return !call.isBlock && (!call.rest || call.rest === ';');
  }

  if (
    ['translate', 'rotate', 'scale', 'mirror', 'multmatrix', 'color', 'union', 'render'].includes(
      call.name
    )
  ) {
    if (call.isBlock) {
      const children = splitBalancedScadStatements(call.blockInner);
      if (children.some(st => isScopeDeclaration(st.raw))) return false;
      return children.every((ch) =>
        isPureNonGeometryStatement(ch.raw, constEnv, nonGeomModules, depth + 1)
      );
    }
    if (call.rest && call.rest !== ';') {
      return isPureNonGeometryStatement(call.rest, constEnv, nonGeomModules, depth + 1);
    }
  }

  return false;
}

function detectNonGeometryModules(
  moduleOrder: readonly ParsedModuleDef[],
  constEnv: ScadConstEnv
): Set<string> {
  const nonGeom = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    let added = false;
    for (const mod of moduleOrder) {
      if (nonGeom.has(mod.name)) continue;
      if (/\bchildren\s*\(/.test(mod.bodyRaw)) continue;
      const stmts = splitBalancedScadStatements(mod.bodyRaw);
      // A parameter or local may shadow a global used by a conditional.
      // Only classify such modules structurally, never using the global's value.
      const scoped = mod.params.length || stmts.some(st => isScopeDeclaration(st.raw));
      const env = scoped ? createDefaultConstEnv() : constEnv;
      if (scoped) {
        for (const p of mod.params) env.definedNames.add(p.name);
        for (const st of stmts) {
          const name = assignmentPattern.exec(st.raw)?.[1];
          if (name) env.definedNames.add(name);
        }
      }
      if (stmts.every(st => isPureNonGeometryStatement(st.raw, env, nonGeom, 0))) {
        nonGeom.add(mod.name);
        added = true;
      }
    }
    if (!added) break;
  }
  return nonGeom;
}

function relativeDependency(parent: string, path: string): string {
  const clean = path.replace(/\\/g, '/');
  if (/^(?:\/|[A-Za-z]:)/.test(clean)) return clean;
  const parts = parent.split('/');
  parts.pop();
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && parts.length && parts.at(-1) !== '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

// Match actual directives, skipping commented examples and string literals, even
// if a directive shares its line with a following call.
const dependencyToken = /"(?:\\[\s\S]|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|\b(include|use)\s*<([^>\r\n]+)>[ \t]*;?/g;

// Ignore imported declarations when choosing *entry points*. They are still
// available to the dependency closure of each selected part.
function entrySource(text: string): string {
  let depth = 0;
  return text.split('\n').filter(line => {
    if (/^\/\/ \[inlined (?:include|use) <.*>\]$/.test(line)) depth++;
    else if (/^\/\/ \[end inlined (?:include|use)\]$/.test(line)) depth = Math.max(0, depth - 1);
    else return !depth;
    return false;
  }).join('\n');
}

function libraryEntries(program: ParsedScadProgram, text: string, explicit?: readonly string[]): string[] {
  if (explicit?.length) {
    for (const name of explicit) {
      const mod = program.modules.get(name);
      if (!mod || mod.params.some(p => p.defaultExpr === undefined)) {
        throw new ScadConversionInputError(`模块 ${name} 不存在或需要传参，请指定可直接调用的入口模块。`);
      }
    }
    return [...new Set(explicit)];
  }
  const local = text.includes('// [inlined ') ? parseScadProgram(entrySource(text)) : program;
  // An inactive if/else entry is still a scene, not an invitation to invent geometry.
  if (local.calls.some(st => !/^(?:echo|assert)\s*\(/.test(st.raw) || !isPureNonGeometryStatement(
    st.raw, program.constEnv, program.nonGeomModules))) return [];
  const called = new Set<string>();
  for (const mod of local.moduleOrder) {
    for (const match of stripScadCommentsAndStrings(mod.bodyRaw).matchAll(/([$A-Za-z_][$\w]*)\s*\(/g)) {
      if (match[1] !== mod.name) called.add(match[1]);
    }
  }
  const roots = local.moduleOrder.filter(mod =>
    !called.has(mod.name) && !program.nonGeomModules.has(mod.name) &&
    !/^_|_$|_2d$/i.test(mod.name) && !/\bchildren\s*\(/.test(stripScadCommentsAndStrings(mod.bodyRaw)) &&
    mod.params.every(p => p.defaultExpr !== undefined)
  ).map(m => m.name);
  const parts = roots.filter(name => /^part_/i.test(name));
  return parts.length ? parts : roots;
}

// Unlike include, use exports definitions only. Namespace the private
// dimensions so a library cannot overwrite the entry script's variables.
function importedDefinitions(lib: ParsedScadProgram, path: string): string {
  const variables = lib.globalSymbols.filter(s => s.kind === 'var' && !s.name.startsWith('$'));
  const prefix = `__use_${deterministicShortHash(path)}_`;
  const names = new Map(variables.map(s => [s.name, prefix + s.name]));
  const result = [...lib.directives];
  for (const sym of variables) {
    result.push(names.get(sym.name) + substituteScadParamsInCode(sym.raw.slice(sym.name.length), names));
  }
  const rewrite = (definition: string, type: 'function' | 'module') => {
    if (!names.size) return definition;
    const call = matchLeadingCall(definition.slice(type.length).trim());
    if (!call) return definition;
    const local = new Map(names);
    const params = splitScadArguments(call.argsRaw).map(arg => {
      const param = /^([$A-Za-z_][$\w]*)/.exec(arg)?.[1];
      if (!param) return arg;
      local.delete(param);
      return param + substituteScadParamsInCode(arg.slice(param.length), names);
    });
    const body = call.isBlock ? call.blockInner : call.rest;
    if (call.isBlock) {
      for (const st of splitBalancedScadStatements(body)) {
        const key = assignmentPattern.exec(st.raw)?.[1];
        if (key) local.delete(key);
      }
    }
    const scoped = substituteScadParamsInCode(body, local);
    return `${type} ${call.name}(${params.join(', ')}) ` + (call.isBlock ? `{\n${scoped}\n}` : scoped);
  };
  for (const sym of lib.globalSymbols) if (sym.kind === 'func') result.push(rewrite(sym.raw, 'function'));
  for (const mod of lib.moduleOrder) result.push(rewrite(mod.fullRaw, 'module'));
  return result.join('\n');
}

function preprocessExternalIncludesAndAssets(
  rawSource: string,
  options: ScadToScadzOptions,
  stack: string[] = [],
  cache = new Map<string, string | null | undefined>()
): string {
  const text = rawSource.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!options.resolveAssetPath && !options.resolveInclude && !options.scadFiles && !options.strictDependencies) return text;
  const parent = stack.at(-1) ?? '';
  return text.replace(dependencyToken, (token, kind?: string, file?: string) => {
    if (!kind || !file) {
      if (options.resolveAssetPath && /^"[^"\\\n]+\.(?:stl|off|amf|3mf|dxf|svg|dat|png)"$/i.test(token)) {
        const asset = options.resolveAssetPath(relativeDependency(parent, token.slice(1, -1)));
        if (asset) return JSON.stringify(asset.replace(/\\/g, '/'));
      }
      return token;
    }
    const path = relativeDependency(parent, file.trim());
    const cycle = stack.includes(path);
    const limit = stack.length >= 24;
    if (!cycle && !limit && !cache.has(path)) {
      const files = options.scadFiles;
      const fromFiles = files && Object.prototype.hasOwnProperty.call(files, path) ? files[path] : undefined;
      cache.set(path, fromFiles ?? options.resolveInclude?.(path));
    }
    const source = cache.get(path);
    if (cycle || limit || typeof source !== 'string') {
      const reason = cycle ? '循环引用' : limit ? '嵌套超过 24 层' : '缺少依赖';
      const chain = [...stack, path].join(' → ');
      if (options.strictDependencies) throw new ScadConversionInputError(`${reason}：${chain}`);
      return cycle ? `\n// [skipped cyclic ${kind} <${path}>]\n` : `${kind} <${path}>\n`;
    }
    let body = preprocessExternalIncludesAndAssets(source, options, [...stack, path], cache);
    if (kind === 'use') {
      // Do not instantiate a used library's demonstration scene.
      body = importedDefinitions(parseScadProgram(body), path);
    }
    return `\n// [inlined ${kind} <${path}>]\n${body}\n// [end inlined ${kind}]\n`;
  });
}

function separateDirectives(source: string) {
  const directives: string[] = [];
  const body = source.replace(dependencyToken, (token, kind?: string, path?: string) => {
    if (!kind) return token;
    directives.push(`${kind} <${path}>`);
    return '\n';
  });
  return { directives, body };
}

function parseScadProgram(source: string): ParsedScadProgram {
  const normalizedSource = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const { directives, body } = separateDirectives(normalizedSource);
  const stmts = splitBalancedScadStatements(body);
  const rawGlobalSymbols: ScadGlobalSymbol[] = [];
  const constEnv = createDefaultConstEnv();
  const modules = new Map<string, ParsedModuleDef>();
  const moduleOrder: ParsedModuleDef[] = [];
  const calls: ScadStatementNode[] = [];

  for (const st of stmts) {
    const code = st.raw;
    // 1. Module definition: supports BOTH braced `module foo(...) { ... }` AND braceless `module foo(...) stmt;`
    const modHeader = /^module\s+([$A-Za-z_][$\w]*)\s*\(/.exec(code);
    if (modHeader) {
      const afterModule = code.slice('module'.length).trimStart();
      const callInfo = matchLeadingCall(afterModule);
      if (callInfo && (callInfo.isBlock || callInfo.rest.length > 0)) {
        const params = splitScadArguments(callInfo.argsRaw).flatMap((chunk) => {
          const m = /^([$A-Za-z_][$\w]*)(?:\s*=\s*([\s\S]+))?$/.exec(chunk);
          return m ? [{ name: m[1], defaultExpr: m[2]?.trim() }] : [];
        });
        const def: ParsedModuleDef = {
          name: callInfo.name,
          paramsRaw: callInfo.argsRaw,
          params,
          bodyRaw: callInfo.isBlock ? callInfo.blockInner : callInfo.rest,
          fullRaw: code,
          leadingComment: st.leadingComment || st.inlineComment || '',
          isBraced: callInfo.isBlock,
        };
        if (modules.has(def.name)) {
          const prevIdx = moduleOrder.findIndex((m) => m.name === def.name);
          if (prevIdx >= 0) moduleOrder.splice(prevIdx, 1);
        }
        modules.set(def.name, def);
        moduleOrder.push(def);
        continue;
      }
    }

    // 2. Function definition: `function foo(...) = ...;`
    const fnMatch = /^function\s+([$A-Za-z_][$\w]*)\s*\(/.exec(code);
    if (fnMatch) {
      rawGlobalSymbols.push({ name: fnMatch[1], raw: code, kind: 'func' });
      constEnv.definedNames.add(fnMatch[1]);
      continue;
    }

    // 3. Variable assignment: `var = expr;`
    const assignMatch = /^([$A-Za-z_][$\w]*)\s*=\s*([\s\S]+?)\s*;\s*$/.exec(code);
    if (assignMatch && !/^module\b|^function\b/.test(code)) {
      const varName = assignMatch[1];
      rawGlobalSymbols.push({ name: varName, raw: code, kind: 'var' });
      continue;
    }

    // 4. Executable geometry / CSG / control-flow / module call statement
    calls.push(st);
  }

  // Deduplicate top-level global assignments by keeping the final binding of each symbol name (OpenSCAD last-wins semantics)
  const lastIndexByKey = new Map<string, number>();
  rawGlobalSymbols.forEach((sym, idx) => {
    lastIndexByKey.set(`${sym.kind}:${sym.name}`, idx);
  });
  const globalSymbols = rawGlobalSymbols.filter(
    (sym, idx) => lastIndexByKey.get(`${sym.kind}:${sym.name}`) === idx
  );
  for (const sym of globalSymbols) {
    if (sym.kind === 'var') recordConstAssignment(sym.name, sym.raw.slice(sym.raw.indexOf('=') + 1, -1), constEnv);
  }
  const globals = globalSymbols.map((s) => s.raw);

  const customizerLabels = extractCustomizerDispatchLabels(normalizedSource, modules);
  const nonGeomModules = detectNonGeometryModules(moduleOrder, constEnv);

  return {
    directives,
    globals,
    globalSymbols,
    constEnv,
    modules,
    moduleOrder,
    calls,
    customizerLabels,
    nonGeomModules,
  };
}

/**
 * Computes the exact transitive closure of global variables, functions, and helper modules
 * referenced by `seedCode`, emitting them in original file declaration order so each decomposed
 * part `.scad` is 100% self-contained while shedding 0-reference tables.
 */
function collectTransitiveDependencies(
  seedCode: string,
  program: ParsedScadProgram,
  excludedModules: ReadonlySet<string> = new Set()
): {
  globalsBlock: string;
  helpersBlock: string;
} {
  const allGlobals = program.globalSymbols;
  const globalsByName = new Map<string, ScadGlobalSymbol[]>();
  for (const sym of allGlobals) {
    const list = globalsByName.get(sym.name);
    if (list) list.push(sym);
    else globalsByName.set(sym.name, [sym]);
  }

  const visited = new Set<string>();
  const queue: string[] = [...extractReferencedIdentifiers(seedCode)];
  // Always retain global resolution settings ($fn / $fa / $fs) if defined in the source
  for (const special of ['$fn', '$fa', '$fs']) {
    if (globalsByName.has(special)) queue.push(special);
  }

  while (queue.length > 0) {
    const ident = queue.pop()!;
    if (visited.has(ident)) continue;
    visited.add(ident);

    const mod = excludedModules.has(ident) ? undefined : program.modules.get(ident);
    if (mod) {
      for (const ref of extractReferencedIdentifiers(`${mod.paramsRaw}\n${mod.bodyRaw}`)) {
        if (!visited.has(ref)) queue.push(ref);
      }
    }

    const syms = globalsByName.get(ident);
    if (syms) {
      for (const sym of syms) {
        for (const ref of extractReferencedIdentifiers(sym.raw)) {
          if (!visited.has(ref)) queue.push(ref);
        }
      }
    }
  }

  const neededGlobals = allGlobals
    .filter((sym) => visited.has(sym.name))
    .map((sym) => sym.raw)
    .join('\n');

  const neededHelpers = program.moduleOrder
    .filter((mod) => !excludedModules.has(mod.name) && visited.has(mod.name))
    .map((mod) => mod.fullRaw)
    .join('\n\n');

  return {
    globalsBlock: neededGlobals,
    helpersBlock: neededHelpers,
  };
}

/**
 * Detects 1-parameter explosion offset wrapper modules like `module ex(v) translate(explode * v) children();`
 * whose multiplier variable (`explode`) currently evaluates to `0` in `env`.
 */
function detectNoopExplosionModules(
  program: ParsedScadProgram,
  env: ReadonlyMap<string, number>
): Set<string> {
  const result = new Set<string>();
  for (const mod of program.moduleOrder) {
    if (mod.params.length !== 1) continue;
    const paramName = mod.params[0].name;
    const cleanBody = stripScadComments(mod.bodyRaw).trim();
    const m =
      /^translate\s*\(\s*([$A-Za-z_][$\w]*)\s*\*\s*([$A-Za-z_][$\w]*)\s*\)\s*children\s*\(\s*\)\s*;?\s*$/.exec(
        cleanBody
      );
    if (!m) continue;
    const [, lhs, rhs] = m;
    const factorVar = lhs === paramName ? rhs : rhs === paramName ? lhs : null;
    if (factorVar && env.get(factorVar) === 0) {
      result.add(mod.name);
    }
  }
  return result;
}

interface ExtractedBranchCandidate {
  label: string;
  bodyCode: string;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  color?: string;
  hole: boolean;
  explodeVec?: [number, number, number];
}

/**
 * Peels outer no-op explosion wrappers (`ex([...])`), `color(...)`, `translate([...])`, and `rotate([...])`
 * off a single statement when their numeric arguments can be statically evaluated in `constEnv`.
 */
/**
 * Static vector of `translate(v)` / `translate(v=...)` or Euler `rotate(a)` /
 * `rotate(a=[...])` / scalar `rotate(z)`. Axis-angle `rotate(a, v)` is not an
 * Euler triple and stays in the part body.
 */
function staticTransformVector(
  argsRaw: string,
  kind: 'translate' | 'rotate',
  constEnv: ScadConstEnv
): [number, number, number] | null {
  const args = splitScadArguments(stripScadComments(argsRaw).trim());
  if (args.length !== 1) return null;
  const key = kind === 'translate' ? 'v' : 'a';
  const named = /^([$A-Za-z_][$\w]*)\s*=(?!=)\s*([\s\S]+)$/.exec(args[0]);
  if (named && named[1] !== key) return null;
  const expr = named ? named[2] : args[0];
  const vec = evalScadVector3(expr, constEnv.nums, constEnv.vecs);
  if (vec || kind === 'translate') return vec;
  const z = evalScadNumericExpr(expr, constEnv.nums, constEnv.vecs);
  return z === null ? null : [0, 0, fmtNum(z)];
}

function peelStaticOuterTransforms(
  stmtRaw: string,
  constEnv: ScadConstEnv,
  allowPeelRotate = true,
  noopExplosionModules: ReadonlySet<string> = new Set()
): {
  innerCode: string;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  color?: string;
  explodeVec?: [number, number, number];
} {
  const modCheck = stripLeadingScadModifiers(stmtRaw);
  let cur = (modCheck.stripped || stmtRaw).trim();
  let x = 0;
  let y = 0;
  let z = 0;
  let rx = 0;
  let ry = 0;
  let rz = 0;
  let hasTranslatedAfterRotate = false;
  let hasRotated = false;
  let color: string | undefined;
  let explodeVec: [number, number, number] | undefined;

  for (let step = 0; step < 8; step++) {
    const stepMod = stripLeadingScadModifiers(cur);
    if (stepMod.stripped) cur = stepMod.stripped;

    const call = matchLeadingCall(cur);
    if (!call) break;

    if (noopExplosionModules.has(call.name)) {
      const vec = evalScadVector3(call.argsRaw, constEnv.nums, constEnv.vecs);
      const childStmts = call.isBlock ? splitBalancedScadStatements(call.blockInner) : null;
      if (call.isBlock && childStmts && childStmts.length === 1) {
        if (vec && !explodeVec) explodeVec = vec;
        cur = childStmts[0].raw;
        continue;
      } else if (!call.isBlock && call.rest) {
        if (vec && !explodeVec) explodeVec = vec;
        cur = call.rest;
        continue;
      }
    }

    if (call.name === 'color') {
      const parsedColor = parseColorArg(call.argsRaw, constEnv);
      // A dynamic colour or an explicit alpha cannot be represented by a
      // placement's RGB value alone. Preserve the original OpenSCAD operation.
      if (!parsedColor || splitScadArguments(call.argsRaw).length > 1) break;
      const childStmts = call.isBlock ? splitBalancedScadStatements(call.blockInner) : null;
      if (call.isBlock && childStmts && childStmts.length === 1) {
        if (parsedColor && !color) color = parsedColor;
        cur = childStmts[0].raw;
        continue;
      } else if (!call.isBlock && call.rest) {
        if (parsedColor && !color) color = parsedColor;
        cur = call.rest;
        continue;
      }
      break;
    }

    if (call.name === 'translate' && !hasRotated) {
      const vec = staticTransformVector(call.argsRaw, 'translate', constEnv);
      if (!vec) break;
      const childStmts = call.isBlock ? splitBalancedScadStatements(call.blockInner) : null;
      if (call.isBlock && childStmts && childStmts.length === 1) {
        x = fmtNum(x + vec[0]);
        y = fmtNum(y + vec[1]);
        z = fmtNum(z + vec[2]);
        cur = childStmts[0].raw;
        continue;
      } else if (!call.isBlock && call.rest) {
        x = fmtNum(x + vec[0]);
        y = fmtNum(y + vec[1]);
        z = fmtNum(z + vec[2]);
        cur = call.rest;
        continue;
      }
      break;
    }

    if (call.name === 'rotate' && allowPeelRotate && !hasRotated && !hasTranslatedAfterRotate) {
      const vec = staticTransformVector(call.argsRaw, 'rotate', constEnv);
      if (!vec) break;
      const childStmts = call.isBlock ? splitBalancedScadStatements(call.blockInner) : null;
      if (call.isBlock && childStmts && childStmts.length === 1) {
        rx = vec[0];
        ry = vec[1];
        rz = vec[2];
        hasRotated = true;
        cur = childStmts[0].raw;
        continue;
      } else if (!call.isBlock && call.rest) {
        rx = vec[0];
        ry = vec[1];
        rz = vec[2];
        hasRotated = true;
        cur = call.rest;
        continue;
      }
      break;
    }

    break;
  }

  // Ensure trailing semicolon if `cur` is a non-block call
  const trimmedInner = cur.trim();
  const normalizedInner =
    trimmedInner.endsWith(';') || trimmedInner.endsWith('}') ? trimmedInner : `${trimmedInner};`;

  return {
    innerCode: normalizedInner,
    x,
    y,
    z,
    rx,
    ry,
    rz,
    color,
    explodeVec,
  };
}

function findLeafModuleCallAndWrappers(
  stmtRaw: string,
  modules: ReadonlyMap<string, ParsedModuleDef>
): {
  leafMod: ParsedModuleDef | undefined;
  leafCallName: string;
  leafArgsRaw: string;
  wrapperArgsJoined: string;
} {
  let cur = stripLeadingScadModifiers(stmtRaw).stripped || stmtRaw.trim();
  const wrapperArgs: string[] = [];
  let lastCallName = '';
  let lastCallArgs = '';

  for (let step = 0; step < 48; step++) {
    const call = matchLeadingCall(cur);
    if (!call) break;
    lastCallName = call.name;
    lastCallArgs = call.argsRaw;
    if (!call.isBlock && call.rest && !call.rest.startsWith(';')) {
      wrapperArgs.push(`${call.name}(${call.argsRaw})`);
      cur = stripLeadingScadModifiers(call.rest).stripped || call.rest;
      continue;
    }
    if (call.isBlock) {
      const inner = splitBalancedScadStatements(call.blockInner);
      if (inner.length === 1 && !['difference', 'intersection', 'hull', 'minkowski'].includes(call.name)) {
        wrapperArgs.push(`${call.name}(${call.argsRaw})`);
        cur = inner[0].raw;
        continue;
      }
    }
    break;
  }

  return {
    leafMod: lastCallName ? modules.get(lastCallName) : undefined,
    leafCallName: lastCallName,
    leafArgsRaw: lastCallArgs,
    wrapperArgsJoined: wrapperArgs.join(' '),
  };
}

function inferPoseTagFromArgs(wrapperArgsJoined: string, leafArgsRaw = ''): string {
  const all = `${wrapperArgsJoined} ${leafArgsRaw}`.trim();
  if (!all) return '';
  if (/\b\w*_RL\b/.test(all)) return '后左 (RL)';
  if (/\b\w*_FL\b/.test(all)) return '前左 (FL)';
  if (/\b\w*_RR\b/.test(all)) return '后右 (RR)';
  if (/\b\w*_FR\b/.test(all)) return '前右 (FR)';
  if (/"L"/.test(all)) return '左侧 (L)';
  if (/"R"/.test(all)) return '右侧 (R)';
  if (/mirror\s*\(\s*\[\s*0\s*,\s*1\s*,\s*0\s*\]\s*\)/.test(wrapperArgsJoined)) {
    return /ank_servo_xf\s*\(/.test(wrapperArgsJoined) ? '右踝 (-Y)' : '右侧 (-Y)';
  }
  if (/hip_servo_xf\s*\(\s*\(?-1\)?\s*\)/.test(wrapperArgsJoined)) return '右髋 (-Y)';
  if (/hip_servo_xf\s*\(\s*\(?1\)?\s*\)/.test(wrapperArgsJoined)) return '左髋 (+Y)';
  if (/ank_servo_xf\s*\(/.test(wrapperArgsJoined)) return '左踝 (+Y)';
  if (/translate\s*\(\s*\[\s*0\s*,\s*hip_pitch\b/.test(wrapperArgsJoined)) return '左侧 (+Y)';
  if (/^\s*\+1\s*$/.test(leafArgsRaw)) return '左侧 (+Y)';
  if (/^\s*-1\s*$/.test(leafArgsRaw)) return '右侧 (-Y)';
  return '';
}

function isCleanPartTitleComment(cmt: string): boolean {
  if (!cmt || cmt.length < 2 || cmt.length > 24) return false;
  if (
    /(?:渲染|无需|计算|注意|说明|单独查看|示意|坐标系|把上面|注释掉|一起|作为库|先设|回转轴|局部|转向|转动|同步|之间|之外|偏转|横滚|共用安装|其中|→|=|>|<)/.test(
      cmt
    )
  ) {
    return false;
  }
  return true;
}

function inferReadableLabelForCandidate(
  st: ScadStatementNode,
  innerCode: string,
  program: ParsedScadProgram,
  fallbackIndex: number,
  isHole: boolean
): string {
  if (isHole) {
    if (st.leadingComment && isCleanPartTitleComment(st.leadingComment)) return st.leadingComment;
    if (/\bcylinder\b/.test(innerCode) && /\bfor\b/.test(innerCode)) return `阵列安装孔组 #${fallbackIndex}`;
    if (/\bcylinder\b/.test(innerCode)) return `圆孔/沉孔特征 #${fallbackIndex}`;
    if (/\bcube\b|\bsquare\b/.test(innerCode)) return `开槽/腔体减料 #${fallbackIndex}`;
    return `减料孔槽 #${fallbackIndex}`;
  }

  const { leafMod, leafCallName, leafArgsRaw, wrapperArgsJoined } = findLeafModuleCallAndWrappers(
    st.labelSource ?? st.raw,
    program.modules
  );

  // Extract any `(1/2)` loop-unroll suffix attached to `st.leadingComment`
  const loopSuffixMatch = /(\(\d+\/\d+\))$/.exec(st.leadingComment || '');
  const loopSuffix = loopSuffixMatch ? loopSuffixMatch[1] : '';
  const cleanLeading = (st.leadingComment || '').replace(/\s*\(\d+\/\d+\)$/, '').trim();
  const cleanInline = (st.inlineComment || '').trim();
  const poseTag =
    (cleanInline && cleanInline.length <= 14 && !/^\d+[a-z]?$/.test(cleanInline) ? cleanInline : '') ||
    inferPoseTagFromArgs(wrapperArgsJoined, leafArgsRaw);

  if (leafMod) {
    const customizerTitle = program.customizerLabels.get(leafMod.name);
    const dictName = COMMON_PART_MODULE_NAMES[leafMod.name.toLowerCase()];
    if (
      cleanLeading &&
      cleanLeading !== '对称特征' &&
      isCleanPartTitleComment(cleanLeading) &&
      !customizerTitle &&
      !dictName
    ) {
      const withPose = poseTag && !cleanLeading.includes(poseTag) ? `${cleanLeading} · ${poseTag}` : cleanLeading;
      return loopSuffix ? `${withPose} ${loopSuffix}` : withPose;
    }

    const modComment =
      leafMod.leadingComment && isCleanPartTitleComment(leafMod.leadingComment)
        ? leafMod.leadingComment
        : '';
    const baseTitle = customizerTitle || dictName || modComment || leafMod.name;
    const withIdent =
      baseTitle.toLowerCase().includes(leafMod.name.toLowerCase())
        ? baseTitle
        : `${baseTitle} (${leafMod.name})`;
    const withPose = poseTag ? `${withIdent} · ${poseTag}` : withIdent;
    return loopSuffix ? `${withPose} ${loopSuffix}` : withPose;
  }

  if (cleanLeading && isCleanPartTitleComment(cleanLeading)) {
    return loopSuffix ? `${cleanLeading} ${loopSuffix}` : cleanLeading;
  }
  // For top-level / CSG primitive branches with descriptive header comments (like 42BYG motor sections)
  if (
    st.leadingComment &&
    !/(?:渲染|无需|作为库|先设|PART\s*DISPATCH)/i.test(st.leadingComment)
  ) {
    return st.leadingComment;
  }
  if (cleanInline && isCleanPartTitleComment(cleanInline)) {
    return cleanInline;
  }

  const name = leafCallName || matchLeadingCall(innerCode)?.name || '';
  if (
    name &&
    ![
      'union',
      'difference',
      'intersection',
      'hull',
      'minkowski',
      'translate',
      'rotate',
      'scale',
      'mirror',
      'color',
      'linear_extrude',
      'rotate_extrude',
      'for',
      'if',
    ].includes(name)
  ) {
    if (name === 'cube') return `矩形块部件 #${fallbackIndex}`;
    if (name === 'cylinder') return `圆柱/轴杆部件 #${fallbackIndex}`;
    if (name === 'sphere') return `球体部件 #${fallbackIndex}`;
    return `${name} 部件 #${fallbackIndex}`;
  }
  if (/\brotate_extrude\b/.test(innerCode)) return `回转体部件 #${fallbackIndex}`;
  if (/\blinear_extrude\b/.test(innerCode) && /\bpolygon\b/.test(innerCode)) return `轮廓/加强筋部件 #${fallbackIndex}`;
  if (/\blinear_extrude\b/.test(innerCode)) return `拉伸截面部件 #${fallbackIndex}`;
  if (/\bsphere\b/.test(innerCode) && /\bfor\b/.test(innerCode)) return `环形滚珠/阵列组 #${fallbackIndex}`;
  if (/\bcylinder\b/.test(innerCode)) return `轴/凸台部件 #${fallbackIndex}`;
  return `拆装子部件 #${fallbackIndex}`;
}

/**
 * Lexer-safe identifier substitution for inlining bound sub-assembly module parameters:
 * replaces matching value identifiers while skipping strings, comments, function/module call names,
 * and named parameter keys (`foo(side = side)` -> `foo(side = (+1))`).
 */
function substituteScadParamsInCode(
  code: string,
  bindings: ReadonlyMap<string, string>
): string {
  if (bindings.size === 0) return code;
  let out = '';
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    const nxt = code[i + 1];
    if (ch === '/' && nxt === '/') {
      const nl = code.indexOf('\n', i + 2);
      if (nl < 0) {
        out += code.slice(i);
        break;
      }
      out += code.slice(i, nl + 1);
      i = nl + 1;
      continue;
    }
    if (ch === '/' && nxt === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end < 0) {
        out += code.slice(i);
        break;
      }
      out += code.slice(i, end + 2);
      i = end + 2;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < code.length) {
        if (code[j] === '\\') j += 2;
        else if (code[j] === '"') {
          j++;
          break;
        } else j++;
      }
      out += code.slice(i, j);
      i = j;
      continue;
    }
    if (/[$A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < code.length && /[$\w]/.test(code[j])) j++;
      const ident = code.slice(i, j);
      if (bindings.has(ident)) {
        let k = j;
        while (k < code.length && /\s/.test(code[k])) k++;
        const nextCh = code[k];
        const next2 = code[k + 1];
        const isCallName = nextCh === '(';
        const isNamedKeyOrAssignLhs = nextCh === '=' && next2 !== '=';
        if (!isCallName && !isNamedKeyOrAssignLhs) {
          out += `(${bindings.get(ident)!})`;
          i = j;
          continue;
        }
      }
      out += ident;
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Attempts to unroll a discrete 1-variable `for (v = [c1, c2, ...])` or `for (v = vecVar)` loop
 * when it has 2..6 static numeric elements.
 */
function tryUnrollSmallDiscreteFor(
  stmt: ScadStatementNode,
  constEnv: ScadConstEnv,
  maxElements = 4
): ScadStatementNode[] | null {
  const call = matchLeadingCall(stmt.raw);
  if (!call || call.name !== 'for') return null;
  const assignArgs = splitScadArguments(call.argsRaw);
  if (assignArgs.length !== 1) return null;

  let varName = '';
  let nums: number[] = [];

  const rangeM = /^([$A-Za-z_][$\w]*)\s*=\s*\[([^\]:]+):([^\]:]+)(?::([^\]:]+))?\]$/.exec(assignArgs[0]);
  const listM = /^([$A-Za-z_][$\w]*)\s*=\s*\[([^\]:]+)\]$/.exec(assignArgs[0].trim());
  const vecVarM = !listM ? /^([$A-Za-z_][$\w]*)\s*=\s*([$A-Za-z_][$\w]*)$/.exec(assignArgs[0].trim()) : null;

  if (rangeM) {
    varName = rangeM[1];
    const start = evalScadNumericExpr(rangeM[2], constEnv.nums, constEnv.vecs);
    const end = evalScadNumericExpr(rangeM[4] ?? rangeM[3], constEnv.nums, constEnv.vecs);
    const step = rangeM[4] ? evalScadNumericExpr(rangeM[3], constEnv.nums, constEnv.vecs) : 1;
    if (start === null || end === null || !step || ![start, end, step].every(Number.isSafeInteger)) return null;
    const count = Math.floor((end - start) / step) + 1;
    if (count < 2 || count > maxElements) return null;
    nums = Array.from({ length: count }, (_, i) => start + step * i);
  } else if (listM) {
    varName = listM[1];
    const elems = splitScadArguments(listM[2]);
    if (elems.length < 2 || elems.length > maxElements) return null;
    for (const el of elems) {
      const v = evalScadNumericExpr(el, constEnv.nums, constEnv.vecs);
      if (v === null) return null;
      nums.push(fmtNum(v));
    }
  } else if (vecVarM && constEnv.vecs.has(vecVarM[2])) {
    varName = vecVarM[1];
    const arr = constEnv.vecs.get(vecVarM[2])!;
    if (arr.length < 2 || arr.length > maxElements) return null;
    nums = [...arr];
  } else {
    return null;
  }

  // Keep a braced iteration intact. A prefix such as translate() must reach
  // *every* statement in the iteration, and loop variables must not capture locals.
  const innerBody = call.rest.trim();
  const innerCode = stripScadCommentsAndStrings(innerBody);
  if (!innerBody || /\b(?:function|module)\s+[$A-Za-z_]/.test(innerCode)) return null;
  // Substitution is only valid while the loop variable is never re-bound inside
  // the body: nested for/let/assign/list comprehensions, named arguments or
  // function literal parameters with the same name.
  const escapedVar = varName.replace(/\$/g, '\\$');
  if (new RegExp(`(?<![$\\w])${escapedVar}\\s*=(?!=)`).test(innerCode)) return null;
  for (const fn of innerCode.matchAll(/\bfunction\s*\(([^)]*)\)/g)) {
    if (new RegExp(`(?<![$\\w])${escapedVar}(?![$\\w])`).test(fn[1])) return null;
  }
  if (call.isBlock && splitBalancedScadStatements(call.blockInner).some(st => isScopeDeclaration(st.raw))) return null;

  const baseLabel = stmt.leadingComment || '';
  return nums.map((val, idx) => {
    const substituted = substituteScadParamsInCode(innerBody, new Map([[varName, String(val)]]));
    return {
      raw: substituted.endsWith(';') || substituted.endsWith('}') ? substituted : `${substituted};`,
      leadingComment: baseLabel ? `${baseLabel} (${idx + 1}/${nums.length})` : `(${idx + 1}/${nums.length})`,
      inlineComment: stmt.inlineComment,
    };
  });
}

/**
 * Detects zero-offset bilateral symmetry wrapper modules like `module mirrory(offset = 0) { ... for (m = [0, 1]) mirror([0, m, 0]) ... children(); }`.
 */
function detectSymmetryMirrorModules(
  program: ParsedScadProgram
): Map<string, 'x' | 'y' | 'z'> {
  const symMap = new Map<string, 'x' | 'y' | 'z'>();
  for (const mod of program.moduleOrder) {
    const body = stripScadComments(mod.bodyRaw).replace(/\s+/g, '');
    // Only remove translations proven to vanish at the default zero offset.
    if (mod.params.length > 1 || (mod.params.length && mod.params[0].defaultExpr !== '0')) continue;
    const p = mod.params[0]?.name;
    const m = /^(?:translate\(\[([^\]]+)\]\))?for\((\w+)=\[0,1\]\)mirror\(\[([^\]]+)\]\)(?:translate\(\[([^\]]+)\]\))?children\(\);$/.exec(body);
    if (!m || m[2] === p) continue;
    const zeroAtOrigin = (v: string) => v === '0' || (!!p && [p, '-' + p, p + '*-1'].includes(v));
    if ([m[1], m[4]].some(v => v && !v.split(',').every(zeroAtOrigin))) continue;
    const axis = m[3].split(',');
    if (axis.length < 2 || axis.length > 3 || axis.filter(x => x !== '0').length !== 1) continue;
    const idx = axis.indexOf(m[2]);
    if (idx >= 0) symMap.set(mod.name, (['x', 'y', 'z'] as const)[idx]);
  }
  return symMap;
}

const DISTRIBUTIVE_TRANSFORMS = new Set([
  'union', 'translate', 'rotate', 'scale', 'mirror', 'multmatrix', 'color', 'render',
]);

const LEAF_SOLID_MODELING_ROOTS = new Set([
  'difference',
  'intersection',
  'hull',
  'minkowski',
  'linear_extrude',
  'rotate_extrude',
  'polyhedron',
  'polygon',
  'square',
  'circle',
  'sphere',
  'import',
  'surface',
  'projection',
]);

// A conditional display wrapper may alter visibility without being safe to
// distribute. If every possible branch only forwards children, an empty
// input is guaranteed to stay empty. A wrapper adding any solid fails this test.
function forwardsChildrenOnly(raw: string, depth = 0): boolean {
  if (depth > 16) return false;
  return splitBalancedScadStatements(raw).every(st => {
    const { disabled, stripped } = stripLeadingScadModifiers(st.raw);
    if (disabled || assignmentPattern.test(stripped)) return true;
    const condition = parseLeadingIfStatement(stripped);
    if (condition) return forwardsChildrenOnly(condition.thenInner, depth + 1) &&
      (!condition.elseInner || forwardsChildrenOnly(condition.elseInner, depth + 1));
    const call = matchLeadingCall(stripped);
    if (!call) return false;
    if (call.name === 'children') return call.rest === ';';
    return (DISTRIBUTIVE_TRANSFORMS.has(call.name) || call.name === 'let' || call.name === 'for') &&
      forwardsChildrenOnly(call.isBlock ? call.blockInner : call.rest, depth + 1);
  });
}

function isDistributivePrefixCall(
  callName: string,
  modules: ReadonlyMap<string, ParsedModuleDef>,
  depth = 0
): boolean {
  if (depth > 8) return false;
  const userMod = modules.get(callName);
  if (!userMod) return DISTRIBUTIVE_TRANSFORMS.has(callName);
  // children(0), $children, a second independent solid, and arbitrary CSG
  // invalidate distribution. Accept only a single chain ending in children().
  let body = stripScadComments(userMod.bodyRaw).trim();
  if (/\$children\b/.test(body)) return false;
  for (let i = 0; i < 16; i++) {
    const call = matchLeadingCall(body);
    if (!call) return false;
    if (call.name === 'children') return !call.argsRaw && call.rest === ';';
    if (call.name !== 'for' && !isDistributivePrefixCall(call.name, modules, depth + 1)) return false;
    body = call.isBlock ? call.blockInner.trim() : call.rest;
  }
  return false;
}

/**
 * Splits a statement into leading distributive operator headers (`ex(...)`, `translate(...)`, `color(...)`, `part_place(...)`)
 * and its core tail (`{ ... }`, `if (...) ...`, `for (...) ...`, or leaf statement).
 */
function splitDistributivePrefixesAndTail(
  stmtRaw: string,
  modules: ReadonlyMap<string, ParsedModuleDef>
): {
  disabled: boolean;
  prefixes: string[];
  tail: string;
} {
  const initialMod = stripLeadingScadModifiers(stmtRaw);
  if (initialMod.disabled) {
    return { disabled: true, prefixes: [], tail: '' };
  }

  let cur = initialMod.stripped;
  const prefixes: string[] = [];

  for (let step = 0; step < 12; step++) {
    const stepMod = stripLeadingScadModifiers(cur);
    if (stepMod.disabled) {
      return { disabled: true, prefixes: [], tail: '' };
    }
    cur = stepMod.stripped;

    if (!cur || cur.startsWith('{') || /^if\s*\(/.test(cur) || /^for\s*\(/.test(cur)) {
      break;
    }

    const call = matchLeadingCall(cur);
    if (!call || !isDistributivePrefixCall(call.name, modules)) {
      break;
    }

    if (call.isBlock) {
      if (call.name !== 'union') {
        prefixes.push(`${call.name}(${call.argsRaw})`);
      }
      cur = `{${call.blockInner}}`;
      break;
    }

    if (call.rest && !call.rest.startsWith(';')) {
      if (call.name !== 'union') {
        prefixes.push(`${call.name}(${call.argsRaw})`);
      }
      cur = call.rest;
      continue;
    }

    break;
  }

  return { disabled: false, prefixes, tail: cur };
}

/**
 * Fast O(N) STL vertex bounding-box extractor (supports Binary and ASCII STL in OpenSCAD Z-up mm).
 * Used to give every decomposed part its exact 3D spatial anchor `[cx, cy, cz]` & `minZ` for
 * mechanical explosion and flat workplane grid layout!
 */
export function computeStlLocalBounds(stl: ArrayBuffer | Uint8Array): PartLocalBounds | null {
  const bytes = stl instanceof Uint8Array ? stl : new Uint8Array(stl);
  if (bytes.byteLength < 16) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let count = 0;

  const triCount = bytes.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  const isBinary = triCount > 0 && 84 + triCount * 50 === bytes.byteLength;

  if (isBinary) {
    for (let t = 0; t < triCount; t++) {
      const base = 84 + t * 50 + 12;
      for (let v = 0; v < 3; v++) {
        const off = base + v * 12;
        const x = dv.getFloat32(off, true);
        const y = dv.getFloat32(off + 4, true);
        const z = dv.getFloat32(off + 8, true);
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
        count++;
      }
    }
  } else {
    const text = new TextDecoder('utf-8').decode(bytes);
    const re = /\bvertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const x = Number(m[1]);
      const y = Number(m[2]);
      const z = Number(m[3]);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
      count++;
    }
  }

  if (count === 0 || !Number.isFinite(minX)) return null;
  return {
    minX,
    minY,
    minZ,
    maxX,
    maxY,
    maxZ,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    cz: (minZ + maxZ) / 2,
  };
}

/**
 * Checks whether the `.scad` source contains `@scadz-part` lossless round-trip markers
 * generated by `convertDesignToStandaloneScad` / `scadzToScad`.
 */
function tryParseRoundtripMarkers(
  source: string,
  program: ParsedScadProgram,
  fallbackTitle: string
): ScadDecompositionResult | null {
  if (!source.includes(ROUNDTRIP_PART_MARKER)) return null;

  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const markers: RoundtripMarkerMeta[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith(ROUNDTRIP_PART_MARKER)) {
      try {
        const meta = JSON.parse(trimmed.slice(ROUNDTRIP_PART_MARKER.length)) as RoundtripMarkerMeta;
        if (meta && typeof meta === 'object' && meta.call) {
          markers.push(meta);
        }
      } catch {
        /* ignore malformed comment */
      }
    }
  }
  if (markers.length === 0) return null;

  const sharedDirectives = program.directives.join('\n');
  const placements: ScadPlacement[] = [];
  const partMap = new Map<string, CadExtraPartFile>();

  markers.forEach((mk, idx) => {
    const callText = (mk.call || '').trim();
    const callIdent = /^([$A-Za-z_][$\w]*)\s*\(/.exec(callText)?.[1] || '';
    const modDef = callIdent ? program.modules.get(callIdent) : undefined;
    const builtin = BUILTIN_SCAD_PARTS.find((b) => b.file === mk.file);

    const file = mk.file || `${sanitizeIdent(callIdent || mk.label || `part_${idx + 1}`)}.scad`;
    let partSource = '';
    if (builtin && !modDef) {
      partSource = builtin.source;
    } else if (modDef) {
      const deps = collectTransitiveDependencies(
        `${modDef.paramsRaw}\n${modDef.bodyRaw}`,
        program,
        new Set([modDef.name])
      );
      partSource = [
        SCAD_COMPONENT_HEADER,
        sharedDirectives,
        deps.globalsBlock,
        deps.helpersBlock,
        modDef.fullRaw,
      ]
        .filter(Boolean)
        .join('\n\n')
        .trim() + '\n';
    } else {
      return;
    }

    partMap.set(file.toLowerCase(), { file, source: partSource });
    placements.push({
      id: mk.id || `p_rt_${idx + 1}`,
      file,
      label: mk.label || callIdent || `部件 ${idx + 1}`,
      source: partSource,
      call: callText.endsWith(';') ? callText : `${callText};`,
      x: fmtNum(mk.x ?? 0),
      y: fmtNum(mk.y ?? 0),
      z: fmtNum(mk.z ?? 0),
      rx: fmtNum(mk.rx ?? 0),
      ry: fmtNum(mk.ry ?? 0),
      rz: fmtNum(mk.rz ?? 0),
      color: mk.color || DISASSEMBLY_PALETTE[idx % DISASSEMBLY_PALETTE.length],
      hole: Boolean(mk.hole),
      ...(mk.explodeVec ? { explodeVec: mk.explodeVec } : {}),
    });
  });

  if (placements.length !== markers.length) return null;
  if (!roundtripSceneMatchesMarkers(program, placements)) return null;

  const design: CadProjectDesign = {
    ...createEmptyCadDesign(fallbackTitle),
    placements,
    parts: [...partMap.values()],
    script: null,
  };

  return {
    design,
    basePlacements: placements.map((p) => ({ ...p })),
    strategyUsed: 'roundtrip_markers',
    summary: `已按 SCADZ 无损标记精确还原 ${placements.length} 个独立可拆装对象`,
    partSummaries: placements.map(toPartSummary),
  };
}

/**
 * Markers are only trustworthy while the executable scene is still exactly the
 * exported assembly: one union (or difference of solids and holes) whose
 * statements are the markers' invoke lines in order. A hand-edited pose, an
 * added or deleted statement makes them stale; the caller then decomposes the
 * file normally instead of silently discarding the edit.
 */
function roundtripSceneMatchesMarkers(program: ParsedScadProgram, placements: ScadPlacement[]): boolean {
  if (program.calls.length !== 1) return false;
  const block = matchLeadingCall(program.calls[0].raw);
  if (!block || !block.isBlock) return false;
  let statements: string[];
  if (block.name === 'union') {
    statements = splitBalancedScadStatements(block.blockInner).map(st => st.raw);
  } else if (block.name === 'difference') {
    const groups = splitBalancedScadStatements(block.blockInner).map(st => matchLeadingCall(st.raw));
    if (groups.length !== 2 || groups.some(g => !g || g.name !== 'union' || !g.isBlock)) return false;
    statements = groups.flatMap(g => splitBalancedScadStatements(g!.blockInner).map(st => st.raw));
  } else {
    return false;
  }
  const norm = (s: string) => s.replace(/\bcolor\s*\(\s*"[^"]*"\s*\)/g, '').replace(/\s+/g, '').replace(/;+$/, '');
  if (statements.length !== placements.length) return false;
  return placements.every((pl, i) => {
    const rot = pl.rx || pl.ry || pl.rz ? `rotate([${pl.rx ?? 0}, ${pl.ry ?? 0}, ${pl.rz ?? 0}]) ` : '';
    const expected = `translate([${pl.x}, ${pl.y}, ${pl.z}]) ${rot}${pl.call}`;
    return norm(statements[i]) === norm(expected);
  });
}

export function toPartSummary(p: ScadPlacement): DecomposedPartSummary {
  return {
    id: p.id,
    label: p.label,
    file: p.file,
    color: p.color || '#fab005',
    hole: p.hole,
    x: p.x,
    y: p.y,
    z: p.z,
    rx: p.rx ?? 0,
    ry: p.ry ?? 0,
    rz: p.rz ?? 0,
  };
}

/**
 * Applies non-destructive explosion / layout offsets to `basePlacements` so users can
 * pull apart and inspect every decomposed object or snap right back to `0 mm` assembled pose.
 * When `partBounds` (compiled 3D STL bounds per part) is provided, all explosion modes use each
 * part's true 3D geometric centroid & floor `minZ`, working accurately even when part transforms
 * are baked inside custom frame modules (`leg_place`, `assy_slider_frame`, `hip_servo_xf`).
 */
export function applyExplosionOffset(
  basePlacements: ScadPlacement[],
  mode: ScadExplosionMode,
  distanceMm: number,
  partBounds?: ReadonlyMap<string, PartLocalBounds>
): ScadPlacement[] {
  const dist = Number.isFinite(distanceMm) ? Math.max(0, distanceMm) : 0;
  if (mode === 'assembled' || dist <= 0.01 || basePlacements.length <= 1) {
    return basePlacements.map((p) => ({ ...p }));
  }

  const getBounds = (p: ScadPlacement): PartLocalBounds | undefined =>
    partBounds?.get(p.id) ?? partBounds?.get(p.file);

  const worldAnchors = basePlacements.map((p) => {
    const b = getBounds(p);
    if (b) {
      return {
        hasBounds: true,
        wx: p.x + b.cx,
        wy: p.y + b.cy,
        wz: p.z + b.cz,
        minZ: p.z + b.minZ,
        spanXY: Math.max(b.maxX - b.minX, b.maxY - b.minY),
      };
    }
    return {
      hasBounds: false,
      wx: p.x,
      wy: p.y,
      wz: p.z,
      minZ: p.z,
      spanXY: 36,
    };
  });

  const anyBounds = worldAnchors.some((a) => a.hasBounds);

  if (mode === 'grid_layout') {
    const cols = Math.ceil(Math.sqrt(basePlacements.length));
    const rows = Math.ceil(basePlacements.length / cols);
    if (anyBounds) {
      // Use median/75th-percentile XY footprint + user slider gap so every part sits flat on Z=0 without overlap
      const spans = worldAnchors.map((a) => Math.min(360, a.spanXY)).sort((a, b) => a - b);
      const refSpan = spans[Math.min(spans.length - 1, Math.floor(spans.length * 0.85))] || 50;
      const step = Math.max(40, refSpan * 1.18 + dist * 1.8);
      return basePlacements.map((p, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const targetX = (col - (cols - 1) / 2) * step;
        const targetY = (row - (rows - 1) / 2) * step;
        const anc = worldAnchors[idx];
        return {
          ...p,
          x: fmtNum(p.x + (targetX - anc.wx)),
          y: fmtNum(p.y + (targetY - anc.wy)),
          z: fmtNum(p.z - anc.minZ),
        };
      });
    }

    const step = Math.max(28, dist * 2.4);
    return basePlacements.map((p, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      return {
        ...p,
        x: fmtNum((col - (cols - 1) / 2) * step),
        y: fmtNum((row - (rows - 1) / 2) * step),
      };
    });
  }

  if (mode === 'axial_z') {
    const order = basePlacements
      .map((p, idx) => ({
        idx,
        zKey: worldAnchors[idx].wz + (p.explodeVec ? p.explodeVec[2] * 0.5 : 0),
        hole: p.hole,
      }))
      .sort((a, b) => a.zKey - b.zKey || a.idx - b.idx);
    const rankOf = new Map<number, number>();
    order.forEach((item, rank) => rankOf.set(item.idx, rank));
    const mid = (basePlacements.length - 1) / 2;
    // Cap per-rank multiplier gently on 15+ part assemblies so parts don't fly 3 meters off-screen
    const damp = basePlacements.length > 10 ? 10 / basePlacements.length : 1;

    return basePlacements.map((p, idx) => {
      const rank = rankOf.get(idx) ?? idx;
      const dz = (rank - mid) * dist * damp;
      return {
        ...p,
        z: fmtNum(p.z + dz),
      };
    });
  }

  // `radial_xy` (3D mechanical radial explosion):
  // 1) Honor authored explosion vectors (`ex([vx, vy, vz])`) when present!
  const hasAuthoredExplosion = basePlacements.some(
    (p) => p.explodeVec && Math.hypot(p.explodeVec[0], p.explodeVec[1], p.explodeVec[2]) > 0.5
  );
  if (hasAuthoredExplosion) {
    const scale = dist / 35;
    return basePlacements.map((p) => {
      const ev = p.explodeVec || [0, 0, 0];
      return {
        ...p,
        x: fmtNum(p.x + ev[0] * scale),
        y: fmtNum(p.y + ev[1] * scale),
        z: fmtNum(p.z + ev[2] * scale),
      };
    });
  }

  // 2) Otherwise explode radially in 3D from the assembly's true 3D geometric centroid!
  const cx = worldAnchors.reduce((s, a) => s + a.wx, 0) / worldAnchors.length;
  const cy = worldAnchors.reduce((s, a) => s + a.wy, 0) / worldAnchors.length;
  const cz = worldAnchors.reduce((s, a) => s + a.wz, 0) / worldAnchors.length;

  return basePlacements.map((p, idx) => {
    const anc = worldAnchors[idx];
    const dx = anc.wx - cx;
    const dy = anc.wy - cy;
    const dz = anyBounds ? (anc.wz - cz) * 0.65 : 0;
    const len = Math.hypot(dx, dy, dz);
    if (len > 0.5) {
      const push = dist * (anyBounds ? 1.8 : 1.0);
      return {
        ...p,
        x: fmtNum(p.x + (dx / len) * push),
        y: fmtNum(p.y + (dy / len) * push),
        z: fmtNum(p.z + (dz / len) * push),
      };
    }
    const angle = (idx * 2 * Math.PI) / basePlacements.length;
    return {
      ...p,
      x: fmtNum(p.x + Math.cos(angle) * dist),
      y: fmtNum(p.y + Math.sin(angle) * dist),
    };
  });
}

/**
 * Core Algorithmic AST & Boolean-Distributivity Decomposer (< 25 ms).
 * Decomposes an arbitrary OpenSCAD `.scad` script (including hierarchical robot sub-assemblies,
 * Customizer dispatch tables, static `if/else` & `is_undef` guards, braceless modules, symmetry wrappers,
 * and `difference() { union() ... }` CSG) into independent, disassemblable `ScadPlacement` 3D objects.
 */
export function decomposeScadToDisassemblableDesign(
  scadSource: string,
  options: ScadToScadzOptions = {}
): ScadDecompositionResult {
  // Safety net: decomposition is heuristic. Any internal failure, or a part
  // that fails the structural self-check, degrades to one faithful wrapped part
  // instead of aborting the conversion or emitting a broken project. Errors
  // describing the *input* (missing dependency, invalid entry) still surface.
  try {
    return decomposeScadCore(scadSource, options);
  } catch (error) {
    if (error instanceof ScadConversionInputError || options.granularity === 'single') throw error;
    const reason = error instanceof Error ? error.message : String(error);
    const single = decomposeScadCore(scadSource, { ...options, granularity: 'single' });
    return { ...single, summary: `${single.summary}（自动拆解未通过自检：${reason.slice(0, 120)}）` };
  }
}

/** Errors caused by the user's input or options, never masked by the fallback. */
export class ScadConversionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScadConversionInputError';
  }
}

/**
 * Structural self-check of a generated part: lexically balanced, defines the
 * module its placement calls, and carries every user module/function it calls.
 */
function checkGeneratedPart(
  source: string,
  call: string,
  program: ParsedScadProgram
): string | null {
  const lexical = findLexicalProblem(source);
  if (lexical) return lexical;
  const code = stripScadCommentsAndStrings(source);
  const defined = new Set<string>();
  for (const m of code.matchAll(/\b(?:module|function)\s+([$A-Za-z_][$\w]*)\s*\(/g)) defined.add(m[1]);
  const entry = /^\s*([$A-Za-z_][$\w]*)\s*\(/.exec(call)?.[1];
  if (!entry || !defined.has(entry)) return `部件入口 ${entry ?? call} 未定义`;
  const userFunctions = new Set(program.globalSymbols.filter(s => s.kind === 'func').map(s => s.name));
  for (const m of code.matchAll(/(?<![$\w.])([$A-Za-z_][$\w]*)\s*\(/g)) {
    const name = m[1];
    if ((program.modules.has(name) || userFunctions.has(name)) && !defined.has(name)) {
      return `部件缺少依赖定义 ${name}`;
    }
  }
  return null;
}

function decomposeScadCore(
  scadSource: string,
  options: ScadToScadzOptions = {}
): ScadDecompositionResult {
  const fileName = options.fileName || 'imported.scad';
  const stem =
    (options.title || fileName)
      .replace(/\.scadz$/i, '')
      .replace(/\.scad$/i, '')
      .trim() || '未命名装配体';
  const granularity: ScadSplitGranularity = options.granularity ?? 'smart';
  const holeMode: ScadHoleMode = options.holeMode ?? 'baked_in_parts';
  const maxParts = Number.isFinite(options.maxParts)
    ? Math.max(1, Math.min(80, Math.trunc(options.maxParts!))) : 64;

  const cleanText = preprocessExternalIncludesAndAssets(scadSource, options).trim();
  if (!cleanText) {
    const empty = createEmptyCadDesign(stem);
    return {
      design: empty,
      basePlacements: [],
      strategyUsed: 'single_wrapped',
      summary: '空脚本（0 个对象）',
      partSummaries: [],
    };
  }

  // Statement splitting assumes a lexically valid file. Never "repair" broken
  // input by guessing: keep the author's script verbatim and report where.
  const lexicalProblem = findLexicalProblem(cleanText);
  if (lexicalProblem) {
    return {
      design: { ...createEmptyCadDesign(stem), script: cleanText },
      basePlacements: [], partSummaries: [], strategyUsed: 'single_wrapped',
      summary: `脚本语法不完整（${lexicalProblem}），已原样保留，未拆解。`,
    };
  }

  const program = parseScadProgram(cleanText);

  // 1. Lossless round-trip detection for `.scad` files exported from OpenSCAD Green
  if (granularity !== 'single' && !options.entryModules?.length) {
    const roundtrip = tryParseRoundtripMarkers(cleanText, program, stem);
    if (roundtrip) {
      const exploded = applyExplosionOffset(
        roundtrip.basePlacements,
        options.explosionMode ?? 'assembled',
        options.explosionDistanceMm ?? 0,
        options.partBounds
      );
      return {
        ...roundtrip,
        design: { ...roundtrip.design, placements: exploded },
        partSummaries: exploded.map(toPartSummary),
      };
    }
  }

  const preferred = options.entryModules;
  const noScene = program.calls.every(st =>
    isPureNonGeometryStatement(st.raw, program.constEnv, program.nonGeomModules));
  const entries = preferred?.length || noScene ? libraryEntries(program, cleanText, preferred) : [];
  const entryCalls = entries.map(name => `${name}();`);
  const libraryMode = Boolean(preferred?.length) || entries.length > 1 || /^part_/i.test(entries[0] ?? '');
  const atomic = new Set(options.atomicModules);
  if (noScene && !entries.length) {
    return {
      design: { ...createEmptyCadDesign(stem), script: cleanText },
      basePlacements: [], partSummaries: [], strategyUsed: 'single_wrapped',
      summary: '当前没有可直接调用的几何入口，已保留原始脚本。',
    };
  }

  const buildSingleWrappedResult = (): ScadDecompositionResult => {
    const wrapName = `part_${sanitizeIdent(stem, 'imported_part')}`;
    const modFile = `${wrapName}.scad`;
    const modCall = `${wrapName}();`;
    const body = entryCalls.length
      ? [...program.globals, ...program.moduleOrder.map(m => m.fullRaw), ...entryCalls].join('\n')
      : separateDirectives(cleanText).body;
    const modSource = [
      SCAD_COMPONENT_HEADER, ...program.directives, `module ${wrapName}() {`, body, '}', '',
    ].join('\n');

    const singleStamp = deterministicShortHash(`single:${stem}:${body}`);
    const placed: ScadPlacement = {
      id: `p_${singleStamp}_1`,
      file: modFile,
      label: stem,
      source: modSource,
      call: modCall,
      x: 0,
      y: 0,
      z: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      color: DISASSEMBLY_PALETTE[0],
      hole: false,
    };
    const design: CadProjectDesign = {
      ...createEmptyCadDesign(stem),
      placements: [placed],
      parts: [{ file: modFile, source: modSource }],
      script: null,
    };
    return {
      design,
      basePlacements: [{ ...placed }],
      strategyUsed: 'single_wrapped',
      summary: `已封装为 1 个独立参数化元件「${stem}」`,
      partSummaries: [toPartSummary(placed)],
    };
  };

  if (granularity === 'single') {
    return buildSingleWrappedResult();
  }

  // OpenSCAD renders only the first `!` subtree. One top-level root statement
  // becomes the whole scene; anything subtler (nested, inside modules, several
  // roots) is kept intact, since splitting would expose geometry never rendered.
  let rootScene: ScadStatementNode[] | null = null;
  const rootCount = countRootModifiers(cleanText);
  if (rootCount > 0) {
    const rooted = program.calls.filter(st => /^(?:#\s*)*!/.test(st.raw));
    if (rootCount !== 1 || rooted.length !== 1) {
      const single = buildSingleWrappedResult();
      return { ...single, summary: `${single.summary}（脚本含 ! 根修饰符，按原样整体保留）` };
    }
    rootScene = [{ ...rooted[0], raw: rooted[0].raw.replace(/^((?:#\s*)*)!\s*/, '$1') }];
  }

  // 2. Active working scope & recursive static control-flow / sub-assembly unwrapping
  let activeStmts: ScadStatementNode[] = rootScene ?? (entryCalls.length
    ? entryCalls.map(raw => ({ raw, leadingComment: '' })) : program.calls);
  let activeConstEnv = program.constEnv;
  let encloseRoot = (body: string) => body;
  let scopeId = 0;
  let remaining = Math.max(2048, 32 * maxParts);

  // A callee sees its definition scope, not arbitrary variables from its caller.
  // Evaluate supplied argument expressions against the caller before binding any
  // parameter. The actual output still uses OpenSCAD's original expressions.
  const bindModule = (mod: ParsedModuleDef, argsRaw: string, caller: ScadConstEnv) => {
    const code = stripScadCommentsAndStrings(mod.bodyRaw);
    if (atomic.has(mod.name) || /\bchildren\s*\(|\$(?:children|parent_modules)\b|\bparent_module\s*\(/.test(code)) return null;
    const statements = splitBalancedScadStatements(mod.bodyRaw);
    if (statements.some(st => /^(?:module|function)\s+/.test(st.raw))) return null;
    const declarations = statements.filter(st => isScopeDeclaration(st.raw));
    const args = new Map<string, string>();
    let index = 0;
    for (const arg of splitScadArguments(argsRaw)) {
      const named = /^([$A-Za-z_][$\w]*)\s*=(?!=)\s*([\s\S]+)$/.exec(arg);
      const key = named ? named[1] : mod.params[index++]?.name;
      if (!key || args.has(key) || !mod.params.some(p => p.name === key)) return null;
      args.set(key, named ? named[2] : arg);
    }
    const env = cloneConstEnv(program.constEnv);
    for (const p of mod.params) {
      const supplied = args.get(p.name);
      recordConstAssignment(p.name, supplied ?? p.defaultExpr ?? 'undef', env,
        supplied === undefined ? program.constEnv : caller);
    }
    const names = new Set(mod.params.map(p => p.name));
    for (const st of declarations) {
      const [, name, rhs] = assignmentPattern.exec(st.raw)!;
      if (names.has(name)) return null;
      names.add(name);
      recordConstAssignment(name, rhs, env);
    }
    return {
      env, names,
      locals: declarations.map(st => st.raw).join('\n'),
      geometry: statements.filter(st => !isScopeDeclaration(st.raw)),
    };
  };

  // Specialize a module to one branch instead of copying local assignments
  // into the global namespace. Names are private to this conversion.
  const withModuleScope = (
    mod: ParsedModuleDef, args: string, binding: NonNullable<ReturnType<typeof bindModule>>,
    child: ScadStatementNode
  ): ScadStatementNode => {
    if (!binding.names.size) return child;
    const refs = extractReferencedIdentifiers(child.raw);
    if (![...binding.names].some(name => name.startsWith('$') || refs.has(name))) return child;
    let name: string;
    do { name = `__scadz_${mod.name}_${++scopeId}`; } while (program.modules.has(name));
    const bodyRaw = `${binding.locals}\n${child.raw}\n`;
    const def = { ...mod, name, bodyRaw, isBraced: true,
      fullRaw: `module ${name}(${mod.paramsRaw}) {\n${bodyRaw}}` };
    program.modules.set(name, def);
    program.moduleOrder.push(def);
    return { ...child, labelSource: child.labelSource ?? child.raw, raw: `${name}(${args});` };
  };
  const unwrappedModules = new Set<string>();
  const symmetryModules = detectSymmetryMirrorModules(program);
  const displayWrappers = new Set(program.moduleOrder.filter(mod =>
    /\bchildren\s*\(/.test(mod.bodyRaw) && forwardsChildrenOnly(mod.bodyRaw)
  ).map(mod => mod.name));

  // Multi-instance wrappers such as
  //   module mirror_pair() { children(); mirror([0,1,0]) children(); }
  // place one child several times. Inline them as independent instances when
  // every body statement is a chain of builtin transforms ending in children().
  // Transform arguments are folded to literals in the wrapper's (global) scope,
  // so the caller's locals can never capture them; the child keeps its scope.
  const INSTANCE_TRANSFORMS = new Set(['translate', 'rotate', 'mirror', 'scale', 'color', 'multmatrix']);
  const ARG_KEYWORDS = new Set(['v', 'a', 'c', 'alpha', 'm', 'true', 'false', 'undef']);
  const foldStaticArgs = (name: string, argsRaw: string): string | null => {
    const refs = [...extractReferencedIdentifiers(argsRaw)].filter(id => !ARG_KEYWORDS.has(id));
    if (!refs.length) return argsRaw;
    if (name === 'color' || name === 'multmatrix') return null;
    const env = program.constEnv;
    const vec = evalScadVector3(argsRaw, env.nums, env.vecs);
    if (vec) return `[${vec.map(fmtScadNum).join(', ')}]`;
    const scalar = name === 'rotate' || name === 'scale' ? evalScadNumericExpr(argsRaw, env.nums, env.vecs) : null;
    return scalar === null ? null : fmtScadNum(scalar);
  };
  const expandInstanceWrapper = (tail: string): string[] | null => {
    const call = matchLeadingCall(tail);
    const mod = call && program.modules.get(call.name);
    if (!call || !mod || mod.params.length || call.argsRaw.trim() || atomic.has(mod.name)) return null;
    const child = call.isBlock ? `{${call.blockInner}}` : call.rest.trim();
    if (!child || child === ';') return null;
    const bodyCode = stripScadCommentsAndStrings(mod.bodyRaw);
    if (/\$children\b|\bparent_module\s*\(|\$parent_modules\b/.test(bodyCode)) return null;
    const statements = splitBalancedScadStatements(mod.bodyRaw);
    if (statements.length < 2 || statements.length > 8) return null;
    const instances: string[] = [];
    for (const st of statements) {
      let cur = st.raw.trim();
      const chain: string[] = [];
      const before = instances.length;
      for (let step = 0; step < 12 && instances.length === before; step++) {
        const link = matchLeadingCall(cur);
        if (!link) return null;
        if (link.name === 'children') {
          if (link.argsRaw.trim() || link.rest.replace(/;\s*$/, '').trim()) return null;
          instances.push([...chain, child].join(' '));
          break;
        }
        if (!INSTANCE_TRANSFORMS.has(link.name) || link.isBlock || !link.rest) return null;
        const args = foldStaticArgs(link.name, link.argsRaw);
        if (args === null) return null;
        chain.push(`${link.name}(${args})`);
        cur = link.rest;
      }
      if (instances.length === before) return null;
    }
    return instances.length === statements.length ? instances : null;
  };

  /**
   * Unwraps static `if (...) ... else ...` dispatchers, `{ ... }` compound blocks,
   * drops non-geometry `assert`/`echo`/`sanity_check`/`label3d` statements,
   * expands bilateral `mirrory()`/`mirrorx()` symmetry wrappers, unrolls discrete assembly `for` loops,
   * and recursively expands pure sub-assembly grouping containers (`assy_base`, `assy_arm_one`, etc.).
   */
  const unwrapAssemblyStatements = (
    stmts: ScadStatementNode[],
    env: ScadConstEnv,
    depth: number,
    callStack: ReadonlySet<string> = new Set()
  ): ScadStatementNode[] => {
    if (depth > 22 || (remaining -= stmts.length) < 0) return stmts;
    const out: ScadStatementNode[] = [];

    for (const st of stmts) {
      if (isPureNonGeometryStatement(st.raw, env, program.nonGeomModules, 0)) {
        continue;
      }

      const { disabled, prefixes, tail } = splitDistributivePrefixesAndTail(
        st.raw,
        program.modules
      );
      if (disabled || !tail) continue;
      if (isPureNonGeometryStatement(tail, env, program.nonGeomModules, 0)) {
        continue;
      }

      const wrapper = matchLeadingCall(tail);
      if (wrapper && displayWrappers.has(wrapper.name) &&
          isPureNonGeometryStatement(wrapper.rest, env, program.nonGeomModules)) continue;

      // Check if any prefix is a zero-offset bilateral symmetry wrapper (`mirrory()` / `mirrorx()`)
      // and split into independent left/right symmetric instances!
      let expandedSymmetry = false;
      for (let pi = 0; pi < prefixes.length; pi++) {
        const pCall = matchLeadingCall(`${prefixes[pi]};`);
        const axis = pCall ? symmetryModules.get(pCall.name) : undefined;
        if (pCall && axis) {
          const offVal =
            pCall.argsRaw.trim() === ''
              ? 0
              : evalScadNumericExpr(pCall.argsRaw, env.nums, env.vecs);
          if (offVal === 0) {
            const before = prefixes.slice(0, pi);
            const after = prefixes.slice(pi + 1);
            const mirrorVec =
              axis === 'x' ? '[1, 0, 0]' : axis === 'y' ? '[0, 1, 0]' : '[0, 0, 1]';
            const branch1Raw = [...before, ...after, tail].join(' ');
            const branch2Raw = [...before, `mirror(${mirrorVec})`, ...after, tail].join(' ');
            out.push(
              ...unwrapAssemblyStatements(
                [
                  { raw: branch1Raw, leadingComment: st.leadingComment, inlineComment: st.inlineComment },
                  { raw: branch2Raw, leadingComment: st.leadingComment, inlineComment: st.inlineComment },
                ],
                env,
                depth + 1,
                callStack
              )
            );
            expandedSymmetry = true;
            break;
          }
        }
      }
      if (expandedSymmetry) continue;

      const instances = expandInstanceWrapper(tail);
      if (instances) {
        const prefixStr = prefixes.length > 0 ? `${prefixes.join(' ')} ` : '';
        out.push(...unwrapAssemblyStatements(instances.map(raw => ({
          raw: prefixStr + raw, leadingComment: st.leadingComment, inlineComment: st.inlineComment,
        })), env, depth + 1, callStack));
        continue;
      }

      const wrapChildWithPrefixes = (
        child: ScadStatementNode,
        inheritParentComment = true
      ): ScadStatementNode => {
        const prefixStr = prefixes.length > 0 ? `${prefixes.join(' ')} ` : '';
        return {
          raw: `${prefixStr}${child.raw}`,
          labelSource: child.labelSource ? prefixStr + child.labelSource : undefined,
          leadingComment: child.leadingComment || (inheritParentComment ? st.leadingComment : ''),
          inlineComment: child.inlineComment || (inheritParentComment ? st.inlineComment : ''),
        };
      };

      // Case A: Compound block `{ ... }` (including `union() { ... }` or `translate(...) { ... }`)
      if (tail.startsWith('{')) {
        const closeBrace = findMatchingDelimiter(tail, 0, '{', '}');
        if (closeBrace === tail.length - 1) {
          const innerStmts = splitBalancedScadStatements(tail.slice(1, closeBrace));
          if (innerStmts.some(ch => isScopeDeclaration(ch.raw))) {
            out.push(st);
            continue;
          }
          const unwrappedInner = unwrapAssemblyStatements(innerStmts, env, depth + 1, callStack);
          if (
            unwrappedInner.length === 1 ||
            depth <= 12 ||
            granularity === 'fine'
          ) {
            const inheritCmt = unwrappedInner.length === 1;
            for (const ch of unwrappedInner) {
              out.push(wrapChildWithPrefixes(ch, inheritCmt));
            }
            continue;
          }
        }
      }

      // Case B: Static `if (cond) ... [else ...]`
      if (/^if\s*\(/.test(tail)) {
        const parsedIf = parseLeadingIfStatement(tail);
        if (parsedIf) {
          const condVal = evalScadBoolCondition(parsedIf.cond, env);
          if (condVal !== null) {
            const chosenBranch = condVal ? parsedIf.thenInner : parsedIf.elseInner;
            if (chosenBranch && chosenBranch.trim()) {
              const branchStmts = splitBalancedScadStatements(chosenBranch);
              if (branchStmts.some(ch => isScopeDeclaration(ch.raw))) {
                out.push(st);
                continue;
              }
              const unwrappedBranch = unwrapAssemblyStatements(branchStmts, env, depth + 1, callStack);
              for (const ch of unwrappedBranch) {
                out.push(wrapChildWithPrefixes(ch, unwrappedBranch.length === 1));
              }
            }
            continue;
          }
        }
      }

      // Case C: Discrete `for (v = [e1, e2, ...])` or `for (v = vecVar)` loop
      if (/^for\s*\(/.test(tail)) {
        const tailNode: ScadStatementNode = {
          raw: tail,
          leadingComment: st.leadingComment,
          inlineComment: st.inlineComment,
        };
        // A nested loop may continue an unrolled iteration while the product of
        // all iteration counts stays within a small budget (e.g. 2 x 2 wheels).
        const budget = st.unrollBudget ?? 12;
        const unrolled = budget >= 2 ? tryUnrollSmallDiscreteFor(tailNode, env, Math.min(6, budget)) : null;
        if (unrolled && unrolled.length >= 2) {
          const callsUserPartMod = unrolled.some(
            (u) => Boolean(findLeafModuleCallAndWrappers(u.raw, program.modules).leafMod)
          );
          const soleLoop = stmts.length === 1 && (depth === 0 || st.unrollBudget !== undefined);
          if (granularity === 'fine' || callsUserPartMod || soleLoop) {
            const childBudget = Math.floor(budget / unrolled.length);
            for (const u of unrolled) {
              out.push(...unwrapAssemblyStatements(
                [{ ...wrapChildWithPrefixes(u), unrollBudget: childBudget }], env, depth + 1, callStack));
            }
            continue;
          }
        }
      }

      // Case D: Pure Sub-Assembly Grouping Container Call (e.g. `assy_base()`, `assy_arm_one(+1)`, `assy_head()`)
      const leafCall = matchLeadingCall(tail);
      if (
        leafCall &&
        !leafCall.isBlock &&
        leafCall.rest.replace(/;\s*$/, '').trim() === '' &&
        program.modules.has(leafCall.name) &&
        !callStack.has(leafCall.name) &&
        depth <= 8
      ) {
        const subMod = program.modules.get(leafCall.name)!;
        // Named product models are never needed to decide a split. The smart
        // boundary is a group of authored calls, not an individual CSG feature.
        const protectedPart = granularity === 'smart' &&
          (program.customizerLabels.has(subMod.name) || /^part_/i.test(subMod.name));
        const binding = !protectedPart && bindModule(subMod, leafCall.argsRaw, env);
        if (binding) {
          const hasSolidRoot = binding.geometry.some(gs => {
            const { tail } = splitDistributivePrefixesAndTail(gs.raw, program.modules);
            return LEAF_SOLID_MODELING_ROOTS.has(matchLeadingCall(tail)?.name ?? '');
          });
          if (!hasSolidRoot || granularity === 'fine') {
            const nextStack = new Set(callStack).add(subMod.name);
            const expanded = unwrapAssemblyStatements(binding.geometry, binding.env, depth + 1, nextStack);
            const partCalls = expanded.filter(es =>
              findLeafModuleCallAndWrappers(es.labelSource ?? es.raw, program.modules).leafMod);
            if (expanded.length >= 2 && (granularity === 'fine' || partCalls.length >= 2)) {
              for (const child of expanded) {
                out.push(wrapChildWithPrefixes(withModuleScope(subMod, leafCall.argsRaw, binding, child), false));
              }
              continue;
            }
          }
        }
      }

      // Case E: Keep unrecognized control flow and CSG intact.
      const rebuilt = prefixes.length > 0 ? `${prefixes.join(' ')} ${tail}` : tail;
      out.push({
        raw: rebuilt,
        leadingComment: st.leadingComment,
        inlineComment: st.inlineComment,
      });
    }

    return out;
  };

  if (!libraryMode) activeStmts = unwrapAssemblyStatements(activeStmts, activeConstEnv, 0);

  // Multi-hop single-module unwrapping (e.g. `print_part()` -> `otto()`, `dog()` -> `dog_assembly()`, `assy_robot()`) up to 6 hops
  for (let hop = 0; hop < 6; hop++) {
    if (libraryMode || activeStmts.length !== 1) break;
    const { disabled, prefixes, tail } = splitDistributivePrefixesAndTail(
      activeStmts[0].raw,
      program.modules
    );
    if (disabled || !tail) break;
    const topCall = matchLeadingCall(tail);
    if (!topCall || topCall.isBlock || topCall.rest.replace(/;\s*$/, '').trim() !== '') {
      break;
    }
    const targetMod = program.modules.get(topCall.name);
    if (!targetMod || unwrappedModules.has(targetMod.name)) {
      break;
    }
    const binding = bindModule(targetMod, topCall.argsRaw, activeConstEnv);
    if (!binding || !binding.geometry.length) break;
    unwrappedModules.add(targetMod.name);
    const expanded = unwrapAssemblyStatements(binding.geometry, binding.env, 0, unwrappedModules);
    if (!expanded.length) break;
    // A sole root can carry dimensions needed for CSG distribution. Recreate
    // the root's lexical scope *after* extracting each translated branch.
    const localRoot = !prefixes.length && binding.names.size > 0;
    if (localRoot) {
      activeConstEnv = binding.env;
      encloseRoot = body => withModuleScope(targetMod, topCall.argsRaw, binding, {
        raw: body, leadingComment: '',
      }).raw;
    }
    activeStmts = expanded.map(child => {
      const scoped = localRoot ? child : withModuleScope(targetMod, topCall.argsRaw, binding, child);
      return { ...scoped, raw: [...prefixes, scoped.raw].join(' ') };
    });
    if (binding.names.size) break;
  }

  // 3. Extract disassemblable branch candidates (with Boolean Distributivity for `difference() { union() ... }`)
  const noopExplosionModules = detectNoopExplosionModules(program, activeConstEnv.nums);
  let strategyUsed: ScadDecompositionStrategy =
    libraryMode ? 'module_library' : unwrappedModules.size > 0 ? 'module_csg_split' : 'multi_top_calls';
  const candidates: ExtractedBranchCandidate[] = [];

  const emitCandidateFromStmt = (
    st: ScadStatementNode,
    distributedCutters: ScadStatementNode[],
    isHole: boolean
  ) => {
    const hasCutters = !isHole && distributedCutters.length > 0;
    const peeled = peelStaticOuterTransforms(
      st.raw,
      activeConstEnv,
      !hasCutters,
      noopExplosionModules
    );
    let bodyCode = peeled.innerCode;

    if (hasCutters) {
      const cutterShift =
        peeled.x !== 0 || peeled.y !== 0 || peeled.z !== 0
          ? `translate([${fmtScadNum(-peeled.x)}, ${fmtScadNum(-peeled.y)}, ${fmtScadNum(-peeled.z)}]) `
          : '';
      const cutterLines = distributedCutters
        .map((c) => `    ${cutterShift}${c.raw}`)
        .join('\n');
      bodyCode = `difference() {\n  union() {\n    ${peeled.innerCode}\n  }\n${cutterLines}\n}`;
    }

    const idx = candidates.length + 1;
    const label = inferReadableLabelForCandidate(st, peeled.innerCode, program, idx, isHole)
      .replace(/[\r\n]+/g, ' ').trim();

    candidates.push({
      label,
      bodyCode,
      x: peeled.x,
      y: peeled.y,
      z: peeled.z,
      rx: peeled.rx,
      ry: peeled.ry,
      rz: peeled.rz,
      color: peeled.color,
      hole: isHole,
      explodeVec: peeled.explodeVec,
    });
  };

  const expandedTop = activeStmts;

  // T(A - K) = T(A) - T(K) holds for every injective transform. Let a top-level
  // difference behind rotate/mirror/... chains take part in boolean distribution.
  const injectivePrefixes = (raw: string): { prefixes: string[]; diff: string } | null => {
    const { disabled, prefixes, tail } = splitDistributivePrefixesAndTail(raw, program.modules);
    if (disabled || !prefixes.length) return null;
    let body = tail;
    const braced = body.startsWith('{') ? splitBalancedScadStatements(body.slice(1, -1)) : null;
    if (braced) {
      if (braced.length !== 1 || findMatchingDelimiter(body, 0, '{', '}') !== body.length - 1) return null;
      body = braced[0].raw;
    }
    const diff = matchLeadingCall(body);
    if (!diff || diff.name !== 'difference' || !diff.isBlock) return null;
    for (const p of prefixes) {
      const c = matchLeadingCall(`${p};`);
      if (!c) return null;
      if (['translate', 'rotate', 'mirror', 'color', 'render'].includes(c.name)) continue;
      if (c.name === 'scale') {
        const env = activeConstEnv;
        const v = evalScadVector3(c.argsRaw, env.nums, env.vecs);
        const s = v ?? (() => { const n = evalScadNumericExpr(c.argsRaw, env.nums, env.vecs); return n === null ? null : [n, n, n]; })();
        if (s && s.every(n => n !== 0)) continue;
      }
      return null;
    }
    return { prefixes, diff: body };
  };

  for (const st of expandedTop) {
    const peeledOuter = peelStaticOuterTransforms(
      st.raw,
      activeConstEnv,
      false,
      noopExplosionModules
    );
    let outerPrefixes: string[] = [];
    let call = matchLeadingCall(peeledOuter.innerCode);
    if (call && call.name !== 'difference') {
      const lifted = injectivePrefixes(peeledOuter.innerCode);
      if (lifted) {
        outerPrefixes = lifted.prefixes;
        call = matchLeadingCall(lifted.diff);
      }
    }

    if (call && call.name === 'difference' && call.isBlock) {
      const diffChildren = splitBalancedScadStatements(call.blockInner);
      // Project holes subtract from *all* solids. Detach only when the whole
      // scene is this one difference, with no lexical declarations in its body.
      if (expandedTop.length !== 1 || diffChildren.some(ch => isScopeDeclaration(ch.raw))) {
        emitCandidateFromStmt(st, [], false);
        continue;
      }
      if (diffChildren.length >= 2) {
        const firstSolidNode = diffChildren[0];
        const cutterNodes = diffChildren.slice(1).filter(ch =>
          !isPureNonGeometryStatement(ch.raw, activeConstEnv, program.nonGeomModules));
        if (!cutterNodes.length || isPureNonGeometryStatement(firstSolidNode.raw, activeConstEnv, program.nonGeomModules)) {
          emitCandidateFromStmt(st, [], false);
          continue;
        }

        const wrapWithOuterTransform = (
          node: ScadStatementNode,
          includeColor: boolean
        ): ScadStatementNode => {
          let code = outerPrefixes.length ? `${outerPrefixes.join(' ')} ${node.raw}` : node.raw;
          if (peeledOuter.x !== 0 || peeledOuter.y !== 0 || peeledOuter.z !== 0) {
            code = `translate([${peeledOuter.x}, ${peeledOuter.y}, ${peeledOuter.z}]) ${code}`;
          }
          if (includeColor && peeledOuter.color) {
            code = `color("${peeledOuter.color}") ${code}`;
          }
          return {
            raw: code,
            leadingComment: node.leadingComment,
            inlineComment: node.inlineComment,
          };
        };

        const additiveBranches = unwrapAssemblyStatements(
          [wrapWithOuterTransform(firstSolidNode, true)],
          activeConstEnv,
          0,
          unwrappedModules
        );
        const shiftedCutters = cutterNodes.map((c) => wrapWithOuterTransform(c, false));

        if (additiveBranches.length >= 2) {
          // Boolean Distributivity: (A1 U A2 U ... U An) \ K = U_i (Ai \ K)
          strategyUsed = 'module_csg_split';
          if (holeMode === 'detachable_holes' && additiveBranches.length + shiftedCutters.length <= maxParts) {
            for (const branch of additiveBranches) {
              emitCandidateFromStmt(branch, [], false);
            }
            for (const cut of shiftedCutters) {
              emitCandidateFromStmt(cut, [], true);
            }
          } else {
            for (const branch of additiveBranches) {
              emitCandidateFromStmt(branch, shiftedCutters, false);
            }
          }
          continue;
        }

        // Single solid body + cutters: if this `difference()` is the ONLY statement in the file
        // (or user chose `detachable_holes`), split into 1 solid base + N movable hole objects!
        if (1 + shiftedCutters.length <= maxParts) {
          strategyUsed = 'single_solid_plus_holes';
          const solidNode = additiveBranches[0];
          if (solidNode) {
            if (!solidNode.leadingComment && st.leadingComment) {
              solidNode.leadingComment = st.leadingComment;
            }
            emitCandidateFromStmt(solidNode, [], false);
            for (const cut of shiftedCutters) {
              emitCandidateFromStmt(cut, [], true);
            }
            continue;
          }
        }
      }
    }

    emitCandidateFromStmt(st, [], false);
  }

  if (candidates.length === 0) {
    return buildSingleWrappedResult();
  }

  // Disambiguate any duplicate part labels (e.g. identical calls without distinct comments)
  const labelFreq = new Map<string, number>();
  for (const c of candidates) {
    labelFreq.set(c.label, (labelFreq.get(c.label) ?? 0) + 1);
  }
  const labelSeen = new Map<string, number>();
  for (const c of candidates) {
    const total = labelFreq.get(c.label) ?? 1;
    if (total > 1) {
      const curIdx = (labelSeen.get(c.label) ?? 0) + 1;
      labelSeen.set(c.label, curIdx);
      c.label = `${c.label} #${curIdx}`;
    }
  }

  // A difference whose separate cutters would exceed the cap stayed baked
  // above. Only positive bodies can be combined by this union.
  const finalCandidates: ExtractedBranchCandidate[] =
    candidates.length <= maxParts
      ? candidates
      : [
          ...candidates.slice(0, maxParts - 1),
          (() => {
            const rest = candidates.slice(maxParts - 1);
            const hasSolid = rest.some((r) => !r.hole);
            const mergedLines = rest.map((r) => {
              const rot =
                r.rx !== 0 || r.ry !== 0 || r.rz !== 0
                  ? `rotate([${fmtScadNum(r.rx)}, ${fmtScadNum(r.ry)}, ${fmtScadNum(r.rz)}]) `
                  : '';
              const tr =
                r.x !== 0 || r.y !== 0 || r.z !== 0
                  ? `translate([${fmtScadNum(r.x)}, ${fmtScadNum(r.y)}, ${fmtScadNum(r.z)}]) `
                  : '';
              const bodyNorm =
                r.bodyCode.endsWith(';') || r.bodyCode.endsWith('}')
                  ? r.bodyCode
                  : `${r.bodyCode};`;
              const color = r.color ? `color("${r.color}") ` : '';
              return `  ${tr}${rot}${color}${bodyNorm}`;
            });
            return {
              label: `其余合并特征组 (${rest.length} 项)`,
              bodyCode: `union() {\n${mergedLines.join('\n')}\n}`,
              x: 0,
              y: 0,
              z: 0,
              rx: 0,
              ry: 0,
              rz: 0,
              hole: !hasSolid,
            };
          })(),
        ];

  // 4. Materialize standalone `.scad` module file + `ScadPlacement` for each decomposed object
  //    using BFS transitive dependency closure so each part has 100% of its helpers & 0 unused tables!
  const directivesBlock = program.directives.join('\n');
  const safeProjectPrefix = sanitizeIdent(stem, 'assy').slice(0, 22);
  // Special variables are dynamically scoped. Even when the editor compiles
  // this file via use <parts/...>, preserve the source's tessellation settings.
  const resolution = ['$fn', '$fa', '$fs'].map(name =>
    program.globalSymbols.find(sym => sym.name === name && sym.kind === 'var')?.raw
      ?? (name === '$fn' ? '$fn = 0;' : '')
  ).filter(Boolean);
  const stamp = deterministicShortHash(
    `${stem}:${granularity}:${holeMode}:${cleanText}:${finalCandidates.map(c => c.bodyCode).join('\n')}`
  );
  const basePlacements: ScadPlacement[] = [];
  const parts: CadExtraPartFile[] = [];

  finalCandidates.forEach((cand, idx) => {
    const modName = `${safeProjectPrefix}_part_${idx + 1}_${stamp}`;
    const modFile = `${modName}.scad`;
    const scopedBody = encloseRoot(cand.bodyCode);
    const indentedBody = [...resolution, scopedBody].join('\n')
      .split('\n')
      .map((line) => `  ${line}`)
      .join('\n');

    const deps = collectTransitiveDependencies(scopedBody, program);

    const partSource = [
      SCAD_COMPONENT_HEADER,
      `// 拆装部件 ${idx + 1}/${finalCandidates.length}: ${cand.label}`,
      directivesBlock,
      deps.globalsBlock,
      deps.helpersBlock,
      `module ${modName}() {\n${indentedBody}\n}`,
    ]
      .filter(Boolean)
      .join('\n\n')
      .trim() + '\n';

    const problem = checkGeneratedPart(partSource, `${modName}();`, program);
    if (problem) throw new Error(`部件 ${idx + 1}「${cand.label}」${problem}`);

    const assignedColor =
      cand.color ||
      (cand.hole ? '#e11d48' : DISASSEMBLY_PALETTE[idx % DISASSEMBLY_PALETTE.length]);

    parts.push({ file: modFile, source: partSource });
    basePlacements.push({
      id: `p_${stamp}_${idx + 1}`,
      file: modFile,
      label: cand.label,
      source: partSource,
      call: `${modName}();`,
      x: cand.x,
      y: cand.y,
      z: cand.z,
      rx: cand.rx,
      ry: cand.ry,
      rz: cand.rz,
      color: assignedColor,
      hole: cand.hole,
      ...(cand.explodeVec ? { explodeVec: cand.explodeVec } : {}),
    });
  });

  const explodedPlacements = applyExplosionOffset(
    basePlacements,
    options.explosionMode ?? 'assembled',
    options.explosionDistanceMm ?? 0,
    options.partBounds
  );

  const solidCount = explodedPlacements.filter((p) => !p.hole).length;
  const holeCount = explodedPlacements.filter((p) => p.hole).length;
  const countDesc =
    holeCount > 0
      ? `${solidCount} 个实体零件 + ${holeCount} 个可调孔槽对象`
      : `${solidCount} 个独立可拆装实体零件`;

  const design: CadProjectDesign = {
    ...createEmptyCadDesign(stem),
    placements: explodedPlacements,
    parts,
    script: null,
  };

  return {
    design,
    basePlacements,
    strategyUsed,
    summary: (libraryMode
      ? `已提取 ${explodedPlacements.length} 个入口模块，保留各模块原始坐标`
      : `已自动拆解为 ${explodedPlacements.length} 个可拆装对象（${countDesc}）`)
      + (program.directives.length ? '。仍需外部依赖 ' + program.directives.join('、') : ''),
    partSummaries: explodedPlacements.map(toPartSummary),
  };
}

/**
 * Builds a single-object whole-imported (`整体导入`) `CadProjectDesign` from any `.scad` / `.csg` source.
 * Hoists all `include <...>` / `use <...>` directives safely outside comments/strings to file top-level,
 * preserves the script's own `$fn` / `$fa` / `$fs` tessellation settings, and optionally extrudes 2D-only
 * OpenSCAD drawings into a thin 3D sheet so 2D `.scad` scripts also preview visually in the 3D viewport.
 */
export function buildWholeImportedScadDesign(
  scadSource: string,
  options: {
    fileName?: string;
    title?: string;
    extrude2dHeightMm?: number;
  } = {}
): CadProjectDesign {
  const fileName = options.fileName || 'imported.scad';
  const stem =
    (options.title || fileName)
      .replace(/\.(?:scadz|scad|csg)$/i, '')
      .trim() || '未命名模型';
  const normalized = scadSource.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return createEmptyCadDesign(stem);
  }

  const { directives, body } = separateDirectives(normalized);
  let innerBody = body.trim();

  // If the file is a pure module library with no active top-level geometry calls, instantiate zero-arg entry modules if available
  if (!findLexicalProblem(normalized)) {
    const prog = parseScadProgram(normalized);
    const noScene = prog.calls.every((st) =>
      isPureNonGeometryStatement(st.raw, prog.constEnv, prog.nonGeomModules)
    );
    if (noScene) {
      const entries = libraryEntries(prog, normalized);
      if (entries.length > 0) {
        innerBody = [
          ...prog.globals,
          ...prog.moduleOrder.map((m) => m.fullRaw),
          ...entries.map((name) => `${name}();`),
        ].join('\n');
      }
    }
  }

  if (options.extrude2dHeightMm && options.extrude2dHeightMm > 0) {
    innerBody = `linear_extrude(height = ${fmtScadNum(options.extrude2dHeightMm)}) {\n${innerBody}\n}`;
  }

  const stamp = deterministicShortHash(`whole:${stem}:${options.extrude2dHeightMm ?? 0}:${normalized}`);
  const modName = `whole_${sanitizeIdent(stem, 'imported_model').slice(0, 28)}_${stamp}`;
  const modFile = `${modName}.scad`;
  const modCall = `${modName}();`;
  const modSource = [
    SCAD_COMPONENT_HEADER,
    ...directives,
    `module ${modName}() {`,
    innerBody,
    '}',
    '',
  ].join('\n');

  const placed: ScadPlacement = {
    id: `p_${stamp}_1`,
    file: modFile,
    label: stem,
    source: modSource,
    call: modCall,
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    color: DISASSEMBLY_PALETTE[0],
    hole: false,
  };

  return {
    ...createEmptyCadDesign(stem),
    placements: [placed],
    parts: [{ file: modFile, source: modSource }],
    script: null,
  };
}

/**
 * Requirement 1: Converts an OpenSCAD (`.scad`) script into `.scadz` single-file project bytes,
 * automatically decomposing the geometry into multiple disassemblable 3D objects.
 */
export function scadToScadz(
  scadSource: string,
  options: ScadToScadzOptions & ScadzBuildOptions = {}
): Uint8Array {
  const decomposed = decomposeScadToDisassemblableDesign(scadSource, options);
  const mainSource = convertDesignToStandaloneScad(decomposed.design, {
    includeRoundtripMarkers: true,
  });
  return buildScadzArchive(decomposed.design, {
    mainSource,
    previewStl: options.previewStl,
    colorScheme: options.colorScheme,
    projection: options.projection,
    customizerPresets: options.customizerPresets,
  });
}

/**
 * Converts a live `CadProjectDesign` into a 100% standalone, single-file OpenSCAD (`.scad`) script.
 * - Deduplicates shared globals, functions, and helper modules across parts (emitting each ONCE at top-level).
 * - Lexically scopes ONLY conflicting same-name-different-value variables inside referencing modules
 *   so cross-part variable collisions (`w = 20` vs `w = 50`) never overwrite each other.
 */
export function convertDesignToStandaloneScad(
  design: CadProjectDesign,
  options: { includeRoundtripMarkers?: boolean } = {}
): string {
  const includeMarkers = options.includeRoundtripMarkers !== false;

  if (
    design.placements.length === 0 &&
    design.shapes.length === 0 &&
    design.script &&
    design.script.trim()
  ) {
    const raw = design.script.trim();
    return raw.endsWith('\n') ? raw : `${raw}\n`;
  }

  // Normalize any legacy `shapes` into placements so everything exports uniformly
  const allPlacements: ScadPlacement[] = [
    ...design.placements,
    ...design.shapes.flatMap((shape) => {
      const file = `solid_${shape.kind}.scad`;
      const mod = BUILTIN_SCAD_PARTS.find((b) => b.file === file);
      if (!mod) return [];
      return [
        {
          id: shape.id,
          file,
          label: shape.name,
          source: mod.source,
          call: shapePrimitiveCall(shape),
          x: shape.x,
          y: shape.y,
          z: shape.z,
          rx: shape.rx,
          ry: shape.ry,
          rz: shape.rz,
          color: shape.color,
          hole: shape.hole,
        },
      ];
    }),
  ];

  const builtinMap = new Map<string, string>(
    builtinPartFiles().map((f) => [f.path.toLowerCase(), f.source])
  );
  const partSources = new Map<string, string>();

  for (const extra of design.parts) {
    partSources.set(extra.file, extra.source);
  }
  for (const pl of allPlacements) {
    if (pl.source && pl.source.trim()) {
      partSources.set(pl.file, pl.source);
    } else {
      const builtinSrc = builtinMap.get(`parts/${pl.file.toLowerCase()}`);
      if (builtinSrc) partSources.set(pl.file, builtinSrc);
    }
  }

  // Check if any part transitively uses `use <parts/...>` or `use <lib/sim_actuators.scad>`
  let needsSimActuatorLib = false;
  for (const src of [...partSources.values()]) {
    if (/\buse\s*<\s*lib\/sim_actuators\.scad\s*>/i.test(src)) {
      needsSimActuatorLib = true;
    }
    for (const m of src.matchAll(/\buse\s*<\s*parts\/([^>\s]+)\s*>/gi)) {
      const depFile = m[1];
      if (!partSources.has(depFile)) {
        const depSrc = builtinMap.get(`parts/${depFile.toLowerCase()}`);
        if (depSrc) partSources.set(depFile, depSrc);
      }
    }
  }

  // Parse all part files once and classify shared vs conflicting global symbols
  const parsedParts: Array<{ file: string; prog: ParsedScadProgram }> = [];
  const symbolDefinitions = new Map<string, Set<string>>();


  for (const [file, src] of partSources.entries()) {
    const prog = parseScadProgram(src);
    parsedParts.push({ file, prog });

    for (const sym of prog.globalSymbols) {
      const norm = sym.raw.replace(/\s+/g, ' ').trim();
      const set = symbolDefinitions.get(sym.name);
      if (set) set.add(norm);
      else symbolDefinitions.set(sym.name, new Set([norm]));
    }
  }

  const conflictingSymbolNames = new Set<string>();
  for (const [symName, defs] of symbolDefinitions.entries()) {
    if (defs.size > 1) {
      conflictingSymbolNames.add(symName);
    }
  }

  const externalDirectives = new Set<string>();
  const sharedGlobalLines: string[] = [];
  const emittedSharedGlobals = new Set<string>();
  const moduleSections: string[] = [];
  const emittedModuleNames = new Set<string>();

  if (needsSimActuatorLib) {
    moduleSections.push(`// ---- Built-in Actuator Library ----\n${SIM_ACTUATOR_LIB_SOURCE.trim()}`);
  }

  for (const { file, prog } of parsedParts) {
    for (const d of prog.directives) {
      if (!/\buse\s*<\s*(?:parts\/|lib\/sim_actuators\.scad)/i.test(d)) {
        externalDirectives.add(d);
      }
    }

    const localConflicts: ScadGlobalSymbol[] = [];
    for (const sym of prog.globalSymbols) {
      if (conflictingSymbolNames.has(sym.name)) {
        localConflicts.push(sym);
      } else if (!emittedSharedGlobals.has(sym.name)) {
        emittedSharedGlobals.add(sym.name);
        sharedGlobalLines.push(sym.raw);
      }
    }

    const partModBlocks: string[] = [];
    for (const mod of prog.moduleOrder) {
      if (emittedModuleNames.has(mod.name)) continue;

      const paramNames = new Set(mod.params.map((p) => p.name));
      const modRefs = extractReferencedIdentifiers(`${mod.paramsRaw}\n${mod.bodyRaw}`);
      // Inject ONLY conflicting globals that this module (or its body) actually references and doesn't shadow via params
      const neededConflicts = localConflicts.filter(
        (sym) => !paramNames.has(sym.name) && (modRefs.has(sym.name) || sym.name.startsWith('$'))
      );

      emittedModuleNames.add(mod.name);
      if (neededConflicts.length === 0) {
        partModBlocks.push(mod.fullRaw);
      } else {
        const injected = neededConflicts.map((s) => `  ${s.raw}`).join('\n');
        const bodyClean = mod.isBraced
          ? mod.bodyRaw.replace(/^\n+/, '')
          : `  ${mod.bodyRaw.trim()}`;
        partModBlocks.push(`module ${mod.name}(${mod.paramsRaw}) {\n${injected}\n${bodyClean}\n}`);
      }
    }

    if (partModBlocks.length > 0) {
      moduleSections.push(`// ---- 拆装零件模块: ${file} ----\n${partModBlocks.join('\n\n')}`);
    }
  }

  const formatPlacementLines = (pl: ScadPlacement): string => {
    const call = pl.call.trim().replace(/;\s*$/, '');
    const rx = fmtNum(pl.rx ?? 0);
    const ry = fmtNum(pl.ry ?? 0);
    const rz = fmtNum(pl.rz ?? 0);
    const x = fmtNum(pl.x);
    const y = fmtNum(pl.y);
    const z = fmtNum(pl.z);

    const rotPart = rx !== 0 || ry !== 0 || rz !== 0 ? `rotate([${rx}, ${ry}, ${rz}]) ` : '';
    const partSrc = partSources.get(pl.file) || pl.source || '';
    const hasInternalColors = /\bcolor\s*\(/.test(stripScadComments(partSrc));
    const colPart = !pl.hole && pl.color && !hasInternalColors ? `color("${pl.color}") ` : '';
    const invokeLine = `translate([${x}, ${y}, ${z}]) ${rotPart}${colPart}${call};`;

    if (!includeMarkers) {
      return `    ${invokeLine}`;
    }
    const meta: RoundtripMarkerMeta = {
      id: pl.id,
      file: pl.file,
      label: pl.label,
      call: `${call};`,
      x,
      y,
      z,
      ...(rx !== 0 ? { rx } : {}),
      ...(ry !== 0 ? { ry } : {}),
      ...(rz !== 0 ? { rz } : {}),
      ...(pl.color ? { color: pl.color } : {}),
      hole: pl.hole,
      ...(pl.explodeVec ? { explodeVec: pl.explodeVec } : {}),
    };
    return `    ${ROUNDTRIP_PART_MARKER}${JSON.stringify(meta)}\n    ${invokeLine}`;
  };

  const solids = allPlacements.filter((p) => !p.hole);
  const holes = allPlacements.filter((p) => p.hole);

  let assemblyBlock = '// 当前项目暂无放置的 3D 元件';
  if (solids.length > 0 && holes.length === 0) {
    assemblyBlock = `// ---- 可拆装多对象总装场景 (${solids.length} 个实体部件) ----\nunion() {\n${solids
      .map(formatPlacementLines)
      .join('\n')}\n}`;
  } else if (solids.length > 0 && holes.length > 0) {
    assemblyBlock = `// ---- 可拆装多对象总装场景 (${solids.length} 个实体部件, ${holes.length} 个减料孔槽) ----\ndifference() {\n  union() {\n${solids
      .map(formatPlacementLines)
      .join('\n')}\n  }\n  union() {\n${holes.map(formatPlacementLines).join('\n')}\n  }\n}`;
  }

  const outSections = [
    `// ============================================================\n// AISCAD 导出单文件源码 (.scad)\n// 项目名称: ${
      design.title || '未命名设计'
    }\n// 部件数量: ${allPlacements.length} 个可拆装对象\n// ============================================================`,
    externalDirectives.size > 0 ? [...externalDirectives].join('\n') : '',
    sharedGlobalLines.length > 0 ? `// ---- 共享参数与函数定义 ----\n${sharedGlobalLines.join('\n')}` : '',
    ...moduleSections,
    assemblyBlock,
  ].filter(Boolean);

  return `${outSections.join('\n\n')}\n`;
}

/**
 * Requirement 2: Unpacks a `.scadz` archive byte buffer and converts it into a
 * single standalone `.scad` script string.
 */
export async function scadzToScad(
  scadzBytes: Uint8Array,
  options: { fallbackTitle?: string; includeRoundtripMarkers?: boolean } = {}
): Promise<string> {
  const parsed = await parseScadzArchive(scadzBytes, options.fallbackTitle || '导出设计');
  return convertDesignToStandaloneScad(parsed.design, {
    includeRoundtripMarkers: options.includeRoundtripMarkers !== false,
  });
}

export interface DecomposeScadWithAiOptions {
  fileName?: string;
  title?: string;
  customHint?: string;
  explosionMode?: ScadExplosionMode;
  explosionDistanceMm?: number;
  config?: ScadAiConfig;
  signal?: AbortSignal;
  onStatus?: (status: string) => void;
  onThinkingDelta?: (delta: string, full: string) => void;
  onDelta?: (chunk: string) => void;
  fetchImpl?: typeof fetch;
}

/**
 * Requirement 3 (AI Mode): Lazy-loads `scadScadzAi.ts` on demand to semantically
 * refactor an OpenSCAD script or multi-part project into named disassemblable sub-parts.
 */
export async function decomposeScadWithAi(
  scadSource: string,
  options: DecomposeScadWithAiOptions = {}
): Promise<{
  refactoredScad: string;
  result: ScadDecompositionResult;
  thinkingText: string;
  compilerVerified: boolean;
}> {
  const { decomposeScadWithAiImpl } = await import('./scadScadzAi');
  return decomposeScadWithAiImpl(scadSource, options);
}
