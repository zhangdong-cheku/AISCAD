import { analyzeStlTelemetry, parseStlIndexedMesh, type StlMeshTelemetry } from './stlTelemetry';
import { parseOpenScadCustomizer } from './openScadCustomizer';
import { listScadModules, splitScadArguments } from './scadSyntax';
import type { ScadDesignProfile } from './scadAiKnowledge';
import { parseScadMarkdownSpec } from './scadMarkdownSpec';

export interface ScadMeshIslandInfo {
  triangleCount: number;
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
  sizeMm: [number, number, number];
  centerMm: [number, number, number];
  gapToMainMm: number;
}

export interface ScadGeometryAuditReport {
  ok: boolean;
  fatal: boolean;
  dimensionMismatch?: boolean;
  topologicalGenus?: number | null;
  bedContactAreaMm2?: number;
  telemetry: StlMeshTelemetry | null;
  islandCount: number;
  islands: ScadMeshIslandInfo[];
  hasFloatingIslands: boolean;
  customizerParamCount: number;
  moduleParamCount: number;
  issues: string[];
  warnings: string[];
  diagnosticForLlm: string;
}

const VECTOR3_ONLY_TRANSFORMS = new Set(['translate', 'scale', 'mirror']);

/**
 * Replaces code segments outside string literals and comments using `transformCodeChunk`.
 */
function mapOutsideStringsAndComments(
  source: string,
  transformChunk: (codeChunk: string) => string
): string {
  const tokenRe = /"(?:\\[\s\S]|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g;
  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(source)) !== null) {
    if (m.index > lastIdx) {
      out += transformChunk(source.slice(lastIdx, m.index));
    }
    out += m[0];
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < source.length) {
    out += transformChunk(source.slice(lastIdx));
  }
  return out;
}

/**
 * Auto-wraps common LLM unbracketed vector calls into valid OpenSCAD `[x, y, z]` / `[x, y]` vectors:
 * - `translate(10, 20, 5)` -> `translate([10, 20, 5])`
 * - `scale(1, 1, 2)` -> `scale([1, 1, 2])`
 * - `mirror(1, 0, 0)` -> `mirror([1, 0, 0])`
 * - `rotate(90, 0, 45)` -> `rotate([90, 0, 45])` (3 unnamed args is invalid in OpenSCAD without brackets)
 * - `cube(30, 20, 10)` / `cube(30, 20, 10, center=true)` -> `cube([30, 20, 10], ...)`
 * - `square(40, 20)` / `square(40, 20, center=true)` -> `square([40, 20], ...)`
 */
