// Run with node tests/verify_scad_constants.mjs from the project root.
import assert from 'node:assert/strict';
import { build } from '../studio/node_modules/esbuild/lib/main.js';

const { outputFiles } = await build({
  entryPoints: ['studio/src/cad/scadConstants.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
});
const {
  createDefaultConstEnv, cloneConstEnv, recordConstAssignment,
  evalScadNumericExpr, evalScadBoolCondition,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

const env = createDefaultConstEnv();
const condition = (expr, expected, scope = env) =>
  assert.equal(evalScadBoolCondition(expr, scope), expected, expr);
const number = (expr, expected, scope = env) =>
  assert.equal(evalScadNumericExpr(expr, scope.nums, scope.vecs), expected, expr);

condition('$preview', false);
condition('is_undef(TWOF_AS_LIBRARY) || !TWOF_AS_LIBRARY', true);
recordConstAssignment('TWOF_AS_LIBRARY', 'true', env);
condition('is_undef(TWOF_AS_LIBRARY) || !TWOF_AS_LIBRARY', false);
condition('false && dynamic()', false);
condition('true && dynamic()', null);
condition('unknown || true', true);
condition('unknown || false', null);

recordConstAssignment('mode', 'is_undef(mode) ? "assy" : mode', env);
recordConstAssignment('selected', 'mode', env);
condition('selected == "assy"', true);
recordConstAssignment('dims', '[10, 20, 30]', env);
recordConstAssignment('v', 'dims', env);
recordConstAssignment('i', '1', env);
const loop = cloneConstEnv(env);
recordConstAssignment('i', 'i + 1', loop, env);
number('v[i]', 30, loop);
number('v[i]', 20);
recordConstAssignment('i', 'dynamic()', loop);
number('v[i]', null, loop);
condition('is_undef(i)', null, loop);
recordConstAssignment('i', 'undef', loop);
condition('is_undef(i)', true, loop);

number('sin(90) + sqrt(9) + 1e-2', 4.01);
number('-2^2 + round(-1.5)', -6);
number('1 / 0', null);
number('v[100]', null);
number('Math.sqrt(9)', null);
number('1; throw 42', null);
console.log('PASS: SCAD constant evaluation, library guards, and scoped bindings');
