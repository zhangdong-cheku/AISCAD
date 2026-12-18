/**
 * Adversarial generality corpus for the SCAD -> SCADZ converter.
 *
 * Each case is a small, self-contained OpenSCAD program exercising one language
 * feature that a regex/statement level decomposer can easily get wrong (let,
 * function literals, modifiers, special variables, string literals containing
 * braces, axis-angle rotate, transforms over difference, multi-variable for,
 * late assignment, CRLF/BOM, 2D scenes ...).
 *
 * For every case, every granularity/hole mode listed must:
 *   1. convert without throwing,
 *   2. produce unique IDs and reopen losslessly from the exported main.scad,
 *   3. compile each placement in an isolated scope without new OpenSCAD warnings,
 *   4. reproduce the original evaluated geometry (normalized CSG, or the STL
 *      volume/bounds/centroid fallback for 3D scenes).
 *
 * Run:  node tests/verify_scad_fuzz_corpus.mjs [--only name] [--verbose]
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../studio/node_modules/esbuild/lib/main.js';
import { compile, compareGeometry, compileMesh, compareMeshes, isolatedAssembly } from './scad_geometry.mjs';

const bundle = await build({
  stdin: { contents: "export * from './cad/scadzProject';", resolveDir: 'studio/src' },
  bundle: true, platform: 'node', format: 'cjs', write: false,
  define: { 'import.meta.env': '{}' },
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(
  mod, mod.exports, createRequire(import.meta.url));
const { scadToScadz, parseScadzArchive, scadzToScad, decomposeScadToDisassemblableDesign } = mod.exports;

// `min` = minimum number of placements expected in smart mode (proves the case
// is actually decomposed rather than trivially wrapped). Default 1.
// `twoD` disables the STL fallback (2D scenes cannot be exported as STL).
export const fuzzCases = [
  { name: 'let_statement', min: 2, src: `let(a=5) translate([a,0,0]) cube(a);\ntranslate([0,20,0]) sphere(3, $fn=12);` },
  { name: 'let_block', min: 1, src: `let(a=2, b=a*3) { cube(a); translate([b,0,0]) cube(b); }\ntranslate([0,30,0]) cube(1);` },
  { name: 'function_literal', min: 2, src: `f = function(x) x*2;\ncube(f(3));\ntranslate([10,0,0]) cube(f(1));` },
  { name: 'list_comprehension', min: 1, src: `pts=[for(i=[0:3]) [i*10,0,0]];\nfor(p=pts) translate(p) cube(3);\ntranslate([0,20,0]) cube([each [2,3], 4]);` },
  { name: 'string_braces', min: 2, src: `module m(s="};{") { echo(s); cube(len(s)); }\nm();\ntranslate([10,0,0]) m("a;b}");` },
  { name: 'comment_braces', min: 2, src: `/* } { ; */ cube(2); // } {\ntranslate([5,0,0]) /* ) */ sphere(1, $fn=8);` },
  { name: 'root_modifier', min: 1, src: `sphere(20);\n!translate([5,0,0]) cube(3);\ntranslate([0,40,0]) cube(9);` },
  { name: 'disable_modifier', min: 2, src: `*sphere(50);\ncube(2);\ntranslate([5,0,0]) cube(1);\n* translate([0,0,0]) cube(80);` },
  { name: 'background_modifier', min: 2, src: `%cube(50);\ncube(2);\ntranslate([5,0,0]) %sphere(30);\ntranslate([9,0,0]) cube(1);` },
  { name: 'highlight_modifier', min: 2, src: `#cube(2);\ntranslate([5,0,0]) #cube(1);` },
  { name: 'special_var_scope', min: 2, src: `$fn=12;\nmodule c() cylinder(r=5,h=2);\nc();\ntranslate([20,0,0]) { $fn=40; c(); }\ntranslate([40,0,0]) c($fn=6);` },
  { name: 'special_var_preview', min: 2, src: `$fn = $preview ? 8 : 24;\nsphere(5);\ntranslate([20,0,0]) cylinder(r=3,h=4);` },
  { name: 'fa_fs', min: 2, src: `$fa=6; $fs=0.5;\nsphere(5);\ntranslate([20,0,0]) cylinder(r=3,h=4);` },
  { name: 'rotated_difference', min: 1, src: `$fn=16;\nrotate([0,0,45]) difference(){ cube(10); translate([2,2,-1]) cylinder(r=2,h=12); translate([7,7,-1]) cube([2,2,12]); }` },
  { name: 'rotated90_difference', min: 1, src: `$fn=16;\nrotate([90,0,0]) difference(){ cube(10,center=true); cylinder(r=2,h=20,center=true); }` },
  { name: 'scaled_difference', min: 1, src: `$fn=16;\nscale([1,2,1]) difference(){ cube(10); translate([5,5,-1]) cylinder(r=2,h=12); }` },
  { name: 'mirrored_difference', min: 1, src: `$fn=16;\nmirror([1,0,0]) translate([5,0,0]) difference(){ cube(10); translate([2,5,-1]) cylinder(r=1,h=12); }` },
  { name: 'colored_difference', min: 1, src: `$fn=16;\ncolor("red") translate([3,4,5]) difference(){ cube(10); translate([5,5,-1]) cylinder(r=2,h=12); }` },
  { name: 'difference_for_body', min: 1, src: `difference(){ for(i=[0:2]) translate([i*10,0,0]) cube(5); translate([-1,2,-1]) cube([40,1,10]); }` },
  { name: 'difference_union_rot', min: 2, src: `rotate([0,0,30]) difference(){ union(){ cube(5); translate([10,0,0]) cube(5); } translate([-1,2,-1]) cube([20,1,10]); }`, opts: [{}, { holeMode: 'detachable_holes' }] },
  { name: 'multmatrix', min: 2, src: `multmatrix([[1,0.3,0,5],[0,1,0,0],[0,0,1,0],[0,0,0,1]]) cube(4);\ntranslate([20,0,0]) cube(2);` },
  { name: 'axis_angle_rotate', min: 3, src: `rotate(a=30, v=[1,1,0]) cube([4,2,1]);\ntranslate([10,0,0]) rotate(45) cube(2);\ntranslate(v=[0,10,0]) rotate(a=[10,20,30]) cube(3);` },
  { name: 'rotate_then_translate', min: 2, src: `rotate([0,0,30]) translate([10,0,0]) cube(2);\nrotate([10,20,30]) translate([0,5,0]) rotate([5,0,0]) cube(1);` },
  { name: 'translate_2vec', min: 2, src: `translate([1,2]) cube(1);\ntranslate([5,0,0]) cube(2);` },
  { name: 'intersection_for', min: 2, src: `intersection_for(n=[1:3]) rotate([0,0,n*40]) cube([20,4,4],center=true);\ntranslate([30,0,0]) intersection(){ cube(5); sphere(6, $fn=12); }` },
  { name: 'else_if_chain', min: 2, src: `mode=2;\nif(mode==1) cube(1);\nelse if(mode==2) { sphere(2, $fn=8); translate([5,0,0]) cube(2); }\nelse cylinder(r=1,h=1);` },
  { name: 'recursive_module', min: 2, src: `module tree(d) { cube([1,1,d]); if(d>1) translate([0,0,d]) rotate([0,30,0]) tree(d-1); }\ntree(3);\ntranslate([20,0,0]) cube(2);` },
  { name: 'recursive_function', min: 2, src: `function fib(n)= n<2?n:fib(n-1)+fib(n-2);\ntranslate([fib(6),0,0]) cube(2);\ncube(1);` },
  { name: 'late_assignment', min: 2, src: `module a() cube(s);\na();\ntranslate([10,0,0]) a();\ns = 4;` },
  { name: 'overwritten_global', min: 2, src: `w = 2;\ncube(w);\ntranslate([20,0,0]) cube(w);\nw = 5;` },
  { name: 'function_global', min: 2, src: `r=3;\nfunction rr()=r*2;\nsphere(rr(), $fn=8);\ntranslate([10,0,0]) cube(r);` },
  { name: 'flat_2d', min: 2, twoD: true, src: `square(10);\ntranslate([20,0]) circle(5, $fn=12);\ntranslate([0,20]) offset(r=1, $fn=8) square(4);` },
  { name: 'linear_extrude_multi', min: 2, src: `linear_extrude(5) { square(3); translate([5,0]) circle(2, $fn=8); }\ntranslate([0,10,0]) linear_extrude(height=2, twist=30, slices=3) square(2);` },
  { name: 'rotate_extrude', min: 2, src: `rotate_extrude($fn=16) translate([5,0]) circle(1, $fn=8);\ntranslate([20,0,0]) rotate_extrude(angle=90, $fn=8) translate([3,0]) square(1);` },
  { name: 'hull_minkowski', min: 2, src: `hull(){ sphere(1,$fn=8); translate([5,0,0]) sphere(1,$fn=8); }\ntranslate([0,10,0]) minkowski(){ cube(2); sphere(0.5,$fn=6); }` },
  { name: 'chinese_labels', min: 2, src: `// 底座\ncube([10,10,2]);\n// 立柱 （高）\ntranslate([4,4,2]) cylinder(r=1, h=10, $fn=8); // 立柱注释` },
  { name: 'one_line_many', min: 3, src: `cube(1);translate([2,0,0])cube(1);translate([4,0,0]){cube(1);}translate([6,0,0])sphere(1,$fn=6);` },
  { name: 'multi_var_for', min: 2, src: `for (i=[0:2], j=[0:1]) translate([i*10,j*10,0]) cube(3);\ntranslate([0,40,0]) cube(1);` },
  { name: 'fractional_for', min: 2, src: `for (i=[0:0.5:1.5]) translate([i*10,0,0]) cube(1);\nfor (k=[3:-1:1]) translate([k*10,10,0]) cube(1);` },
  { name: 'nested_for', min: 2, src: `for (i=[0:2]) for(j=[0:1]) translate([i*10,j*10,0]) cube(3);` },
  { name: 'color_alpha', min: 3, src: `color([1,0,0,0.5]) cube(3);\ntranslate([5,0,0]) color("red", 0.3) sphere(2,$fn=8);\ntranslate([10,0,0]) color(c="#00ff0080") cube(1);` },
  { name: 'module_default_global', min: 2, src: `g=3;\nmodule m(a=g) cube(a);\nm();\ntranslate([10,0,0]) m(5);` },
  { name: 'assert_echo', min: 2, src: `assert(true);\necho("hi");\ncube(1);\ntranslate([3,0,0]) cube(1);\necho(str("}", ";"));` },
  { name: 'conditional_module', min: 2, src: `module p(big) if (big) cube(5); else sphere(2,$fn=8);\np(true);\ntranslate([10,0,0]) p(false);` },
  { name: 'top_block_local', min: 2, src: `{ a=3; cube(a); }\ntranslate([10,0,0]) cube(2);` },
  { name: 'union_intersection', min: 2, src: `union() { cube(3); translate([5,0,0]) cube(3); }\ntranslate([0,10,0]) intersection(){ cube(4); translate([2,2,2]) cube(4); }` },
  { name: 'children_wrapper', min: 2, src: `module lift(h) translate([0,0,h]) children();\nmodule pair() { children(0); translate([10,0,0]) children(1); }\nlift(5) cube(1);\npair() { cube(2); sphere(1,$fn=8); }` },
  { name: 'children_count', min: 1, src: `module grid() for(i=[0:$children-1]) translate([i*10,0,0]) children(i);\ngrid() { cube(1); cube(2); cube(3); }` },
  { name: 'number_formats', min: 2, src: `cube(1e1);\ntranslate([.5e2,0,0]) cube(.5);\ntranslate([0,-2.5E1,0]) cube(+3);` },
  { name: 'user_dollar_var', min: 2, src: `$size = 3;\nmodule s() cube($size);\ns();\ntranslate([10,0,0]) { $size = 5; s(); }` },
  { name: 'polyhedron_var', min: 2, src: `P=[[0,0,0],[5,0,0],[0,5,0],[0,0,5]];\nF=[[0,1,2],[0,3,1],[0,2,3],[1,3,2]];\npolyhedron(P,F);\ntranslate([10,0,0]) polyhedron(points=P, faces=F);` },
  { name: 'resize_render', min: 2, src: `resize([10,4,4]) sphere(1,$fn=8);\ntranslate([20,0,0]) render() difference(){ cube(4); cube(2); }` },
  { name: 'crlf_bom_tabs', min: 2, src: `\uFEFF// header\r\nmodule a()\r\n{\r\n\tcube(2);\r\n}\r\na();\r\ntranslate([5,0,0])\ta();\r\n` },
  { name: 'module_block_children', min: 1, src: `module m() { translate([0,0,5]) children(); }\nm() { cube(1); translate([3,0,0]) sphere(1,$fn=6); }` },
  { name: 'deep_nesting', min: 1, src: `translate([1,0,0]) { rotate([0,0,10]) { translate([0,1,0]) { union() { { cube(1); } translate([3,0,0]) { cube(2); } } } } }` },
  { name: 'use_before_define_global', min: 2, src: `module m() cube(size);\nsize=3;\nm();\ntranslate([5,0,0]) m();` },
  { name: 'function_param', min: 2, src: `module plot(f) for(i=[0:2]) translate([i*5,0,0]) cube([1,1,f(i)]);\nplot(function(x) x+1);\ntranslate([0,10,0]) cube(1);` },
  { name: 'keyword_like_names', min: 2, src: `module if_part() cube(1);\nmodule for_each() sphere(1,$fn=6);\nif_part();\ntranslate([5,0,0]) for_each();` },
  { name: 'background_inside', min: 1, src: `translate([5,0,0]) { %cube(10); cube(1); }\ntranslate([0,20,0]) cube(1);` },
  { name: 'shadowed_param_global', min: 2, src: `w=10;\nmodule box(w=3) cube(w);\nbox();\ntranslate([20,0,0]) box(w);\ntranslate([40,0,0]) box(w=w/2);` },
  { name: 'module_local_assign', min: 2, src: `module asm(n=2) {\n  gap = 7;\n  for(i=[0:n-1]) translate([i*gap,0,0]) cube(2);\n  translate([0,gap,0]) sphere(1,$fn=6);\n}\nasm();` },
  { name: 'module_local_assign_fine', min: 2, opts: [{}, { granularity: 'fine' }], src: `module leg() cube([1,1,5]);\nmodule body() cube([6,3,2]);\nmodule robot(s=1) {\n  span = 5*s;\n  body();\n  translate([0,0,-5]) leg();\n  translate([span,0,-5]) leg();\n}\nrobot();\ntranslate([20,0,0]) robot(0.5);` },
  { name: 'include_like_constants', min: 2, src: `A = [3, 4, 5];\nB = A * 2;\ntranslate(A) cube(1);\ntranslate(B) cube(B[0]);` },
  { name: 'ternary_transform', min: 2, src: `flip = true;\ntranslate([flip ? 10 : 0, 0, 0]) cube(1);\nrotate([0, 0, flip ? 90 : 0]) translate([5,0,0]) cube(2);` },
  { name: 'vector_index_transform', min: 2, src: `pos = [[0,0,0],[10,0,0],[0,10,0]];\ntranslate(pos[1]) cube(1);\ntranslate(pos[2] + [1,1,1]) cube(2);` },
  { name: 'difference_multi_top', min: 2, src: `difference(){ cube(10); translate([5,5,-1]) cylinder(r=2,h=12,$fn=8); }\ntranslate([20,0,0]) difference(){ cube(6); translate([3,3,-1]) cube([1,1,8]); }` },
  { name: 'single_difference_holes', min: 2, opts: [{}, { holeMode: 'detachable_holes' }, { granularity: 'fine' }, { granularity: 'single' }], src: `$fn=12;\ndifference(){ cube([30,20,4]); for(x=[5,25]) translate([x,10,-1]) cylinder(d=3,h=6); translate([15,10,-1]) cylinder(d=6,h=6); }` },
  { name: 'many_calls_cap', min: 4, opts: [{}, { maxParts: 4 }], src: Array.from({ length: 12 }, (_, i) => `translate([${i * 3},0,0]) cube(1);`).join('\n') },
  { name: 'empty_module_call', min: 1, src: `module none() {}\nnone();\ncube(1);\ntranslate([3,0,0]) none();` },
  { name: 'echo_module_body', min: 2, src: `module info() { echo("x"); }\ninfo();\ncube(1);\ntranslate([3,0,0]) cube(2);` },
  { name: 'parent_module', min: 1, src: `module who() { echo(parent_module(0)); cube(1); }\nmodule outer() who();\nouter();\ntranslate([4,0,0]) who();` },
  { name: 'semicolon_only', min: 2, src: `;;cube(1);;\n;translate([3,0,0]) cube(1);;` },
  { name: 'else_without_braces_nested', min: 2, src: `a=1;b=0;\nif (a) if (b) cube(9); else cube(2);\ntranslate([5,0,0]) cube(1);` },
  { name: 'unknown_condition', min: 1, src: `n = len(str("abc"));\nif (n > 2) cube(2); else sphere(5);\ntranslate([5,0,0]) cube(1);` },
  { name: 'dynamic_for_range', min: 1, src: `n = floor(sqrt(10));\nfor (i=[0:n-1]) translate([i*3,0,0]) cube(1);` },
  { name: 'import_like_lookup', min: 2, src: `sizes=[["a",2],["b",4]];\nfunction size(k)=sizes[search([k],sizes)[0]][1];\ncube(size("a"));\ntranslate([10,0,0]) cube(size("b"));` },
  // ---- assembly expansion paths ----
  { name: 'asm_shadowed_arg', min: 2, src: `w=1;\nmodule part_a(s) cube(s);\nmodule part_b() sphere(1,$fn=6);\nmodule sub(w=5){ part_a(w); translate([w,0,0]) part_b(); }\nsub(w*3);` },
  { name: 'asm_symmetry', min: 3, src: `module mirrory() { children(); mirror([0,1,0]) children(); }\nmodule leg() cube([1,1,5]);\nmodule body() cube([8,4,2]);\nbody();\nmirrory() translate([0,5,0]) leg();` },
  { name: 'asm_explode_wrapper', min: 2, src: `explode=0;\nmodule ex(v) translate(explode*v) children();\nmodule a() cube(2);\nmodule b() sphere(1,$fn=6);\nex([0,0,10]) a();\nex([0,0,20]) translate([5,0,0]) b();` },
  { name: 'asm_customizer', min: 2, src: `part="all"; // [all:全部, base:底座, lid:盖子]\nmodule base() cube([10,10,2]);\nmodule lid() translate([0,0,3]) cube([10,10,1]);\nif (part=="base"||part=="all") base();\nif (part=="lid"||part=="all") lid();` },
  { name: 'asm_distributive_locals', min: 2, src: `module plate(){ t=3; difference(){ union(){ cube([10,10,t]); translate([20,0,0]) cube([10,10,t]); } translate([5,5,-1]) cylinder(r=1,h=t+2,$fn=8); translate([25,5,-1]) cylinder(r=1,h=t+2,$fn=8);} }\nplate();`, opts: [{}, { holeMode: 'detachable_holes' }] },
  { name: 'asm_nested_for_calls', min: 4, src: `module wheel() cylinder(r=2,h=1,$fn=8);\nmodule chassis() cube([20,20,2],center=true);\nchassis();\nfor(side=[-1,1]) for(end=[-1,1]) translate([side*10,end*10,0]) wheel();` },
  { name: 'asm_param_defaults_chain', min: 2, src: `module p1(s) cube(s);\nmodule p2(s) sphere(s,$fn=6);\nmodule m(a=2, b=a*2) { p1(a); translate([b+5,0,0]) p2(b); }\nm();\ntranslate([0,20,0]) m(b=1, a=3);` },
  { name: 'asm_local_special', min: 2, src: `module part() cylinder(r=5,h=1);\nmodule asm() { $fn=7; part(); translate([20,0,0]) part(); }\nasm();` },
  { name: 'asm_place_wrapper', min: 2, src: `module place(p) translate(p) children();\nmodule a() cube(2);\nmodule b() cube(3);\nmodule asm(){ place([0,0,0]) a(); place([10,0,0]) b(); }\nasm();` },
  { name: 'asm_last_definition_wins', min: 2, src: `module a() cube(1);\na();\ntranslate([5,0,0]) b();\nmodule a() sphere(2,$fn=8);\nmodule b() cube(2);` },
  { name: 'asm_function_module_same_name', min: 2, src: `function w()=3;\nmodule w() cube(w());\nw();\ntranslate([5,0,0]) w();` },
  { name: 'asm_local_module_shadow', min: 2, src: `module p() cube(1);\nmodule asm() { module p() sphere(1,$fn=6); p(); translate([5,0,0]) p(); }\nasm();\ntranslate([0,9,0]) p();` },
  { name: 'asm_global_vs_param', min: 2, src: `size=2;\nmodule part() cube(size);\nmodule asm(size=10) { part(); translate([20,0,0]) part(); translate([0,20,0]) cube(size); }\nasm();` },
  { name: 'asm_special_arg', min: 1, src: `module part() cylinder(r=5,h=1);\nmodule asm() { part(); translate([20,0,0]) part(); }\nasm($fn=9);\ntranslate([0,30,0]) asm();` },
  { name: 'asm_three_levels', min: 3, src: `module hip() cube(2);\nmodule knee() sphere(1,$fn=6);\nmodule body() cube([10,4,2]);\nmodule leg(s) { translate([s*5,0,0]) { hip(); translate([0,0,-5]) knee(); } }\nmodule robot() { for (s=[-1,1]) leg(s); body(); }\nrobot();`, opts: [{}, { granularity: 'fine' }] },
  { name: 'asm_param_condition', min: 2, src: `module a() cube(2);\nmodule b() sphere(1,$fn=6);\nmodule asm(show_b=true) { a(); if (show_b) translate([4,0,0]) b(); }\nasm(false);\ntranslate([20,0,0]) asm();` },
  { name: 'asm_param_shadow_global_t', min: 2, src: `t=100;\nmodule plate(t=2) { cube([10,10,t]); translate([20,0,0]) cube([5,5,t]); }\nplate();` },
  { name: 'asm_color_vars', min: 2, src: `c1=[0.2,0.4,0.6,0.5];\nc2="SteelBlue";\nmodule a() cube(2);\ncolor(c1) a();\ntranslate([5,0,0]) color(c2) a();\ntranslate([10,0,0]) color("Red") a();` },
  { name: 'asm_children_in_assembly', min: 1, src: `module frame() { cube([10,1,1]); children(); }\nmodule asm() frame() { translate([0,3,0]) cube(1); translate([5,3,0]) cube(1); }\nasm();` },
  { name: 'asm_let_inside', min: 2, src: `module a(s) cube(s);\nmodule asm() let(g=4) { a(1); translate([g,0,0]) a(2); }\nasm();\ntranslate([0,10,0]) a(1);` },
  { name: 'asm_recursive_direct', min: 1, src: `module chain(n) { cube(1); if (n>0) translate([2,0,0]) chain(n-1); }\nmodule asm() { chain(3); translate([0,5,0]) chain(1); }\nasm();` },
  { name: 'asm_mutual_recursion', min: 1, src: `module a(n) { cube(1); if (n>0) translate([2,0,0]) b(n-1); }\nmodule b(n) { sphere(0.5,$fn=6); if (n>0) translate([2,0,0]) a(n-1); }\na(3);\ntranslate([0,5,0]) b(2);` },
  { name: 'root_modifier_nested', min: 1, src: `cube(20);\ntranslate([30,0,0]) { sphere(3); !cube(2); }` },
  { name: 'root_modifier_in_module', min: 1, src: `module a() { cube(20); !translate([0,0,30]) cube(2); }\na();\ntranslate([50,0,0]) sphere(4);` },
  { name: 'top_level_intersection_children', min: 1, src: `intersection() { cube(10); translate([5,5,5]) sphere(8,$fn=12); translate([2,2,2]) cube(10); }` },
  { name: 'for_with_difference', min: 2, src: `for (i=[0:2]) translate([i*15,0,0]) difference(){ cube(10); translate([5,5,-1]) cylinder(r=2,h=12,$fn=8); }` },
  { name: 'escaped_strings', min: 2, src: `module t(s="a\\"};//") { echo(s); cube(1); }\nt();\ntranslate([5,0,0]) t("x\\\\");` },
  { name: 'url_string', min: 2, src: `echo("see http://example.com/a;b{c}");\ncube(1);\ntranslate([3,0,0]) cube(1); // trailing http://x` },
  { name: 'trailing_no_semicolon_block', min: 2, src: `translate([0,0,0]) { cube(1); }\ntranslate([3,0,0]) { cube(2); };\n` },
  { name: 'animation_t', min: 2, src: `translate([10*$t,0,0]) cube(1);\nrotate([0,0,360*$t]) translate([5,0,0]) cube(1);` },
  { name: 'builtin_constants', min: 2, src: `translate([PI,0,0]) cube(1);\ntranslate([0,is_undef(qq)?3:0,0]) cube(1);` },
  { name: 'assign_in_for_body', min: 1, src: `for (i=[0:2]) { d = i*4; translate([d,0,0]) cube(1+i); }` },
  { name: 'part_prefixed_modules', min: 2, src: `module part_base() cube([10,10,1]);\nmodule part_post() cylinder(r=1,h=5,$fn=8);\npart_base();\ntranslate([5,5,1]) part_post();` },
  { name: 'library_only', min: 2, ref: 'cube(1);\ntranslate([3,0,0]) cube(2);', src: `module part_a() cube(1);\nmodule part_b() translate([3,0,0]) cube(2);\nmodule helper_() sphere(9);` },
  { name: 'library_only_mixed', min: 1, ref: 'cube(3);', src: `w=3;\nmodule widget(s=w) cube(s);\nmodule _private() sphere(50);` },
  { name: 'scale_mirror_prefix', min: 2, src: `scale(2) cube(1);\nmirror([1,0,0]) translate([5,0,0]) cube(1);\nscale([1,2,3]) translate([0,5,0]) rotate([0,0,30]) cube(1);` },
  { name: 'big_negative_coords', min: 2, src: `translate([-1e4, 2.5e3, -0.0001]) cube(1);\ntranslate([1e-7,0,0]) cube(1);` },
  // ---- generalized expansions (instance wrappers, nested loops, lifted differences) ----
  { name: 'pair_wrapper_global_capture', min: 3, src: `off=4;\nmodule pair() { translate([0,off,0]) children(); mirror([0,1,0]) translate([0,off,0]) children(); }\nmodule leg() cube([1,1,5]);\nmodule body() cube([6,2,1]);\nmodule asm(){ off=100; body(); pair() leg(); }\nasm();` },
  { name: 'pair_wrapper_caller_local', min: 2, src: `module pair() { children(); translate([10,0,0]) rotate([0,0,90]) children(); }\nmodule asm(w=3){ pair() cube(w); }\nasm();\ntranslate([0,20,0]) asm(1);` },
  { name: 'pair_wrapper_block_child', min: 4, src: `module quad() { children(); mirror([1,0,0]) children(); }\nquad() { translate([5,0,0]) cube(1); translate([5,5,0]) sphere(1,$fn=6); }` },
  { name: 'pair_wrapper_with_children_index', min: 1, src: `module pick() { children(0); translate([5,0,0]) children(0); }\npick() { cube(1); sphere(9); }` },
  { name: 'nested_for_shadow', min: 1, src: `for(i=[0:1]) for(i=[5:6]) translate([i*3,0,0]) cube(1);` },
  { name: 'nested_for_dependent', min: 2, src: `for(i=[0:2]) for(j=[0:i]) translate([i*5,j*5,0]) cube(1);` },
  { name: 'loop_var_function_literal', min: 1, src: `for(i=[1:3]) let(f=function(i) i*2) translate([f(i)*3,0,0]) cube(i);` },
  { name: 'loop_var_named_arg', min: 1, src: `module c(i=1) cube(i);\nfor(i=[1:3]) translate([i*4,0,0]) c(i=i);` },
  { name: 'lifted_difference_axis_angle', min: 1, src: `$fn=12;\nrotate(a=30, v=[1,0,0]) difference(){ union(){ cube(5); translate([8,0,0]) cube(5); } translate([-1,2,2]) cube([20,1,1]); }` },
  { name: 'lifted_difference_color_rotate', min: 2, opts: [{}, { holeMode: 'detachable_holes' }], src: `color("red") rotate([0,0,20]) mirror([1,0,0]) difference(){ union(){ cube(5); translate([8,0,0]) cube(5); } translate([-1,2,-1]) cube([20,1,8]); }` },
  { name: 'lifted_difference_scale', min: 2, src: `scale([2,1,1]) difference(){ union(){ cube(5); translate([8,0,0]) cube(5); } translate([-1,2,-1]) cube([20,1,8]); }` },
  { name: 'lifted_single_difference', min: 2, src: `$fn=12;\nrotate([0,0,45]) translate([3,0,0]) difference(){ cube([20,10,3]); translate([5,5,-1]) cylinder(r=1,h=5); translate([15,5,-1]) cylinder(r=1,h=5); }` },
  { name: 'named_transforms_peel', min: 3, src: `translate(v=[3,4,5]) cube(1);\nrotate(a=[10,20,30]) cube(1);\ntranslate(v=[9,0,0]) rotate(a=45) cube(1);` },
];