function fixUnbracketedVectorCalls(code: string): string {
  const callRe = /\b(translate|scale|mirror|rotate|cube|square)\s*\(/g;
  let result = '';
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = callRe.exec(code)) !== null) {
    const fnName = match[1];
    const openParenIdx = match.index + match[0].length - 1;

    // Make sure we are not inside a comment or string at match.index
    const prefix = code.slice(0, match.index);
    const lastLineStart = prefix.lastIndexOf('\n') + 1;
    const lineBefore = prefix.slice(lastLineStart);
    if (lineBefore.includes('//')) continue;

    // Find matching closing parenthesis
    let depth = 1;
    let i = openParenIdx + 1;
    let inStr = false;
    let inLineCmt = false;
    let inBlkCmt = false;
    for (; i < code.length; i++) {
      const ch = code[i];
      const nxt = code[i + 1];
      if (inLineCmt) {
        if (ch === '\n') inLineCmt = false;
        continue;
      }
      if (inBlkCmt) {
        if (ch === '*' && nxt === '/') {
          inBlkCmt = false;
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
        inLineCmt = true;
        i++;
        continue;
      }
      if (ch === '/' && nxt === '*') {
        inBlkCmt = true;
        i++;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) continue;

    const closeParenIdx = i;
    const rawInner = code.slice(openParenIdx + 1, closeParenIdx);
    const args = splitScadArguments(rawInner);
    let rewrittenInner: string | null = null;

    const isNamed = (a: string) => /^[A-Za-z_$][\w$]*\s*=/.test(a);
    const startsWithBracket = (a: string) => a.trim().startsWith('[');

    if (VECTOR3_ONLY_TRANSFORMS.has(fnName)) {
      if (
        (args.length === 2 || args.length === 3) &&
        args.every((a) => !isNamed(a)) &&
        !startsWithBracket(args[0])
      ) {
        rewrittenInner = `[${args.join(', ')}]`;
      }
    } else if (fnName === 'rotate') {
      if (args.length === 3 && args.every((a) => !isNamed(a)) && !startsWithBracket(args[0])) {
        rewrittenInner = `[${args.join(', ')}]`;
      }
    } else if (fnName === 'cube') {
      if (
        args.length >= 3 &&
        !isNamed(args[0]) &&
        !isNamed(args[1]) &&
        !isNamed(args[2]) &&
        !startsWithBracket(args[0])
      ) {
        const rest = args.slice(3);
        rewrittenInner =
          rest.length > 0
            ? `[${args[0]}, ${args[1]}, ${args[2]}], ${rest.join(', ')}`
            : `[${args[0]}, ${args[1]}, ${args[2]}]`;
      }
    } else if (fnName === 'square') {
      if (
        args.length >= 2 &&
        !isNamed(args[0]) &&
        !isNamed(args[1]) &&
        !startsWithBracket(args[0]) &&
        !/^(true|false)$/.test(args[1].trim())
      ) {
        const rest = args.slice(2);
        rewrittenInner =
          rest.length > 0 ? `[${args[0]}, ${args[1]}], ${rest.join(', ')}` : `[${args[0]}, ${args[1]}]`;
      }
    }

    if (rewrittenInner !== null) {
      result += code.slice(cursor, openParenIdx + 1) + rewrittenInner + ')';
      cursor = closeParenIdx + 1;
      callRe.lastIndex = cursor;
    }
  }

  result += code.slice(cursor);
  return result;
}

/**
 * Deterministic OpenSCAD Pre-Compiler Sanitizer & Normalizer.
 * Automatically repairs common Python/JS/C syntax leaks from 3B~7B LLMs before compiler verification.
 */
export function sanitizeAndNormalizeScadCode(
  rawCode: string,
  mode: 'scene' | 'part' | 'edit' = 'scene',
  allowedExtraFiles: string[] = []
): string {
  if (!rawCode || !rawCode.trim()) return '';

  const scadModifierPattern =
    /^\s*#\s*(?:cube|cylinder|sphere|polyhedron|polygon|circle|square|linear_extrude|rotate_extrude|hull|minkowski|union|difference|intersection|translate|rotate|scale|mirror|multmatrix|color|offset|projection|surface|text|import|for|if|let|[A-Za-z_]\w*\s*\()/;

  const extraFileSet = new Set(allowedExtraFiles.map((f) => f.replace(/\\/g, '/').toLowerCase()));

  // Step 1: Line-by-line comment, include guard, and statement semicolon normalization
  const lines = rawCode.replace(/\r\n/g, '\n').split('\n');
  const normalizedLines: string[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    let line = lines[idx];

    // Convert Python-style `# comment` while preserving OpenSCAD `#` highlight modifier
    if (/^\s*#/.test(line) && !scadModifierPattern.test(line)) {
      line = line.replace(/^(\s*)#/, '$1//');
    }

    // Guard against hallucinated non-existent external `include <...>` / `use <...>` libraries
    const incMatch = /^\s*(?:include|use)\s*<\s*([^>]+?)\s*>\s*;?\s*$/.exec(line);
    if (incMatch) {
      const target = incMatch[1].trim().replace(/\\/g, '/');
      const lowerTarget = target.toLowerCase();
      const isValidLib =
        lowerTarget.startsWith('bosl2/') ||
        lowerTarget.startsWith('mcad/') ||
        lowerTarget.startsWith('lib/') ||
        lowerTarget.startsWith('parts/') ||
        extraFileSet.has(lowerTarget) ||
        extraFileSet.has(`parts/${lowerTarget}`);
      if (!isValidLib) {
        normalizedLines.push(`// [已移除不存在的外部库引用] ${line.trim()}`);
        continue;
      }
    }

    // Fix JS/C declaration prefixes (`const w = 10;`, `let w = 10;`, `var w = 10;`, `float w = 10;`)
    line = line.replace(/^(\s*)(?:const|var|let|float|double|int)\s+([A-Za-z_]\w*\s*=)/, '$1$2');

    // Fix Python `def foo(a=1):` -> `module foo(a=1) {`
    line = line.replace(/^(\s*)def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:\s*$/, '$1module $2($3) {');

    // Fix inline `$fn = 48 cube(...)` missing semicolon
    if (/^\s*\$fn\s*=\s*\d+(?:\.\d+)?\s+[A-Za-z_$]/.test(line)) {
      line = line.replace(/^(\s*\$fn\s*=\s*\d+(?:\.\d+)?)\s+/, '$1;\n');
    }

    // Fix standalone `$fn = 48` missing semicolon
    line = line.replace(/^(\s*\$fn\s*=\s*\d+(?:\.\d+)?)\s*(\/\/.*)?$/, '$1;$2');

    // Fix leaf 3D/2D primitive call missing trailing semicolon (`cube([...], center=true)\n  cylinder(...)` silently swallows `cylinder` as a child of `cube`!)
    const leafPrimNoSemi =
      /^(\s*(?:translate\s*\([^;{}]*\)\s*|rotate\s*\([^;{}]*\)\s*|scale\s*\([^;{}]*\)\s*|color\s*\([^;{}]*\)\s*)*\b(?:cube|cylinder|sphere|polyhedron|circle|square|polygon|text)\s*\([^;{}]*\))\s*(\/\/.*)?$/.exec(
        line
      );
    if (leafPrimNoSemi) {
      const codePart = leafPrimNoSemi[1];
      let pDepth = 0;
      let bDepth = 0;
      for (const ch of codePart) {
        if (ch === '(') pDepth++;
        else if (ch === ')') pDepth--;
        else if (ch === '[') bDepth++;
        else if (ch === ']') bDepth--;
      }
      if (pDepth === 0 && bDepth === 0) {
        line = `${codePart};${leafPrimNoSemi[2] ? ' ' + leafPrimNoSemi[2] : ''}`;
      }
    }

    // Fix standalone simple numeric/bool/string assignment missing trailing semicolon
    const simpleAssignNoSemi =
      /^(\s*\$?[A-Za-z_]\w*\s*=\s*(?:true|false|-?\d+(?:\.\d+)?|"(?:[^"\\]|\\.)*"))\s*(\/\/.*)?$/.exec(line);
    if (simpleAssignNoSemi) {
      const nextNonEmpty = lines
        .slice(idx + 1)
        .map((l) => l.trim())
        .find((l) => l.length > 0 && !l.startsWith('//'));
      const isContinuation = nextNonEmpty ? /^[+\-*/%?:.\[,)]/.test(nextNonEmpty) : false;
      if (!isContinuation) {
        line = `${simpleAssignNoSemi[1]};${simpleAssignNoSemi[2] ? ' ' + simpleAssignNoSemi[2] : ''}`;
      }
    }

    normalizedLines.push(line);
  }

  let code = normalizedLines.join('\n');

  // Step 2: Token replacements outside strings & comments (Python/JS/CAD-library syntax leaks)
  code = mapOutsideStringsAndComments(code, (chunk) =>
    chunk
      .replace(/\bMath\.(PI|sin|cos|tan|asin|acos|atan|atan2|sqrt|abs|min|max|pow|floor|ceil|round)\b/g, '$1')
      .replace(/\bM_PI\b/g, 'PI')
      .replace(/\bTrue\b/g, 'true')
      .replace(/\bFalse\b/g, 'false')
      .replace(/\bNone\b/g, 'undef')
      .replace(/\b(?:elif|elseif)\s*\(/g, 'else if (')
      .replace(/\bbox\s*\(/g, 'cube(')
      // Python `for (i in range(0, 10, 2))` or `for (i = range(6))`
      .replace(
        /\bfor\s*\(\s*([A-Za-z_]\w*)\s*(?:in|=)\s*range\s*\(\s*([^,)]+)\s*,\s*([^,)]+)\s*,\s*([^)]+)\s*\)\s*\)/g,
        'for ($1 = [$2 : $4 : ($3) - 1])'
      )
      .replace(
        /\bfor\s*\(\s*([A-Za-z_]\w*)\s*(?:in|=)\s*range\s*\(\s*([^,)]+)\s*,\s*([^)]+)\s*\)\s*\)/g,
        'for ($1 = [$2 : ($3) - 1])'
      )
      .replace(
        /\bfor\s*\(\s*([A-Za-z_]\w*)\s*(?:in|=)\s*range\s*\(\s*([^)]+)\s*\)\s*\)/g,
        'for ($1 = [0 : ($2) - 1])'
      )
      // Trailing comma before `)` or `]`
      .replace(/,\s*([)\]])/g, '$1')
  );

  // Step 2b: Repair hallucinated named arguments on OpenSCAD primitives (`cylinder(radius=..., height=...)`, `sphere(diameter=...)`, `cube(width=..., depth=..., height=...)`)
  code = mapOutsideStringsAndComments(code, (chunk) =>
    chunk
      .replace(/\bcylinder\s*\(([^()]*)\)/g, (_, inner: string) => {
        const fixed = inner
          .replace(/\b(?:height|length)\s*=\s*/g, 'h = ')
          .replace(/\bradius1\s*=\s*/g, 'r1 = ')
          .replace(/\bradius2\s*=\s*/g, 'r2 = ')
          .replace(/\bradius\s*=\s*/g, 'r = ')
          .replace(/\b(?:diameter1|diam1)\s*=\s*/g, 'd1 = ')
          .replace(/\b(?:diameter2|diam2)\s*=\s*/g, 'd2 = ')
          .replace(/\b(?:diameter|diam)\s*=\s*/g, 'd = ');
        return `cylinder(${fixed})`;
      })
      .replace(/\bsphere\s*\(([^()]*)\)/g, (_, inner: string) => {
        const fixed = inner
          .replace(/\bradius\s*=\s*/g, 'r = ')
          .replace(/\b(?:diameter|diam)\s*=\s*/g, 'd = ');
        return `sphere(${fixed})`;
      })
      .replace(/\bcircle\s*\(([^()]*)\)/g, (_, inner: string) => {
        const fixed = inner
          .replace(/\bradius\s*=\s*/g, 'r = ')
          .replace(/\b(?:diameter|diam)\s*=\s*/g, 'd = ');
        return `circle(${fixed})`;
      })
      .replace(
        /\bcube\s*\(\s*(?:width|x)\s*=\s*([^,)]+)\s*,\s*(?:depth|y)\s*=\s*([^,)]+)\s*,\s*(?:height|z)\s*=\s*([^,)]+)(\s*,\s*center\s*=\s*(?:true|false))?\s*\)/g,
        'cube([$1, $2, $3]$4)'
      )
  );

  // Step 3: Auto-bracket unbracketed vector calls (`cube(10,20,30)`, `translate(1,2,3)`, etc.)
  code = mapOutsideStringsAndComments(code, fixUnbracketedVectorCalls);

  // Step 4: Inject `PI` if referenced without definition (ensures 100% compatibility across OpenSCAD builds)
  const stripped = mapOutsideStringsAndComments(code, (c) => c);
  if (/\bPI\b/.test(stripped) && !/\bPI\s*=/.test(stripped)) {
    code = `PI = 3.141592653589793;\n${code}`;
  }

  // Step 5: Ensure top-level `$fn` smoothness statement when curved primitives are present (even if inline `$fn=6` or `$fn=28` appears inside a primitive call)
  if (
    !/(?:^|\n)\s*\$fn\s*=\s*\d+(?:\.\d+)?\s*;/.test(code) &&
    /\b(cylinder|sphere|circle|rotate_extrude|offset)\s*\(/.test(code)
  ) {
    code = `$fn = 56;\n\n${code}`;
  }

  // Step 6: In `part` mode, remove trailing top-level self-call if module has default params
  if (mode === 'part') {
    const mods = listScadModules(code);
    if (mods.length > 0) {
      const primaryName = mods[0].name;
      const tailCallRe = new RegExp(`\\n\\s*${primaryName}\\s*\\([^;{}]*\\)\\s*;\\s*$`);
      if (tailCallRe.test(code)) {
        code = code.replace(tailCallRe, '\n');
      }
    }
  }

  return code.trim() + '\n';
}

