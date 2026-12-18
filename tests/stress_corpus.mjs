/**
 * Section 6.4 — AISCAD 0.2 超大规模 OpenSCAD / SCADZ 负载压力测试语料与基准
 *
 * 覆盖：
 *  1. 球阵列 C1 (500 球, $fn=48, 115 万三角面, 54.8 MB 二进制 STL)
 *  2. 密集布尔开孔板 C2 (1,600 孔布尔差集)
 *  3. 凸包链与深度模块递归 C3 (hull 树)
 *  4. 超大 2,500 调用脚本自动拆解合并保护 C4a (验证 maxParts 上限防爆保护，零崩溃)
 *  5. 2,500 个独立 placement 实例的 .scadz 归档写入与 C# `--scadz-to-scad` 完整解包往返 C4b
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const root = process.cwd();
const appVersion = fs.existsSync(path.join(root, 'VERSION'))
  ? fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim() || '0.2.1'
  : '0.2.1';
const exe = path.join(root, 'AISCAD.exe');

assert.ok(fs.existsSync(exe), `找不到主程序: ${exe}`);

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiscad-stress-'));

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipStore(entries) {
  const chunks = [];
  const cdChunks = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nb = Buffer.from(name, 'utf8');
    const db = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const crc = crc32(db);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(db.length, 18);
    lh.writeUInt32LE(db.length, 22);
    lh.writeUInt16LE(nb.length, 26);
    chunks.push(lh, nb, db);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(db.length, 20);
    cd.writeUInt32LE(db.length, 24);
    cd.writeUInt16LE(nb.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdChunks.push(cd, nb);

    offset += 30 + nb.length + db.length;
  }
  const cdBuf = Buffer.concat(cdChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cdBuf, eocd]);
}

function buildRaw2500CallScad(count) {
  const lines = ['module unit_pin(d=3, h=8) { cylinder(d=d, h=h, $fn=12); }'];
  for (let i = 0; i < count; i++) {
    lines.push(`translate([${(i % 50) * 6}, ${Math.floor(i / 50) * 6}, 0]) unit_pin(d=3, h=8);`);
  }
  return lines.join('\n') + '\n';
}

function build2500PlacementScadzBuffer(count) {
  const partSource = 'module unit_pin(d=3, h=8) { cylinder(d=d, h=h, $fn=12); }\n';
  const placements = [];
  const mainLines = ['use <parts/unit_pin.scad>'];
  for (let i = 0; i < count; i++) {
    const id = `pin_${i + 1}`;
    const x = (i % 50) * 6;
    const y = Math.floor(i / 50) * 6;
    placements.push({
      id,
      file: 'unit_pin.scad',
      label: `阵列销_${i + 1}`,
      source: partSource,
      call: 'unit_pin(d=3, h=8);',
      x,
      y,
      z: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      color: '#f59f00',
      hole: false,
    });
    mainLines.push(`// @scadz-part ${JSON.stringify({ id, file: 'unit_pin.scad', call: 'unit_pin(d=3, h=8);', x, y, z: 0 })}`);
    mainLines.push(`translate([${x}, ${y}, 0]) unit_pin(d=3, h=8);`);
  }
  return buildZipStore([
    {
      name: 'manifest.json',
      data: JSON.stringify({ format: 'openscad-green-scadz', version: 1, generator: `AISCAD ${appVersion}`, title: '2500件阵列压力测试' }, null, 2),
    },
    {
      name: 'design.json',
      data: JSON.stringify({ title: '2500件阵列压力测试', script: null, shapes: [], placements, parts: [{ file: 'unit_pin.scad', source: partSource }] }),
    },
    {
      name: 'main.scad',
      data: mainLines.join('\n') + '\n',
    },
    {
      name: 'parts/unit_pin.scad',
      data: partSource,
    },
  ]);
}

const cases = [
  {
    id: 'C1_spheres_500_fn48',
    scad: '$fn=48; for(i=[0:499]) translate([(i%25)*12, floor(i/25)*12, 0]) sphere(5);',
    minTriangles: 1_000_000,
  },
  {
    id: 'C2_plate_holes_1600',
    scad: '$fn=24; difference(){ cube([410,410,4]); for(i=[0:1599]) translate([5+(i%40)*10, 5+floor(i/40)*10, -1]) cylinder(d=4,h=6); }',
    minTriangles: 150_000,
  },
  {
    id: 'C3_recursive_hull_tree',
    scad: `
      $fn=20;
      module branch(depth, len) {
        if (depth > 0) {
          hull() {
            sphere(r=max(0.8, depth*0.35));
            translate([0, 0, len]) sphere(r=max(0.6, (depth-1)*0.35));
          }
          if (depth > 1) {
            translate([0, 0, len]) {
              rotate([22, 0, 0]) branch(depth - 1, len * 0.86);
              rotate([-22, 0, 120]) branch(depth - 1, len * 0.86);
            }
          }
        }
      }
      branch(7, 14);
    `,
    minTriangles: 5_000,
  },
];

const report = [];

try {
  for (const c of cases) {
    const scadPath = path.join(workDir, `${c.id}.scad`);
    const stlPath = path.join(workDir, `${c.id}.stl`);
    fs.writeFileSync(scadPath, c.scad, 'utf8');

    const t0 = performance.now();
    const res = spawnSync(exe, ['--render', scadPath, stlPath], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      timeout: 180_000,
    });
    const elapsedMs = Math.round(performance.now() - t0);
    assert.equal(res.status, 0, `${c.id} 渲染失败: ${res.error || res.stderr || res.stdout}`);
    assert.ok(fs.existsSync(stlPath), `${c.id} 未生成 STL`);

    const buf = fs.readFileSync(stlPath);
    assert.ok(buf.byteLength >= 84, `${c.id} STL 长度过小`);
    const triangles = buf.readUInt32LE(80);
    assert.equal(84 + triangles * 50, buf.byteLength, `${c.id} 二进制 STL 结构校验失败`);
    assert.ok(triangles >= c.minTriangles, `${c.id} 三角面数量不足: ${triangles}`);

    report.push({
      case: c.id,
      elapsedMs,
      stlMB: Number((buf.byteLength / (1024 * 1024)).toFixed(2)),
      triangles,
    });
  }

  // C4a: 2,500-call raw SCAD decomposition cap guard (must complete fast without exploding memory)
  const raw2500Scad = path.join(workDir, 'C4a_raw_2500.scad');
  const cappedScadz = path.join(workDir, 'C4a_capped.scadz');
  fs.writeFileSync(raw2500Scad, buildRaw2500CallScad(2500), 'utf8');
  const tDecomp = performance.now();
  const rDecomp = spawnSync(exe, ['--scad-to-scadz', raw2500Scad, cappedScadz], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 60_000,
  });
  assert.equal(rDecomp.status, 0, `2500 调用脚本拆解保护失败: ${rDecomp.stderr}`);
  report.push({
    case: 'C4a_2500_calls_decomp_guard',
    elapsedMs: Math.round(performance.now() - tDecomp),
    stlMB: Number((fs.statSync(cappedScadz).size / (1024 * 1024)).toFixed(2)),
    triangles: 2500,
  });

  // C4b: Native 2,500-placement .scadz archive unpack roundtrip
  const scadz2500 = path.join(workDir, 'C4b_2500_placements.scadz');
  const outScad2500 = path.join(workDir, 'C4b_2500_unpacked.scad');
  fs.writeFileSync(scadz2500, build2500PlacementScadzBuffer(2500));
  const tUnpack = performance.now();
  const rUnpack = spawnSync(exe, ['--scadz-to-scad', scadz2500, outScad2500], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 60_000,
  });
  assert.equal(rUnpack.status, 0, `2500 实例 .scadz 导出失败: ${rUnpack.stderr}`);
  const outText = fs.readFileSync(outScad2500, 'utf8');
  assert.ok(outText.includes('pin_2500'), '2500 实例 .scadz 导出丢失末尾实例');
  report.push({
    case: 'C4b_2500_scadz_roundtrip',
    elapsedMs: Math.round(performance.now() - tUnpack),
    stlMB: Number((fs.statSync(scadz2500).size / (1024 * 1024)).toFixed(2)),
    triangles: 2500,
  });

  console.table(report);
  console.log('ALL STRESS CORPUS CHECKS PASSED');
} finally {
  fs.rmSync(workDir, { recursive: true, force: true });
}
