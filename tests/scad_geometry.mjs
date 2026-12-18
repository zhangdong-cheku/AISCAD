// Evaluated geometry checks shared by the standalone converter regression suites.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const identity = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
function multiply(a, b) {
  return a.map(row => row.map((_, j) => row.reduce((sum, n, k) => sum + n * b[k][j], 0)));
}

// OpenSCAD serializes one evaluated CSG node per line. Flatten only transparent
// groups and combine adjacent affine transforms. Preserve operand boundaries and
// ordering for difference, hull, extrusion, intersection, minkowski and offset.
export function geometry(csg) {
  const root = { children: [] };
  const stack = [root];
  for (const row of csg.split(/\r?\n/)) {
    // OpenSCAD's .csg writer retains these preview modifiers even with
    // $preview=false. Highlights render normally, background subtrees do not.
    const line = row.trim().replace(/^(?:#\s*)+/, '');
    if (!line) continue;
    if (line === '}') {
      stack.pop();
      continue;
    }
    const name = line.slice(0, line.indexOf('('));
    const call = line.replace(/(?:\s*\{|;)$/, '');
    const node = { name, call, children: [] };
    if (!line.startsWith('%')) stack.at(-1).children.push(node);
    if (line.endsWith('{')) stack.push(node);
  }
  assert.equal(stack.length, 1, 'incomplete CSG file');

  let primitives = 0;
  function visit({ name, call, children }, matrix) {
    if (name === 'multmatrix') {
      matrix = multiply(matrix, JSON.parse(call.slice('multmatrix('.length, -1)));
    }
    if (['group', 'union', 'color', 'multmatrix'].includes(name)) {
      return children.flatMap(child => visit(child, matrix));
    }
    if (!children.length) {
      if (!['cube', 'cylinder', 'sphere', 'polyhedron', 'polygon', 'circle', 'square', 'text', 'import', 'surface'].includes(name)) {
        assert.fail(`Unsupported or empty CSG leaf: ${name}`);
      }
      primitives++;
    }
    return [[matrix.flat(), call, children.map(child => visit(child, identity))]];
  }
  const groups = root.children.map(child => visit(child, identity));
  return { groups, primitives };
}

// Tiny differences arise when a converter composes adjacent transformations.
// Compare only numeric tokens within the tolerance, keeping strings, operators,
// argument names, nesting, and the number of repeated instances intact.
function sameCall(a, b, tolerance) {
  if (a === b) return true;
  const numeric = /"(?:\\.|[^"\\])*"|(?<![\w$])[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g;
  const numbers = [];
  const left = a.replace(numeric, token => {
    if (token.startsWith('"')) return token;
    numbers.push(Number(token));
    return '#';
  });
  let i = 0;
  const right = b.replace(numeric, token => {
    if (token.startsWith('"')) return token;
    return Math.abs(numbers[i++] - Number(token)) <= tolerance ? '#' : '?';
  });
  return left === right && i === numbers.length;
}

function sameNode([a, call, children], [b, otherCall, others], tolerance) {
  return a.every((n, i) => Math.abs(n - b[i]) <= tolerance)
    && sameCall(call, otherCall, tolerance)
    && children.length === others.length
    && children.every((group, i) => group.length === others[i].length
      && group.every((child, j) => sameNode(child, others[i][j], tolerance)));
}

export function compareGeometry(reference, candidate, context = 'assembly', tolerance = 1e-6) {
  assert.equal(candidate.primitives, reference.primitives, `${context}: primitive count`);
  const a = reference.groups.flat();
  const b = candidate.groups.flat();
  assert.equal(b.length, a.length, `${context}: top-level geometry count`);
  for (let i = 0; i < a.length; i++) {
    const match = b.findIndex(node => sameNode(a[i], node, tolerance));
    if (match >= 0) {
      b.splice(match, 1);
      continue;
    }
    const left = JSON.stringify(a[i]);
    const right = JSON.stringify(b[0]);
    let j = 0;
    while (j < left.length && left[j] === right[j]) j++;
    const excerpt = s => s.slice(Math.max(0, j - 24), j + 80);
    assert.fail(`${context}: CSG difference at object ${i + 1} (${excerpt(left)} vs ${excerpt(right)})`);
  }
}

// Pass { warnings: [] } to collect OpenSCAD diagnostics instead of failing on
// them (used by the fuzz corpus, whose references may warn by design).
function runOpenScad(folder, name, source, stl = false, opts = {}) {
  const scad = join(folder, name + '.scad');
  const output = join(folder, name + (stl ? '.stl' : '.csg'));
  // -D assignments run after earlier top-level assignments such as $fn =
  // $preview ? 32 : 64. Set render mode before evaluating any fixture code.
  writeFileSync(scad, stl ? source : '$preview = false;\n' + source, 'utf8');
  const options = stl ? ['--backend=Manifold', '--export-format=binstl'] : [];
  const result = spawnSync('runtime/OpenSCAD/openscad.com', [...options, '-o', output, scad], {
    encoding: 'utf8', timeout: stl ? 180000 : 60000, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${name}: OpenSCAD failed\n${result.stderr.slice(0, 1000)}`);
  const warnings = result.stderr.split(/\r?\n/).filter(line => /WARNING:|ERROR:/.test(line));
  if (Array.isArray(opts.warnings)) opts.warnings.push(...warnings);
  else assert.equal(warnings.length, 0, `${name}: ${warnings.slice(0, 5).join('\n')}`);
  return readFileSync(output);
}

export function compile(folder, name, source, opts = {}) {
  const tree = geometry(runOpenScad(folder, name, source, false, opts).toString('utf8'));
  assert.ok(tree.primitives > 0, `${name}: empty geometry`);
  return tree;
}

// Integrate signed tetrahedra, referencing the first vertex to avoid excessive
// cancellation when a component is far from the origin. Units are mm and mm³.
export function compileMesh(folder, name, source, opts = {}) {
  const mesh = runOpenScad(folder, name, source, true, opts);
  assert.ok(mesh.length >= 84, 'missing binary STL header');
  const triangles = mesh.readUInt32LE(80);
  assert.ok(triangles > 0, 'empty STL');
  assert.equal(mesh.length, 84 + 50 * triangles, 'truncated or malformed binary STL');
  const axes = [0, 1, 2];
  const origin = axes.map(k => mesh.readFloatLE(96 + k * 4));
  const min = [...origin];
  const max = [...origin];
  const moment = [0, 0, 0];
  let signed6 = 0;
  for (let offset = 84; offset < mesh.length; offset += 50) {
    // Twelve floats (normal and three vertices), then two attribute bytes.
    for (let j = 0; j < 12; j += 4) {
      assert.ok(Number.isFinite(mesh.readFloatLE(offset + j)), 'non-finite normal');
    }
    const [a, b, c] = [12, 24, 36].map(start => axes.map(k => {
      const v = mesh.readFloatLE(offset + start + k * 4);
      assert.ok(Number.isFinite(v), 'non-finite vertex');
      min[k] = Math.min(min[k], v);
      max[k] = Math.max(max[k], v);
      return v - origin[k];
    }));
    const det = a[0] * (b[1] * c[2] - b[2] * c[1])
              + a[1] * (b[2] * c[0] - b[0] * c[2])
              + a[2] * (b[0] * c[1] - b[1] * c[0]);
    signed6 += det;
    for (const k of axes) moment[k] += det * (a[k] + b[k] + c[k]);
  }
  const volume = Math.abs(signed6) / 6;
  assert.ok(Number.isFinite(volume) && volume > 0, `${name}: invalid mesh volume`);
  const centroid = axes.map(k => origin[k] + moment[k] / (4 * signed6));
  const size = axes.map(k => max[k] - min[k]);
  return { triangles, size, min, max, volume, centroid };
}

export function compareMeshes(reference, candidate, context = 'assembly') {
  function close(label, a, b, epsilon) {
    assert.ok(Math.abs(a - b) <= epsilon, `${context}: ${label} differs (${a} vs ${b})`);
  }
  close('volume', reference.volume, candidate.volume, Math.max(1e-6, reference.volume * 1e-5));
  for (const key of ['size', 'min', 'max', 'centroid']) {
    reference[key].forEach((n, k) => close(`${key}[${k}]`, n, candidate[key][k], 1e-4 + reference.size[k] * 1e-6));
  }
}

// Equivalent distributions of difference() can change the evaluated CSG tree.
// Bounds, volume and centroid are a weaker fallback, reported separately.
export function verifyEquivalent(folder, originalSource, exportedSource, context = 'assembly') {
  const original = compile(folder, 'reference', originalSource);
  const exported = compile(folder, 'exported', exportedSource);
  try {
    compareGeometry(original, exported, context);
    return 'csg';
  } catch (error) {
    if (!(error instanceof assert.AssertionError)) throw error;
    const a = compileMesh(folder, 'reference', originalSource);
    const b = compileMesh(folder, 'exported', exportedSource);
    compareMeshes(a, b, error.message);
    return 'stl';
  }
}

export function verifyMeshes(folder, fileName, placements) {
  const failures = [];
  let triangles = 0;
  for (const [i, p] of placements.entries()) {
    try {
      const mesh = compileMesh(folder, 'part_' + (i + 1), p.source + '\n' + p.call + '\n');
      triangles += mesh.triangles;
    } catch (error) {
      failures.push(`#${i + 1} ${p.label}: ${error.message}`);
    }
  }
  console.log(`STL ${fileName} — ${placements.length - failures.length}/${placements.length} meshes, ${triangles} triangles`);
  if (failures.length) assert.fail(failures.join('\n'));
}

// Each placement gets a fresh lexical scope with only its own source. Emit a
// separate root transform per instance to detect empty geometry in one process.
export function isolatedAssembly(placements, { holes = false } = {}) {
  const definitions = [];
  const solids = [];
  const cutters = [];
  placements.forEach((p, i) => {
    assert.ok(!/^\s*(?:include|use)\s*</m.test(p.source), `unresolved dependency in ${p.file}`);
    if (!holes) assert.equal(p.hole, false, 'local cutters should remain in their parent geometry');
    definitions.push(`module check_${i}() {\n${p.source}\n${p.call}\n}`);
    (p.hole ? cutters : solids).push(
      `translate([${p.x},${p.y},${p.z}]) rotate([${p.rx ?? 0},${p.ry ?? 0},${p.rz ?? 0}]) check_${i}();`
    );
  });
  const scene = cutters.length
    ? `difference() {\nunion() {\n${solids.join('\n')}\n}\nunion() {\n${cutters.join('\n')}\n}\n}`
    : solids.join('\n');
  return definitions.join('\n') + '\n' + scene;
}
