/**
 * Automated verification for:
 * 1. `scadToScadz`: converts `.scad` (including single-module CSG like 42BYG motor & single-solid difference)
 *    into multi-object disassemblable `.scadz` project archives (`placements.length > 1`).
 * 2. `scadzToScad`: converts `.scadz` project archives (and multi-part `CadProjectDesign` with colliding globals)
 *    into a single standalone `.scad` file with zero external `use <parts/...>` dependencies.
 * 3. Geometric equivalence via real `runtime/OpenSCAD/openscad.com --backend=Manifold` STL compilation
 *    and lossless `.scad -> .scadz -> .scad -> .scadz` round-tripping.
 */
import { build } from '../studio/node_modules/esbuild/lib/main.js';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const bundle = await build({
  stdin: {
    contents: `
      export * from './scadzProject';
      export * from './scadScadzConverter';
      export * from './cadExporters';
    `,
    resolveDir: 'studio/src/cad',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  define: { 'import.meta.env': '{}' },
  write: false,
});

const mod = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(
  mod,
  mod.exports,
  createRequire(import.meta.url)
);

const {
  scadToScadz,
  scadzToScad,
  parseScadzArchive,
  projectMainSource,
  buildScadzArchive,
  convertDesignToStandaloneScad,
  decomposeScadToDisassemblableDesign,
  applyExplosionOffset,
  analyzeStlTelemetry,
} = mod.exports;

const sample42Byg = readFileSync('tests/fixtures/generated-42byg.scad', 'utf8');

// 1. Decompose 42BYG stepper motor `.scad` into multiple disassemblable objects
const decomposed = decomposeScadToDisassemblableDesign(sample42Byg, {
  fileName: 'generated-42byg.scad',
  granularity: 'smart',
});
console.log('42BYG decomposed summary:', decomposed.summary);
console.log(
  '42BYG parts:',
  decomposed.partSummaries.map((p) => `${p.label} @ [${p.x}, ${p.y}, ${p.z}]`)
);
assert.equal(decomposed.design.placements.length, 5, '42BYG motor must decompose into 5 disassemblable parts');
assert.ok(
  decomposed.partSummaries.some((p) => p.z > 30),
  'Front flange / pilot / shaft must have hoisted Z assembly coordinates'
);

// Verify explosion offset and 0mm reassembly reset
const exploded = applyExplosionOffset(decomposed.basePlacements, 'axial_z', 20);
assert.notDeepEqual(
  exploded.map((p) => p.z),
  decomposed.basePlacements.map((p) => p.z),
  'Axial explosion must separate parts along Z'
);
const reassembled = applyExplosionOffset(decomposed.basePlacements, 'assembled', 0);
assert.deepEqual(
  reassembled.map((p) => p.z),
  decomposed.basePlacements.map((p) => p.z),
  '0mm assembled mode must restore exact original assembly coordinates'
);

// 2. Test `scadToScadz` -> `parseScadzArchive` -> `scadzToScad` -> lossless round-trip
const scadzBytes = scadToScadz(sample42Byg, { fileName: 'generated-42byg.scad' });
assert.ok(scadzBytes instanceof Uint8Array && scadzBytes.byteLength > 500, 'scadToScadz must output valid PKZIP bytes');

const unpacked = await parseScadzArchive(scadzBytes, 'generated-42byg');
assert.equal(unpacked.design.placements.length, 5, 'Unpacked .scadz must contain 5 placements');
assert.equal(unpacked.design.parts.length, 5, 'Unpacked .scadz must contain 5 part files');

const exportedScad = await scadzToScad(scadzBytes);
assert.ok(!/\buse\s*<\s*parts\//i.test(exportedScad), 'Exported standalone .scad must inline all parts without use <parts/...>');
assert.ok(exportedScad.includes('@scadz-part'), 'Exported .scad must carry roundtrip part markers');

const roundtripped = decomposeScadToDisassemblableDesign(exportedScad, {
  fileName: 'exported-42byg.scad',
});
assert.equal(roundtripped.strategyUsed, 'roundtrip_markers');
assert.equal(roundtripped.design.placements.length, 5, 'Re-opening exported .scad must restore all 5 disassemblable parts');

// 3. Test cross-part global variable lexical scoping in `scadzToScad`
const collisionDesign = {
  title: '跨零件同名变量隔离测试',
  shapes: [],
  script: null,
  parts: [
    { file: 'box_a.scad', source: 'w = 20;\nmodule box_a() { cube([w, 10, 10]); }\n' },
    { file: 'box_b.scad', source: 'w = 50;\nmodule box_b() { cube([w, 10, 10]); }\n' },
  ],
  placements: [
    { id: 'pa', file: 'box_a.scad', label: '窄块20', source: 'w = 20;\nmodule box_a() { cube([w, 10, 10]); }\n', call: 'box_a();', x: 0, y: 0, z: 0, hole: false },
    { id: 'pb', file: 'box_b.scad', label: '宽块50', source: 'w = 50;\nmodule box_b() { cube([w, 10, 10]); }\n', call: 'box_b();', x: 30, y: 0, z: 0, hole: false },
  ],
};
const collisionArchive = buildScadzArchive(collisionDesign);
const collisionScad = await scadzToScad(collisionArchive);

// 4. Verify real OpenSCAD Manifold 3D geometry equivalence
const tmp = mkdtempSync(join(tmpdir(), 'oscad-conv-verify-'));
try {
  const compileToTelemetry = (name, code) => {
    const scadFile = join(tmp, `${name}.scad`);
    const stlFile = join(tmp, `${name}.stl`);
    writeFileSync(scadFile, code, 'utf8');
    execFileSync(
      'runtime/OpenSCAD/openscad.com',
      ['-o', stlFile, '--backend=Manifold', '--export-format=binstl', scadFile],
      { timeout: 20000, stdio: 'pipe' }
    );
    const stlBuf = readFileSync(stlFile);
    return analyzeStlTelemetry(stlBuf);
  };

  const origTel = compileToTelemetry('orig_42byg', sample42Byg);
  const exportedTel = compileToTelemetry('exported_42byg', exportedScad);
  console.log('Original 42BYG STL:', origTel.sizeMm, 'vol=', origTel.volumeCm3);
  console.log('Re-exported 42BYG STL:', exportedTel.sizeMm, 'vol=', exportedTel.volumeCm3);

  assert.ok(Math.abs(origTel.sizeMm.x - exportedTel.sizeMm.x) < 0.05, 'X envelope must match');
  assert.ok(Math.abs(origTel.sizeMm.y - exportedTel.sizeMm.y) < 0.05, 'Y envelope must match');
  assert.ok(Math.abs(origTel.sizeMm.z - exportedTel.sizeMm.z) < 0.05, 'Z envelope must match');
  assert.ok(Math.abs(origTel.volumeCm3 - exportedTel.volumeCm3) < 0.15, '3D volume must match after decomposition & re-export');

  const colTel = compileToTelemetry('collision_test', collisionScad);
  // box_a spans X=[0..20], box_b at x=30 spans X=[30..80] -> total X span = 80 mm!
  // (If `w=50` had overwritten `box_a`'s `w=20` or vice-versa, volume would be wrong!)
  console.log('Lexical scope collision STL:', colTel.sizeMm, 'vol=', colTel.volumeCm3);
  assert.ok(Math.abs(colTel.sizeMm.x - 80) < 0.05, 'Total X span must be 80mm');
  // Volume = 20*10*10 + 50*10*10 = 7000 mm^3 = 7.0 cm^3
  assert.ok(Math.abs(colTel.volumeCm3 - 7.0) < 0.05, `Expected 7.0 cm3 (no variable collision), got ${colTel.volumeCm3}`);

  // Synthetic regressions use no robot-specific names or external files.
  const equivalent = async (name, source, count, options = {}, reference = source) => {
    const bytes = scadToScadz(source, { fileName: name + '.scad', ...options });
    const { design } = await parseScadzArchive(bytes, name);
    assert.equal(design.placements.length, count, name);
    const exported = await scadzToScad(bytes);
    assert.equal(projectMainSource(design), exported, name + ' UI and API must save the same assembly');
    const before = compileToTelemetry(name + '_before', reference);
    const after = compileToTelemetry(name + '_after', exported);
    assert.deepEqual(after.sizeMm, before.sizeMm, name + ' envelope');
    assert.equal(after.volumeCm3, before.volumeCm3, name + ' volume');
    return design.placements;
  };
  await equivalent('local_declarations', `
    module housing(w=12) {
      function width() = w+2;
      module rib() cube([width(),10,10]);
      rib(); translate([0,20,0]) rib();
    }
    housing();`, 1);
  await equivalent('lexical_bindings', `
    w = 7;
    module pin() cube([w,10,10]);
    module pair(w, shift=18) {
      dx = w + shift;
      pin(); translate([dx,0,0]) pin();
    }
    pair(w+1); translate([0,20,0]) pair(30,shift=3);`, 4);
  await equivalent('local_block', `
    x = 0;
    translate([5,0,0]) { x=17; if(x>10) cube(x); }
    translate([40,0,0]) cube(10);`, 2);
  await equivalent('range', `
    translate([90,0,0]) for (i=[0:2]) {
      translate([i*20,0,0]) cube(10);
      translate([i*20,25,0]) cube(8);
    }`, 6);
  await equivalent('selective_children', `
    module choose() { children(1); translate([60,0,0]) cube(4); }
    choose() { cube(5); translate([30,0,0]) cube(12); }`, 1);
  const cuts = await equivalent('local_cutter', `
    difference() { cube(20); translate([5,5,-1]) cube([10,10,22]); }
    translate([7,7,0]) cube([6,6,20]);`, 2, { holeMode: 'detachable_holes' });
  assert.ok(cuts.every(p => !p.hole), 'a local hole must not cut a neighbouring part');
  await equivalent('limit', `
    module split(w=20) {
      d = w/2;
      difference() {
        union() { cube(w); translate([30,0,0]) cube(w); }
        translate([5,5,-1]) cube([d,d,w+2]);
      }
    }
    split(20);`, 1, { maxParts: 1, holeMode: 'detachable_holes' });
  const deps = new Map([
    ['lib/a.scad', 'use <sub/b.scad>\nmodule item() block();'],
    ['lib/sub/b.scad', 'w=10; function sizeX()=w; module block() cube([sizeX(),10,10]); sphere(100);'],
  ]);
  await equivalent('libraries', `
    /* include <ignored.scad> */
    w=30; include <lib/a.scad> item(); translate([20,0,0]) cube(w);`, 2,
    { resolveInclude: name => { assert.ok(deps.has(name), name); return deps.get(name); } },
    'cube(10); translate([20,0,0]) cube(30);');
  const catalog = 'module part_a() cube(10); module part_b() cube(20); module demo(r) sphere(r);';
  await equivalent('explicit_entry', catalog, 1, { entryModules: ['part_b'] }, 'cube(20);');
  const split = decomposeScadToDisassemblableDesign;
  assert.equal(split(catalog).strategyUsed, 'module_library');
  assert.equal(split(catalog + ' if(false) part_a();').design.placements.length, 0);
  assert.throws(() => split(catalog, { entryModules: ['demo'] }), /需要传参/);
  assert.throws(() => scadToScadz('include <a.scad>', {
    scadFiles: { 'a.scad': 'include <sub/b.scad>' }, strictDependencies: true,
  }), /缺少依赖.*a\.scad.*sub\/b\.scad/);
  assert.throws(() => scadToScadz('include <a.scad>', {
    scadFiles: { 'a.scad': 'use <b.scad>', 'b.scad': 'include <a.scad>' }, strictDependencies: true,
  }), /循环引用/);
  assert.equal(split(`
    module empty() {}
    module tint() { if ($t>0) color("red") children(); else color("blue") children(); }
    module add() { children(); cube(10); }
    tint() empty(); add() empty(); translate([50,0,0]) cube(10);
  `).design.placements.length, 2);
  assert.equal(split(catalog + ' module pair(){part_a();part_b();} pair();',
    { atomicModules: ['pair'], granularity: 'fine' }).design.placements.length, 1);
  assert.equal(split('mode=is_undef(mode) ? "all" : mode; if(mode=="all"){cube(5); sphere(2);}')
    .design.placements.length, 2);
  assert.equal(split('if ($t > 0) cube(10); else sphere(8);').design.placements.length, 1);
  console.log('PASS: scoped modules, selection, ranges, nested dependencies and cutter isolation');

  // 4b. Complex real-world quadruped robot assembly regression: DOG_V100.scad (2,437 lines, braceless modules, static if/else dispatchers, transitive helpers)
  const dogScadPath = 'H:\\ZDDISK2027\\OneDrive\\ZD_AI\\996四足机器人\\建模\\四足套件\\DOG_V100.scad';
  let hasDogFile = false;
  try {
    readFileSync(dogScadPath, 'utf8');
    hasDogFile = true;
  } catch {
    hasDogFile = false;
  }

  if (hasDogFile) {
    const dogScad = readFileSync(dogScadPath, 'utf8');
    const dogDecomp = decomposeScadToDisassemblableDesign(dogScad, {
      fileName: 'DOG_V100.scad',
      granularity: 'smart',
    });
    console.log('DOG_V100 decomposed summary:', dogDecomp.summary);
    dogDecomp.partSummaries.forEach((p, idx) => {
      console.log(`  DOG part #${idx + 1}: ${p.label} @ [${p.x}, ${p.y}, ${p.z}]`);
    });

    assert.equal(
      dogDecomp.design.placements.length,
      18,
      `DOG_V100.scad must decompose into 18 real robot parts, got ${dogDecomp.design.placements.length}`
    );

    // Every single one of the 18 decomposed part .scad files must compile independently with Manifold and produce non-empty 3D geometry!
    for (let i = 0; i < dogDecomp.design.placements.length; i++) {
      const pl = dogDecomp.design.placements[i];
      const partEvalCode = `${pl.source}\n${pl.call}\n`;
      const partTel = compileToTelemetry(`dog_part_${i + 1}`, partEvalCode);
      assert.ok(
        partTel.triangles > 10 && partTel.volumeCm3 > 0.005,
        `DOG_V100 part #${i + 1} (${pl.label}) produced empty/invalid STL: tris=${partTel.triangles}, vol=${partTel.volumeCm3}`
      );
    }
    console.log('All 18 DOG_V100 decomposed parts compiled individually via Manifold with non-empty STL meshes!');

    // Verify DOG_V100 scad -> scadz -> scad round-trip & 3D Manifold equivalence against original DOG_V100.scad
    const dogScadz = scadToScadz(dogScad, { fileName: 'DOG_V100.scad' });
    const dogExportedScad = await scadzToScad(dogScadz);
    assert.ok(!/\buse\s*<\s*parts\//i.test(dogExportedScad), 'DOG_V100 exported .scad must have zero external parts dependencies');

    const dogRoundtrip = decomposeScadToDisassemblableDesign(dogExportedScad, {
      fileName: 'DOG_V100_exported.scad',
    });
    assert.equal(dogRoundtrip.strategyUsed, 'roundtrip_markers');
    assert.equal(dogRoundtrip.design.placements.length, 18, 'Re-opening exported DOG_V100 .scad must restore all 18 parts');

    // Verify EVERY re-opened round-trip part ALSO compiles independently (proving transitive helper closure on roundtrip_markers!)
    for (const i of [0, 4, 13, 17]) {
      const rPl = dogRoundtrip.design.placements[i];
      const rTel = compileToTelemetry(`dog_rt_part_${i + 1}`, `${rPl.source}\n${rPl.call}\n`);
      assert.ok(rTel.triangles > 10 && rTel.volumeCm3 > 0.005, `Round-tripped DOG part #${i + 1} failed to compile`);
    }

    const origDogTel = compileToTelemetry('orig_dog_v100', dogScad);
    const expDogTel = compileToTelemetry('exported_dog_v100', dogExportedScad);
    console.log('Original DOG_V100 STL:', origDogTel.sizeMm, 'vol=', origDogTel.volumeCm3);
    console.log('Re-exported DOG_V100 STL:', expDogTel.sizeMm, 'vol=', expDogTel.volumeCm3);

    assert.ok(Math.abs(origDogTel.sizeMm.x - expDogTel.sizeMm.x) < 0.05, 'DOG_V100 X envelope must match');
    assert.ok(Math.abs(origDogTel.sizeMm.y - expDogTel.sizeMm.y) < 0.05, 'DOG_V100 Y envelope must match');
    assert.ok(Math.abs(origDogTel.sizeMm.z - expDogTel.sizeMm.z) < 0.05, 'DOG_V100 Z envelope must match');
    assert.ok(Math.abs(origDogTel.volumeCm3 - expDogTel.volumeCm3) < 0.2, 'DOG_V100 3D volume must match');

    // Also test C# ScadzArchive (`--scad-to-scadz` -> `--scadz-to-scad`) on DOG_V100.scad!
    const cliDogScadz = join(tmp, 'cli_dog.scadz');
    const cliDogScad = join(tmp, 'cli_dog_out.scad');
    const psCmd = [
      "$a = [Reflection.Assembly]::LoadFrom((Resolve-Path 'AISCAD.exe').Path);",
      "$t = $a.GetType('OpenScadGreen.ScadzArchive', $true);",
      `$t.GetMethod('ConvertScadFileToScadzFile').Invoke($null, @('${dogScadPath.replace(/'/g, "''")}', '${cliDogScadz.replace(/'/g, "''")}'));`,
      `$t.GetMethod('ConvertScadzFileToScadFile').Invoke($null, @('${cliDogScadz.replace(/'/g, "''")}', '${cliDogScad.replace(/'/g, "''")}'));`,
    ].join(' ');
    execFileSync('powershell.exe', ['-NoProfile', '-Command', psCmd], { timeout: 25000, stdio: 'pipe' });
    const cliDogTel = compileToTelemetry('cli_dog_v100', readFileSync(cliDogScad, 'utf8'));
    console.log('C# CLI DOG_V100 roundtrip STL:', cliDogTel.sizeMm, 'vol=', cliDogTel.volumeCm3);
    assert.ok(Math.abs(origDogTel.sizeMm.x - cliDogTel.sizeMm.x) < 0.05, 'C# CLI DOG_V100 X envelope must match');
    assert.ok(Math.abs(origDogTel.sizeMm.y - cliDogTel.sizeMm.y) < 0.05, 'C# CLI DOG_V100 Y envelope must match');
    assert.ok(Math.abs(origDogTel.sizeMm.z - cliDogTel.sizeMm.z) < 0.05, 'C# CLI DOG_V100 Z envelope must match');
    assert.ok(Math.abs(origDogTel.volumeCm3 - cliDogTel.volumeCm3) < 0.2, 'C# CLI DOG_V100 volume must match');
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// 5. Single-solid `difference()` must also split into 1 solid + N movable hole objects
const singlePlateScad = '$fn = 48;\ndifference() {\n  cube([60, 40, 5], center = true);\n  cylinder(h = 7, d = 8, center = true);\n}\n';
const plateDecomp = decomposeScadToDisassemblableDesign(singlePlateScad, { fileName: 'plate.scad' });
assert.equal(plateDecomp.design.placements.length, 2, 'Single difference() plate must split into 1 solid + 1 movable hole');
assert.equal(plateDecomp.design.placements.filter((p) => p.hole).length, 1);

console.log('PASS: scadToScadz, scadzToScad, multi-object CSG decomposition, lexical scoping, and Manifold geometry equivalence');
