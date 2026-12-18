// Reliability probes: performance on large inputs, malformed input, deep nesting.
import { build } from '../studio/node_modules/esbuild/lib/main.js';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
const bundle = await build({
  stdin: { contents: "export * from './cad/scadzProject';", resolveDir: 'studio/src' },
  bundle: true, platform: 'node', format: 'cjs', write: false, define: { 'import.meta.env': '{}' },
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url));
const { decomposeScadToDisassemblableDesign: split, scadToScadz } = mod.exports;

function time(name, src, opts = {}) {
  const t = performance.now();
  try {
    const r = split(src, opts);
    scadToScadz(src, opts);
    console.log(`${name}: ${Math.round(performance.now() - t)} ms, ${r.design.placements.length} parts, ${r.strategyUsed}, ${src.length} chars`);
  } catch (e) {
    console.log(`${name}: THROW after ${Math.round(performance.now() - t)} ms: ${e.message.slice(0, 200)}`);
  }
}
const N = Number(process.argv[2] ?? 4000);
const lines = [];
for (let i = 0; i < N; i++) lines.push(`v${i} = ${i} * 0.5; // comment ${i}`);
for (let i = 0; i < 200; i++) lines.push(`module m${i}(a=1) { translate([a,${i},0]) cube([v${i % N}+1,1,1]); }`);
for (let i = 0; i < N; i++) lines.push(`translate([${i % 50},${Math.floor(i / 50)},0]) m${i % 200}();`);
time('large_flat', lines.join('\n'));
time('deep_chain', 'translate([1,0,0]) '.repeat(3000) + 'cube(1);\ncube(2);');
time('deep_braces', 'union() {'.repeat(1500) + 'cube(1);' + '}'.repeat(1500) + '\ncube(2);');
time('deep_if', 'if (true) '.repeat(1500) + 'cube(1);\ncube(2);');
time('unterminated_comment', 'cube(1);\n/* never closed\ntranslate([2,0,0]) cube(1);');
time('unterminated_string', 'cube(1);\necho("abc);\ntranslate([2,0,0]) cube(1);');
time('unbalanced_paren', 'cube(1);\ntranslate([2,0,0] cube(1);\nsphere(2);');
time('unbalanced_brace', 'cube(1);\nunion() { cube(2);\nsphere(2);');
time('extra_close', 'cube(1);\n}}\nsphere(2);');
time('garbage', '@@@ ### $$$ ;;; ))) ]]]');
time('only_comments', '// a\n/* b */');
time('recursive_assembly', 'module a() b(); module b() a(); a(); cube(1);');
time('self_recursive_unrollable', 'module a(n=3) { cube(1); if (n>0) translate([2,0,0]) a(n-1); } a(); translate([0,9,0]) a(2);');
time('huge_for', 'for (i=[0:100000]) translate([i,0,0]) cube(1);\ncube(3);');
time('huge_list_for', `for (p=[${Array.from({ length: 3000 }, (_, i) => `[${i},0,0]`).join(',')}]) translate(p) cube(1);\ncube(2);`);
time('many_modules_chain', Array.from({ length: 400 }, (_, i) => `module c${i}() c${i + 1}();`).join('\n') + '\nmodule c400() cube(1);\nc0();\ntranslate([3,0,0]) c0();');
time('long_line_string', `echo("${'x;{}'.repeat(50000)}");\ncube(1);\ntranslate([2,0,0]) cube(1);`);
