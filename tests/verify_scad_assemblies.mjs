/**
 * Run from the repository root with node tests/verify_scad_assemblies.mjs.
 * Add --full to require all 50 cases (12 robot designs, 22 OpenSCAD examples,
 * 4 mechanical models and 12 self-contained multi-file test projects).
 * The six external fixtures are read-only. Pass --required to fail on a missing file.
 * Optional --out-dir PATH saves only verified .scadz archives, without overwriting files.
 * These checks compare evaluated CSG (including faceting, booleans and transforms).
 * Add --stl to run each placement independently through Manifold and validate its mesh.
 */
import assert from 'node:assert/strict';
import { multiFileCases } from './scad_multifile_cases.mjs';
import { compile, compareGeometry, compileMesh, compareMeshes, isolatedAssembly, verifyMeshes } from './scad_geometry.mjs';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { build } from '../studio/node_modules/esbuild/lib/main.js';

const outArg = process.argv.indexOf('--out-dir');
const outDir = outArg >= 0 ? process.argv[outArg + 1] : undefined;
if (outArg >= 0 && (!outDir || outDir.startsWith('--'))) throw Error('Expected --out-dir PATH');

const robotFiles = [
  String.raw`H:\ZDDISK2027\OneDrive\ZD_AI\996四足机器人\建模\四足套件\DOG_V100.scad`,
  String.raw`H:\ZDDISK2027\OneDrive\ZD_AI\999ROBOT\机械结构2\整机系统\整机_家庭助老机器人.scad`,
  String.raw`H:\ZDDISK2027\OneDrive\ZD_AI\998双足机器人\MOOC2_TWOF - 副本.scad`,
  String.raw`H:\ZDDISK2027\OneDrive\ZD_AI\999ROBOT\机械结构2\整机系统新2\小墨_PETG_升降电机双排八孔版 - 副本.scad`,
  String.raw`H:\ZDDISK2027\OneDrive\ZD_AI\998双足机器人\ESP32_S3_WROOM.scad`,
  String.raw`E:\Mooc2Bucket\MOOC2_HWLAB\十二种产品\课程设计\microduck\microduck300\md300_parts.scad`,
];

const full = process.argv.includes('--full');
const mdDeps = ['md300_lib.scad', 'md300_params.scad', 'single_side_arm_geometry.scad', 'duopan.scad', 'MG996R.scad'];
const fixtures = robotFiles.map((path, i) => ({
  path, group: 'robot', original: true,
  deps: i === 5 ? mdDeps : i === 2 ? ['MG996R.scad'] : [],
}));
if (full) {
  const extended = [
    [0, 'DOG_CAM_HEAD_V2'], [2, 'MG996R'], [2, 'duopan', ['MG996R.scad']],
    [2, 'MOOC2_TWOF', ['duopan.scad', 'MG996R.scad', 'ESP32_S3_WROOM.scad']],
    [5, 'md300_assembly', ['md300_parts.scad', ...mdDeps]],
    [5, 'md300_foot_covers', ['md300_parts.scad', ...mdDeps]],
  ];
  for (const [i, name, deps = []] of extended) {
    fixtures.push({ path: join(dirname(robotFiles[i]), name + '.scad'), deps, group: 'robot' });
  }
  for (const name of ['42byg', '608zz', 'dn25-flange', '10mm-cuvette']) {
    fixtures.push({ path: `tests/fixtures/generated-${name}.scad`, group: 'mechanical' });
  }
  for (const [category, names] of Object.entries({
    Advanced: ['animation', 'assert', 'children', 'children_indexed', 'GEB', 'offset'],
    Basics: ['CSG', 'CSG-modules', 'hull', 'LetterBlock', 'linear_extrude', 'logo_and_text',
      'logo', 'rotate_extrude', 'text_on_cube'],
    Parametric: ['candleStand', 'sign'],
    Old: ['example001', 'example002', 'example003', 'example006', 'example022'],
  })) {
    for (const name of names) fixtures.push({
      path: `runtime/OpenSCAD/examples/${category}/${name}.scad`,
      group: 'OpenSCAD', deps: name === 'logo_and_text' ? ['logo.scad'] : [],
    });
  }
  for (const test of multiFileCases) fixtures.push({
    ...test, path: test.name + '.scad', group: 'multi-file', deps: Object.keys(test.files),
  });
  assert.equal(fixtures.length, 50);
  assert.equal(new Set(fixtures.map(test => basename(test.path))).size, 50);
}