function computeAabbGapMm(
  aMin: [number, number, number],
  aMax: [number, number, number],
  bMin: [number, number, number],
  bMax: [number, number, number]
): number {
  const dx = Math.max(0, aMin[0] - bMax[0], bMin[0] - aMax[0]);
  const dy = Math.max(0, aMin[1] - bMax[1], bMin[1] - aMax[1]);
  const dz = Math.max(0, aMin[2] - bMax[2], bMin[2] - aMax[2]);
  return Math.round(Math.hypot(dx, dy, dz) * 100) / 100;
}

/**
 * Computes connected triangle mesh components (3D islands) via Union-Find on welded vertices.
 * Because OpenSCAD Manifold boolean-unions any overlapping/touching solids into 1 mesh shell,
 * `islands.length > 1` reliably reveals disconnected floating parts in 3D space!
 */
export function detectStlConnectedIslands(stl: ArrayBuffer | Uint8Array, mesh = parseStlIndexedMesh(stl)): ScadMeshIslandInfo[] {
  const { vertices, triangles } = mesh;
  if (triangles.length === 0 || vertices.length === 0) return [];

  const parent = new Int32Array(vertices.length);
  for (let i = 0; i < vertices.length; i++) parent[i] = i;

  const find = (x: number): number => {
    let cur = x;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]];
      cur = parent[cur];
    }
    return cur;
  };

  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (const [ia, ib, ic] of triangles) {
    unite(ia, ib);
    unite(ib, ic);
  }

  const islandMap = new Map<
    number,
    {
      triCount: number;
      min: [number, number, number];
      max: [number, number, number];
    }
  >();

  for (const [ia, ib, ic] of triangles) {
    const root = find(ia);
    let acc = islandMap.get(root);
    if (!acc) {
      acc = {
        triCount: 0,
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
      };
      islandMap.set(root, acc);
    }
    acc.triCount++;
    for (const vi of [ia, ib, ic]) {
      const [x, y, z] = vertices[vi];
      if (x < acc.min[0]) acc.min[0] = x;
      if (y < acc.min[1]) acc.min[1] = y;
      if (z < acc.min[2]) acc.min[2] = z;
      if (x > acc.max[0]) acc.max[0] = x;
      if (y > acc.max[1]) acc.max[1] = y;
      if (z > acc.max[2]) acc.max[2] = z;
    }
  }

  const sorted = [...islandMap.values()].sort((a, b) => b.triCount - a.triCount);
  if (sorted.length === 0) return [];

  const main = sorted[0];
  const round1 = (v: number) => Math.round(v * 10) / 10;

  return sorted.map((item, idx) => {
    const sizeMm: [number, number, number] = [
      round1(item.max[0] - item.min[0]),
      round1(item.max[1] - item.min[1]),
      round1(item.max[2] - item.min[2]),
    ];
    const centerMm: [number, number, number] = [
      round1((item.min[0] + item.max[0]) / 2),
      round1((item.min[1] + item.max[1]) / 2),
      round1((item.min[2] + item.max[2]) / 2),
    ];
    return {
      triangleCount: item.triCount,
      boundsMin: [round1(item.min[0]), round1(item.min[1]), round1(item.min[2])],
      boundsMax: [round1(item.max[0]), round1(item.max[1]), round1(item.max[2])],
      sizeMm,
      centerMm,
      gapToMainMm: idx === 0 ? 0 : computeAabbGapMm(main.min, main.max, item.min, item.max),
    };
  });
}

