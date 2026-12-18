// Run from the workspace root with Node. No network or additional packages.
import { build } from '../studio/node_modules/esbuild/lib/main.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const pack = await build({
  stdin: { contents: `
    export * from './performanceProfile';
    export * from './scadAiValidator';
    export * from './simCase';
    export * from './femSolver';
    export * as THREE from 'three';
  `, resolveDir: 'studio/src/cad' },
  bundle: true, platform: 'node', format: 'cjs', write: false,
});
const api = {};
new Function('module', 'require', pack.outputFiles[0].text)(api, createRequire(import.meta.url));
const {performanceProfile, plateSpec, auditCompiledStlGeometry, alignPlateCutter,
       sanitizeAndNormalizeScadCode, readSimCase, solveFem, THREE} = api.exports;
assert.equal(performanceProfile(2,2).frameRate,30);
assert.equal(performanceProfile(16,8).frameRate,60);
assert.equal(performanceProfile(16,8,true).maxDpr,1);
assert.ok(performanceProfile(4,8).cacheMB < performanceProfile(16,8).cacheMB);
assert.equal(readSimCase({timeScale:Infinity}).timeScale,1);
assert.equal(readSimCase({actuators:{m:{kind:'motor',controlMode:'keyboard'}}}).actuators.m.controlMode,'constant');
{
  const beam = new THREE.BoxGeometry(60, 10, 10).toNonIndexed();
  const res = solveFem({
    positions: beam.getAttribute('position').array,
    fixedFace: 'x-',
    loads: [{ face: 'x+', force: [0, 0, -100] }],
    youngModulus: 69000,
    poissonRatio: 0.33,
    resolution: 12,
  });
  beam.dispose();
  assert.ok(res.maxDisplacement > 0.01 && res.maxStress > 1, 'FEM cantilever beam solve');
  assert.ok(Math.abs(res.reaction[2] - 100) < 1e-3, 'FEM static equilibrium');
}
const prompt = '居中矩形板 60×40×5 mm，中心开直径 8 mm 的竖直贯穿孔。';
const src = 'difference(){cube([60,40,5],center=true);translate([0,0,-5/2]) cylinder(d=8,h=6,center=true);}';
assert.ok(!alignPlateCutter(src,prompt).includes('translate'));
assert.equal(alignPlateCutter(src,prompt.replace('贯穿孔','盲孔')),null);
assert.equal(plateSpec('平板 35x25x2 mm 中心通孔，直径 6 mm').bore,6);
assert.equal(plateSpec('外壳底板 50x20x4 mm'),null);
assert.equal(sanitizeAndNormalizeScadCode('echo("cube(1,2,3)"); cube(1,2,3);').trim(),'echo("cube(1,2,3)"); cube([1, 2, 3]);');
for (const machine of ['host','vpn']) {
  const stl=readFileSync(`tests/fixtures/final-${machine}-plate.stl`);
  const audit = q => auditCompiledStlGeometry(stl,{code:src,prompt:q,mode:'scene'});
  assert.ok(audit(prompt).ok);
  assert.ok(audit(prompt.replace('8 mm','6 mm')).dimensionMismatch);
  assert.ok(audit(prompt.replace('60','90')).dimensionMismatch);
  assert.ok(auditCompiledStlGeometry(new Uint8Array(84),{code:src,prompt,mode:'scene'}).fatal);
}
console.log('PASS: profiles, sim config, SCAD cleanup, hole repair and negative geometry checks');