// md300_parts is a library with no executable assembly. Evaluate its public
// printable parts at their authored zero positions. No mirrored copies, empty
// sole placeholder, disabled battery bay, internal helpers or display servos.
const md300 = [
  'yaw2roll_L', 'hip_L', 'thigh_L', 'shin_L', 'foot_L', 'foot_cover_inner_L',
  'foot_cover_outer_L', 'trunk_core', 'trunk_shell', 'neck', 'neck_pitch',
  'head_yaw_bracket', 'head_frame', 'head_shell_bottom', 'head_shell_top', 'jaw', 'head_lower',
].map(name => `part_${name}();`).join('\n');

const bundle = await build({
  stdin: {
    contents: "export * from './cad/scadzProject'; export { extractWokwiZipArchive } from './engine/wokwiInterop';",
    resolveDir: 'studio/src',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
  define: { 'import.meta.env': '{}' },
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(
  mod, mod.exports, createRequire(import.meta.url)
);
const { scadToScadz, parseScadzArchive, scadzToScad, decomposeScadToDisassemblableDesign, extractWokwiZipArchive } = mod.exports;

function checkParts(fileName, placements) {
  if (fileName.startsWith('DOG')) assert.equal(placements.length, 18);
  else if (fileName.startsWith('MOOC2')) assert.equal(placements.length, 10);
  else if (fileName.startsWith('ESP32')) {
    assert.equal(placements.length, 13);
    assert.ok(placements.some(p => p.label.includes('camera_module')), 'camera incorrectly labelled');
  } else if (fileName === 'md300_parts.scad') {
    assert.equal(placements.length, 17, 'expected all public printable modules');
  } else {
    const isPetg = fileName.startsWith('小墨');
    assert.ok(placements.length >= (isPetg ? 40 : 18), 'mechanical subassemblies were not split');
    const required = isPetg
      ? ['slider_dual_box', 'arm_part_link1_hb', 'head_pitch_bracket_local', 'assy_phone_and_holder_front']
      : ['slider_B_box', 'slider_nut_box', 'head_body', 'head_cap'];
    for (const part of ['base_integrated_base_all', 'mast_bar', 'arm_part_arm_j2_qb', ...required]) {
      assert.ok(placements.some(p => p.label.includes(part)), `missing independent ${part}`);
    }
    assert.equal(placements.filter(p => p.label.includes('assy_wgf180')).length, isPetg ? 3 : 2);
    assert.equal(placements.filter(p => p.label.includes('assy_drive_side')).length, 2);
  }
}

async function verify(test, folder) {
  const { path, deps = [] } = test;
  const fileName = basename(path);
  const source = test.source ?? readFileSync(path, 'utf8');
  const original = mkdtempSync(join(folder, 'original-'));
  const inputs = new Map();
  // Supply only files recorded in the manifest. Native reference and converter
  // must resolve the same dependency tree, with no access from the output folder.
  for (const name of deps) {
    const body = test.files?.[name] ?? readFileSync(join(dirname(path), name), 'utf8');
    inputs.set(name, body);
    mkdirSync(dirname(join(original, name)), { recursive: true });
    writeFileSync(join(original, name), body);
  }
  const refSource = source + (fileName === 'md300_parts.scad' ? '\n' + md300 : '');
  const reference = compile(original, 'reference', refSource);
  const resolved = new Set();
  const archive = scadToScadz(source, { fileName, strictDependencies: true, resolveInclude(name) {
    assert.ok(inputs.has(name), `unexpected dependency ${name}`);
    resolved.add(name);
    return inputs.get(name);
  } });
  assert.equal(resolved.size, inputs.size, 'not all declared dependencies were resolved');
  const { design } = await parseScadzArchive(archive, fileName);
  const { placements } = design;
  if (test.original) checkParts(fileName, placements);
  if (fileName === 'md300_assembly.scad') {
    assert.equal(placements.length, 12);
    assert.ok(!placements.some(p => p.label.includes('part_battery_bay')), 'disabled child should be absent');
  }
  if (inputs.size) {
    const fromMap = decomposeScadToDisassemblableDesign(source, {
      fileName, scadFiles: Object.fromEntries(inputs), strictDependencies: true,
    });
    assert.deepEqual(fromMap.design.placements, placements, 'file map and resolver must agree');
  }
  assert.ok(placements.length, 'no placements');
  if (test.count) assert.equal(placements.length, test.count, 'incorrect decomposition');
  assert.equal(new Set(placements.map(p => p.id)).size, placements.length, 'duplicate placement IDs');

  const exported = await scadzToScad(archive);
  assert.ok(!/^\s*(?:include|use)\s*</m.test(exported), 'unresolved dependency in standalone export');
  const entries = await extractWokwiZipArchive(archive, { maxBytes: 32 * 1024 * 1024, maxEntries: 512 });
  const files = new Map(entries.map(entry => [entry.rawPath, entry.content]));
  assert.ok(files.get('main.scad') === exported, 'archived main.scad differs from export');
  for (const p of placements) {
    assert.ok(files.get(`parts/${p.file}`) === p.source, `missing or different archive source: ${p.file}`);
  }
  const reopened = decomposeScadToDisassemblableDesign(exported, { fileName });
  assert.equal(reopened.strategyUsed, 'roundtrip_markers');
  const metadata = list => list.map(({ source, ...p }) => p);
  assert.deepEqual(metadata(reopened.design.placements), metadata(placements), 'round-trip poses and metadata');

  const isolatedSource = isolatedAssembly(placements, { holes: true });
  const isolated = compile(folder, 'isolated', isolatedSource);
  if (!placements.some(p => p.hole)) {
    assert.equal(isolated.groups.length, placements.length);
    isolated.groups.forEach((group, i) => {
      assert.ok(group.length, `empty placement ${i + 1}: ${placements[i].label}`);
    });
  }
  const standalone = compile(folder, 'exported', exported);
  const restored = compile(folder, 'restored', isolatedAssembly(reopened.design.placements, { holes: true }));
  compareGeometry(isolated, restored, 'reimport');
  let method = 'CSG';
  try {
    compareGeometry(reference, isolated, 'independent placements');
    compareGeometry(reference, standalone, 'standalone export');
  } catch (error) {
    // Permit a different operation tree only for actual boolean redistribution.
    if (test.original || test.files || !(error instanceof assert.AssertionError) ||
        (!placements.some(p => p.hole) && !placements.some(p => p.source.includes('difference()')))) throw error;
    const originalMesh = compileMesh(original, 'reference', refSource);
    compareMeshes(originalMesh, compileMesh(folder, 'isolated', isolatedSource), 'independent placements');
    compareMeshes(originalMesh, compileMesh(folder, 'exported', exported), 'standalone export');
    method = 'STL';
  }
  if (process.argv.includes('--stl')) verifyMeshes(folder, fileName, placements);
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, fileName + 'z'), archive, { flag: 'wx' });
  }
  console.log(`PASS ${fileName} — ${placements.length} placements, ${reference.primitives} CSG primitives (${method})`);
  return { name: fileName, group: test.group, dependencies: resolved.size, parts: placements.length,
    holes: placements.filter(p => p.hole).length, primitives: reference.primitives, method, bytes: archive.length };
}

const results = [];
for (const test of fixtures) {
  const { path } = test;
  if (!full && !existsSync(path) && !process.argv.includes('--required')) {
    console.log(`SKIP ${path} (fixture unavailable)`);
    continue;
  }
  const folder = mkdtempSync(join(tmpdir(), 'scadz-regression-'));
  try {
    results.push(await verify(test, folder));
  } catch (error) {
    console.error(`FAIL ${path}`, error);
    process.exitCode = 1;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

console.log(`Verified ${results.length}/${fixtures.length} projects, ${results.filter(r => r.dependencies).length} multi-file, ${results.reduce((n, r) => n + r.parts, 0)} placements`);
if (full) assert.equal(results.length, 50);
if (outDir && results.length) {
  writeFileSync(join(outDir, 'results.json'), JSON.stringify({
    perPartSTL: process.argv.includes('--stl'), results,
  }, null, 2) + '\n', { flag: 'wx' });
}
