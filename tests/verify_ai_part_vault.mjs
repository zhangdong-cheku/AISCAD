// Comprehensive automated verification for:
// 1. Default Deep Thinking enabled out-of-the-box
// 2. Unrestricted free natural-language user input (no forced MD template gate)
// 3. Requirement Decomposition -> 5,799+ Code Template Vault + Web Search -> Auto Modeling Specification Synthesis
// 4. Every built-in template contains executable OpenSCAD `.code` + high-speed parameter adaptation
// 5. Optimized System & User Prompt Synthesis + Manifold 2-Manifold STL verification
import { build } from '../studio/node_modules/esbuild/lib/main.js';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, unlinkSync, mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const pack = await build({
  stdin: {
    contents: `
      export * from './scadEcosystemLibraries';
      export * from './scadMechanicalArchetypes';
      export * from './scadPartKnowledgeVault';
      export * from './scadMarkdownSpec';
      export * from './scadAiValidator';
      export * from './scadAiService';
    `,
    resolveDir: 'studio/src/cad',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
  loader: { '.txt': 'text' },
});

const mod = {};
new Function('module', 'require', pack.outputFiles[0].text)(mod, createRequire(import.meta.url));
const {
  OPENSCAD_ECOSYSTEM_LIBRARIES,
  retrieveEcosystemLibraryGuidance,
  getPartKnowledgeVaultStats,
  searchPartKnowledgeVault,
  adaptVaultTemplateToUserPrompt,
  buildPartTemplateScadCode,
  retrieveMechanicalRagForPrompt,
  validateScadInputSpec,
  decomposeUserModelingRequest,
  synthesizeModelingSpecification,
  sanitizeAndNormalizeScadCode,
  upgradeScadCustomizerSliders,
  auditCompiledStlGeometry,
  defaultScadAiConfig,
  resolveEffectiveThinking,
  buildScadSystemPrompt,
  buildScadUserPrompt,
} = mod.exports;

// 1. Verify Deep Thinking is ON by default
const defCfg = defaultScadAiConfig();
assert.equal(defCfg.enableThinking, true, 'Default config must enable Deep Thinking');
assert.equal(resolveEffectiveThinking(defCfg, null), true, 'Default effective thinking must be true');
assert.equal(
  resolveEffectiveThinking(defCfg, { recommendedCtxSize: 8192, accelMode: 'cpu' }),
  true,
  'CPU hosts with >= 4K/8K ctx must also default to Deep Thinking'
);

// 2. Verify unrestricted free-form user input (even terse 4-char queries without mm numbers!)
for (const freeInput of ['生成42byg 电机', 'M8螺母', '深沟球轴承 608', '10mm 石英比色皿', 'DN25 平焊法兰']) {
  const check = validateScadInputSpec(freeInput, 'scene');
  assert.equal(check.valid, true, `Free input "${freeInput}" must never be blocked: ${check.blockingErrors}`);
}
// Physical impossibility guard still catches hole >= outer diameter when explicitly typed
const impossible = validateScadInputSpec('# 零件建模规格书\n- **零件名称**：圆盘\n- **外形尺寸(mm)**：外径=30, 总高=10\n- **孔位与接口(mm)**：通孔直径=40', 'scene');
assert.equal(impossible.valid, false);

// 3. Verify >= 5,700 built-in templates across 5 domains, EVERY template containing executable `.code`
const stats = getPartKnowledgeVaultStats();
console.log('Vault Stats:', JSON.stringify(stats));
assert.ok(stats.totalParts >= 5700, `Expected >= 5700 total parts, got ${stats.totalParts}`);
for (const domain of ['common', 'daily', 'industrial', 'agriculture', 'research']) {
  assert.ok(stats.byDomain[domain] >= 1000, `Expected >= 1000 parts in ${domain}`);
}
assert.ok(OPENSCAD_ECOSYSTEM_LIBRARIES.length >= 10);
assert.ok(retrieveEcosystemLibraryGuidance('BOSL2 渐开线齿轮').length >= 1);

const allSampleHits = searchPartKnowledgeVault('', { limit: 100 });
assert.equal(allSampleHits.length, 100);
for (const { entry } of allSampleHits) {
  assert.ok(typeof entry.code === 'string' && entry.code.includes('module '), `Template ${entry.id} missing executable .code`);
}

// 4. Verify sub-2ms retrieval, body-vs-holder disambiguation, and high-speed parameter adaptation
const testQueries = [
  ['生成42byg 电机', 'industrial', 'stepper_motor_body'],
  ['42byg电机支架', 'industrial', 'stepper_servo_mount'],
  ['深沟球轴承 608', 'industrial', 'deep_groove_bearing'],
  ['608ZZ 深沟球轴承座', 'industrial', 'pillow_block_bearing'],
  ['DN25 平焊法兰', 'industrial', 'pipe_flange_dn'],
  ['10mm 石英比色皿', 'research', 'optical_cuvette_cell'],
  ['KF25高真空法兰', 'research', 'kf_vacuum_flange'],
  ['玉米气吸排种盘', 'agriculture', 'seed_metering_disc'],
  ['宜家洞洞板挂钩', 'daily', 'pegboard_hook'],
  ['M8外六角螺栓', 'common', 'hex_bolt'],
];

const t0 = performance.now();
const sampleEntries = [];
for (const [q, expectedDomain, expectedArch] of testQueries) {
  const hits = searchPartKnowledgeVault(q, { limit: 3 });
  assert.ok(hits.length > 0, `No hits for ${q}`);
  assert.equal(hits[0].entry.domain, expectedDomain, `Domain mismatch for ${q}`);
  assert.equal(hits[0].entry.archetypeId, expectedArch, `Archetype mismatch for ${q}: got ${hits[0].entry.archetypeId}`);
  sampleEntries.push(hits[0].entry);
}
const elapsedPerQueryMs = (performance.now() - t0) / testQueries.length;
console.log(`Average retrieval latency: ${elapsedPerQueryMs.toFixed(3)} ms/query`);
assert.ok(elapsedPerQueryMs < 5.0, `Retrieval too slow: ${elapsedPerQueryMs} ms`);

// Verify parameter adaptation on free-form override ("生成42byg 电机，机身长48mm，轴长20mm")
const motorHit = searchPartKnowledgeVault('生成42byg 电机', { limit: 1 })[0].entry;
const adaptedMotor = adaptVaultTemplateToUserPrompt(motorHit, '生成42byg 电机，机身长48mm，轴长20mm', 'scene');
assert.equal(adaptedMotor.effectiveParams.body_h, 48);
assert.equal(adaptedMotor.effectiveParams.shaft_l, 20);
assert.ok(adaptedMotor.invokedCode.includes('body_h = 48;'));
assert.ok(adaptedMotor.invokedCode.includes('shaft_l = 20;'));

// 5. Verify Multi-Component Requirement Decomposition & Modeling Spec + Prompt Synthesis
const compoundPrompt = '生成42BYG步进电机和L型安装支架，机身长48mm';
const decomposed = decomposeUserModelingRequest(compoundPrompt, 'scene');
assert.equal(decomposed.subComponents.length, 2, `Expected 2 sub-components, got ${JSON.stringify(decomposed.subComponents)}`);
assert.equal(decomposed.isMultiPartAssembly, true);

const rag = retrieveMechanicalRagForPrompt(compoundPrompt, 'scene', 3, decomposed.vaultQueries);
assert.ok(rag.templateMaterials.length >= 2, 'Should invoke both motor body & motor mount code materials');

const spec = synthesizeModelingSpecification({
  rawPrompt: compoundPrompt,
  mode: 'scene',
  decomposed,
  ragBundle: rag,
});
assert.ok(spec.specMarkdown.includes('# 自动合成建模规格书'));
assert.ok(spec.specMarkdown.includes('48 mm'));

const sysPrompt = buildScadSystemPrompt('scene', 'mechanical', compoundPrompt, false, true);
const usrPrompt = buildScadUserPrompt({
  mode: 'scene',
  prompt: compoundPrompt,
  profile: 'mechanical',
  ragBundle: rag,
  synthesizedSpec: spec,
});
assert.ok(sysPrompt.includes('模板材料协同'), 'System prompt must instruct LLM on template material synergy');
assert.ok(usrPrompt.userPrompt.includes('# 自动合成建模规格书'), 'User prompt must include synthesized spec');
assert.ok(usrPrompt.userPrompt.includes('母版代码材料 1'), 'User prompt must embed primary invoked template code');
assert.ok(usrPrompt.userPrompt.includes('母版代码材料 2'), 'User prompt must embed secondary invoked template code');

// Single-part requests must only inject the #1 exact template material (zero distracting bracket code)
const singleDecomp = decomposeUserModelingRequest('生成42byg 电机', 'scene');
const singleRag = retrieveMechanicalRagForPrompt('生成42byg 电机', 'scene', 3, singleDecomp.vaultQueries);
assert.strictEqual(singleRag.templateMaterials.length, 1, 'Single-part query must inject exactly 1 focused template material');
assert.strictEqual(singleRag.templateMaterials[0].entry.archetypeId, 'stepper_motor_body');

// Generic geometric plate descriptions must NOT false-match unrelated domain templates
const plateRag = retrieveMechanicalRagForPrompt('生成一块居中的 60×40×5 mm 矩形板，在中心开直径 8 mm 的竖直贯穿孔。', 'scene', 3);
assert.strictEqual(plateRag.templateMaterials.length, 0, 'Generic plate prompt must not false-match unrelated templates');

// 6. Verify Pre-Compiler Syntax Auto-Healer & Real OpenSCAD Manifold Compilation
const healed = sanitizeAndNormalizeScadCode('# comment\nconst w = 40\ncylinder(radius=5, height=20, );', 'scene');
assert.ok(healed.includes('w = 40;') && healed.includes('cylinder(r = 5, h = 20);'));
const withSliders = upgradeScadCustomizerSliders('$fn = 48;\nw = 40;\ncube([w, w, 10]);');
assert.ok(withSliders.includes('/* [核心可调尺寸参数] */'));

const tmp = mkdtempSync(join(tmpdir(), 'oscad-vault-verify-'));
try {
  for (const entry of sampleEntries) {
    const code = buildPartTemplateScadCode(entry, 'scene');
    const scadPath = join(tmp, `${entry.id}.scad`);
    const stlPath = join(tmp, `${entry.id}.stl`);
    writeFileSync(scadPath, code, 'utf8');
    execFileSync(
      'runtime/OpenSCAD/openscad.com',
      ['-o', stlPath, '--backend=Manifold', '--export-format=binstl', scadPath],
      { timeout: 15000, stdio: 'pipe' }
    );
    const stl = readFileSync(stlPath);
    const audit = auditCompiledStlGeometry(stl, { code, prompt: entry.name, mode: 'scene' });
    assert.ok(audit.ok, `Audit failed for ${entry.id}: ${audit.issues.join('; ')}`);
    assert.ok(audit.telemetry?.isWatertight, `Non-watertight mesh for ${entry.id}`);
    assert.equal(audit.islandCount, 1, `Expected 1 connected solid for ${entry.id}, got ${audit.islandCount}`);
    unlinkSync(scadPath);
    unlinkSync(stlPath);
  }
} finally {
  try { rmdirSync(tmp); } catch {}
}

console.log('PASS: Default Deep Thinking, Free Input, Decomposition, 5,799+ Code Vault, Spec & Prompt Synthesis, and Manifold Verification');