const only = process.argv.indexOf('--only') >= 0 ? process.argv[process.argv.indexOf('--only') + 1] : null;
const verbose = process.argv.includes('--verbose');

// OpenSCAD reports file names, line numbers and paths. Compare only the message.
const normWarning = w => w.replace(/,?\s*in file [^,]*?, line \d+/g, '').replace(/line \d+/g, '')
  .replace(/"[^"]*\.scad"/g, '').replace(/__scadz_\w+|\w+_part_\d+_\w+/g, 'M').trim();

async function runCase(test, options, folder) {
  const label = `${test.name}${Object.keys(options).length ? ' ' + JSON.stringify(options) : ''}`;
  const refWarnings = [];
  const reference = compile(folder, 'reference', test.ref ?? test.src, { warnings: refWarnings });
  const allowed = new Set(refWarnings.map(normWarning));
  const fileName = test.name + '.scad';
  const decomposed = decomposeScadToDisassemblableDesign(test.src, { fileName, ...options });
  const archive = scadToScadz(test.src, { fileName, ...options });
  const { design } = await parseScadzArchive(archive, fileName);
  const { placements } = design;
  if (!options.granularity && !options.maxParts && !options.holeMode) {
    assert.ok(placements.length >= (test.min ?? 1), `${label}: expected >= ${test.min} placements, got ${placements.length}`);
  }
  if (options.maxParts) assert.ok(placements.length <= options.maxParts, `${label}: maxParts exceeded`);
  assert.equal(new Set(placements.map(p => p.id)).size, placements.length, `${label}: duplicate IDs`);
  const exported = await scadzToScad(archive);
  assert.ok(!/^\s*(?:include|use)\s*</m.test(exported), `${label}: unresolved dependency`);
  const reopened = decomposeScadToDisassemblableDesign(exported, { fileName });
  assert.equal(reopened.strategyUsed, 'roundtrip_markers', `${label}: reopen strategy`);
  const meta = list => list.map(({ source, ...p }) => p);
  assert.deepEqual(meta(reopened.design.placements), meta(placements), `${label}: reopen metadata`);

  const isolatedSource = isolatedAssembly(placements, { holes: true });
  const outputs = [['isolated', isolatedSource], ['exported', exported]];
  for (const [kind, source] of outputs) {
    const warnings = [];
    const tree = compile(folder, kind, source, { warnings });
    if (kind === 'isolated' && !placements.some(p => p.hole)) {
      // Every placement owns one root transform: none may be empty or hidden.
      assert.equal(tree.groups.length, placements.length, `${label}: empty or root-modified placement`);
      tree.groups.forEach((g, i) => assert.ok(g.length, `${label}: empty placement ${placements[i].label}`));
    }
    const extra = warnings.filter(w => !allowed.has(normWarning(w)));
    assert.equal(extra.length, 0, `${label}: ${kind} introduced warnings:\n${extra.slice(0, 4).join('\n')}`);
    try {
      compareGeometry(reference, tree, `${label} ${kind}`);
    } catch (error) {
      if (!(error instanceof assert.AssertionError) || test.twoD) throw error;
      const a = compileMesh(folder, 'reference', test.ref ?? test.src, { warnings: [] });
      const b = compileMesh(folder, kind, source, { warnings: [] });
      compareMeshes(a, b, error.message);
      if (verbose) console.log(`  ${label} ${kind}: STL fallback`);
    }
  }
  return { label, parts: placements.length, strategy: decomposed.strategyUsed };
}

