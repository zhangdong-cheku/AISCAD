/**
 * Reproducible Held-Out AI Modeling Evaluation & Geometry Verification Suite (`tests/ai_eval/cases.jsonl`).
 *
 * Modes:
 *   1. `node tests/run_ai_eval.mjs --verify-corpus`
 *      Fast deterministic CI gate (< 15s): compiles all 80 held-out golden models through native OpenSCAD Manifold,
 *      verifies topological genus, watertightness, bounding-box & volume assertions, checks zero leakage against
 *      `scadInstructions.txt`, and asserts static system-prompt invariance (`buildScadSystemPrompt`).
 *   2. `node tests/run_ai_eval.mjs --live [--limit N] [--category cat] [--fast|--thinking] [--out report.json]`
 *      Drives the REAL TypeScript `generateScadCode` pipeline against `AISCAD.exe`'s in-process `StudioServer`
 *      (`NanbeigeAiManager` + `llama-server.exe` + native OpenSCAD Manifold), reporting pass@1, post-repair pass,
 *      template fallback rate, prompt_n / cache_n / cacheHitRatio, TTFT, and tok/s.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { buildSync } from '../studio/node_modules/esbuild/lib/main.js';

const root = process.cwd();
const casesPath = path.join(root, 'tests', 'ai_eval', 'cases.jsonl');
const instructionsPath = path.join(root, 'studio', 'src', 'cad', 'scadInstructions.txt');
const openscadExe = path.join(root, 'runtime', 'OpenSCAD', 'openscad.com');
const librariesDir = path.join(root, 'runtime', 'OpenSCAD', 'libraries');

const args = process.argv.slice(2);
const isVerifyCorpus = args.includes('--verify-corpus') || !args.includes('--live');
const isLive = args.includes('--live');
const forceFast = args.includes('--fast');
const forceThinking = args.includes('--thinking');
const stratified = args.includes('--stratified');
const limitIdx = args.indexOf('--limit');
const caseLimit = limitIdx >= 0 ? Math.max(1, Number(args[limitIdx + 1]) || 999) : 999;
const catIdx = args.indexOf('--category');
const categoryFilter = catIdx >= 0 ? String(args[catIdx + 1] || '').trim() : '';
const outIdx = args.indexOf('--out');
const customOutPath = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : '';

// Bundle real TypeScript AI service & STL topological analyzer
const bundled = buildSync({
  stdin: {
    contents: `
      export {
        buildScadSystemPrompt,
        buildScadUserPrompt,
        buildCompileVerificationCode,
        defaultScadAiConfig,
        generateScadCode,
        validateScadDraft,
        warmupNanbeigePrefix,
      } from './studio/src/cad/scadAiService';
      export {
        auditCompiledStlGeometry,
        detectStlConnectedIslands,
        sanitizeAndNormalizeScadCode,
      } from './studio/src/cad/scadAiValidator';
      export { retrieveMechanicalRagForPrompt } from './studio/src/cad/scadPartKnowledgeVault';
      export { analyzeStlTelemetry } from './studio/src/cad/stlTelemetry';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  loader: { '.txt': 'text' },
  logLevel: 'silent',
});

const mod = { exports: {} };
new Function('exports', 'require', 'module', bundled.outputFiles[0].text)(
  mod.exports,
  createRequire(import.meta.url),
  mod
);

const {
  buildScadSystemPrompt,
  buildCompileVerificationCode,
  defaultScadAiConfig,
  generateScadCode,
  warmupNanbeigePrefix,
  auditCompiledStlGeometry,
  detectStlConnectedIslands,
  retrieveMechanicalRagForPrompt,
  analyzeStlTelemetry,
} = mod.exports;

function loadCases() {
  const lines = fs
    .readFileSync(casesPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let parsed = lines.map((l, idx) => {
    try {
      return JSON.parse(l);
    } catch (e) {
      throw new Error(`Invalid JSON in cases.jsonl line ${idx + 1}: ${e.message}`);
    }
  });
  if (categoryFilter) {
    parsed = parsed.filter((c) => c.category === categoryFilter);
  }
  if (stratified) {
    const byCat = new Map();
    for (const item of parsed) {
      if (!byCat.has(item.category)) byCat.set(item.category, []);
      byCat.get(item.category).push(item);
    }
    const interleaved = [];
    let added = true;
    while (added && interleaved.length < caseLimit) {
      added = false;
      for (const arr of byCat.values()) {
        if (arr.length > 0 && interleaved.length < caseLimit) {
          interleaved.push(arr.shift());
          added = true;
        }
      }
    }
    return interleaved;
  }
  return parsed.slice(0, caseLimit);
}

function computeBinaryStlGenusAndTelemetry(stlBuffer) {
  const u8 = stlBuffer instanceof Uint8Array ? stlBuffer : new Uint8Array(stlBuffer);
  if (u8.byteLength < 84) {
    return { ok: false, reason: 'STL < 84 bytes' };
  }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const triCount = dv.getUint32(80, true);
  if (triCount === 0 || 84 + triCount * 50 !== u8.byteLength) {
    return { ok: false, reason: `Invalid binary STL length (${u8.byteLength} vs ${triCount} tris)` };
  }
  const telemetry = analyzeStlTelemetry(u8);

  // Quantize vertices to 1e-3 mm to compute exact topological Euler characteristic X = V - E + F => genus = 1 - X/2
  const vertMap = new Map();
  const edgeSet = new Set();
  const q = (v) => Math.round(v * 1000);
  const vidOf = (off) => {
    const k = `${q(dv.getFloat32(off, true))},${q(dv.getFloat32(off + 4, true))},${q(dv.getFloat32(off + 8, true))}`;
    let id = vertMap.get(k);
    if (id === undefined) {
      id = vertMap.size;
      vertMap.set(k, id);
    }
    return id;
  };
  for (let t = 0; t < triCount; t++) {
    const base = 84 + t * 50 + 12;
    const a = vidOf(base);
    const b = vidOf(base + 12);
    const c = vidOf(base + 24);
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (u === v) continue;
      const ek = u < v ? `${u}_${v}` : `${v}_${u}`;
      edgeSet.add(ek);
    }
  }
  const V = vertMap.size;
  const E = edgeSet.size;
  const F = triCount;
  const islands = detectStlConnectedIslands(u8);
  const islandCount = Math.max(1, islands.length);
  const euler = typeof telemetry.eulerCharacteristic === 'number' ? telemetry.eulerCharacteristic : V - E + F;
  const genus = islandCount - euler / 2;
  return {
    ok: true,
    triangles: triCount,
    telemetry,
    islandCount,
    euler,
    genus,
  };
}

function compileScadWithManifold(scadCode, mode, tmpDir, tag) {
  const execCode = buildCompileVerificationCode(scadCode, mode);
  if (!execCode) {
    return { compileOk: false, log: 'Empty executable OpenSCAD code' };
  }
  const scadFile = path.join(tmpDir, `${tag}.scad`);
  const stlFile = path.join(tmpDir, `${tag}.stl`);
  fs.writeFileSync(scadFile, execCode, 'utf8');
  const res = spawnSync(
    openscadExe,
    ['--backend=Manifold', '--export-format=binstl', '-o', stlFile, scadFile],
    {
      encoding: 'utf8',
      timeout: 60000,
      env: { ...process.env, OPENSCADPATH: librariesDir },
    }
  );
  const log = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
  if (res.status !== 0 || !fs.existsSync(stlFile) || fs.statSync(stlFile).size <= 84) {
    return { compileOk: false, log };
  }
  const stlBytes = fs.readFileSync(stlFile);
  return { compileOk: true, stlBytes, log };
}

function evaluateGeometryAssertions(testCase, stlBytes) {
  const parsed = computeBinaryStlGenusAndTelemetry(stlBytes);
  if (!parsed.ok) {
    return { geometryOk: false, reasons: [parsed.reason] };
  }
  const { telemetry, genus, islandCount } = parsed;
  const reasons = [];

  if (Array.isArray(testCase.expectedIslands)) {
    const [cMin, cMax] = testCase.expectedIslands;
    if (islandCount < cMin || islandCount > cMax) {
      reasons.push(`Connected island count mismatch: actual islands=${islandCount} vs expected [${cMin}, ${cMax}]`);
    }
  }

  if (!telemetry.isWatertight || !telemetry.isTwoManifold) {
    reasons.push(
      `Non-manifold/unclosed mesh (openEdges=${telemetry.openEdges}, nonManifoldEdges=${telemetry.nonManifoldEdges})`
    );
  }

  const actualSorted = [telemetry.sizeMm.x, telemetry.sizeMm.y, telemetry.sizeMm.z].sort((a, b) => b - a);
  const expectedSorted = [...testCase.expectedSortedBoxMm].sort((a, b) => b - a);
  const tol = testCase.boxTolMm ?? 0.5;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(actualSorted[i] - expectedSorted[i]) > tol) {
      reasons.push(
        `Bounding-box mismatch: actual sorted [${actualSorted.map((n) => n.toFixed(2)).join(', ')}] vs expected [${expectedSorted.join(', ')}] (±${tol} mm)`
      );
      break;
    }
  }

  if (Array.isArray(testCase.expectedGenus)) {
    const [gMin, gMax] = testCase.expectedGenus;
    if (genus < gMin - 1e-6 || genus > gMax + 1e-6) {
      reasons.push(`Topological genus mismatch: actual genus=${genus} vs expected [${gMin}, ${gMax}]`);
    }
  }

  if (Array.isArray(testCase.volumeRangeMm3)) {
    const [vMin, vMax] = testCase.volumeRangeMm3;
    if (telemetry.volumeMm3 < vMin || telemetry.volumeMm3 > vMax) {
      reasons.push(
        `Volume out of range: actual ${telemetry.volumeMm3.toFixed(1)} mm³ vs expected [${vMin}, ${vMax}] mm³`
      );
    }
  }

  return {
    geometryOk: reasons.length === 0,
    reasons,
    actualSortedBoxMm: actualSorted.map((n) => Number(n.toFixed(3))),
    genus,
    volumeMm3: Number(telemetry.volumeMm3.toFixed(2)),
    triangles: parsed.triangles,
  };
}

function verifyPromptNoLeakageAndPrefixInvariance(cases) {
  const instructionsText = fs.readFileSync(instructionsPath, 'utf8');
  assert.ok(
    !/w\s*=\s*56\s*;[\s\S]{0,80}port\s*=\s*18\s*;/.test(instructionsText),
    'scadInstructions.txt still contains leaked 56x30x34 port=18 benchmark bracket!'
  );
  for (const c of cases) {
    if (c.category === 'brackets') {
      const [a, b, d] = c.expectedSortedBoxMm;
      const exactTripleInPrompt =
        instructionsText.includes(`= ${a};`) &&
        instructionsText.includes(`= ${b};`) &&
        instructionsText.includes(`= ${d};`);
      assert.ok(!exactTripleInPrompt, `Bracket case ${c.id} dimensions leaked in scadInstructions.txt!`);
    }
  }

  // Verify static system-prompt invariance for KV prefix caching (`--cache-reuse`)
  const pScenePlate = buildScadSystemPrompt('scene', '3d_print', '居中矩形板 70×45×6 mm，中心开直径 10 mm 通孔', false, false);
  const pBracket = buildScadSystemPrompt('scene', 'mechanical', 'L 型直角支架 64×32×40 mm', false, false);
  const pVault = buildScadSystemPrompt('scene', 'mechanical', '42BYG 步进电机', true, true);
  const pPart = buildScadSystemPrompt('part', 'enclosure', '参数化外壳模块', false, false);
  const pEdit = buildScadSystemPrompt('edit', '3d_print', '修复语法错误', true, false);
  assert.equal(pScenePlate, pBracket, 'System prompt must stay invariant across plate vs bracket for KV prefix cache reuse');
  assert.equal(pScenePlate, pVault, 'System prompt must stay invariant across compact/vault modes for KV prefix cache reuse');
  assert.equal(pScenePlate, pPart, 'System prompt must stay invariant across scene vs part modes for KV prefix cache reuse');
  assert.equal(pScenePlate, pEdit, 'System prompt must stay invariant across scene vs edit modes for KV prefix cache reuse');

  // Verify Vault RAG hardware-keyword denoising: generic custom-dimension brackets/boxes must not pull NEMA17/breadboard templates
  const ragCustomBracket = retrieveMechanicalRagForPrompt(
    'L 型直角传感器安装支架：总宽 64 mm，底板深 32 mm，立板总高 40 mm，板厚 4 mm',
    'scene'
  );
  assert.equal(
    ragCustomBracket.templateMaterials.length,
    0,
    'Custom-dimension L-bracket without hardware code must not inject foreign NEMA17/SG90 template code'
  );
  const ragCustomBox = retrieveMechanicalRagForPrompt(
    '顶部开口的矩形电子控制盒壳体：外部总长 76 mm、外宽 52 mm、总高 26 mm，壁厚 3 mm',
    'scene'
  );
  assert.equal(
    ragCustomBox.templateMaterials.length,
    0,
    'Custom-dimension open enclosure without hardware code must not inject foreign breadboard/Gridfinity template code'
  );
  const ragStandardBearing = retrieveMechanicalRagForPrompt('生成标准 608ZZ 深沟球轴承模型', 'scene');
  assert.ok(
    ragStandardBearing.templateMaterials.length >= 1,
    'Explicit standard part code 608ZZ must still match high-confidence Vault template material'
  );
}

async function startInProcBridge() {
  const exePath = path.join(root, 'AISCAD.exe').replace(/'/g, "''");
  const distPath = path.join(root, 'studio', 'dist').replace(/'/g, "''");
  const psCode = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web.Extensions
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$asm = [Reflection.Assembly]::LoadFrom('${exePath}')
$st = $asm.GetType('OpenScadGreen.StudioServer', $true)
$srv = [Activator]::CreateInstance($st, @('${distPath}', '', $null, $null, $null, $null, $null))
$disp = $st.GetMethod('Dispatch')
Write-Output 'READY'
while (($line = [Console]::In.ReadLine()) -ne $null) {
  if ($line -eq 'EXIT') { break }
  $req = (New-Object Web.Script.Serialization.JavaScriptSerializer).DeserializeObject($line)
  [byte[]]$bodyBytes = if ($req['bodyB64']) { [Convert]::FromBase64String([string]$req['bodyB64']) } else { New-Object byte[] 0 }
  $invokeArgs = New-Object object[] 5
  $invokeArgs[0] = [string]$req['method']
  $invokeArgs[1] = [string]$req['path']
  $invokeArgs[2] = 'https://aiscad.local'
  $invokeArgs[3] = $bodyBytes
  $invokeArgs[4] = [long]$bodyBytes.Length
  $resp = $disp.Invoke($srv, $invokeArgs)
  $rt = $resp.GetType()
  $status = [int]$rt.GetField('StatusCode').GetValue($resp)
  $ct = [string]$rt.GetField('ContentType').GetValue($resp)
  $fp = [string]$rt.GetField('FilePath').GetValue($resp)
  $outBytes = if ($fp -and (Test-Path $fp)) { [IO.File]::ReadAllBytes($fp) } else { [byte[]]$rt.GetField('BodyBytes').GetValue($resp) }
  $b64 = if ($outBytes) { [Convert]::ToBase64String($outBytes) } else { '' }
  $js = New-Object Web.Script.Serialization.JavaScriptSerializer
  $js.MaxJsonLength = 67108864
  Write-Output ($js.Serialize(@{ status = $status; contentType = $ct; bodyB64 = $b64 }))
}
$srv.Dispose()
`;
  const proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCode], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  let lineBuf = '';
  const waiters = [];
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    lineBuf += chunk;
    let idx;
    while ((idx = lineBuf.indexOf('\n')) >= 0) {
      const line = lineBuf.slice(0, idx).trim();
      lineBuf = lineBuf.slice(idx + 1);
      if (!line) continue;
      const w = waiters.shift();
      if (w) w(line);
    }
  });
  const nextLine = () => new Promise((resolve) => waiters.push(resolve));
  const ready = await nextLine();
  assert.equal(ready, 'READY');

  let queue = Promise.resolve();
  const callHost = (method, apiPath, bodyBuf) => {
    const run = async () => {
      const payload = JSON.stringify({
        method,
        path: apiPath,
        bodyB64: bodyBuf ? Buffer.from(bodyBuf).toString('base64') : '',
      });
      proc.stdin.write(payload + '\n');
      const raw = await nextLine();
      const parsed = JSON.parse(raw);
      const bytes = parsed.bodyB64 ? Buffer.from(parsed.bodyB64, 'base64') : Buffer.alloc(0);
      return new Response(bytes, {
        status: parsed.status || 200,
        headers: { 'Content-Type': parsed.contentType || 'application/json; charset=utf-8' },
      });
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  };

  return {
    callHost,
    close: () => {
      try {
        proc.stdin.write('EXIT\n');
        proc.stdin.end();
      } catch {}
    },
  };
}

async function main() {
  const cases = loadCases();
  assert.ok(cases.length > 0, 'No evaluation cases matched!');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiscad-ai-eval-'));

  try {
    verifyPromptNoLeakageAndPrefixInvariance(cases);

    if (isVerifyCorpus) {
      let passed = 0;
      const corpusFailures = [];
      for (const c of cases) {
        const compiled = compileScadWithManifold(c.goldenScad, c.mode, tmpDir, c.id);
        if (!compiled.compileOk) {
          corpusFailures.push(`${c.id} [compile]: ${compiled.log}`);
          continue;
        }
        const audit = evaluateGeometryAssertions(c, compiled.stlBytes);
        const prodAudit = auditCompiledStlGeometry(compiled.stlBytes, {
          code: c.goldenScad,
          prompt: c.prompt,
          mode: c.mode,
        });
        if (!audit.geometryOk || !prodAudit.ok) {
          corpusFailures.push(
            `${c.id} [box=${JSON.stringify(audit.actualSortedBoxMm)} genus=${audit.genus} vol=${audit.volumeMm3}]: ` +
              [...audit.reasons, ...(prodAudit.ok ? [] : prodAudit.issues)].join('; ')
          );
          continue;
        }
        passed++;
      }
      if (corpusFailures.length > 0) {
        throw new Error(`Corpus verification failed (${corpusFailures.length} cases):\n  - ` + corpusFailures.join('\n  - '));
      }
      console.log(
        `PASS ai_eval corpus & prefix-invariance gate: ${passed}/${cases.length} held-out cases verified with Manifold + Euler genus + production validator.`
      );
      if (!isLive) return;
    }

    // Live LLM evaluation through the exact production TypeScript `generateScadCode` pipeline
    console.log(`\n=== Running Live Nanbeige4.3-3B Evaluation (${cases.length} held-out cases) ===`);
    const bridge = await startInProcBridge();
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      const u = url.startsWith('http') ? new URL(url).pathname + new URL(url).search : url;
      const method = (init?.method || 'GET').toUpperCase();
      const body =
        typeof init?.body === 'string'
          ? Buffer.from(init.body, 'utf8')
          : init?.body instanceof Uint8Array
            ? Buffer.from(init.body)
            : null;
      return bridge.callHost(method, u, body);
    };
    if (!globalThis.window) {
      globalThis.window = Object.assign(globalThis, {
        location: { origin: 'https://aiscad.local', protocol: 'https:', host: 'aiscad.local' },
      });
    }

    const warmT0 = performance.now();
    const warmRes = await warmupNanbeigePrefix({ wait: true, fetchImpl: globalThis.fetch });
    console.log(
      `  [WARMUP] status=${warmRes.status || 'unknown'} in ${Math.round(performance.now() - warmT0)}ms`
    );

    const cfg = {
      ...defaultScadAiConfig(),
      enableWebSearchBeforeGen: false,
      ...(forceFast ? { enableThinking: false, thinkingUserSet: true } : {}),
      ...(forceThinking ? { enableThinking: true, thinkingUserSet: true } : {}),
    };

    const caseReports = [];
    for (const c of cases) {
      const t0 = performance.now();
      let ttftMs = 0;
      const out = await generateScadCode({
        mode: c.mode,
        prompt: c.prompt,
        currentCode: c.currentCode || '',
        compileError: c.compileError || '',
        config: cfg,
        fetchImpl: globalThis.fetch,
        onSpeedUpdate: (sp) => {
          if (sp.ttftMs > 0 && ttftMs === 0) ttftMs = sp.ttftMs;
        },
      });
      const elapsedMs = Math.round(performance.now() - t0);
      const telemResp = await bridge.callHost('POST', '/api/ai/telemetry', Buffer.from('{}'));
      const telem = await telemResp.json();

      const compiled = compileScadWithManifold(out.code, c.mode, tmpDir, `live_${c.id}`);
      const geom = compiled.compileOk
        ? evaluateGeometryAssertions(c, compiled.stlBytes)
        : { geometryOk: false, reasons: [compiled.log || 'Compile failed'] };

      const usedTemplateFallback = Boolean(out.usedTemplateFallback) || /高速兜底/.test(out.summary || '');
      const repairs = out.repairRoundsUsed ?? 0;
      const compileAt1 = compiled.compileOk && repairs === 0 && !usedTemplateFallback;
      const geomAt1 = geom.geometryOk && repairs === 0 && !usedTemplateFallback;
      const inf = telem?.inference || {};

      const rec = {
        id: c.id,
        category: c.category,
        mode: c.mode,
        compilePassAt1: compileAt1,
        geometryPassAt1: geomAt1,
        finalCompilePass: compiled.compileOk,
        finalGeometryPass: geom.geometryOk,
        repairRounds: repairs,
        usedTemplateFallback,
        compilerVerifiedFlag: out.compilerVerified,
        geometryVerifiedFlag: Boolean(out.geometryVerified),
        ttftMs: inf.ttftMs || ttftMs || 0,
        elapsedMs,
        promptTokens: inf.promptTokens ?? 0,
        cachedTokens: inf.cachedTokens ?? 0,
        promptTokPerSec: inf.promptTokPerSec || inf.lastPromptTokPerSec || 0,
        decodeTokPerSec: inf.avgTokPerSec ?? 0,
        reasons: geom.reasons || [],
        code: out.code,
      };
      caseReports.push(rec);
      console.log(
        `  [${rec.finalGeometryPass ? 'PASS' : rec.finalCompilePass ? 'COMP-ONLY' : 'FAIL'}] ${c.id} | ` +
          `repairs=${rec.repairRounds} | ttft=${rec.ttftMs}ms | total=${rec.elapsedMs}ms | ` +
          `prompt=${rec.promptTokens} (cached=${rec.cachedTokens}) | ${rec.reasons[0] || 'OK'}`
      );
    }

    try {
      await bridge.callHost('POST', '/api/ai/server/stop', Buffer.from('{}'));
    } catch {}
    bridge.close();
    const n = caseReports.length;
    const pct = (cnt) => Number(((cnt * 100) / n).toFixed(1));
    const summary = {
      timestamp: new Date().toISOString(),
      casesCount: n,
      thinkingPolicy: forceFast ? 'fast' : forceThinking ? 'thinking' : 'auto',
      compilePassAt1Pct: pct(caseReports.filter((r) => r.compilePassAt1).length),
      geometryPassAt1Pct: pct(caseReports.filter((r) => r.geometryPassAt1).length),
      finalCompilePassPct: pct(caseReports.filter((r) => r.finalCompilePass).length),
      finalGeometryPassPct: pct(caseReports.filter((r) => r.finalGeometryPass).length),
      templateFallbackPct: pct(caseReports.filter((r) => r.usedTemplateFallback).length),
      avgTtftMs: Math.round(caseReports.reduce((s, r) => s + r.ttftMs, 0) / n),
      avgElapsedMs: Math.round(caseReports.reduce((s, r) => s + r.elapsedMs, 0) / n),
      totalPromptTokens: caseReports.reduce((s, r) => s + r.promptTokens, 0),
      totalCachedTokens: caseReports.reduce((s, r) => s + r.cachedTokens, 0),
      cases: caseReports,
    };
    const outFile =
      customOutPath ||
      path.join(
        process.env.AISCAD_QA_DIR || tmpDir,
        `ai_eval_report_${Date.now()}.json`
      );
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(summary, null, 2), 'utf8');
    console.log('\n=== AI Evaluation Summary ===');
    console.log(JSON.stringify({ ...summary, cases: undefined, reportPath: outFile }, null, 2));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