export function promptExpectsMultiPartAssembly(prompt: string, profile?: ScadDesignProfile): boolean {
  if (profile === 'assembly_art') return true;
  return /(一对|两个|两件|多件|套装|分体|上盖.*底|盒盖|爆炸图|装配体|啮合|双齿轮|行星齿轮|连杆机构|四杆|曲柄滑块|轴承滚珠|多个独立|摆件|机器猫|机器人全身)/i.test(
    prompt
  );
}

export function promptExpectsThroughHole(prompt: string): boolean {
  const aff = (prompt || '').replace(/(?:无|不带|不含|不要|没有|实心无)[^，,、。；;）)\s]{1,14}/g, ' ');
  if (/(?:通孔|贯穿孔|贯穿圆孔|穿销孔|腰型?孔|长圆孔|\bthrough[- ]hole\b)/i.test(aff)) {
    return true;
  }
  if (
    /(?:安装孔|螺栓孔|螺钉孔|固定孔|轴孔)/i.test(aff) &&
    !/(?:盲孔|不通孔|螺母盲槽|定位坑|步进电机|42byg|57byg|86byg|nema\s*\d+|舵机)/i.test(aff)
  ) {
    return true;
  }
  if (
    /(?:垫圈|垫片|圆环|环规|滚轮|轴套|衬套|套筒|隔套|法兰|联轴器|螺母|齿轮|同步轮|皮带轮)/.test(aff) &&
    /(?:内径|内孔|中心孔)\s*[=:：ØøΦφ约为]?\s*\d/i.test(aff) &&
    !/(?:盲孔|封底|堵头|脚套|瓶盖)/i.test(aff)
  ) {
    return true;
  }
  return false;
}

// Infer dimensions only for a single, axis-aligned plate explicitly measured in mm.
export function plateSpec(prompt: string) {
  const hasExplicitPlateNoun = /矩形板|平板|方板|长方体|\bplate\b|rectangular block/i.test(prompt);
  const hasCenteredPlateRepair =
    /(?:保持|修复)[\s\S]{0,24}\d+\s*[×*xX]\s*\d+\s*[×*xX]\s*\d+\s*(?:mm|毫米)[\s\S]{0,16}(?:居中|中心)[\s\S]{0,16}(?:通孔|贯穿孔)/i.test(
      prompt
    );
  if (
    (!hasExplicitPlateNoun && !hasCenteredPlateRepair) ||
    /装配|支架|外壳|盒|轴承|法兰|齿轮|轴套|衬套|滑块|歧管|斜板|倾斜|旋转|凸台|加筋|bracket|assembly|inch|\bcm\b|厘米/i.test(
      prompt
    )
  )
    return null;
  const sizes = [...prompt.matchAll(/(\d+(?:\.\d+)?)\s*[×*xX]\s*(\d+(?:\.\d+)?)\s*[×*xX]\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/gi)];
  if (sizes.length !== 1) return null;
  const [w, d, h] = sizes[0].slice(1).map(Number);
  const diameter = /(?:直径|孔径|[φøΦ]|diameter)\s*=?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i.exec(prompt);
  const centered = /(?:中心|正中|居中|cent(?:er|r)ed)/i.test(prompt) && /通孔|贯穿孔|through[- ]hole/i.test(prompt)
    && !/倒角|沉孔|沉头|腰孔|腰型|滑槽|长圆|横向|偏心|四角|阵列|多个|盲孔|台阶|corner|pattern|counter|chamfer|blind|offset|slot/i.test(prompt);
  const bore = centered && diameter ? Number(diameter[1]) : 0;
  return { w, d, h, bore };
}