const failures = [];
let passed = 0;
for (const test of fuzzCases) {
  if (only && test.name !== only) continue;
  for (const options of test.opts ?? [{}]) {
    const folder = mkdtempSync(join(tmpdir(), 'scadz-fuzz-'));
    try {
      const r = await runCase(test, options, folder);
      passed++;
      console.log(`PASS ${r.label} — ${r.parts} parts (${r.strategy})`);
    } catch (error) {
      failures.push(`${test.name} ${JSON.stringify(options)}: ${error.message.split('\n').slice(0, 6).join('\n    ')}`);
      console.log(`FAIL ${test.name} ${JSON.stringify(options)}\n    ${error.message.split('\n').slice(0, 6).join('\n    ')}`);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}
console.log(`\nFuzz corpus: ${passed} passed, ${failures.length} failed`);

// ---- Reliability contracts (no OpenSCAD needed) ----
if (!only) {
  const split = decomposeScadToDisassemblableDesign;
  for (const broken of ['cube(1);\ntranslate([2,0,0] cube(1);', 'cube(1);\n/* open', 'echo("x);\ncube(1);', 'cube(1); }}']) {
    const r = split(broken);
    assert.equal(r.design.placements.length, 0, `malformed input must not be split: ${broken}`);
    assert.equal(r.design.script, broken.trim(), 'malformed input must be preserved verbatim');
    assert.match(r.summary, /语法不完整/);
  }
  assert.equal(split('sphere(9);\n!translate([5,0,0]) cube(3);\ncube(9);').design.placements.length, 1, 'root modifier scene');
  assert.equal(split('module a() { cube(2); !sphere(1); }\na();\ncube(9);').strategyUsed, 'single_wrapped', 'nested root modifier');
  assert.equal(split('a = !true; b = 1 != 2;\ncube(1);\nif (!a) translate([3,0,0]) cube(1);').design.placements.length, 2,
    'logical negation is not a root modifier');

  // Stale round-trip markers must never discard a hand edit.
  const base = 'cube(1);\ntranslate([5,0,0]) sphere(1, $fn=8);\n';
  const exported = await scadzToScad(scadToScadz(base, { fileName: 'rt.scad' }));
  assert.equal(split(exported).strategyUsed, 'roundtrip_markers');
  const added = split(exported + '\ntranslate([0,9,0]) cube(7);\n');
  assert.notEqual(added.strategyUsed, 'roundtrip_markers', 'added geometry invalidates markers');
  assert.equal(added.design.placements.length, 3, 'added geometry is kept');
  const invoke = exported.split('\n').find(line => /^\s*translate\(\[5, 0, 0\]\)/.test(line));
  assert.ok(invoke, 'expected invoke line');
  const moved = split(exported.replace(invoke, invoke.replace('[5, 0, 0]', '[8, 0, 0]')));
  assert.notEqual(moved.strategyUsed, 'roundtrip_markers', 'moved part invalidates markers');
  assert.ok(moved.design.placements.some(p => p.x === 8), 'moved pose is kept');
  console.log('PASS reliability contracts (malformed input, root modifier, stale markers)');
}
if (failures.length) process.exitCode = 1;