// A centered cube and a centered cutter should not have a half-thickness Z offset.
// Only propose the change for a simple subtraction. The caller must recompile and audit.
export function alignPlateCutter(code: string, prompt: string): string | null {
  const spec = plateSpec(prompt);
  if (!spec?.bore) return null;
  const plain = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  if ((plain.match(/\bcylinder\s*\(/g) ?? []).length !== 1 ||
      (plain.match(/\bcube\s*\(/g) ?? []).length !== 1 ||
      !/\bdifference\s*\(\s*\)\s*\{[\s\S]*\bcube\([^;]*center\s*=\s*true\s*\)\s*;/.test(plain) ||
      /\b(?:rotate|mirror|scale|for|if)\s*\(/.test(plain)) return null;
  if ((plain.match(/\bmodule\s+[A-Za-z_]\w*\s*\(/g) ?? []).length > 1) return null;
  let fixed = mapOutsideStringsAndComments(code, chunk =>
    chunk
      .replace(/\bunion\s*\(\s*\)\s*\{\s*(cube\s*\([^;]*center\s*=\s*true\s*\)\s*;)\s*\}/, '$1')
      .replace(
        /\btranslate\s*\(\s*\[\s*0\s*,\s*0\s*,\s*[-+\w. */()]+\]\s*\)\s*(?=cylinder\s*\()/,
        ''
      )
  );
  // Ensure the single through-hole cylinder inside a center=true plate also has center=true
  if (!/\bcylinder\s*\([^;]*\bcenter\s*=\s*true/.test(fixed)) {
    fixed = mapOutsideStringsAndComments(fixed, chunk =>
      chunk.replace(/\bcylinder\s*\(([^;]*)\)\s*;/, (_, args: string) =>
        `cylinder(${args.trim()}, center = true);`
      )
    );
  }
  return fixed === code ? null : fixed;
}

export function checkPlateDimensions(
  prompt: string, t: StlMeshTelemetry, mesh: ReturnType<typeof parseStlIndexedMesh>
): string[] {
  const spec = plateSpec(prompt);
  if (!spec) return [];
  const { w, d, h, bore } = spec;
  const { x, y, z } = t.sizeMm;
  const issues: string[] = [];
  if (Math.max(Math.abs(x-w), Math.abs(y-d), Math.abs(z-h)) > 0.05) {
    issues.push(`要求 ${w}×${d}×${h} mm，实际 ${x}×${y}×${z} mm。保持板的原始外形，不要添加多余实体。`);
  }
  if (bore > 0) {
    const cx = t.boundsMin.x + x/2, cy = t.boundsMin.y + y/2;
    const ring = mesh.vertices.filter(([a,b]) => Math.abs(Math.hypot(a-cx,b-cy) - bore/2) < 0.03);
    const missingRim = [t.boundsMin.z,t.boundsMax.z].some(face => ring.filter(v => Math.abs(v[2]-face)<0.02).length < 6);
    // A cap anywhere along the axis indicates a blind hole, even with two visible rims.
    const blocked = mesh.triangles.some(ids => {
      const sides = ids.map((id, i) => {
        const a = mesh.vertices[id], b = mesh.vertices[ids[(i+1)%3]];
        return (a[0]-cx)*(b[1]-cy) - (b[0]-cx)*(a[1]-cy);
      });
      return Math.abs(sides[0]+sides[1]+sides[2]) > 1e-7 &&
        (Math.min(...sides) >= -1e-7 || Math.max(...sides) <= 1e-7);
    });
    if (missingRim || blocked) {
      issues.push(`未检测到直径 ${bore} mm 的中心通孔。用 difference() 从居中板材减去同心圆柱，d=${bore}，h=${h+1}，两者 center=true，无需 translate。`);
    }
  }
  return issues;
}

/**
 * Performs deep 3D geometric, volumetric, watertightness, and floating-island audit
 * on the compiled STL buffer produced by OpenSCAD.
 */
export function auditCompiledStlGeometry(
  stl: ArrayBuffer | Uint8Array | null | undefined,
  options: {
    code: string;
    prompt: string;
    mode: 'scene' | 'part' | 'edit';
    profile?: ScadDesignProfile;
  }
): ScadGeometryAuditReport {
  const customizerParams = parseOpenScadCustomizer(options.code);
  const modules = listScadModules(options.code);
  const moduleParamCount = modules[0]?.params.length ?? 0;

  if (!stl || stl.byteLength <= 84) {
    return {
      ok: false,
      fatal: true,
      telemetry: null,
      islandCount: 0,
      islands: [],
      hasFloatingIslands: false,
      customizerParamCount: customizerParams.length,
      moduleParamCount,
      issues: ['编译结果为空网格（0 个三角面），未生成任何 3D 实体。'],
      warnings: [],
      diagnosticForLlm:
        '几何自检失败：编译生成的 STL 为空（0 个三角面）！请检查：(1) 是否忘记在脚本末尾调用主 module（或 module 内部只有变量没有几何体）；(2) `difference()` 的第一个子元素是否为空或被后续减料块完全吞没；(3) 是否只写了 2D `square`/`circle`/`polygon` 而漏掉了 `linear_extrude()`。',
    };
  }

  const mesh = parseStlIndexedMesh(stl);
  const telemetry = analyzeStlTelemetry(stl, mesh);
  if (!telemetry || telemetry.triangles < 4) {
    return {
      ok: false,
      fatal: true,
      telemetry: null,
      islandCount: 0,
      islands: [],
      hasFloatingIslands: false,
      customizerParamCount: customizerParams.length,
      moduleParamCount,
      issues: ['生成的网格三角面不足 4 个，无法构成闭合 3D 实体。'],
      warnings: [],
      diagnosticForLlm:
        '几何自检失败：生成的网格三角面不足 4 个，无法构成闭合 3D 实体。请检查几何体尺寸参数是否为负数或 0。',
    };
  }

  const issues: string[] = [];
  const warnings: string[] = [];
  const diagnostics: string[] = [];
  let fatal = false;

  const { x: sx, y: sy, z: sz } = telemetry.sizeMm;
  const minDim = Math.min(sx, sy, sz);
  const maxDim = Math.max(sx, sy, sz);

  if (minDim < 0.1 || telemetry.volumeMm3 < 0.5) {
    fatal = true;
    const msg = `几何体退化为近似零厚度薄片（包络尺寸 ${sx} × ${sy} × ${sz} mm，体积仅 ${telemetry.volumeMm3.toFixed(2)} mm³）。`;
    issues.push(msg);
    diagnostics.push(
      `${msg} 请检查 \`linear_extrude(height=...)\` 的高度参数，或检查 \`difference()\` 减料块坐标是否误把整个零件切穿吃空。`
    );
  }

  if (maxDim > 15000 || !Number.isFinite(maxDim)) {
    fatal = true;
    const msg = `几何体尺寸异常膨胀（最大跨度 ${maxDim} mm），疑似公式除零或三角函数弧度/角度混用。`;
    issues.push(msg);
    diagnostics.push(
      `${msg} 注意 OpenSCAD 的 sin()/cos()/tan() 参数单位是【角度 (degrees 0~360)】，切勿乘以 180/PI。`
    );
  }

  const islands = detectStlConnectedIslands(stl, mesh);
  const topologicalGenus =
    telemetry.isTwoManifold && typeof telemetry.eulerCharacteristic === 'number'
      ? Math.max(0, Math.round(islands.length - telemetry.eulerCharacteristic / 2))
      : null;
  const mismatches = checkPlateDimensions(options.prompt, telemetry, mesh);
  const mdMismatches =
    mismatches.length === 0 ? checkMarkdownSpecDimensions(options.prompt, telemetry, topologicalGenus) : [];
  issues.push(...mismatches, ...mdMismatches);
  diagnostics.push(...mismatches, ...mdMismatches);

  const expectsThroughHole = promptExpectsThroughHole(options.prompt);
  const missingThroughHole =
    expectsThroughHole && topologicalGenus !== null && topologicalGenus < 1 && mismatches.length === 0;
  if (missingThroughHole) {
    const hasSiblingDiff = /\bunion\s*\(\s*\)\s*\{[\s\S]*\}\s*difference\s*\(\s*\)\s*\{/.test(
      options.code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
    );
    const msg = `未检测到贯通孔洞（三维网格拓扑亏格 genus = 0，需求明确要求通孔/内孔特征）`;
    issues.push(msg);
    diagnostics.push(
      `三维拓扑贯通性自检未通过：需求明确要求通孔/轴孔/安装孔，但编译实测网格拓扑亏格 genus = 0（没有任何贯通隧道）！` +
        (hasSiblingDiff
          ? `检测到代码中将 \`union() { ... }\` 与 \`difference() { ... }\` 并列书写，导致减料没有作用在主体上！必须将整个增料主体作为外层 \`difference() { union() { 主体... } 减料孔... }\` 的第一个子块。`
          : `请检查 \`difference()\` 中的减料圆柱高度与坐标偏移，确保减料体两端各超出被切壁面至少 0.5~1.0 mm，彻底切穿实体而非盲孔。`)
    );
  }

  const bedContactAreaMm2 = computeBedContactAreaMm2(mesh, telemetry.boundsMin.z);
  const multiPartAllowed = promptExpectsMultiPartAssembly(options.prompt, options.profile);
  const hasFloatingIslands = islands.length > 1 && !multiPartAllowed;

  if (hasFloatingIslands) {
    const main = islands[0];
    const floatingDescs = islands
      .slice(1, 4)
      .map(
        (isl, idx) =>
          `悬浮块#${idx + 1}(尺寸 ${isl.sizeMm.join('×')}mm, 中心 [${isl.centerMm.join(', ')}], 距主实体悬空缝隙 ${isl.gapToMainMm}mm)`
      )
      .join('；');
    const msg = `检测到 ${islands.length} 个互不相连的分离实体（存在悬空孤岛）`;
    issues.push(msg);
    diagnostics.push(
      `三维拓扑连通性自检未通过：当前单零件模型分裂成了 ${islands.length} 个互不相连的几何孤岛！` +
        `主实体尺寸 ${main.sizeMm.join('×')}mm（范围 X:[${main.boundsMin[0]}..${main.boundsMax[0]}], Y:[${main.boundsMin[1]}..${main.boundsMax[1]}], Z:[${main.boundsMin[2]}..${main.boundsMax[2]}]），` +
        `分离部分：${floatingDescs}。` +
        `请修正 translate 坐标偏移或布尔切割尺寸，确保所有加强筋、凸台、铜柱、耳板向主实体内部延伸重叠至少 0.2mm，使 union() 融合成唯一连通的水密实体！`
    );
  }

  if (!telemetry.isWatertight) {
    warnings.push(`网格存在 ${telemetry.openEdges} 条开放边界，建议为布尔减料增加 0.05mm 防共面余量。`);
  }
  if (options.profile === '3d_print' && bedContactAreaMm2 < 4.0 && maxDim >= 15) {
    warnings.push(`底面贴床接触面积较小 (${bedContactAreaMm2.toFixed(1)} mm²)，3D打印切片时建议开启 Brim 裙边或将平底面朝下放置。`);
  }

  const allDimMismatches = mismatches.length + mdMismatches.length;
  return {
    ok: !fatal && !hasFloatingIslands && allDimMismatches === 0 && !missingThroughHole,
    dimensionMismatch: allDimMismatches > 0,
    topologicalGenus,
    bedContactAreaMm2,
    fatal,
    telemetry,
    islandCount: islands.length,
    islands,
    hasFloatingIslands,
    customizerParamCount: customizerParams.length,
    moduleParamCount,
    issues,
    warnings,
    diagnosticForLlm: diagnostics.join('\n\n'),
  };
}

function computeBedContactAreaMm2(
  mesh: ReturnType<typeof parseStlIndexedMesh>,
  zMin: number
): number {
  let area = 0;
  const tol = 0.08;
  for (const [ia, ib, ic] of mesh.triangles) {
    const a = mesh.vertices[ia];
    const b = mesh.vertices[ib];
    const c = mesh.vertices[ic];
    if (
      Math.abs(a[2] - zMin) <= tol &&
      Math.abs(b[2] - zMin) <= tol &&
      Math.abs(c[2] - zMin) <= tol
    ) {
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
      const cx = aby * acz - abz * acy;
      const cy = abz * acx - abx * acz;
      const cz = abx * acy - aby * acx;
      area += 0.5 * Math.hypot(cx, cy, cz);
    }
  }
  return Math.round(area * 10) / 10;
}

/**
 * Verifies compiled STL outer envelope against explicit target dimensions
 * (in either structured spec or unambiguous free-form cylindrical/box specs)
 * to catch severe scale / radius-vs-diameter 2x bugs while accounting for protruding shafts/ears.
 */
function checkMarkdownSpecDimensions(
  prompt: string,
  telemetry: StlMeshTelemetry,
  topologicalGenus: number | null = null
): string[] {
  const md = parseScadMarkdownSpec(prompt);
  // Strip negated clauses like "无顶盖" / "无外部安装耳" / "不带法兰" so negated features never trigger additive allowances!
  const affirmativePrompt = prompt.replace(/(?:无|不带|不含|不要|没有)[^，,、。；;）)\s]{1,12}/g, ' ');
  const hasProtrudingStem =
    /(?:电机|螺栓|螺钉|漏斗|铜柱|花键|接管|shaft_l|shank_l|spout_h|stub_h|stud_h|输出轴|螺杆)/i.test(affirmativePrompt);
  const hasAdditiveOuterFeature =
    /(?:安装耳|耳板|吊耳|手柄|握把|底座外延|裙边|外沿|护翼|散热片|卡扣外凸|上盖|分体|两个|一对|lug|tab|brim|fin|handle)/i.test(
      affirmativePrompt
    );

  const actualSorted = [telemetry.sizeMm.x, telemetry.sizeMm.y, telemetry.sizeMm.z].sort((a, b) => b - a);

  const exceedsTol = (expectedSorted: number[], relTol: number, absTol: number): boolean =>
    expectedSorted.some((exp, i) => {
      if (exp <= 1) return false;
      const act = actualSorted[i];
      const diff = Math.abs(act - exp);
      return diff / exp > relTol && diff > absTol;
    });

  if (!md.isMarkdownTemplate) {
    if (hasProtrudingStem || hasAdditiveOuterFeature) return [];

    // 1. Free-form cylindrical parts without protruding stems (washers, bushings, spacers, flanged sleeves with explicit total height)
    if (
      md.targetCylinderMm &&
      !promptExpectsMultiPartAssembly(prompt) &&
      !/(?:和|与|配|加|支架|底座|凸台|boss|正方形|方形|矩形|\d+\s*[×xX*]\s*\d+|三个|并排)/i.test(prompt)
    ) {
      const [od, ch] = md.targetCylinderMm;
      const expectedSorted = [od, od, ch].sort((a, b) => b - a);
      const hasToleranceNote = /(?:公差|倒角|圆角|chamfer|fillet)/i.test(prompt);
      const relTol = hasToleranceNote ? 0.12 : 0.08;
      const absTol = hasToleranceNote ? 2.0 : 1.2;
      if (exceedsTol(expectedSorted, relTol, absTol)) {
        return [
          `需求指定回转体外径 Ø${od} mm、总高/厚 ${ch} mm，但编译实测包络为 ${telemetry.sizeMm.x}×${telemetry.sizeMm.y}×${telemetry.sizeMm.z} mm，尺寸不符（请检查 cylinder(d=${od}, h=${ch}) 是否误用了半径 r=${od} 或漏加了轴向分段高度）。`,
        ];
      }
      return [];
    }

    // 2. Unambiguous single-part outer bounding box in free-form prompt (e.g. L-brackets, enclosures, blocks with explicit L×W×H mm)
    const triples = [
      ...prompt.matchAll(/(\d+(?:\.\d+)?)\s*[×*xX]\s*(\d+(?:\.\d+)?)\s*[×*xX]\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/gi),
    ];
    const singleBoxTarget: [number, number, number] | null =
      md.targetBoxMm ||
      (triples.length === 1 &&
      /(?:外形|外廓|包络|整体尺寸|总尺寸|L\s*型|直角支架|角码|收纳盒|外壳|盒体|底座尺寸)/i.test(prompt) &&
      !/(?:凸台|立柱|电机|轴承座|卡箍|管夹|boss)/i.test(prompt)
        ? [Number(triples[0][1]), Number(triples[0][2]), Number(triples[0][3])]
        : null);

    if (singleBoxTarget) {
      const expectedSorted = [...singleBoxTarget].sort((a, b) => b - a);
      if (exceedsTol(expectedSorted, 0.12, 2.0)) {
        return [
          `需求要求零件外形包络为 ${singleBoxTarget.join('×')} mm，但编译实测包络为 ${telemetry.sizeMm.x}×${telemetry.sizeMm.y}×${telemetry.sizeMm.z} mm，尺寸偏差超限（请核对长宽高变量赋值：L型支架立板总高包含底板厚而非额外叠加，盒体壁厚向内挖空而非向外加厚 2×wall）。`,
        ];
      }
      // Check hollow/open-box volume & bottom-floor sanity
      if (/(?:开口|无盖|挖空|空心|盒|壳体|收纳盒|外壳|槽深)/i.test(prompt)) {
        const boxVol = singleBoxTarget[0] * singleBoxTarget[1] * singleBoxTarget[2];
        if (boxVol > 100 && telemetry.volumeMm3 > boxVol * 0.82) {
          return [
            `需求要求空心/开口盒体（外廓 ${singleBoxTarget.join('×')} mm），但编译实测体积高达 ${telemetry.volumeMm3.toFixed(0)} mm³（占实心块 ${((telemetry.volumeMm3 / boxVol) * 100).toFixed(0)}%），内部空腔未被有效挖除！注意必须把被减增料主体放在外层 \`difference() { union() { 外壳主体... } 内腔减料cube... }\` 的第一项，严禁把 \`union()\` 与 \`difference()\` 并列写成两个兄弟块！`,
          ];
        }
        if (boxVol > 100 && telemetry.volumeMm3 < boxVol * 0.14) {
          return [
            `需求要求空心/开口盒体（外廓 ${singleBoxTarget.join('×')} mm），但编译实测体积仅 ${telemetry.volumeMm3.toFixed(0)} mm³（不足外包络 14%），疑似内腔减料块误加 \`center=true\` 切穿了底板或侧壁尺寸写错！标准写法：\`difference() { cube([L, W, H]); translate([wall, wall, wall]) cube([L - 2*wall, W - 2*wall, H]); }\`。`,
          ];
        }
        if (
          topologicalGenus !== null &&
          topologicalGenus > 0 &&
          /(?:顶部开口|无顶盖|开口无盖)/i.test(prompt) &&
          !promptExpectsThroughHole(prompt)
        ) {
          return [
            `顶部开口无孔盒体不应存在贯通孔洞（实测拓扑亏格 genus = ${topologicalGenus}，疑似内腔减料 \`cube\` 误用 \`center=true\` 向下切穿了 Z=0..wall 底板）！请改用非居中坐标：\`difference() { cube([L, W, H]); translate([wall, wall, wall]) cube([L - 2*wall, W - 2*wall, H]); }\`。`,
          ];
        }
      }
    }
    return [];
  }

  if (hasProtrudingStem) return [];
  const mdRelTol = hasAdditiveOuterFeature ? 0.25 : 0.12;
  const mdAbsTol = hasAdditiveOuterFeature ? 5.0 : 2.0;

  if (md.targetBoxMm) {
    const expectedSorted = [...md.targetBoxMm].sort((a, b) => b - a);
    if (exceedsTol(expectedSorted, mdRelTol, mdAbsTol)) {
      return [
        `规格书要求核心外形包络为 ${md.targetBoxMm.join('×')} mm，但当前编译实测包络为 ${telemetry.sizeMm.x}×${telemetry.sizeMm.y}×${telemetry.sizeMm.z} mm，尺寸偏差超限（请检查是否混淆了半径 r 与直径 d，或壁厚向外多加了 2×wall）。`,
      ];
    }
  } else if (md.targetCylinderMm) {
    const [od, ch] = md.targetCylinderMm;
    const expectedSorted = [od, od, ch].sort((a, b) => b - a);
    if (exceedsTol(expectedSorted, mdRelTol, mdAbsTol)) {
      return [
        `规格书要求回转体外径 Ø${od} mm、总高 ${ch} mm，但编译实测包络为 ${telemetry.sizeMm.x}×${telemetry.sizeMm.y}×${telemetry.sizeMm.z} mm（注意必须使用 cylinder(d=${od}) 而非 r=${od}，并核对总高度 ${ch} mm）。`,
      ];
    }
  }
  return [];
}

/**
 * Deterministically upgrades top-level numeric variable definitions in an OpenSCAD script
 * with `/* [参数调节] * /` grouping and `// [min:step:max]` slider range annotations
 * so every AI-generated part immediately exposes interactive Customizer UI sliders.
 */
export function upgradeScadCustomizerSliders(code: string): string {
  if (!code || !code.trim()) return code;
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  let insideBlock = 0;
  let hasGroupHeader = /\/\*\s*\[[^\]]+\]\s*\*\//.test(code);
  let insertedGroup = false;
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (
      insideBlock === 0 &&
      !/^(\$fn|\$fa|\$fs|eps|ov|PI)\b/.test(trimmed)
    ) {
      const m = /^([A-Za-z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?)\s*;(\s*\/\/.*)?$/.exec(trimmed);
      if (m) {
        const varName = m[1];
        const num = Number(m[2]);
        const comment = m[3] || '';
        const hasRange = /\[\s*-?\d+(?:\.\d+)?\s*:\s*-?\d+(?:\.\d+)?(?:\s*:\s*-?\d+(?:\.\d+)?)?\s*\]/.test(comment);
        if (!hasGroupHeader && !insertedGroup) {
          out.push('/* [核心可调尺寸参数] */');
          insertedGroup = true;
        }
        if (!hasRange && Number.isFinite(num) && num > 0) {
          const isInt = Number.isInteger(num) && !/(?:mod|pitch|thick|wall|tol|clear|flat)/i.test(varName);
          const step = isInt ? 1 : num < 2 ? 0.05 : 0.2;
          const minV = Math.max(step, Number((num * 0.35).toFixed(2)));
          const maxV = Math.max(num + step * 10, Number((num * 2.5).toFixed(1)));
          const prevLine = out.length > 0 ? out[out.length - 1].trim() : '';
          if (!prevLine.startsWith('//')) {
            out.push(`// ${varName} (mm)`);
          }
          out.push(`${varName} = ${m[2]}; // [${minV}:${step}:${maxV}]`);
          continue;
        }
      }
    }

    for (const ch of trimmed) {
      if (ch === '{') insideBlock++;
      else if (ch === '}') insideBlock = Math.max(0, insideBlock - 1);
    }
    out.push(line);
  }
  return out.join('\n');
}

/**
 * Formats OpenSCAD compiler errors/warnings with exact ±3 line source context and targeted OpenSCAD repair hints.
 */
export function formatCompilerDiagnosticForLlm(code: string, rawCompilerLog: string): string {
  const log = (rawCompilerLog || '').trim();
  const lines = code.split(/\r?\n/);
  const parts: string[] = [];

  parts.push(`OpenSCAD (Manifold) 编译器报错日志：\n${log.slice(0, 1600)}`);

  // Extract line numbers such as `line 24` or `, line 24`
  const lineNums = new Set<number>();
  for (const m of log.matchAll(/\bline\s+(\d+)\b/gi)) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 1 && n <= lines.length) {
      lineNums.add(n);
    }
  }

  if (lineNums.size > 0) {
    const snippets: string[] = [];
    for (const ln of [...lineNums].slice(0, 3)) {
      const start = Math.max(1, ln - 3);
      const end = Math.min(lines.length, ln + 3);
      const windowLines: string[] = [];
      for (let k = start; k <= end; k++) {
        const marker = k === ln ? '>>>' : '   ';
        windowLines.push(`${marker} ${String(k).padStart(3, ' ')} | ${lines[k - 1]}`);
      }
      snippets.push(`报错位置源码上下文（第 ${ln} 行附近）：\n${windowLines.join('\n')}`);
    }
    parts.push(snippets.join('\n\n'));
  }

  const hints: string[] = [];
  if (/Parser error|syntax error/i.test(log)) {
    hints.push(
      '语法报错排查要点：(1) 检查报错行及上一行末尾是否漏写分号 `;`；(2) OpenSCAD 变量不可重新赋值或使用 `+=` / `let x = 1`（局部表达式请用 `let(x = 1)` 或直接在模块顶部赋值 `x = 1;`）；(3) `if (...)` 不能直接写在向量 `[...]` 内部（向量内条件请用三元表达式 `cond ? a : b` 或列表推导 `[for (...) if (...) ...]`）；(4) 检查模块调用后是否有意外多余的逗号 `,)`。'
    );
  }
  if (/Ignoring unknown variable/i.test(log)) {
    hints.push(
      '未定义变量排查：OpenSCAD 所有变量必须在使用前或同级作用域中明确定义；检查拼写是否一致（如 `wall_t` vs `wall`、`hole_d` vs `hole_r`）。'
    );
  }
  if (/Ignoring unknown (?:module|function)/i.test(log)) {
    hints.push(
      '未定义模块/函数排查：禁止调用未在当前脚本内定义的外部辅助模块（如 `rounded_cube`、`chamfer_cylinder`、`fillet` 等），必须使用内置原语（`linear_extrude` + `offset` + `square` 或 `hull`）自行实现该 module。'
    );
  }
  if (/not a 3D object|2D object/i.test(log)) {
    hints.push(
      '2D/3D 混用报错：`square()`、`circle()`、`polygon()`、`offset()` 是 2D 图形，不能直接与 3D `cube()`/`cylinder()` 做 `union()` 或 `difference()`，必须先用 `linear_extrude(height = ...)` 拉伸为 3D 实体！'
    );
  }

  if (hints.length > 0) {
    parts.push(`针对性修复指南：\n- ${hints.join('\n- ')}`);
  }

  return parts.join('\n\n');
}
